import { describe, expect, test } from "vitest";
import { validateManifest } from "../validate";

const valid = {
  id: "reel-tease",
  name: "Reel Tease",
  description: "Tape emulation",
  image: "docs/screenshot.png",
  assets: [{ platform: "linux", format: "vst3", pattern: "reel-tease-*-linux-vst3.zip" }],
};

describe("validateManifest", () => {
  test("accepts a valid manifest", () => {
    const r = validateManifest(valid);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.id).toBe("reel-tease");
  });

  test("rejects an id with capitals or spaces", () => {
    for (const id of ["Reel Tease", "reel_tease", "ReelTease"]) {
      const r = validateManifest({ ...valid, id });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors.join(" ")).toContain("id");
    }
  });

  test("rejects an unknown format", () => {
    const r = validateManifest({ ...valid, assets: [{ platform: "linux", format: "aax", pattern: "x" }] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(" ")).toContain("format");
  });

  test("rejects an empty asset list", () => {
    const r = validateManifest({ ...valid, assets: [] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(" ")).toContain("assets");
  });

  test("rejects an empty pattern", () => {
    const r = validateManifest({ ...valid, assets: [{ platform: "linux", format: "vst3", pattern: "" }] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(" ")).toContain("pattern");
  });

  test("rejects a non-object without throwing", () => {
    expect(validateManifest(null).ok).toBe(false);
    expect(validateManifest("x").ok).toBe(false);
  });
});
