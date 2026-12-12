use crate::catalog::{Catalog, CatalogProduct, CatalogSource, Format, Platform};
use crate::installed::{InstalledManifest, InstalledProduct, ProductStatus};
use crate::installer::Downloader;
use serde::Serialize;
use std::path::Path;

pub const CATALOG_URL: &str = "https://sweetspot-tools.github.io/sweetspot-center/catalog.json";

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductView {
    pub id: String,
    pub name: String,
    pub description: String,
    pub image: String,
    pub version: Option<String>,
    pub installed_version: Option<String>,
    pub status: ProductStatus,
    pub formats: Vec<Format>,
    pub notes: String,
    pub published_at: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ProductsResponse {
    pub source: CatalogSource,
    pub products: Vec<ProductView>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct UpdateReportEntry {
    pub id: String,
    pub ok: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
struct Progress<'a> {
    id: &'a str,
    done: u64,
    total: u64,
}

pub fn build_views(catalog: &Catalog, manifest: &InstalledManifest, platform: Platform) -> Vec<ProductView> {
    catalog
        .products
        .iter()
        .map(|p| {
            let installed = manifest.get(&p.id);
            let mut formats: Vec<Format> = Vec::new();
            for a in p.assets.iter().filter(|a| a.platform == platform) {
                if !formats.contains(&a.format) {
                    formats.push(a.format);
                }
            }
            ProductView {
                id: p.id.clone(),
                name: p.name.clone(),
                description: p.description.clone(),
                image: p.image.clone(),
                version: p.version.clone(),
                installed_version: installed.map(|i| i.version.clone()),
                status: crate::installed::status(installed, p, platform),
                formats,
                notes: p.notes.clone(),
                published_at: p.published_at.clone(),
            }
        })
        .collect()
}

fn format_name(f: Format) -> &'static str {
    match f {
        Format::Vst3 => "vst3",
        Format::Clap => "clap",
        Format::Standalone => "standalone",
    }
}

/// Installs the requested formats of `product`; records the result only when every format succeeded.
pub fn install_core(
    product: &CatalogProduct,
    formats: &[Format],
    platform: Platform,
    home: &Path,
    dl: &dyn Downloader,
    manifest_path: &Path,
    on_progress: &dyn Fn(&str, u64, u64),
) -> Result<(), String> {
    let version = product.version.clone().ok_or("this product has no release yet")?;
    let mut picked = Vec::new();
    for f in formats {
        let asset = product
            .assets
            .iter()
            .find(|a| a.platform == platform && a.format == *f)
            .ok_or_else(|| format!("{} has no {} build for this system", product.name, format_name(*f)))?;
        picked.push(asset);
    }
    let total: u64 = picked.iter().map(|a| a.size).sum();
    let mut offset = 0u64;
    for asset in picked {
        let dest = crate::paths::plugin_dir(platform, asset.format, home);
        let base = offset;
        crate::installer::install_asset(asset, dl, &dest, &|done, _| on_progress(&product.id, base + done.min(asset.size), total))
            .map_err(|e| e.to_string())?;
        offset += asset.size;
    }

    let mut manifest = InstalledManifest::read(manifest_path);
    let mut recorded: Vec<Format> = match manifest.get(&product.id) {
        Some(prev) if prev.version == version => prev.formats.clone(),
        _ => Vec::new(),
    };
    for f in formats {
        if !recorded.contains(f) {
            recorded.push(*f);
        }
    }
    manifest.record(InstalledProduct { id: product.id.clone(), version, formats: recorded });
    manifest.write(manifest_path).map_err(|e| e.to_string())
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct FolderEntry {
    pub format: Format,
    pub path: String,
}

pub fn plugin_folders(platform: Platform, home: &Path) -> Vec<FolderEntry> {
    [Format::Vst3, Format::Clap, Format::Standalone]
        .into_iter()
        .map(|format| FolderEntry { format, path: crate::paths::plugin_dir(platform, format, home).display().to_string() })
        .collect()
}

/// Serializes installs: two at once would race on the plugin folders and the manifest.
#[derive(Default)]
pub struct InstallLock(std::sync::Mutex<()>);

impl InstallLock {
    pub fn run<T>(&self, f: impl FnOnce() -> T) -> T {
        let _guard = self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        f()
    }
}

pub fn run_updates(ids: &[String], update: impl Fn(&str) -> Result<(), String>) -> Vec<UpdateReportEntry> {
    ids.iter()
        .map(|id| match update(id) {
            Ok(()) => UpdateReportEntry { id: id.clone(), ok: true, error: None },
            Err(e) => UpdateReportEntry { id: id.clone(), ok: false, error: Some(e) },
        })
        .collect()
}

pub mod tauri_commands {
    use super::*;
    use tauri::{AppHandle, Emitter, Manager};

    struct Env {
        home: std::path::PathBuf,
        manifest_path: std::path::PathBuf,
        cache_path: std::path::PathBuf,
    }

    fn env(app: &AppHandle) -> Result<Env, String> {
        let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
        let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
        Ok(Env {
            home: dirs::home_dir().ok_or("cannot find the home folder")?,
            manifest_path: data.join("installed.json"),
            cache_path: cache.join("catalog.json"),
        })
    }

    fn fetch_catalog_text() -> Result<String, String> {
        reqwest::blocking::Client::builder()
            .user_agent("sweetspot-center")
            .timeout(std::time::Duration::from_secs(15))
            .build()
            .and_then(|c| c.get(CATALOG_URL).send())
            .and_then(|r| r.error_for_status())
            .and_then(|r| r.text())
            .map_err(|e| e.to_string())
    }

    fn load(env: &Env) -> Result<(Catalog, CatalogSource), String> {
        crate::catalog::load_catalog(fetch_catalog_text, &env.cache_path).map_err(|e| e.to_string())
    }

    fn do_install(app: &AppHandle, env: &Env, catalog: &Catalog, id: &str, formats: &[Format]) -> Result<(), String> {
        let product = catalog.products.iter().find(|p| p.id == id).ok_or_else(|| format!("unknown product {id}"))?;
        install_core(
            product,
            formats,
            crate::paths::current_platform(),
            &env.home,
            &crate::installer::HttpDownloader,
            &env.manifest_path,
            &|id, done, total| {
                let _ = app.emit("install-progress", Progress { id, done, total });
            },
        )
    }

    #[tauri::command]
    pub async fn get_products(app: AppHandle) -> Result<ProductsResponse, String> {
        tauri::async_runtime::spawn_blocking(move || {
            let env = env(&app)?;
            let (catalog, source) = load(&env)?;
            let manifest = InstalledManifest::read(&env.manifest_path);
            Ok(ProductsResponse { source, products: build_views(&catalog, &manifest, crate::paths::current_platform()) })
        })
        .await
        .map_err(|e| e.to_string())?
    }

    #[tauri::command]
    pub fn get_plugin_folders() -> Result<Vec<FolderEntry>, String> {
        let home = dirs::home_dir().ok_or("cannot find the home folder")?;
        Ok(plugin_folders(crate::paths::current_platform(), &home))
    }

    #[tauri::command]
    pub async fn install_product(app: AppHandle, id: String, formats: Vec<Format>) -> Result<(), String> {
        tauri::async_runtime::spawn_blocking(move || {
            let env = env(&app)?;
            let (catalog, _) = load(&env)?;
            app.state::<InstallLock>().run(|| do_install(&app, &env, &catalog, &id, &formats))
        })
        .await
        .map_err(|e| e.to_string())?
    }

    #[tauri::command]
    pub async fn update_all(app: AppHandle) -> Result<Vec<UpdateReportEntry>, String> {
        tauri::async_runtime::spawn_blocking(move || {
            let env = env(&app)?;
            let (catalog, _) = load(&env)?;
            let platform = crate::paths::current_platform();
            let manifest = InstalledManifest::read(&env.manifest_path);
            let pending: Vec<(String, Vec<Format>)> = build_views(&catalog, &manifest, platform)
                .into_iter()
                .filter(|v| v.status == ProductStatus::UpdateAvailable)
                .filter_map(|v| manifest.get(&v.id).map(|i| (v.id, i.formats.clone())))
                .collect();
            let ids: Vec<String> = pending.iter().map(|(id, _)| id.clone()).collect();
            Ok(app.state::<InstallLock>().run(|| {
                run_updates(&ids, |id| {
                    let formats = pending.iter().find(|(p, _)| p == id).map(|(_, f)| f.clone()).unwrap_or_default();
                    do_install(&app, &env, &catalog, id, &formats)
                })
            }))
        })
        .await
        .map_err(|e| e.to_string())?
    }
}


#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::CatalogAsset;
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
        fn fetch(&self, url: &str, p: &dyn Fn(u64, u64)) -> Result<Vec<u8>, InstallError> {
            let bytes = self.0.iter().find(|(u, _)| u == url).map(|(_, b)| b.clone()).ok_or(InstallError::Download("404".into()))?;
            p(bytes.len() as u64 / 2, bytes.len() as u64);
            p(bytes.len() as u64, bytes.len() as u64);
            Ok(bytes)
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

    fn product(id: &str, version: Option<&str>, assets: Vec<CatalogAsset>) -> CatalogProduct {
        CatalogProduct {
            id: id.into(),
            name: id.into(),
            description: "d".into(),
            image: "i".into(),
            repo: format!("sweetspot-tools/{id}"),
            version: version.map(String::from),
            notes: "n".into(),
            published_at: version.map(|_| "2026-12-01T00:00:00Z".to_string()),
            assets,
        }
    }

    #[test]
    fn views_carry_status_installed_version_and_platform_formats() {
        let vst = zip_of("A.vst3/a.so");
        let catalog = Catalog {
            generated_at: String::new(),
            products: vec![
                product("reel-tease", Some("1.3.0"), vec![asset(Format::Vst3, "u1", &vst)]),
                product("sashimi", None, vec![]),
            ],
        };
        let mut manifest = InstalledManifest::default();
        manifest.record(InstalledProduct { id: "reel-tease".into(), version: "1.2.0".into(), formats: vec![Format::Vst3] });
        let views = build_views(&catalog, &manifest, Platform::Linux);
        assert_eq!(views[0].status, ProductStatus::UpdateAvailable);
        assert_eq!(views[0].installed_version.as_deref(), Some("1.2.0"));
        assert_eq!(views[0].formats, vec![Format::Vst3]);
        assert_eq!(views[0].published_at.as_deref(), Some("2026-12-01T00:00:00Z"));
        assert_eq!(views[1].published_at, None);
        assert_eq!(views[1].status, ProductStatus::ComingSoon);
        assert_eq!(views[1].installed_version, None);
    }

    #[test]
    fn install_unpacks_each_format_and_records_the_version() {
        let (vst, clap) = (zip_of("A.vst3/a.so"), zip_of("A.clap"));
        let p = product("a", Some("1.0.0"), vec![asset(Format::Vst3, "u1", &vst), asset(Format::Clap, "u2", &clap)]);
        let dl = ByUrl(vec![("u1".into(), vst), ("u2".into(), clap)]);
        let home = tempfile::tempdir().unwrap();
        let manifest_path = home.path().join("data/installed.json");
        install_core(&p, &[Format::Vst3, Format::Clap], Platform::Linux, home.path(), &dl, &manifest_path, &|_, _, _| {}).unwrap();
        assert!(home.path().join(".vst3/A.vst3/a.so").exists());
        assert!(home.path().join(".clap/A.clap").exists());
        let m = InstalledManifest::read(&manifest_path);
        assert_eq!(m.get("a").unwrap().version, "1.0.0");
        assert_eq!(m.get("a").unwrap().formats, vec![Format::Vst3, Format::Clap]);
    }

    #[test]
    fn progress_is_cumulative_across_formats() {
        let (vst, clap) = (zip_of("A.vst3/a.so"), zip_of("A.clap"));
        let p = product("a", Some("1.0.0"), vec![asset(Format::Vst3, "u1", &vst), asset(Format::Clap, "u2", &clap)]);
        let total = (vst.len() + clap.len()) as u64;
        let dl = ByUrl(vec![("u1".into(), vst), ("u2".into(), clap)]);
        let home = tempfile::tempdir().unwrap();
        let seen = std::cell::RefCell::new(Vec::new());
        install_core(&p, &[Format::Vst3, Format::Clap], Platform::Linux, home.path(), &dl, &home.path().join("i.json"), &|_, d, t| {
            seen.borrow_mut().push((d, t));
        })
        .unwrap();
        let seen = seen.into_inner();
        assert!(seen.iter().all(|(_, t)| *t == total), "{seen:?}");
        assert!(seen.windows(2).all(|w| w[0].0 <= w[1].0), "{seen:?}");
        assert_eq!(seen.last().unwrap().0, total);
    }

    #[test]
    fn the_install_lock_runs_one_closure_at_a_time() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        let lock = std::sync::Arc::new(InstallLock::default());
        let inside = std::sync::Arc::new(AtomicUsize::new(0));
        let overlaps = std::sync::Arc::new(AtomicUsize::new(0));
        let handles: Vec<_> = (0..4)
            .map(|_| {
                let (lock, inside, overlaps) = (lock.clone(), inside.clone(), overlaps.clone());
                std::thread::spawn(move || {
                    lock.run(|| {
                        if inside.fetch_add(1, Ordering::SeqCst) != 0 {
                            overlaps.fetch_add(1, Ordering::SeqCst);
                        }
                        std::thread::sleep(std::time::Duration::from_millis(20));
                        inside.fetch_sub(1, Ordering::SeqCst);
                    })
                })
            })
            .collect();
        for h in handles {
            h.join().unwrap();
        }
        assert_eq!(overlaps.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn a_format_the_product_does_not_ship_fails_and_records_nothing() {
        let vst = zip_of("A.vst3/a.so");
        let p = product("a", Some("1.0.0"), vec![asset(Format::Vst3, "u1", &vst)]);
        let home = tempfile::tempdir().unwrap();
        let manifest_path = home.path().join("installed.json");
        let err = install_core(&p, &[Format::Clap], Platform::Linux, home.path(), &ByUrl(vec![]), &manifest_path, &|_, _, _| {}).unwrap_err();
        assert!(err.contains("clap"), "{err}");
        assert!(!manifest_path.exists());
    }

    #[test]
    fn update_all_continues_after_a_failure_and_reports_each_product() {
        let report = run_updates(&["a".to_string(), "b".to_string(), "c".to_string()], |id| {
            if id == "b" { Err("boom".to_string()) } else { Ok(()) }
        });
        assert_eq!(report.len(), 3);
        assert!(report[0].ok && report[2].ok);
        assert!(!report[1].ok);
        assert_eq!(report[1].error.as_deref(), Some("boom"));
    }

    #[test]
    fn plugin_folders_lists_every_format_for_the_platform() {
        let folders = plugin_folders(Platform::Linux, Path::new("/h"));
        assert_eq!(folders.len(), 3);
        assert_eq!(folders[0], FolderEntry { format: Format::Vst3, path: "/h/.vst3".into() });
        assert_eq!(folders[1], FolderEntry { format: Format::Clap, path: "/h/.clap".into() });
        assert_eq!(folders[2], FolderEntry { format: Format::Standalone, path: "/h/.local/bin".into() });
    }

    #[test]
    fn update_all_with_nothing_to_update_is_empty() {
        assert!(run_updates(&[], |_| Ok(())).is_empty());
    }
}
