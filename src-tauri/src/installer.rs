use crate::catalog::CatalogAsset;
use sha2::{Digest, Sha256};
use std::io::{Cursor, Read};
use std::path::Path;

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum InstallError {
    #[error("download failed: {0}")]
    Download(String),
    #[error("the downloaded file does not match its checksum")]
    ChecksumMismatch,
    #[error("cannot unpack the download: {0}")]
    Extract(String),
    #[error("cannot write to the plugin folder: {0}")]
    Destination(String),
}

pub trait Downloader {
    fn fetch(&self, url: &str, on_progress: &dyn Fn(u64, u64)) -> Result<Vec<u8>, InstallError>;
}

pub struct HttpDownloader;

impl Downloader for HttpDownloader {
    fn fetch(&self, url: &str, on_progress: &dyn Fn(u64, u64)) -> Result<Vec<u8>, InstallError> {
        let err = |e: reqwest::Error| InstallError::Download(e.to_string());
        let client = reqwest::blocking::Client::builder().user_agent("sweetspot-center").build().map_err(err)?;
        let mut response = client.get(url).send().map_err(err)?.error_for_status().map_err(err)?;
        let total = response.content_length().unwrap_or(0);
        let mut body = Vec::new();
        let mut chunk = [0u8; 64 * 1024];
        loop {
            let n = response.read(&mut chunk).map_err(|e| InstallError::Download(e.to_string()))?;
            if n == 0 {
                break;
            }
            body.extend_from_slice(&chunk[..n]);
            on_progress(body.len() as u64, total);
        }
        Ok(body)
    }
}

/// Downloads `asset`, verifies its SHA-256, and replaces the zip's top-level
/// entries inside `dest`. Nothing in `dest` changes unless every step before the
/// final swap succeeded.
pub fn install_asset(
    asset: &CatalogAsset,
    dl: &dyn Downloader,
    dest: &Path,
    on_progress: &dyn Fn(u64, u64),
) -> Result<(), InstallError> {
    let bytes = dl.fetch(&asset.url, on_progress)?;
    if !hex::encode(Sha256::digest(&bytes)).eq_ignore_ascii_case(&asset.sha256) {
        return Err(InstallError::ChecksumMismatch);
    }
    let dest_err = |e: std::io::Error| InstallError::Destination(e.to_string());
    std::fs::create_dir_all(dest).map_err(dest_err)?;
    // The stage lives inside the destination: same filesystem as the final rename and
    // nothing is ever written outside the plugin folder.
    let stage = tempfile::Builder::new().prefix(".sweetspot-stage-").tempdir_in(dest).map_err(dest_err)?;

    extract(&bytes, stage.path())?;
    keep_installable(asset.format, stage.path())?;
    swap_in(stage.path(), dest, &|from, to| std::fs::rename(from, to))
}

/// Keeps in the stage only what this format installs: bundles for VST3 and CLAP (licence and
/// notes files shipped next to them stay out of the plugin folder), exactly one entry for a standalone.
fn keep_installable(format: crate::catalog::Format, stage: &Path) -> Result<(), InstallError> {
    use crate::catalog::Format;
    let err = |e: std::io::Error| InstallError::Extract(e.to_string());
    let extension = match format {
        Format::Vst3 => Some(".vst3"),
        Format::Clap => Some(".clap"),
        Format::Standalone => None,
    };
    let mut kept = 0usize;
    let entries: Vec<_> = std::fs::read_dir(stage).map_err(err)?.filter_map(|e| e.ok()).collect();
    for entry in &entries {
        let name = entry.file_name().to_string_lossy().into_owned();
        match extension {
            Some(ext) if !name.ends_with(ext) => {
                let path = entry.path();
                if path.is_dir() { std::fs::remove_dir_all(&path) } else { std::fs::remove_file(&path) }.map_err(err)?;
            }
            _ => kept += 1,
        }
    }
    match (extension, kept) {
        (_, 0) => Err(InstallError::Extract("the archive holds nothing to install".into())),
        (None, n) if n > 1 => Err(InstallError::Extract("a standalone archive must hold exactly one entry".into())),
        _ => Ok(()),
    }
}

/// Moves every top-level entry of `stage` into `dest`, parking the version it replaces in
/// `stage/.backup`. If any move fails, everything already swapped is put back.
fn swap_in(
    stage: &Path,
    dest: &Path,
    rename: &dyn Fn(&Path, &Path) -> std::io::Result<()>,
) -> Result<(), InstallError> {
    let dest_err = |e: std::io::Error| InstallError::Destination(e.to_string());
    let names: Vec<std::ffi::OsString> = std::fs::read_dir(stage)
        .map_err(dest_err)?
        .filter_map(|e| e.ok())
        .map(|e| e.file_name())
        .collect();
    let backup = stage.join(".backup");
    std::fs::create_dir_all(&backup).map_err(dest_err)?;

    let mut done: Vec<(std::ffi::OsString, bool)> = Vec::new();
    for name in &names {
        let target = dest.join(name);
        let had_old = target.symlink_metadata().is_ok();
        let step = (|| {
            if had_old {
                rename(&target, &backup.join(name))?;
            }
            rename(&stage.join(name), &target)
        })();
        if let Err(e) = step {
            if had_old && target.symlink_metadata().is_err() {
                let _ = std::fs::rename(backup.join(name), &target);
            }
            for (name, had_old) in done.iter().rev() {
                let target = dest.join(name);
                let _ = std::fs::remove_dir_all(&target).or_else(|_| std::fs::remove_file(&target));
                if *had_old {
                    let _ = std::fs::rename(backup.join(name), &target);
                }
            }
            return Err(dest_err(e));
        }
        done.push((name.clone(), had_old));
    }
    Ok(())
}

fn extract(bytes: &[u8], into: &Path) -> Result<(), InstallError> {
    let err = |e: &dyn std::fmt::Display| InstallError::Extract(e.to_string());
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|e| err(&e))?;
    for i in 0..archive.len() {
        let mut file = archive.by_index(i).map_err(|e| err(&e))?;
        let relative = file
            .enclosed_name()
            .ok_or_else(|| InstallError::Extract(format!("unsafe path in archive: {}", String::from_utf8_lossy(file.name_raw()))))?;
        let out = into.join(relative);
        if file.is_dir() {
            std::fs::create_dir_all(&out).map_err(|e| err(&e))?;
            continue;
        }
        if let Some(dir) = out.parent() {
            std::fs::create_dir_all(dir).map_err(|e| err(&e))?;
        }
        let mut target = std::fs::File::create(&out).map_err(|e| err(&e))?;
        std::io::copy(&mut file, &mut target).map_err(|e| err(&e))?;
        #[cfg(unix)]
        if let Some(mode) = file.unix_mode() {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&out, std::fs::Permissions::from_mode(mode)).map_err(|e| err(&e))?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;

    struct Fake(Result<Vec<u8>, String>);
    impl Downloader for Fake {
        fn fetch(&self, _url: &str, on_progress: &dyn Fn(u64, u64)) -> Result<Vec<u8>, InstallError> {
            match &self.0 {
                Ok(b) => {
                    on_progress(b.len() as u64, b.len() as u64);
                    Ok(b.clone())
                }
                Err(e) => Err(InstallError::Download(e.clone())),
            }
        }
    }

    fn zip_of(files: &[(&str, &str)]) -> Vec<u8> {
        let mut w = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, body) in files {
            w.start_file(*name, SimpleFileOptions::default()).unwrap();
            w.write_all(body.as_bytes()).unwrap();
        }
        w.finish().unwrap().into_inner()
    }

    fn asset_for(bytes: &[u8]) -> CatalogAsset {
        CatalogAsset {
            platform: crate::catalog::Platform::Linux,
            format: crate::catalog::Format::Vst3,
            name: "a.zip".into(),
            url: "https://x/a.zip".into(),
            sha256: hex::encode(Sha256::digest(bytes)),
            size: bytes.len() as u64,
        }
    }

    fn install(bytes: &[u8], asset: &CatalogAsset, dest: &Path) -> Result<(), InstallError> {
        install_asset(asset, &Fake(Ok(bytes.to_vec())), dest, &|_, _| {})
    }

    #[test]
    fn valid_zip_with_matching_checksum_is_installed() {
        let root = tempfile::tempdir().unwrap();
        let dest = root.path().join(".vst3");
        let bytes = zip_of(&[("Foo.vst3/Contents/foo.so", "binary")]);
        install(&bytes, &asset_for(&bytes), &dest).unwrap();
        assert_eq!(std::fs::read_to_string(dest.join("Foo.vst3/Contents/foo.so")).unwrap(), "binary");
    }

    #[test]
    fn progress_is_reported() {
        let root = tempfile::tempdir().unwrap();
        let bytes = zip_of(&[("Foo.vst3/foo.so", "x")]);
        let seen = std::cell::Cell::new(0u64);
        install_asset(&asset_for(&bytes), &Fake(Ok(bytes.clone())), &root.path().join("d"), &|done, _| seen.set(done)).unwrap();
        assert_eq!(seen.get(), bytes.len() as u64);
    }

    #[test]
    fn wrong_checksum_fails_and_leaves_the_destination_untouched() {
        let root = tempfile::tempdir().unwrap();
        let dest = root.path().join(".vst3");
        std::fs::create_dir_all(dest.join("Keep.vst3")).unwrap();
        let bytes = zip_of(&[("Foo.vst3/foo.so", "x")]);
        let mut asset = asset_for(&bytes);
        asset.sha256 = "00".repeat(32);
        assert_eq!(install(&bytes, &asset, &dest).unwrap_err(), InstallError::ChecksumMismatch);
        assert!(dest.join("Keep.vst3").exists());
        assert!(!dest.join("Foo.vst3").exists());
    }

    #[test]
    fn interrupted_download_fails_and_creates_nothing() {
        let root = tempfile::tempdir().unwrap();
        let dest = root.path().join(".vst3");
        let bytes = zip_of(&[("Foo.vst3/foo.so", "x")]);
        let err = install_asset(&asset_for(&bytes), &Fake(Err("reset".into())), &dest, &|_, _| {}).unwrap_err();
        assert_eq!(err, InstallError::Download("reset".into()));
        assert!(!dest.exists());
    }

    #[test]
    fn missing_destination_is_created() {
        let root = tempfile::tempdir().unwrap();
        let dest = root.path().join("a/b/.vst3");
        let bytes = zip_of(&[("Foo.vst3/foo.so", "x")]);
        install(&bytes, &asset_for(&bytes), &dest).unwrap();
        assert!(dest.join("Foo.vst3/foo.so").exists());
    }

    #[test]
    fn unwritable_destination_is_a_destination_error() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("file");
        std::fs::write(&file, "x").unwrap();
        let bytes = zip_of(&[("Foo.vst3/foo.so", "x")]);
        let err = install(&bytes, &asset_for(&bytes), &file.join("sub")).unwrap_err();
        assert!(matches!(err, InstallError::Destination(_)));
    }

    #[test]
    fn zip_with_a_path_escaping_the_destination_is_rejected() {
        let root = tempfile::tempdir().unwrap();
        let dest = root.path().join("plugins");
        let bytes = zip_of(&[("../evil.txt", "x")]);
        let err = install(&bytes, &asset_for(&bytes), &dest).unwrap_err();
        assert!(matches!(err, InstallError::Extract(_)));
        assert!(!root.path().join("evil.txt").exists());
    }

    #[test]
    fn reinstalling_replaces_the_previous_version_without_leftovers() {
        let root = tempfile::tempdir().unwrap();
        let dest = root.path().join(".vst3");
        let old = zip_of(&[("Foo.vst3/old.txt", "old")]);
        install(&old, &asset_for(&old), &dest).unwrap();
        let new = zip_of(&[("Foo.vst3/new.txt", "new")]);
        install(&new, &asset_for(&new), &dest).unwrap();
        assert!(dest.join("Foo.vst3/new.txt").exists());
        assert!(!dest.join("Foo.vst3/old.txt").exists());
    }

    #[test]
    fn stage_lives_inside_the_destination_and_leaves_nothing_in_the_parent() {
        let root = tempfile::tempdir().unwrap();
        let dest = root.path().join(".vst3");
        let bytes = zip_of(&[("Foo.vst3/foo.so", "x")]);
        install(&bytes, &asset_for(&bytes), &dest).unwrap();
        let parent: Vec<_> = std::fs::read_dir(root.path()).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(parent, vec![std::ffi::OsString::from(".vst3")]);
        let inside: Vec<_> = std::fs::read_dir(&dest).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(inside, vec![std::ffi::OsString::from("Foo.vst3")]);
    }

    #[test]
    fn a_failure_during_the_swap_restores_every_previous_version() {
        let root = tempfile::tempdir().unwrap();
        let dest = root.path().join(".vst3");
        let old = zip_of(&[("A.vst3/old.txt", "old"), ("B.vst3/old.txt", "old")]);
        install(&old, &asset_for(&old), &dest).unwrap();
        let stage = root.path().join("stage");
        std::fs::create_dir_all(stage.join("A.vst3")).unwrap();
        std::fs::create_dir_all(stage.join("B.vst3")).unwrap();
        std::fs::write(stage.join("A.vst3/new.txt"), "new").unwrap();
        std::fs::write(stage.join("B.vst3/new.txt"), "new").unwrap();
        let calls = std::cell::Cell::new(0);
        let flaky = |from: &Path, to: &Path| {
            calls.set(calls.get() + 1);
            if calls.get() == 4 {
                Err(std::io::Error::other("cross-device link"))
            } else {
                std::fs::rename(from, to)
            }
        };
        let err = swap_in(&stage, &dest, &flaky).unwrap_err();
        assert!(matches!(err, InstallError::Destination(_)));
        for name in ["A.vst3", "B.vst3"] {
            assert!(dest.join(name).join("old.txt").exists(), "{name} old version must be back");
            assert!(!dest.join(name).join("new.txt").exists(), "{name} must not hold the new version");
        }
    }

    #[test]
    fn an_empty_archive_is_rejected() {
        let root = tempfile::tempdir().unwrap();
        let bytes = zip_of(&[]);
        let err = install(&bytes, &asset_for(&bytes), &root.path().join(".vst3")).unwrap_err();
        assert!(matches!(err, InstallError::Extract(_)));
    }

    #[test]
    fn only_the_bundles_are_installed_and_licence_files_in_the_zip_are_left_out() {
        let root = tempfile::tempdir().unwrap();
        let dest = root.path().join(".vst3");
        std::fs::create_dir_all(&dest).unwrap();
        std::fs::write(dest.join("notes.txt"), "mine").unwrap();
        std::fs::write(dest.join("LICENSE"), "mine too").unwrap();
        let bytes = zip_of(&[("LICENSE", "overwritten"), ("notes.txt", "overwritten"), ("LICENSES/x.txt", "l"), ("Foo.vst3/foo.so", "x")]);
        install(&bytes, &asset_for(&bytes), &dest).unwrap();
        assert!(dest.join("Foo.vst3/foo.so").exists());
        assert_eq!(std::fs::read_to_string(dest.join("notes.txt")).unwrap(), "mine");
        assert_eq!(std::fs::read_to_string(dest.join("LICENSE")).unwrap(), "mine too");
        assert!(!dest.join("LICENSES").exists());
    }

    #[test]
    fn a_vst3_archive_without_a_bundle_is_rejected() {
        let root = tempfile::tempdir().unwrap();
        let dest = root.path().join(".vst3");
        let bytes = zip_of(&[("LICENSE", "l"), ("notes.txt", "n")]);
        let err = install(&bytes, &asset_for(&bytes), &dest).unwrap_err();
        assert!(matches!(err, InstallError::Extract(_)));
        assert!(!dest.join("LICENSE").exists());
    }

    #[test]
    fn a_standalone_archive_must_hold_exactly_one_entry() {
        let root = tempfile::tempdir().unwrap();
        let bytes = zip_of(&[("app", "x"), ("python", "y")]);
        let mut asset = asset_for(&bytes);
        asset.format = crate::catalog::Format::Standalone;
        let err = install(&bytes, &asset, &root.path().join("bin")).unwrap_err();
        assert!(matches!(err, InstallError::Extract(_)));
    }
}
