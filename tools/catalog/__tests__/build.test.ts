import { describe, expect, test } from "vitest";
import { buildCatalog, normalizeVersion, type GithubSource } from "../build";

const manifest = (id: string, patterns: [string, string, string][] = [["linux", "vst3", `${id}-*-linux-vst3.zip`]]) => ({
  id,
  name: id,
  description: "d",
  image: "docs/shot.png",
  assets: patterns.map(([platform, format, pattern]) => ({ platform, format, pattern })),
});

function fakeSource(opts: {
  repos: string[];
  manifests: Record<string, unknown>;
  releases: Record<string, Awaited<ReturnType<GithubSource["latestRelease"]>>>;
}): GithubSource {
  return {
    listProductRepos: async () => opts.repos,
    readManifest: async (repo, ref) => {
      const key = ref ? `${repo}@${ref}` : repo;
      if (ref && !(key in opts.manifests)) throw new Error("HTTP 404");
      return opts.manifests[key];
    },
    latestRelease: async (repo, prefix) => opts.releases[prefix ? `${repo}|${prefix}` : repo] ?? null,
    sha256: async (url) => `sha-of-${url}`,
  };
}

const now = new Date("2026-12-12T10:00:00Z");

describe("buildCatalog", () => {
  test("lists a released product with asset url and sha256, version without the v", async () => {
    const source = fakeSource({
      repos: ["sweetspot-tools/reel-tease"],
      manifests: { "sweetspot-tools/reel-tease": manifest("reel-tease") },
      releases: {
        "sweetspot-tools/reel-tease": {
          tag: "v1.3.0",
          body: "notes",
          publishedAt: "2026-12-01T00:00:00Z",
          assets: [{ name: "reel-tease-1.3.0-linux-vst3.zip", url: "https://x/a.zip", size: 10 }],
        },
      },
    });
    const { catalog, problems } = await buildCatalog(source, now);
    expect(problems).toEqual([]);
    expect(catalog.generatedAt).toBe("2026-12-12T10:00:00.000Z");
    const p = catalog.products[0];
    expect(p.version).toBe("1.3.0");
    expect(p.repo).toBe("sweetspot-tools/reel-tease");
    expect(p.image).toBe("https://raw.githubusercontent.com/sweetspot-tools/reel-tease/master/docs/shot.png");
    expect(p.assets).toEqual([
      { platform: "linux", format: "vst3", name: "reel-tease-1.3.0-linux-vst3.zip", url: "https://x/a.zip", sha256: "sha-of-https://x/a.zip", size: 10 },
    ]);
  });

  test("a repo without a release is listed with a null version and no assets", async () => {
    const source = fakeSource({
      repos: ["sweetspot-tools/sashimi"],
      manifests: { "sweetspot-tools/sashimi": manifest("sashimi") },
      releases: {},
    });
    const { catalog, problems } = await buildCatalog(source, now);
    expect(problems).toEqual([]);
    expect(catalog.products[0]).toMatchObject({ id: "sashimi", version: null, publishedAt: null, assets: [] });
  });

  test("an invalid manifest excludes the product and is reported by repo", async () => {
    const source = fakeSource({
      repos: ["sweetspot-tools/bad", "sweetspot-tools/ok"],
      manifests: { "sweetspot-tools/bad": { id: "BAD" }, "sweetspot-tools/ok": manifest("ok") },
      releases: {},
    });
    const { catalog, problems } = await buildCatalog(source, now);
    expect(catalog.products.map((p) => p.id)).toEqual(["ok"]);
    expect(problems.join("\n")).toContain("sweetspot-tools/bad");
  });

  test("a declared platform with no matching asset is a warning, not a problem", async () => {
    const source = fakeSource({
      repos: ["sweetspot-tools/swingers"],
      manifests: {
        "sweetspot-tools/swingers": manifest("swingers", [
          ["linux", "vst3", "swingers-*-linux-vst3.zip"],
          ["windows", "vst3", "swingers-*-windows-vst3.zip"],
        ]),
      },
      releases: {
        "sweetspot-tools/swingers": {
          tag: "1.0.0",
          body: "",
          publishedAt: "2026-12-01T00:00:00Z",
          assets: [{ name: "swingers-1.0.0-linux-vst3.zip", url: "https://x/s.zip", size: 5 }],
        },
      },
    });
    const { catalog, problems, warnings } = await buildCatalog(source, now);
    expect(catalog.products[0].assets.map((a) => a.platform)).toEqual(["linux"]);
    expect(problems).toEqual([]);
    expect(warnings.join("\n")).toContain("windows");
  });

  test("the asset list comes from the manifest at the release tag, not from master", async () => {
    const both = manifest("reel-tease", [
      ["linux", "standalone", "reel-tease-*-linux-standalone.zip"],
      ["windows", "standalone", "reel-tease-*-windows-standalone.zip"],
    ]);
    const source = fakeSource({
      repos: ["sweetspot-tools/reel-tease"],
      manifests: {
        "sweetspot-tools/reel-tease": both,
        "sweetspot-tools/reel-tease@v1.4.1": manifest("reel-tease", [["linux", "standalone", "reel-tease-*-linux-standalone.zip"]]),
      },
      releases: {
        "sweetspot-tools/reel-tease": {
          tag: "v1.4.1",
          body: "",
          publishedAt: "2026-12-14T00:00:00Z",
          assets: [{ name: "reel-tease-1.4.1-linux-standalone.zip", url: "https://x/r.zip", size: 1 }],
        },
      },
    });
    const { catalog, problems, warnings } = await buildCatalog(source, now);
    expect(problems).toEqual([]);
    expect(warnings).toEqual([]);
    expect(catalog.products[0].assets.map((a) => a.platform)).toEqual(["linux"]);
  });

  test("a tag without a usable manifest for the product falls back to master", async () => {
    const source = fakeSource({
      repos: ["sweetspot-tools/x"],
      manifests: {
        "sweetspot-tools/x": manifest("x"),
        "sweetspot-tools/x@v2.0.0": manifest("renamed"),
      },
      releases: {
        "sweetspot-tools/x": {
          tag: "v2.0.0",
          body: "",
          publishedAt: "2026-12-01T00:00:00Z",
          assets: [{ name: "x-2.0.0-linux-vst3.zip", url: "https://x/x.zip", size: 1 }],
        },
      },
    });
    const { catalog, problems, warnings } = await buildCatalog(source, now);
    expect(problems).toEqual([]);
    expect(warnings).toEqual([]);
    expect(catalog.products[0].assets.map((a) => a.name)).toEqual(["x-2.0.0-linux-vst3.zip"]);
  });

  test("a release tag that is not semver is reported and the version is null", async () => {
    const source = fakeSource({
      repos: ["sweetspot-tools/x"],
      manifests: { "sweetspot-tools/x": manifest("x") },
      releases: { "sweetspot-tools/x": { tag: "latest", body: "", publishedAt: "2026-12-01T00:00:00Z", assets: [] } },
    });
    const { catalog, problems } = await buildCatalog(source, now);
    expect(catalog.products[0].version).toBeNull();
    expect(problems.join("\n")).toContain("latest");
  });
});

describe("buildCatalog with several products in one repo", () => {
  const rel = (tag: string, asset: string) => ({
    tag,
    body: "n",
    publishedAt: "2026-12-01T00:00:00Z",
    assets: [{ name: asset, url: `https://x/${asset}`, size: 1 }],
  });

  test("each product reads its own release through its tag prefix", async () => {
    const source = fakeSource({
      repos: ["sweetspot-tools/fairy-tapes"],
      manifests: {
        "sweetspot-tools/fairy-tapes": {
          products: [
            { ...manifest("the-stripper", [["linux", "vst3", "TheStripper-*-linux.zip"]]), tagPrefix: "the-stripper-" },
            { ...manifest("pillow-talk", [["linux", "vst3", "PillowTalk-*-linux.zip"]]), tagPrefix: "pillow-talk-" },
          ],
        },
      },
      releases: {
        "sweetspot-tools/fairy-tapes|the-stripper-": rel("the-stripper-v1.2.0", "TheStripper-1.2.0-linux.zip"),
        "sweetspot-tools/fairy-tapes|pillow-talk-": rel("pillow-talk-v0.3.1", "PillowTalk-0.3.1-linux.zip"),
      },
    });
    const { catalog, problems } = await buildCatalog(source, now);
    expect(problems).toEqual([]);
    expect(catalog.products.map((p) => [p.id, p.version, p.assets[0].name])).toEqual([
      ["the-stripper", "1.2.0", "TheStripper-1.2.0-linux.zip"],
      ["pillow-talk", "0.3.1", "PillowTalk-0.3.1-linux.zip"],
    ]);
  });

  test("a prefixed product with no matching release is listed as coming soon", async () => {
    const source = fakeSource({
      repos: ["sweetspot-tools/fairy-tapes"],
      manifests: { "sweetspot-tools/fairy-tapes": { products: [{ ...manifest("hotline"), tagPrefix: "hotline-" }] } },
      releases: {},
    });
    const { catalog, problems } = await buildCatalog(source, now);
    expect(problems).toEqual([]);
    expect(catalog.products[0]).toMatchObject({ id: "hotline", version: null, assets: [] });
  });

  test("an absolute image URL is kept as it is", async () => {
    const source = fakeSource({
      repos: ["sweetspot-tools/x"],
      manifests: { "sweetspot-tools/x": { ...manifest("x"), image: "https://raw.githubusercontent.com/sweetspot-tools/.github/main/profile/images/x.png" } },
      releases: {},
    });
    const { catalog } = await buildCatalog(source, now);
    expect(catalog.products[0].image).toBe("https://raw.githubusercontent.com/sweetspot-tools/.github/main/profile/images/x.png");
  });
});

describe("normalizeVersion", () => {
  test("strips a leading v and keeps prerelease", () => {
    expect(normalizeVersion("v1.3.0-beta.1")).toBe("1.3.0-beta.1");
    expect(normalizeVersion("1.2.3")).toBe("1.2.3");
  });
  test("returns null for non-semver tags", () => {
    expect(normalizeVersion("latest")).toBeNull();
    expect(normalizeVersion("v1.3")).toBeNull();
  });
});
