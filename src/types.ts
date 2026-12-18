export type Format = "vst3" | "clap" | "standalone";

export type ProductStatus = "notInstalled" | "upToDate" | "updateAvailable" | "updateUnavailable" | "comingSoon" | "unsupported";

export interface ProductView {
  id: string;
  name: string;
  description: string;
  image: string;
  version: string | null;
  installedVersion: string | null;
  status: ProductStatus;
  formats: Format[];
  notes: string;
  publishedAt: string | null;
}

export interface ProductsResponse {
  source: "network" | "cache";
  products: ProductView[];
}

export interface UpdateReportEntry {
  id: string;
  ok: boolean;
  error: string | null;
}
