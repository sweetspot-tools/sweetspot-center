import type { Catalog, CatalogAsset, CatalogProduct } from "./schema";
import { validateRepoManifest } from "./validate";

export interface ReleaseInfo {
  tag: string;
  body: string;
  publishedAt: string;
  assets: { name: string; url: string; size: number }[];
}

export interface GithubSource {
  listProductRepos(): Promise<string[]>;
  readManifest(repo: string): Promise<unknown>;
  latestRelease(repo: string, tagPrefix?: string): Promise<ReleaseInfo | null>;
  sha256(url: string): Promise<string>;
}

const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;

export function normalizeVersion(tag: string): string | null {
  const v = tag.startsWith("v") ? tag.slice(1) : tag;
  return SEMVER.test(v) ? v : null;
}

function globToRegExp(glob: string): RegExp {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*");
  return new RegExp(`^${escaped}$`);
}

export async function buildCatalog(
  source: GithubSource,
  now: Date,
): Promise<{ catalog: Catalog; problems: string[] }> {
  const problems: string[] = [];
  const products: CatalogProduct[] = [];

  for (const repo of await source.listProductRepos()) {
    let raw: unknown;
    try {
      raw = await source.readManifest(repo);
    } catch (e) {
      problems.push(`${repo}: cannot read sweetspot.json (${String(e)})`);
      continue;
    }
    const checked = validateRepoManifest(raw);
    if (!checked.ok) {
      problems.push(`${repo}: invalid sweetspot.json: ${checked.errors.join("; ")}`);
      continue;
    }
    for (const manifest of checked.value) {
      const release = await source.latestRelease(repo, manifest.tagPrefix);

      let version: string | null = null;
      const assets: CatalogAsset[] = [];
      if (release) {
        const bare = manifest.tagPrefix && release.tag.startsWith(manifest.tagPrefix) ? release.tag.slice(manifest.tagPrefix.length) : release.tag;
        version = normalizeVersion(bare);
        if (version === null) problems.push(`${repo}: release tag "${release.tag}" is not a semantic version`);
        for (const spec of manifest.assets) {
          const re = globToRegExp(spec.pattern);
          const found = release.assets.filter((a) => re.test(a.name)).sort((a, b) => a.name.localeCompare(b.name))[0];
          if (!found) {
            problems.push(`${repo}: no asset for ${manifest.id} ${spec.platform}/${spec.format} matching "${spec.pattern}"`);
            continue;
          }
          assets.push({
            platform: spec.platform,
            format: spec.format,
            name: found.name,
            url: found.url,
            sha256: await source.sha256(found.url),
            size: found.size,
          });
        }
      }

      products.push({
        id: manifest.id,
        name: manifest.name,
        description: manifest.description,
        image: manifest.image.startsWith("https://") ? manifest.image : `https://raw.githubusercontent.com/${repo}/master/${manifest.image}`,
        repo,
        version,
        notes: release?.body ?? "",
        publishedAt: release?.publishedAt ?? null,
        assets,
      });
    }
  }

  return { catalog: { generatedAt: now.toISOString(), products }, problems };
}
