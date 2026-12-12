import { describe, expect, test } from "vitest";
import { checkRelease } from "./check-release";

const conf = (version: string, pubkey = "dW50cnVzdGVkIGNvbW1lbnQ6IHJlYWw=") =>
  JSON.stringify({ version, plugins: { updater: { pubkey } } });
const cargo = (v: string) => `[package]\nname = "sweetspot-center"\nversion = "${v}"\n`;
const pkg = (v: string) => JSON.stringify({ version: v });

describe("checkRelease", () => {
  test("accepts a tag that matches every version and a real pubkey", () => {
    expect(checkRelease("v0.2.0", conf("0.2.0"), cargo("0.2.0"), pkg("0.2.0"))).toEqual([]);
  });

  test("rejects a tag that differs from any of the three versions", () => {
    const problems = checkRelease("v0.2.0", conf("0.1.0"), cargo("0.2.0"), pkg("0.2.0"));
    expect(problems.join("\n")).toContain("tauri.conf.json");
    expect(checkRelease("v0.2.0", conf("0.2.0"), cargo("0.1.0"), pkg("0.2.0")).join("\n")).toContain("Cargo.toml");
    expect(checkRelease("v0.2.0", conf("0.2.0"), cargo("0.2.0"), pkg("0.1.9")).join("\n")).toContain("package.json");
  });

  test("rejects the placeholder updater pubkey", () => {
    const problems = checkRelease("v0.2.0", conf("0.2.0", "REPLACE_WITH_PUBLIC_KEY_FROM_tauri_signer_generate"), cargo("0.2.0"), pkg("0.2.0"));
    expect(problems.join("\n")).toContain("pubkey");
  });

  test("rejects a tag that is not vMAJOR.MINOR.PATCH", () => {
    expect(checkRelease("release-1", conf("0.2.0"), cargo("0.2.0"), pkg("0.2.0")).join("\n")).toContain("tag");
  });
});
