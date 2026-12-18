import { createHash } from "node:crypto";
import type { GithubSource, ReleaseInfo } from "./build";

const API = "https://api.github.com";

const ATTEMPTS = 3;

export function githubSource(org: string, token: string | undefined, opts: { retryDelayMs?: number } = {}): GithubSource {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json", "User-Agent": "sweetspot-center-catalog" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const delay = opts.retryDelayMs ?? 2000;

  /** fetch, retried on network errors, 429 and 5xx. Other answers come back as they are. */
  async function get(url: string, init?: RequestInit): Promise<Response> {
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await fetch(url, init);
        if ((res.status < 500 && res.status !== 429) || attempt === ATTEMPTS) return res;
      } catch (e) {
        if (attempt === ATTEMPTS) throw e;
      }
      await new Promise((r) => setTimeout(r, delay * attempt));
    }
  }

  async function json<T>(url: string): Promise<T | null> {
    const res = await get(url, { headers });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return (await res.json()) as T;
  }

  return {
    async listProductRepos() {
      const repos: string[] = [];
      for (let page = 1; ; page++) {
        const batch = await json<{ full_name: string; topics?: string[]; archived: boolean }[]>(
          `${API}/orgs/${org}/repos?per_page=100&page=${page}`,
        );
        if (batch === null) throw new Error(`organization ${org} not found or not readable (HTTP 404)`);
        if (batch.length === 0) break;
        for (const r of batch) if (!r.archived && r.topics?.includes("sweetspot-product")) repos.push(r.full_name);
        if (batch.length < 100) break;
      }
      return repos.sort();
    },
    async readManifest(repo, tag) {
      const ref = tag ? `refs/tags/${tag}` : "master";
      const res = await get(`https://raw.githubusercontent.com/${repo}/${ref}/sweetspot.json`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    async latestRelease(repo, tagPrefix): Promise<ReleaseInfo | null> {
      interface Raw {
        tag_name: string;
        body: string | null;
        published_at: string;
        draft?: boolean;
        prerelease?: boolean;
        assets: { name: string; browser_download_url: string; size: number }[];
      }
      let r: Raw | null | undefined;
      if (tagPrefix) {
        const all = await json<Raw[]>(`${API}/repos/${repo}/releases?per_page=100`);
        r = all?.find((x) => !x.draft && !x.prerelease && x.tag_name.startsWith(tagPrefix));
      } else {
        r = await json<Raw>(`${API}/repos/${repo}/releases/latest`);
      }
      if (!r) return null;
      return {
        tag: r.tag_name,
        body: r.body ?? "",
        publishedAt: r.published_at,
        assets: r.assets.map((a) => ({ name: a.name, url: a.browser_download_url, size: a.size })),
      };
    },
    async sha256(url) {
      const res = await get(url, { headers: { "User-Agent": "sweetspot-center-catalog" } });
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      return createHash("sha256").update(Buffer.from(await res.arrayBuffer())).digest("hex");
    },
  };
}
