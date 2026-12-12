import { describe, expect, test } from "vitest";
import { validateManifest, validateRepoManifest } from "../validate";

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

describe("validateRepoManifest", () => {
  test("a single product object is accepted and wrapped", () => {
    const r = validateRepoManifest(valid);
    expect(r.ok && r.value.map((p) => p.id)).toEqual(["reel-tease"]);
  });

  test("a products array holds several products with their own tag prefix", () => {
    const r = validateRepoManifest({
      products: [
        { ...valid, id: "the-stripper", tagPrefix: "the-stripper-" },
        { ...valid, id: "pillow-talk", tagPrefix: "pillow-talk-" },
      ],
    });
    expect(r.ok && r.value.map((p) => p.tagPrefix)).toEqual(["the-stripper-", "pillow-talk-"]);
  });

  test("duplicate ids inside one repo are rejected", () => {
    const r = validateRepoManifest({ products: [valid, valid] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(" ")).toContain("duplicate");
  });

  test("an empty products array is rejected", () => {
    expect(validateRepoManifest({ products: [] }).ok).toBe(false);
  });

  test("an invalid product is reported with its position", () => {
    const r = validateRepoManifest({ products: [valid, { ...valid, id: "Bad Id" }] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(" ")).toContain("products[1]");
  });

  test("a tagPrefix must be a non-empty string when present", () => {
    expect(validateRepoManifest({ ...valid, tagPrefix: "" }).ok).toBe(false);
    expect(validateRepoManifest({ ...valid, tagPrefix: 3 }).ok).toBe(false);
  });
});
