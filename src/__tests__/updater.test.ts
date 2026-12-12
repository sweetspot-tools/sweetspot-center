// @vitest-environment happy-dom
import { describe, expect, test, vi } from "vitest";
import { findUpdate, renderUpdateBanner } from "../updater";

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
    const install = vi.fn();
    renderUpdateBanner(root, "0.2.0", install);
    expect(root.textContent).toContain("Update available");
    expect(root.textContent).toContain("0.2.0");
    (root.querySelector('button[data-action="install-update"]') as HTMLButtonElement).click();
    expect(install).toHaveBeenCalledOnce();
  });
});
