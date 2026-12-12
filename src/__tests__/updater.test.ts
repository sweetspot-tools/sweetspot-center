// @vitest-environment happy-dom
import { describe, expect, test, vi } from "vitest";
import { applyUpdate, findUpdate, renderUpdateBanner } from "../updater";

describe("findUpdate", () => {
  test("returns the update when one is available", async () => {
    const update = { version: "0.2.0" };
    expect(await findUpdate(async () => update)).toBe(update);
  });

  test("returns null when the app is current", async () => {
    expect(await findUpdate(async () => null)).toBeNull();
  });

  test("returns null instead of throwing when the check fails offline", async () => {
    expect(await findUpdate(async () => Promise.reject(new Error("offline")))).toBeNull();
  });
});

describe("renderUpdateBanner", () => {
  test("shows the version and installs on click", () => {
    document.body.innerHTML = '<div id="root"></div>';
    const root = document.getElementById("root")!;
    const install = vi.fn(async () => null);
    renderUpdateBanner(root, "0.2.0", install);
    expect(root.textContent).toContain("Update available");
    expect(root.textContent).toContain("0.2.0");
    (root.querySelector('button[data-action="install-update"]') as HTMLButtonElement).click();
    expect(install).toHaveBeenCalledOnce();
  });
});

describe("applyUpdate", () => {
  test("downloads, installs and relaunches", async () => {
    const calls: string[] = [];
    const err = await applyUpdate({ downloadAndInstall: async () => void calls.push("install") }, async () => void calls.push("relaunch"));
    expect(err).toBeNull();
    expect(calls).toEqual(["install", "relaunch"]);
  });

  test("returns the failure instead of throwing, and does not relaunch", async () => {
    const relaunch = vi.fn();
    const err = await applyUpdate({ downloadAndInstall: async () => Promise.reject(new Error("bad signature")) }, relaunch);
    expect(err).toBe("bad signature");
    expect(relaunch).not.toHaveBeenCalled();
  });
});

describe("renderUpdateBanner states", () => {
  test("disables the button while installing and shows the error afterwards", async () => {
    document.body.innerHTML = '<div id="root"></div>';
    const root = document.getElementById("root")!;
    let finish: (v: string | null) => void = () => {};
    renderUpdateBanner(root, "0.2.0", () => new Promise((r) => (finish = r)));
    const button = root.querySelector('button[data-action="install-update"]') as HTMLButtonElement;
    button.click();
    expect(button.disabled).toBe(true);
    finish("bad signature");
    await new Promise((r) => setTimeout(r, 0));
    expect(button.disabled).toBe(false);
    expect(root.textContent).toContain("Couldn't update: bad signature");
  });
});
