// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from "vitest";
import { createApp, type Deps } from "../app";
import type { ProductView, ProductsResponse } from "../types";

const product = (over: Partial<ProductView> = {}): ProductView => ({
  id: "reel-tease",
  name: "Reel Tease",
  description: "d",
  image: "",
  version: "1.3.0",
  installedVersion: "1.2.0",
  status: "updateAvailable",
  formats: ["vst3"],
  notes: "n",
  publishedAt: "2026-12-01T00:00:00Z",
  ...over,
});

const flush = () => new Promise((r) => setTimeout(r, 0));

interface Harness {
  root: HTMLElement;
  calls: string[];
  emit(payload: { id: string; done: number; total: number }): void;
  deps: Deps;
  setHandler(cmd: string, fn: (args?: Record<string, unknown>) => Promise<unknown>): void;
}

function harness(initial: () => Promise<ProductsResponse>): Harness {
  document.body.innerHTML = '<div id="root"></div>';
  const root = document.getElementById("root")!;
  const handlers: Record<string, (args?: Record<string, unknown>) => Promise<unknown>> = {
    get_products: initial,
    get_plugin_folders: async () => [{ format: "vst3", path: "~/.vst3" }],
    install_product: () => new Promise(() => {}),
    update_all: async () => [],
  };
  const calls: string[] = [];
  let listener: (p: { id: string; done: number; total: number }) => void = () => {};
  const deps: Deps = {
    invoke: ((cmd: string, args?: Record<string, unknown>) => {
      calls.push(cmd);
      return handlers[cmd](args);
    }) as Deps["invoke"],
    listen: (cb) => {
      listener = cb;
    },
    openUrl: vi.fn(),
    loadMode: () => "cards",
    saveMode: vi.fn(),
  };
  return { root, calls, emit: (p) => listener(p), deps, setHandler: (c, f) => (handlers[c] = f) };
}

const click = (root: HTMLElement, sel: string) => (root.querySelector(sel) as HTMLElement).click();

describe("createApp", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  test("after an offline first launch, going Website then Products shows the error again, not the site", async () => {
    const h = harness(() => Promise.reject("catalog-unavailable"));
    createApp(h.root, h.deps);
    await flush();
    expect(h.root.textContent).toContain("Can't reach the catalog");
    click(h.root, 'button[data-view="site"]');
    expect(h.root.querySelector("iframe")).not.toBeNull();
    click(h.root, 'button[data-view="products"]');
    expect(h.root.querySelector("iframe")).toBeNull();
    expect(h.root.textContent).toContain("Can't reach the catalog");
    expect(h.root.querySelector('button[data-action="retry"]')).not.toBeNull();
  });

  test("Update all reports each product's outcome and the button is busy meanwhile", async () => {
    const h = harness(async () => ({ source: "network", products: [product(), product({ id: "b", name: "Swingers" })] }));
    let finish: (v: unknown) => void = () => {};
    h.setHandler("update_all", () => new Promise((r) => (finish = r)));
    createApp(h.root, h.deps);
    await flush();
    click(h.root, 'button[data-action="update-all"]');
    expect((h.root.querySelector('button[data-action="update-all"]') as HTMLButtonElement).disabled).toBe(true);
    finish([
      { id: "reel-tease", ok: true, error: null },
      { id: "b", ok: false, error: "checksum mismatch" },
    ]);
    await flush();
    expect(h.root.textContent).toContain("Reel Tease");
    expect(h.root.textContent).toContain("Swingers: checksum mismatch");
  });

  test("a failing Update all is reported instead of being swallowed", async () => {
    const h = harness(async () => ({ source: "network", products: [product()] }));
    h.setHandler("update_all", () => Promise.reject("catalog-unavailable"));
    createApp(h.root, h.deps);
    await flush();
    click(h.root, 'button[data-action="update-all"]');
    await flush();
    expect(h.root.textContent).toContain("Couldn't update: catalog-unavailable");
  });

  test("a refresh that finishes while the wizard is open does not draw over it", async () => {
    const h = harness(async () => ({ source: "network", products: [product({ status: "notInstalled", installedVersion: null })] }));
    const app = createApp(h.root, h.deps);
    await flush();
    click(h.root, 'button[data-action="install"]');
    await flush();
    expect(h.root.textContent).toContain("Install Reel Tease");
    await app.refresh();
    expect(h.root.textContent).toContain("Install Reel Tease");
    expect(h.root.querySelector(".cards")).toBeNull();
  });

  test("progress events for another product are ignored", async () => {
    const h = harness(async () => ({ source: "network", products: [product({ status: "notInstalled", installedVersion: null })] }));
    createApp(h.root, h.deps);
    await flush();
    click(h.root, 'button[data-action="install"]');
    await flush();
    click(h.root, 'button[data-action="next"]');
    click(h.root, 'button[data-action="next"]');
    h.emit({ id: "other", done: 90, total: 100 });
    expect((h.root.querySelector(".bar i") as HTMLElement).style.width).toBe("");
    h.emit({ id: "reel-tease", done: 40, total: 100 });
    expect((h.root.querySelector(".bar i") as HTMLElement).style.width).toBe("40%");
  });
});
