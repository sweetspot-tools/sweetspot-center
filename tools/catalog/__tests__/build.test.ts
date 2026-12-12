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
    readManifest: async (repo) => opts.manifests[repo],
    latestRelease: async (repo) => opts.releases[repo] ?? null,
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

  test("a declared platform with no matching asset is reported", async () => {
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
    const { catalog, problems } = await buildCatalog(source, now);
    expect(catalog.products[0].assets.map((a) => a.platform)).toEqual(["linux"]);
    expect(problems.join("\n")).toContain("windows");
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
