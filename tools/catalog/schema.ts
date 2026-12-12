export type Platform = "linux" | "windows" | "macos";
export type Format = "vst3" | "clap" | "standalone";

export const PLATFORMS: readonly Platform[] = ["linux", "windows", "macos"];
export const FORMATS: readonly Format[] = ["vst3", "clap", "standalone"];

export interface AssetSpec {
  platform: Platform;
  format: Format;
  pattern: string;
}

export interface ProductManifest {
  id: string;
  name: string;
  description: string;
  image: string;
  assets: AssetSpec[];
  /** For repos that hold several products: release tags of this product start with it. */
  tagPrefix?: string;
}

export interface CatalogAsset {
  platform: Platform;
  format: Format;
  name: string;
  url: string;
  sha256: string;
  size: number;
}

export interface CatalogProduct {
  id: string;
  name: string;
  description: string;
  image: string;
  repo: string;
  version: string | null;
  notes: string;
  publishedAt: string | null;
  assets: CatalogAsset[];
}

export interface Catalog {
  generatedAt: string;
  products: CatalogProduct[];
}
