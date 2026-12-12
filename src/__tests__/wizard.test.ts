// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from "vitest";
import { startWizard, type WizardApi } from "../views/wizard";
import type { Format, ProductView } from "../types";

const product: ProductView = {
  id: "reel-tease",
  name: "Reel Tease",
  description: "d",
  image: "",
  version: "1.3.0",
  installedVersion: null,
  status: "notInstalled",
  formats: ["vst3", "clap"],
  notes: "Fixed the counter",
  publishedAt: null,
};

let root: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>';
  root = document.getElementById("root")!;
});

function makeApi(install: WizardApi["install"] = () => new Promise(() => {})) {
  let progress: (done: number, total: number) => void = () => {};
  const api: WizardApi = {
    install: vi.fn(install),
    onProgress: (cb) => {
      progress = cb;
    },
    folderFor: (f: Format) => ({ vst3: "~/.vst3", clap: "~/.clap", standalone: "~/.local/bin" })[f],
};
  return { api, progress: (d: number, t: number) => progress(d, t) };
}

const click = (sel: string) => (root.querySelector(sel) as HTMLElement).click();
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("startWizard", () => {
  test("step 1 shows the version and the release notes", () => {
    startWizard(root, product, makeApi().api, vi.fn());
    expect(root.textContent).toContain("Install Reel Tease 1.3.0");
    expect(root.textContent).toContain("Fixed the counter");
  });

  test("step 2 lists only the product's formats with their folders", () => {
    startWizard(root, product, makeApi().api, vi.fn());
    click('button[data-action="next"]');
    const boxes = root.querySelectorAll('input[type="checkbox"]');
    expect(boxes.length).toBe(2);
    expect(root.textContent).toContain("~/.vst3");
    expect(root.textContent).toContain("~/.clap");
    expect(root.textContent).not.toContain("~/.local/bin");
  });

  test("Continue is disabled when no format is chosen", () => {
    startWizard(root, product, makeApi().api, vi.fn());
    click('button[data-action="next"]');
    root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((b) => {
      b.checked = false;
      b.dispatchEvent(new Event("change"));
    });
    expect((root.querySelector('button[data-action="next"]') as HTMLButtonElement).disabled).toBe(true);
  });

  test("only the checked formats are installed", () => {
    const { api } = makeApi();
    startWizard(root, product, api, vi.fn());
    click('button[data-action="next"]');
    const clap = root.querySelector<HTMLInputElement>('input[data-format="clap"]')!;
    clap.checked = false;
    clap.dispatchEvent(new Event("change"));
    click('button[data-action="next"]');
    expect(api.install).toHaveBeenCalledWith("reel-tease", ["vst3"]);
  });

  test("progress updates the bar and the percentage", () => {
    const { api, progress } = makeApi();
    startWizard(root, product, api, vi.fn());
    click('button[data-action="next"]');
    click('button[data-action="next"]');
    progress(62, 100);
    expect((root.querySelector(".bar i") as HTMLElement).style.width).toBe("62%");
    expect(root.textContent).toContain("62%");
  });

  test("a failed install shows the error and Try again, never success", async () => {
    const { api } = makeApi(() => Promise.reject("checksum mismatch"));
    startWizard(root, product, api, vi.fn());
    click('button[data-action="next"]');
    click('button[data-action="next"]');
    await flush();
    expect(root.textContent).toContain("checksum mismatch");
    expect(root.querySelector('button[data-action="retry"]')).not.toBeNull();
    expect(root.textContent).not.toContain("Installed");
  });

  test("a successful install says Installed and Done closes the wizard", async () => {
    const onClose = vi.fn();
    startWizard(root, product, makeApi(() => Promise.resolve()).api, onClose);
    click('button[data-action="next"]');
    click('button[data-action="next"]');
    await flush();
    expect(root.textContent).toContain("Installed");
    click('button[data-action="done"]');
    expect(onClose).toHaveBeenCalledOnce();
  });

  test("release notes are never parsed as html", () => {
    startWizard(root, { ...product, notes: "<img src=x onerror=alert(1)>" }, makeApi().api, vi.fn());
    expect(root.querySelector("img")).toBeNull();
  });
});
