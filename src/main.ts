import { invoke } from "@tauri-apps/api/core";
import "./styles/fairy.css";
import { loadViewMode, saveViewMode, type ViewMode } from "./state";
import type { ProductsResponse } from "./types";
import { renderCatalogError, renderProducts } from "./views/products";

const app = document.querySelector<HTMLDivElement>("#app")!;
app.innerHTML = `<div class="shell"><nav class="nav"><div class="brand">sweetspot center</div><button class="on">Products</button></nav><main class="main"></main></div>`;
const main = app.querySelector<HTMLElement>(".main")!;

let mode: ViewMode = loadViewMode();
let last: ProductsResponse | null = null;

function draw(): void {
  if (!last) return;
  renderProducts(main, last.products, mode, {
    onInstall: (id) => void invoke("install_product", { id, formats: last!.products.find((p) => p.id === id)?.formats ?? [] }).then(refresh),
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
