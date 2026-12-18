import type { Catalog, CatalogAsset, CatalogProduct, ProductManifest } from "./schema";
import { validateRepoManifest } from "./validate";

export interface ReleaseInfo {
  tag: string;
  body: string;
  publishedAt: string;
  assets: { name: string; url: string; size: number }[];
}

export interface GithubSource {
  listProductRepos(): Promise<string[]>;
  /** Reads sweetspot.json from master, or from the given release tag. */
  readManifest(repo: string, tag?: string): Promise<unknown>;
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
): Promise<{ catalog: Catalog; problems: string[]; warnings: string[] }> {
  // problems: the catalog is wrong or incomplete because something is broken.
  // warnings: a release ships fewer platforms than its manifest declares; the app shows those as unavailable.
  const problems: string[] = [];
  const warnings: string[] = [];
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
      // The release was built from its tag: the asset list at that tag is the one it was meant to match.
      const specs = release ? ((await manifestAtTag(source, repo, release.tag, manifest.id)) ?? manifest).assets : manifest.assets;

      let version: string | null = null;
      const assets: CatalogAsset[] = [];
      if (release) {
        const bare = manifest.tagPrefix && release.tag.startsWith(manifest.tagPrefix) ? release.tag.slice(manifest.tagPrefix.length) : release.tag;
        version = normalizeVersion(bare);
        if (version === null) problems.push(`${repo}: release tag "${release.tag}" is not a semantic version`);
        for (const spec of specs) {
          const re = globToRegExp(spec.pattern);
          const found = release.assets.filter((a) => re.test(a.name)).sort((a, b) => a.name.localeCompare(b.name))[0];
          if (!found) {
            warnings.push(`${repo}: release ${release.tag} has no asset for ${manifest.id} ${spec.platform}/${spec.format} matching "${spec.pattern}"`);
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

  return { catalog: { generatedAt: now.toISOString(), products }, problems, warnings };
}

/** The product's manifest at a release tag, or null when the tag has none usable for this product. */
async function manifestAtTag(source: GithubSource, repo: string, tag: string, id: string): Promise<ProductManifest | null> {
  try {
    const checked = validateRepoManifest(await source.readManifest(repo, tag));
    return checked.ok ? (checked.value.find((m) => m.id === id) ?? null) : null;
  } catch {
    return null;
  }
}
