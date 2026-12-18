import type { ViewMode } from "../state";
import type { ProductStatus, ProductView } from "../types";

export interface ProductHandlers {
  onInstall(id: string): void;
  onUpdateAll(): void;
  onModeChange(mode: ViewMode): void;
}

export function badgeFor(status: ProductStatus, version: string | null = null): { label: string; tone: "ok" | "warn" | "neutral" } {
  switch (status) {
    case "updateAvailable":
      return { label: "Update available", tone: "warn" };
    case "updateUnavailable":
      return { label: `${version ?? "The new version"} not available on this system`, tone: "neutral" };
    case "upToDate":
      return { label: "Up to date", tone: "ok" };
    case "notInstalled":
      return { label: "Not installed", tone: "neutral" };
    case "comingSoon":
      return { label: "Coming soon", tone: "neutral" };
    case "unsupported":
      return { label: "Not available on this system", tone: "neutral" };
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function versionLine(p: ProductView): string {
  if (p.status === "updateAvailable") return `${p.installedVersion} → ${p.version}`;
  if (p.installedVersion) return p.installedVersion;
  return p.version ?? "";
}

function actionButton(p: ProductView, h: ProductHandlers): HTMLButtonElement | null {
  if (p.status !== "notInstalled" && p.status !== "updateAvailable") return null;
  const b = el("button", "action", p.status === "updateAvailable" ? "Update" : "Install");
  b.dataset.action = "install";
  b.addEventListener("click", () => h.onInstall(p.id));
  return b;
}

function badge(p: ProductView): HTMLElement {
  const { label, tone } = badgeFor(p.status, p.version);
  return el("span", `badge ${tone}`, label);
}

function card(p: ProductView, h: ProductHandlers): HTMLElement {
  const c = el("div", "card");
  const img = el("img", "art");
  img.src = p.image;
  img.alt = "";
  c.append(img);
  const body = el("div", "card-body");
  body.append(el("div", "name", p.name), el("div", "desc", p.description), el("div", "ver", versionLine(p)));
  const foot = el("div", "card-foot");
  foot.append(badge(p));
  const b = actionButton(p, h);
  if (b) foot.append(b);
  c.append(body, foot);
  return c;
}

function row(p: ProductView, h: ProductHandlers): HTMLElement {
  const r = el("div", "row");
  const thumb = el("img", "thumb");
  thumb.src = p.image;
  thumb.alt = "";
  const info = el("div", "info");
  info.append(el("div", "name", p.name), el("div", "ver", `${versionLine(p)} · ${p.description}`));
  r.append(thumb, info, badge(p));
  const b = actionButton(p, h);
  r.append(b ?? el("span"));
  return r;
}

export function renderProducts(root: HTMLElement, products: ProductView[], mode: ViewMode, h: ProductHandlers): void {
  root.replaceChildren();

  const head = el("div", "head");
  head.append(el("h1", "title", "Products"));
  const tools = el("div", "tools");

  const updates = products.filter((p) => p.status === "updateAvailable").length;
  if (updates > 0) {
    tools.append(el("span", "updates-count", `${updates} ${updates === 1 ? "update" : "updates"}`));
    const all = el("button", "action", "Update all");
    all.dataset.action = "update-all";
    all.addEventListener("click", () => h.onUpdateAll());
    tools.append(all);
  }

  const toggle = el("div", "toggle");
  for (const m of ["cards", "list"] as const) {
    const b = el("button", m === mode ? "choice on" : "choice", m === "cards" ? "Cards" : "List");
    b.dataset.mode = m;
    b.addEventListener("click", () => h.onModeChange(m));
    toggle.append(b);
  }
  tools.append(toggle);
  head.append(tools);

  const list = el("div", mode === "cards" ? "cards" : "rows");
  for (const p of products) list.append(mode === "cards" ? card(p, h) : row(p, h));
  root.append(head, list);
}

export function renderCatalogError(root: HTMLElement, onRetry: () => void): void {
  root.replaceChildren();
  const box = el("div", "empty");
  box.append(el("h1", "title", "Can't reach the catalog"), el("p", "desc", "Check your connection and try again."));
  const retry = el("button", "action", "Retry");
  retry.dataset.action = "retry";
  retry.addEventListener("click", onRetry);
  box.append(retry);
  root.append(box);
}
