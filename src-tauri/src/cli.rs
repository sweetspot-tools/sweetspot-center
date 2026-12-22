//! `sweetspot-center --update-all`: updates every installed product without opening the window,
//! so it can run from cron or the Windows Task Scheduler.

use crate::catalog::{Catalog, Format, Platform};
use crate::commands::{build_views, install_core, run_updates, UpdateReportEntry};
use crate::installed::{InstalledManifest, ProductStatus};
use crate::installer::Downloader;
use std::path::{Path, PathBuf};

pub const UPDATE_ALL_FLAG: &str = "--update-all";

/// Must match `identifier` in tauri.conf.json: Tauri names the app's data and cache folders after it.
pub const APP_IDENTIFIER: &str = "it.sweetspot.center";

/// The files the app uses, at the paths Tauri gives them (`app_data_dir`, `app_cache_dir`).
pub struct AppFiles {
    pub manifest: PathBuf,
    pub catalog_cache: PathBuf,
    pub log: PathBuf,
}

impl AppFiles {
    pub fn locate() -> Result<Self, String> {
        let data = dirs::data_dir().ok_or("cannot find the data folder")?.join(APP_IDENTIFIER);
        let cache = dirs::cache_dir().ok_or("cannot find the cache folder")?.join(APP_IDENTIFIER);
        Ok(Self { manifest: data.join("installed.json"), catalog_cache: cache.join("catalog.json"), log: data.join("update-all.log") })
    }
}

/// Updates, in the formats already installed, every product the catalog has a newer version of.
pub fn update_installed(
    catalog: &Catalog,
    platform: Platform,
    home: &Path,
    dl: &dyn Downloader,
    manifest_path: &Path,
    on_progress: &dyn Fn(&str, u64, u64),
) -> Vec<UpdateReportEntry> {
    let manifest = InstalledManifest::read(manifest_path);
    let pending: Vec<(String, Vec<Format>)> = build_views(catalog, &manifest, platform)
        .into_iter()
        .filter(|v| v.status == ProductStatus::UpdateAvailable)
        .filter_map(|v| manifest.get(&v.id).map(|i| (v.id, i.formats.clone())))
        .collect();
    let ids: Vec<String> = pending.iter().map(|(id, _)| id.clone()).collect();
    run_updates(&ids, |id| {
        let product = catalog.products.iter().find(|p| p.id == id).ok_or_else(|| format!("unknown product {id}"))?;
        let formats = pending.iter().find(|(p, _)| p == id).map(|(_, f)| f.clone()).unwrap_or_default();
        install_core(product, &formats, platform, home, dl, manifest_path, on_progress)
    })
}

/// Process exit code: 0 when every update succeeded (or there was none), 1 otherwise.
pub fn exit_code(report: &[UpdateReportEntry]) -> i32 {
    if report.iter().all(|e| e.ok) { 0 } else { 1 }
}

/// One line per product, for the log file.
pub fn report_lines(report: &[UpdateReportEntry]) -> Vec<String> {
    if report.is_empty() {
        return vec!["nothing to update".into()];
    }
    report
        .iter()
        .map(|e| match &e.error {
            None => format!("{}: updated", e.id),
            Some(err) => format!("{}: failed: {err}", e.id),
        })
        .collect()
}

/// Runs `--update-all`: downloads the latest catalog (the cached copy only when offline),
/// updates, appends the outcome to the log file and returns the exit code.
pub fn run_update_all() -> i32 {
    let files = match AppFiles::locate() {
        Ok(f) => f,
        Err(_) => return 2,
    };
    let lines = match update_with(&files) {
        Ok(report) => (report_lines(&report), exit_code(&report)),
        Err(e) => (vec![format!("cannot update: {e}")], 2),
    };
    append_log(&files.log, &lines.0);
    lines.1
}

fn update_with(files: &AppFiles) -> Result<Vec<UpdateReportEntry>, String> {
    let home = dirs::home_dir().ok_or("cannot find the home folder")?;
    let (catalog, _) = crate::catalog::load_catalog(crate::commands::fetch_catalog_text, &files.catalog_cache)
        .map_err(|e| e.to_string())?;
    Ok(update_installed(
        &catalog,
        crate::paths::current_platform(),
        &home,
        &crate::installer::HttpDownloader,
        &files.manifest,
        &|_, _, _| {},
    ))
}

fn append_log(path: &Path, lines: &[String]) {
    use std::io::Write;
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
        for line in lines {
            let _ = writeln!(f, "{stamp} {line}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::{CatalogAsset, CatalogProduct};
    use crate::installed::InstalledProduct;
    use crate::installer::InstallError;
    use std::io::{Cursor, Write};

    fn zip_of(name: &str) -> Vec<u8> {
        let mut w = zip::ZipWriter::new(Cursor::new(Vec::new()));
        w.start_file(name, zip::write::SimpleFileOptions::default()).unwrap();
        w.write_all(b"x").unwrap();
        w.finish().unwrap().into_inner()
    }

    struct ByUrl(Vec<(String, Vec<u8>)>);
    impl Downloader for ByUrl {
        fn fetch(&self, url: &str, _: &dyn Fn(u64, u64)) -> Result<Vec<u8>, InstallError> {
            self.0.iter().find(|(u, _)| u == url).map(|(_, b)| b.clone()).ok_or(InstallError::Download("404".into()))
        }
    }

    fn asset(format: Format, url: &str, bytes: &[u8]) -> CatalogAsset {
        use sha2::{Digest, Sha256};
        CatalogAsset {
            platform: Platform::Linux,
            format,
            name: "a.zip".into(),
            url: url.into(),
            sha256: hex::encode(Sha256::digest(bytes)),
            size: bytes.len() as u64,
        }
    }

    fn product(id: &str, version: &str, assets: Vec<CatalogAsset>) -> CatalogProduct {
        CatalogProduct {
            id: id.into(),
            name: id.into(),
            description: "d".into(),
            image: "i".into(),
            repo: format!("sweetspot-tools/{id}"),
            version: Some(version.into()),
            notes: "n".into(),
            published_at: None,
            assets,
        }
    }

    fn installed(id: &str, version: &str, formats: Vec<Format>) -> InstalledProduct {
        InstalledProduct { id: id.into(), version: version.into(), formats }
    }

    #[test]
    fn updates_only_installed_products_with_a_newer_version_in_their_formats() {
        let (vst, clap) = (zip_of("A.vst3/a.so"), zip_of("A.clap"));
        let catalog = Catalog {
            generated_at: String::new(),
            products: vec![
                product("old", "1.1.0", vec![asset(Format::Vst3, "old-vst", &vst), asset(Format::Clap, "old-clap", &clap)]),
                product("current", "2.0.0", vec![asset(Format::Vst3, "cur-vst", &vst)]),
                product("absent", "1.0.0", vec![asset(Format::Vst3, "abs-vst", &vst)]),
            ],
        };
        let home = tempfile::tempdir().unwrap();
        let manifest_path = home.path().join("installed.json");
        let mut manifest = InstalledManifest::default();
        manifest.record(installed("old", "1.0.0", vec![Format::Vst3]));
        manifest.record(installed("current", "2.0.0", vec![Format::Vst3]));
        manifest.write(&manifest_path).unwrap();
        // Only "old-vst" can be downloaded: any other fetch would fail the update.
        let dl = ByUrl(vec![("old-vst".into(), vst)]);

        let report = update_installed(&catalog, Platform::Linux, home.path(), &dl, &manifest_path, &|_, _, _| {});

        assert_eq!(report, vec![UpdateReportEntry { id: "old".into(), ok: true, error: None }]);
        let after = InstalledManifest::read(&manifest_path);
        assert_eq!(after.get("old").unwrap(), &installed("old", "1.1.0", vec![Format::Vst3]));
        assert_eq!(after.get("current").unwrap().version, "2.0.0");
        assert!(after.get("absent").is_none());
        assert!(!home.path().join(".clap/A.clap").exists());
    }

    #[test]
    fn a_failed_update_gives_a_non_zero_exit_code() {
        let ok = UpdateReportEntry { id: "a".into(), ok: true, error: None };
        let failed = UpdateReportEntry { id: "b".into(), ok: false, error: Some("boom".into()) };
        assert_eq!(exit_code(&[]), 0);
        assert_eq!(exit_code(&[ok.clone()]), 0);
        assert_eq!(exit_code(&[ok.clone(), failed.clone()]), 1);
        assert_eq!(report_lines(&[ok, failed]), vec!["a: updated".to_string(), "b: failed: boom".to_string()]);
        assert_eq!(report_lines(&[]), vec!["nothing to update".to_string()]);
    }

    #[test]
    fn the_identifier_matches_tauri_conf() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(conf["identifier"], APP_IDENTIFIER);
        assert!(conf.pointer("/app/directories").is_none(), "Tauri folders overridden: AppFiles must follow");
    }

    #[test]
    fn files_are_where_tauri_puts_them() {
        let files = AppFiles::locate().unwrap();
        assert_eq!(files.manifest, dirs::data_dir().unwrap().join(APP_IDENTIFIER).join("installed.json"));
        assert_eq!(files.catalog_cache, dirs::cache_dir().unwrap().join(APP_IDENTIFIER).join("catalog.json"));
    }
}
