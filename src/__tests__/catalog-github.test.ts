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

describe("githubSource.readManifest", () => {
  test("reads master without a ref and the tag with one", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      return Response.json({ id: "x" });
    });
    const s = githubSource("o", undefined, { retryDelayMs: 0 });
    await s.readManifest("o/x");
    await s.readManifest("o/x", "v1.4.1");
    expect(urls).toEqual([
      "https://raw.githubusercontent.com/o/x/master/sweetspot.json",
      "https://raw.githubusercontent.com/o/x/refs/tags/v1.4.1/sweetspot.json",
    ]);
  });
});

describe("githubSource retries", () => {
  test("a server error is retried and then succeeds", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", async () => (++calls < 3 ? new Response("", { status: 502 }) : Response.json([])));
    expect(await githubSource("o", undefined, { retryDelayMs: 0 }).listProductRepos()).toEqual([]);
    expect(calls).toBe(3);
  });

  test("a network error is retried", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", async () => {
      if (++calls === 1) throw new TypeError("fetch failed");
      return new Response("abc");
    });
    expect(await githubSource("o", undefined, { retryDelayMs: 0 }).sha256("https://x/a.zip")).toMatch(/^[0-9a-f]{64}$/);
    expect(calls).toBe(2);
  });

  test("a 404 is not retried", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", async () => {
      calls++;
      return new Response("", { status: 404 });
    });
    expect(await githubSource("o", undefined, { retryDelayMs: 0 }).latestRelease("o/x")).toBeNull();
    expect(calls).toBe(1);
  });

  test("gives up after the last attempt", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", async () => {
      calls++;
      return new Response("", { status: 503 });
    });
    await expect(githubSource("o", undefined, { retryDelayMs: 0 }).sha256("https://x/a.zip")).rejects.toThrow(/503/);
    expect(calls).toBe(3);
  });
});
