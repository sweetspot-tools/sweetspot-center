use crate::catalog::{CatalogProduct, Format, Platform};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct InstalledProduct {
    pub id: String,
    pub version: String,
    pub formats: Vec<Format>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct InstalledManifest {
    pub products: Vec<InstalledProduct>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ProductStatus {
    NotInstalled,
    UpToDate,
    UpdateAvailable,
    ComingSoon,
    Unsupported,
}

impl InstalledManifest {
    /// A missing or corrupt file reads as an empty manifest.
    pub fn read(path: &Path) -> Self {
        std::fs::read_to_string(path)
            .ok()
            .and_then(|body| serde_json::from_str(&body).ok())
            .unwrap_or_default()
    }

    pub fn write(&self, path: &Path) -> std::io::Result<()> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let tmp = path.with_extension("tmp");
        std::fs::write(&tmp, serde_json::to_string_pretty(self)?)?;
        std::fs::rename(&tmp, path)
    }

    pub fn record(&mut self, product: InstalledProduct) {
        self.products.retain(|p| p.id != product.id);
        self.products.push(product);
    }

    pub fn get(&self, id: &str) -> Option<&InstalledProduct> {
        self.products.iter().find(|p| p.id == id)
    }
}

pub fn status(
    installed: Option<&InstalledProduct>,
    product: &CatalogProduct,
    platform: Platform,
) -> ProductStatus {
    let Some(version) = product.version.as_deref() else {
        return ProductStatus::ComingSoon;
    };
    if !product.assets.iter().any(|a| a.platform == platform) {
        return ProductStatus::Unsupported;
    }
    let Some(installed) = installed else {
        return ProductStatus::NotInstalled;
    };
    match (semver::Version::parse(&installed.version), semver::Version::parse(version)) {
        (Ok(have), Ok(available)) => {
            // A pre-release in the catalog never replaces a stable install.
            if !available.pre.is_empty() && have.pre.is_empty() {
                ProductStatus::UpToDate
            } else if available > have {
                ProductStatus::UpdateAvailable
            } else {
                ProductStatus::UpToDate
            }
        }
        _ => ProductStatus::UpdateAvailable,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::CatalogAsset;

    fn product(version: Option<&str>, platforms: &[Platform]) -> CatalogProduct {
        CatalogProduct {
            id: "reel-tease".into(),
            name: "Reel Tease".into(),
            description: String::new(),
            image: String::new(),
            repo: "sweetspot-tools/reel-tease".into(),
            version: version.map(String::from),
            notes: String::new(),
            published_at: None,
            assets: platforms
                .iter()
                .map(|p| CatalogAsset {
                    platform: *p,
                    format: Format::Vst3,
                    name: "a.zip".into(),
                    url: "https://x/a.zip".into(),
                    sha256: "ab".into(),
                    size: 1,
                })
                .collect(),
        }
    }

    fn installed(version: &str) -> InstalledProduct {
        InstalledProduct { id: "reel-tease".into(), version: version.into(), formats: vec![Format::Vst3] }
    }

    const L: Platform = Platform::Linux;

    #[test]
    fn not_installed_when_there_is_no_record() {
        assert_eq!(status(None, &product(Some("1.3.0"), &[L]), L), ProductStatus::NotInstalled);
    }

    #[test]
    fn older_installed_version_means_update_available() {
        let i = installed("1.2.0");
        assert_eq!(status(Some(&i), &product(Some("1.3.0"), &[L]), L), ProductStatus::UpdateAvailable);
    }

    #[test]
    fn same_version_is_up_to_date() {
        let i = installed("1.3.0");
        assert_eq!(status(Some(&i), &product(Some("1.3.0"), &[L]), L), ProductStatus::UpToDate);
    }

    #[test]
    fn no_release_is_coming_soon() {
        assert_eq!(status(None, &product(None, &[]), L), ProductStatus::ComingSoon);
    }

    #[test]
    fn no_asset_for_this_platform_is_unsupported() {
        assert_eq!(
            status(None, &product(Some("1.3.0"), &[Platform::Windows]), L),
            ProductStatus::Unsupported
        );
    }

    #[test]
    fn a_catalog_prerelease_does_not_update_a_stable_install() {
        let i = installed("1.3.0");
        assert_eq!(status(Some(&i), &product(Some("1.4.0-beta.1"), &[L]), L), ProductStatus::UpToDate);
    }

    #[test]
    fn the_stable_release_updates_an_installed_prerelease() {
        let i = installed("1.3.0-beta.1");
        assert_eq!(status(Some(&i), &product(Some("1.3.0"), &[L]), L), ProductStatus::UpdateAvailable);
    }

    #[test]
    fn missing_file_reads_as_empty() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(InstalledManifest::read(&dir.path().join("installed.json")), InstalledManifest::default());
    }

    #[test]
    fn corrupt_file_reads_as_empty_without_panicking() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("installed.json");
        std::fs::write(&path, "{broken").unwrap();
        assert_eq!(InstalledManifest::read(&path), InstalledManifest::default());
    }

    #[test]
    fn record_replaces_the_same_product_and_write_round_trips() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sub").join("installed.json");
        let mut m = InstalledManifest::default();
        m.record(installed("1.2.0"));
        m.record(installed("1.3.0"));
        assert_eq!(m.products.len(), 1);
        m.write(&path).unwrap();
        assert_eq!(InstalledManifest::read(&path).products[0].version, "1.3.0");
    }
}
