use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Platform {
    Linux,
    Windows,
    Macos,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    Vst3,
    Clap,
    Standalone,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogAsset {
    pub platform: Platform,
    pub format: Format,
    pub name: String,
    pub url: String,
    pub sha256: String,
    pub size: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogProduct {
    pub id: String,
    pub name: String,
    pub description: String,
    pub image: String,
    pub repo: String,
    pub version: Option<String>,
    pub notes: String,
    pub published_at: Option<String>,
    pub assets: Vec<CatalogAsset>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Catalog {
    pub generated_at: String,
    pub products: Vec<CatalogProduct>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum CatalogSource {
    Network,
    Cache,
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum CatalogError {
    #[error("catalog-unavailable")]
    Unavailable,
}

fn parse(json: &str) -> Option<Catalog> {
    serde_json::from_str(json).ok()
}

/// Loads the catalog from `fetch`, caching it; falls back to the cache when the
/// network fails or returns something unusable.
pub fn load_catalog(
    fetch: impl Fn() -> Result<String, String>,
    cache_path: &Path,
) -> Result<(Catalog, CatalogSource), CatalogError> {
    if let Ok(body) = fetch() {
        if let Some(catalog) = parse(&body) {
            write_atomic(cache_path, &body);
            return Ok((catalog, CatalogSource::Network));
        }
    }
    std::fs::read_to_string(cache_path)
        .ok()
        .and_then(|body| parse(&body))
        .map(|catalog| (catalog, CatalogSource::Cache))
        .ok_or(CatalogError::Unavailable)
}

fn write_atomic(path: &Path, contents: &str) {
    let tmp = path.with_extension("tmp");
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if std::fs::write(&tmp, contents).is_ok() {
        let _ = std::fs::rename(&tmp, path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = r#"{"generatedAt":"2026-12-12T10:00:00.000Z","products":[
      {"id":"reel-tease","name":"Reel Tease","description":"d","image":"https://x/i.png",
       "repo":"sweetspot-tools/reel-tease","version":"1.3.0","notes":"n","publishedAt":"2026-12-01T00:00:00Z",
       "assets":[{"platform":"linux","format":"vst3","name":"a.zip","url":"https://x/a.zip","sha256":"ab","size":10}]},
      {"id":"sashimi","name":"Sashimi","description":"d","image":"https://x/s.png",
       "repo":"sweetspot-tools/sashimi","version":null,"notes":"","publishedAt":null,"assets":[]}]}"#;

    fn cache_in(dir: &tempfile::TempDir) -> std::path::PathBuf {
        dir.path().join("catalog-cache.json")
    }

    #[test]
    fn network_catalog_is_returned_and_cached() {
        let dir = tempfile::tempdir().unwrap();
        let cache = cache_in(&dir);
        let (catalog, source) = load_catalog(|| Ok(SAMPLE.to_string()), &cache).unwrap();
        assert_eq!(source, CatalogSource::Network);
        assert_eq!(catalog.products.len(), 2);
        assert_eq!(catalog.products[0].assets[0].format, Format::Vst3);
        assert_eq!(std::fs::read_to_string(&cache).unwrap(), SAMPLE);
    }

    #[test]
    fn product_without_release_deserializes_with_null_version() {
        let dir = tempfile::tempdir().unwrap();
        let (catalog, _) = load_catalog(|| Ok(SAMPLE.to_string()), &cache_in(&dir)).unwrap();
        assert_eq!(catalog.products[1].version, None);
        assert!(catalog.products[1].assets.is_empty());
    }

    #[test]
    fn falls_back_to_cache_when_the_network_fails() {
        let dir = tempfile::tempdir().unwrap();
        let cache = cache_in(&dir);
        std::fs::write(&cache, SAMPLE).unwrap();
        let (catalog, source) = load_catalog(|| Err("offline".into()), &cache).unwrap();
        assert_eq!(source, CatalogSource::Cache);
        assert_eq!(catalog.products[0].id, "reel-tease");
    }

    #[test]
    fn unavailable_without_network_and_without_cache() {
        let dir = tempfile::tempdir().unwrap();
        let err = load_catalog(|| Err("offline".into()), &cache_in(&dir)).unwrap_err();
        assert_eq!(err, CatalogError::Unavailable);
    }

    #[test]
    fn corrupt_network_json_falls_back_to_a_valid_cache_and_keeps_it() {
        let dir = tempfile::tempdir().unwrap();
        let cache = cache_in(&dir);
        std::fs::write(&cache, SAMPLE).unwrap();
        let (_, source) = load_catalog(|| Ok("{not json".into()), &cache).unwrap();
        assert_eq!(source, CatalogSource::Cache);
        assert_eq!(std::fs::read_to_string(&cache).unwrap(), SAMPLE);
    }
}
