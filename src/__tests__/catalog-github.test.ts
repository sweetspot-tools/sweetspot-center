import { afterEach, describe, expect, test, vi } from "vitest";
import { githubSource } from "../../tools/catalog/github";

afterEach(() => vi.unstubAllGlobals());

describe("githubSource.listProductRepos", () => {
  test("a 404 on the org repo list is fatal, not an empty catalog", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 404 }));
    await expect(githubSource("sweetspot-tools", undefined).listProductRepos()).rejects.toThrow(/404/);
  });

  test("lists only non-archived repos with the product topic", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json([
        { full_name: "o/a", topics: ["sweetspot-product"], archived: false },
        { full_name: "o/b", topics: [], archived: false },
        { full_name: "o/c", topics: ["sweetspot-product"], archived: true },
      ]),
    );
    expect(await githubSource("o", undefined).listProductRepos()).toEqual(["o/a"]);
  });
});

describe("githubSource.latestRelease with a tag prefix", () => {
  const release = (tag: string, extra: object = {}) => ({
    tag_name: tag,
    body: "b",
    published_at: "2026-12-01T00:00:00Z",
    draft: false,
    prerelease: false,
    assets: [{ name: `${tag}.zip`, browser_download_url: `https://x/${tag}.zip`, size: 1 }],
    ...extra,
  });

  test("picks the newest published release whose tag starts with the prefix", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json([
        release("hotline-v9.9.9", { draft: true }),
        release("pillow-talk-v0.3.1"),
        release("the-stripper-v1.3.0", { prerelease: true }),
        release("the-stripper-v1.2.0"),
        release("the-stripper-v1.1.0"),
      ]),
    );
    const r = await githubSource("o", undefined).latestRelease("o/fairy-tapes", "the-stripper-");
    expect(r?.tag).toBe("the-stripper-v1.2.0");
  });

  test("returns null when no release carries the prefix", async () => {
    vi.stubGlobal("fetch", async () => Response.json([release("pillow-talk-v0.3.1")]));
    expect(await githubSource("o", undefined).latestRelease("o/fairy-tapes", "hotline-")).toBeNull();
  });
});
