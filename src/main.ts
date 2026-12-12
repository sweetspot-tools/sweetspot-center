import { invoke } from "@tauri-apps/api/core";
import "./styles/fairy.css";
import { loadViewMode, saveViewMode, type ViewMode } from "./state";
import type { ProductsResponse } from "./types";
import { renderCatalogError, renderProducts } from "./views/products";
import { startWizard } from "./views/wizard";
import { listen } from "@tauri-apps/api/event";
import type { Format } from "./types";

const app = document.querySelector<HTMLDivElement>("#app")!;
app.innerHTML = `<div class="shell"><nav class="nav"><div class="brand">sweetspot center</div><button class="on">Products</button></nav><main class="main"></main></div>`;
const main = app.querySelector<HTMLElement>(".main")!;

let mode: ViewMode = loadViewMode();
let last: ProductsResponse | null = null;

let folders: Record<string, string> = {};
let progressCb: (done: number, total: number) => void = () => {};
void listen<{ id: string; done: number; total: number }>("install-progress", (e) => progressCb(e.payload.done, e.payload.total));

async function openWizard(id: string): Promise<void> {
  const product = last?.products.find((p) => p.id === id);
  if (!product) return;
  if (Object.keys(folders).length === 0) {
    const list = await invoke<{ format: Format; path: string }[]>("get_plugin_folders");
    folders = Object.fromEntries(list.map((f) => [f.format, f.path]));
  }
  startWizard(
    main,
    product,
    {
      install: (pid, formats) => invoke<void>("install_product", { id: pid, formats }),
      onProgress: (cb) => {
        progressCb = cb;
      },
      folderFor: (f) => folders[f] ?? "",
    },
    () => void refresh(),
  );
}

function draw(): void {
  if (!last) return;
  renderProducts(main, last.products, mode, {
    onInstall: (id) => void openWizard(id),
    onUpdateAll: () => void invoke("update_all").then(refresh),
    onModeChange: (m) => {
      mode = m;
      saveViewMode(m);
      draw();
    },
  });
}

async function refresh(): Promise<void> {
  try {
    last = await invoke<ProductsResponse>("get_products");
    draw();
  } catch {
    renderCatalogError(main, () => void refresh());
  }
}

void refresh();
