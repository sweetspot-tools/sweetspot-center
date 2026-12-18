// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from "vitest";
import { badgeFor, renderCatalogError, renderProducts } from "../views/products";
import { loadViewMode, saveViewMode } from "../state";
import type { ProductView } from "../types";

const p = (over: Partial<ProductView>): ProductView => ({
  id: "reel-tease",
  name: "Reel Tease",
  description: "Tape emulation",
  image: "https://x/i.png",
  version: "1.3.0",
  installedVersion: null,
  status: "notInstalled",
  formats: ["vst3"],
  notes: "",
  publishedAt: null,
  ...over,
});

const handlers = () => ({ onInstall: vi.fn(), onUpdateAll: vi.fn(), onModeChange: vi.fn() });

let root: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>';
  root = document.getElementById("root")!;
});

describe("renderProducts", () => {
  test("cards mode renders one card per product with image, name, badge and button", () => {
    renderProducts(root, [p({}), p({ id: "swingers", name: "Swingers" })], "cards", handlers());
    const cards = root.querySelectorAll(".card");
    expect(cards.length).toBe(2);
    expect(cards[0].querySelector("img")?.getAttribute("src")).toBe("https://x/i.png");
    expect(cards[0].textContent).toContain("Reel Tease");
    expect(cards[0].querySelector(".badge")?.textContent).toBe("Not installed");
    expect(cards[0].querySelector('button[data-action="install"]')).not.toBeNull();
  });

  test("the action button sits in the card footer, after the description", () => {
    renderProducts(root, [p({})], "cards", handlers());
    const foot = root.querySelector(".card .card-foot");
    expect(foot?.querySelector('button[data-action="install"]')).not.toBeNull();
    expect(foot?.querySelector(".badge")).not.toBeNull();
    expect(root.querySelector(".card")?.lastElementChild).toBe(foot);
  });

  test("a card without an action still has its footer with the status", () => {
    renderProducts(root, [p({ status: "comingSoon", version: null })], "cards", handlers());
    expect(root.querySelector(".card .card-foot .badge")?.textContent).toBe("Coming soon");
    expect(root.querySelector(".card .card-foot button")).toBeNull();
  });

  test("list mode renders rows instead of cards", () => {
    renderProducts(root, [p({}), p({ id: "b" })], "list", handlers());
    expect(root.querySelectorAll(".row").length).toBe(2);
    expect(root.querySelectorAll(".card").length).toBe(0);
  });

  test("list rows show the product image as a thumbnail", () => {
    renderProducts(root, [p({})], "list", handlers());
    const img = root.querySelector(".row img.thumb");
    expect(img?.getAttribute("src")).toBe("https://x/i.png");
    expect(root.querySelector(".row")?.firstElementChild).toBe(img);
  });

  test("an available update shows installed and new version", () => {
    renderProducts(root, [p({ status: "updateAvailable", installedVersion: "1.2.0" })], "cards", handlers());
    expect(root.textContent).toContain("1.2.0 → 1.3.0");
  });

  test("the header counts updates and offers Update all only when there are some", () => {
    const h = handlers();
    renderProducts(root, [p({ status: "updateAvailable", installedVersion: "1.2.0" }), p({ id: "b", status: "updateAvailable", installedVersion: "1.0.0" })], "cards", h);
    expect(root.querySelector(".updates-count")?.textContent).toBe("2 updates");
    (root.querySelector('button[data-action="update-all"]') as HTMLButtonElement).click();
    expect(h.onUpdateAll).toHaveBeenCalledOnce();

    renderProducts(root, [p({ status: "upToDate", installedVersion: "1.3.0" })], "cards", handlers());
    expect(root.querySelector('button[data-action="update-all"]')).toBeNull();
    expect(root.querySelector(".updates-count")).toBeNull();
  });

  test("coming soon and unsupported products have no install button", () => {
    renderProducts(root, [p({ status: "comingSoon", version: null }), p({ id: "b", status: "unsupported" })], "cards", handlers());
    expect(root.querySelectorAll('button[data-action="install"]').length).toBe(0);
    expect(root.textContent).toContain("Coming soon");
    expect(root.textContent).toContain("Not available on this system");
  });

  test("an installed product whose new version skips this system keeps its version and gets no button", () => {
    renderProducts(root, [p({ status: "updateUnavailable", version: "1.4.1", installedVersion: "1.4.0" })], "cards", handlers());
    expect(root.querySelectorAll('button[data-action="install"]').length).toBe(0);
    expect(root.querySelector(".badge")?.textContent).toBe("1.4.1 not available on this system");
    expect(root.querySelector(".ver")?.textContent).toBe("1.4.0");
    expect(root.querySelector(".updates-count")).toBeNull();
  });

  test("clicking install passes the product id", () => {
    const h = handlers();
    renderProducts(root, [p({})], "cards", h);
    (root.querySelector('button[data-action="install"]') as HTMLButtonElement).click();
    expect(h.onInstall).toHaveBeenCalledWith("reel-tease");
  });

  test("the view toggle reports the chosen mode", () => {
    const h = handlers();
    renderProducts(root, [p({})], "cards", h);
    (root.querySelector('button[data-mode="list"]') as HTMLButtonElement).click();
    expect(h.onModeChange).toHaveBeenCalledWith("list");
  });

  test("text from the catalog is never parsed as html", () => {
    renderProducts(root, [p({ name: "<img src=x onerror=alert(1)>" })], "cards", handlers());
    expect(root.querySelector("img[onerror]")).toBeNull();
  });
});

describe("badgeFor", () => {
  test("labels each status", () => {
    expect(badgeFor("updateAvailable")).toEqual({ label: "Update available", tone: "warn" });
    expect(badgeFor("upToDate")).toEqual({ label: "Up to date", tone: "ok" });
    expect(badgeFor("notInstalled").label).toBe("Not installed");
  });
});

describe("view mode persistence", () => {
  test("defaults to cards and remembers the choice", () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    expect(loadViewMode(storage)).toBe("cards");
    saveViewMode("list", storage);
    expect(loadViewMode(storage)).toBe("list");
  });
});

describe("renderCatalogError", () => {
  test("explains the problem and retries on demand", () => {
    const retry = vi.fn();
    renderCatalogError(root, retry);
    expect(root.textContent).toContain("Can't reach the catalog");
    (root.querySelector('button[data-action="retry"]') as HTMLButtonElement).click();
    expect(retry).toHaveBeenCalledOnce();
  });
});
