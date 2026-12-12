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
