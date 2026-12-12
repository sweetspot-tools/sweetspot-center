import type { ViewMode } from "./state";
import { SITE_URL } from "./state";
import type { Format, ProductsResponse, UpdateReportEntry } from "./types";
import { renderNews } from "./views/news";
import { renderCatalogError, renderProducts } from "./views/products";
import { renderUpdateReport, type UpdateOutcome } from "./views/report";
import { renderSite } from "./views/site";
import { startWizard } from "./views/wizard";

export interface Deps {
  invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
  listen(cb: (payload: { id: string; done: number; total: number }) => void): void;
  openUrl(url: string): void;
  loadMode(): ViewMode;
  saveMode(mode: ViewMode): void;
}

type Section = "products" | "site" | "news";

export function createApp(app: HTMLElement, deps: Deps): { refresh(): Promise<void> } {
  app.innerHTML = `<div class="shell"><nav class="nav"><div class="brand">sweetspot center</div><button data-view="products" class="on">Products</button><button data-view="site">Website</button><button data-view="news">News</button></nav><main class="main"></main></div>`;
  const main = app.querySelector<HTMLElement>(".main")!;

  let section: Section = "products";
  let mode = deps.loadMode();
  let last: ProductsResponse | null = null;
  let failed = false;
  let updating = false;
  let outcome: UpdateOutcome | null = null;
  let wizardFor: string | null = null;
  let folders: Record<string, string> = {};
  let progressCb: (done: number, total: number) => void = () => {};

  deps.listen((p) => {
    if (p.id === wizardFor) progressCb(p.done, p.total);
  });

  const nameOf = (id: string) => last?.products.find((p) => p.id === id)?.name ?? id;

  function draw(): void {
    if (wizardFor !== null && section === "products") return;
    if (section === "site") return renderSite(main, SITE_URL, deps.openUrl);
    if (failed || !last) {
      if (failed) renderCatalogError(main, () => void refresh());
      else main.replaceChildren();
      return;
    }
    if (section === "news") return renderNews(main, last.products);
    renderProducts(main, last.products, mode, {
      onInstall: (id) => void openWizard(id),
      onUpdateAll: () => void updateAll(),
      onModeChange: (m) => {
        mode = m;
        deps.saveMode(m);
        draw();
      },
    });
    const all = main.querySelector<HTMLButtonElement>('button[data-action="update-all"]');
    if (all && updating) {
      all.disabled = true;
      all.textContent = "Updating…";
    }
    if (outcome) renderUpdateReport(main, outcome, nameOf);
  }

  async function refresh(): Promise<void> {
    try {
      last = await deps.invoke<ProductsResponse>("get_products");
      failed = false;
    } catch {
      failed = true;
    }
    draw();
  }

  async function updateAll(): Promise<void> {
    updating = true;
    outcome = null;
    draw();
    try {
      outcome = await deps.invoke<UpdateReportEntry[]>("update_all");
    } catch (e) {
      outcome = { error: String(e) };
    }
    updating = false;
    await refresh();
  }

  async function openWizard(id: string): Promise<void> {
    const product = last?.products.find((p) => p.id === id);
    if (!product) return;
    if (Object.keys(folders).length === 0) {
      const list = await deps.invoke<{ format: Format; path: string }[]>("get_plugin_folders");
      folders = Object.fromEntries(list.map((f) => [f.format, f.path]));
    }
    wizardFor = id;
    startWizard(
      main,
      product,
      {
        install: (pid, formats) =>
          deps.invoke<void>("install_product", { id: pid, formats }).finally(() => {
            if (wizardFor === null) void refresh();
          }),
        onProgress: (cb) => {
          progressCb = cb;
        },
        folderFor: (f) => folders[f] ?? "",
      },
      () => {
        wizardFor = null;
        void refresh();
      },
    );
  }

  app.querySelectorAll<HTMLButtonElement>(".nav button").forEach((b) =>
    b.addEventListener("click", () => {
      section = b.dataset.view as Section;
      if (section !== "products") wizardFor = null;
      app.querySelectorAll<HTMLButtonElement>(".nav button").forEach((n) => n.classList.toggle("on", n === b));
      draw();
    }),
  );

  void refresh();
  return { refresh };
}
