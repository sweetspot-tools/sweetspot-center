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
    let parent = dest.parent().unwrap_or(dest);
    let stage = tempfile::Builder::new().prefix(".sweetspot-stage-").tempdir_in(parent).map_err(dest_err)?;

    extract(&bytes, stage.path())?;

    for entry in std::fs::read_dir(stage.path()).map_err(dest_err)? {
        let entry = entry.map_err(dest_err)?;
        let target = dest.join(entry.file_name());
        if target.is_dir() {
            std::fs::remove_dir_all(&target).map_err(dest_err)?;
        } else if target.exists() {
            std::fs::remove_file(&target).map_err(dest_err)?;
        }
        std::fs::rename(entry.path(), &target).map_err(dest_err)?;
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
}
