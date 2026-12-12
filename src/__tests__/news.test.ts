// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from "vitest";
import { renderNews } from "../views/news";
import { renderSite } from "../views/site";
import type { ProductView } from "../types";

const p = (over: Partial<ProductView>): ProductView => ({
  id: "a",
  name: "A",
  description: "",
  image: "",
  version: "1.0.0",
  installedVersion: null,
  status: "notInstalled",
  formats: [],
  notes: "notes",
  publishedAt: "2026-12-01T00:00:00Z",
  ...over,
});

let root: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>';
  root = document.getElementById("root")!;
});

describe("renderNews", () => {
  test("lists the newest release first", () => {
    renderNews(root, [p({ id: "old", name: "Old", publishedAt: "2026-11-01T00:00:00Z" }), p({ id: "new", name: "New", publishedAt: "2026-12-10T00:00:00Z" })]);
    const names = [...root.querySelectorAll(".news-item .name")].map((n) => n.textContent);
    expect(names).toEqual(["New 1.0.0", "Old 1.0.0"]);
  });

  test("a release without notes says so", () => {
    renderNews(root, [p({ notes: "" })]);
    expect(root.textContent).toContain("No notes");
  });

  test("products without a release are left out", () => {
    renderNews(root, [p({ version: null, publishedAt: null })]);
    expect(root.querySelectorAll(".news-item").length).toBe(0);
    expect(root.textContent).toContain("No news yet");
  });

  test("notes are never parsed as html", () => {
    renderNews(root, [p({ notes: "<img src=x onerror=alert(1)>" })]);
    expect(root.querySelector("img")).toBeNull();
  });
});

describe("renderSite", () => {
  test("embeds the site and can open it in the browser", () => {
    const open = vi.fn();
    renderSite(root, "https://sweetspot-tools.github.io/", open);
    expect(root.querySelector("iframe")?.getAttribute("src")).toBe("https://sweetspot-tools.github.io/");
    expect(root.querySelector("iframe")?.getAttribute("sandbox")).toBe("allow-scripts allow-same-origin allow-popups");
    (root.querySelector('button[data-action="open-browser"]') as HTMLButtonElement).click();
    expect(open).toHaveBeenCalledWith("https://sweetspot-tools.github.io/");
  });
});
