import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

const conf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));

describe("tauri.conf.json", () => {
  test("has an explicit CSP that frames only the website and loads images from GitHub", () => {
    const csp: string = conf.app.security.csp;
    expect(typeof csp).toBe("string");
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-src https://sweetspot-tools.github.io");
    expect(csp).toContain("img-src 'self' https://raw.githubusercontent.com");
  });

  test("does not expose the global Tauri object to the webview", () => {
    expect(conf.app.withGlobalTauri).toBe(false);
  });
});
