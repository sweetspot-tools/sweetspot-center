import { FORMATS, PLATFORMS, type AssetSpec, type ProductManifest } from "./schema";

export type ValidationResult =
  | { ok: true; value: ProductManifest }
  | { ok: false; errors: string[] };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

export function validateManifest(input: unknown): ValidationResult {
  if (!isObject(input)) return { ok: false, errors: ["manifest must be an object"] };

  const errors: string[] = [];
  if (typeof input.id !== "string" || !/^[a-z0-9-]+$/.test(input.id)) {
    errors.push("id must match ^[a-z0-9-]+$");
  }
  for (const key of ["name", "description", "image"] as const) {
    if (!nonEmpty(input[key])) errors.push(`${key} must be a non-empty string`);
  }

  const assets: AssetSpec[] = [];
  if (!Array.isArray(input.assets) || input.assets.length === 0) {
    errors.push("assets must be a non-empty array");
  } else {
    input.assets.forEach((a, i) => {
      if (!isObject(a)) {
        errors.push(`assets[${i}] must be an object`);
        return;
      }
      if (!PLATFORMS.includes(a.platform as never)) errors.push(`assets[${i}].platform is unknown`);
      if (!FORMATS.includes(a.format as never)) errors.push(`assets[${i}].format is unknown`);
      if (!nonEmpty(a.pattern)) errors.push(`assets[${i}].pattern must be non-empty`);
      assets.push(a as unknown as AssetSpec);
    });
  }

  if ("tagPrefix" in input && !nonEmpty(input.tagPrefix)) errors.push("tagPrefix must be a non-empty string");

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      id: input.id as string,
      name: input.name as string,
      description: input.description as string,
      image: input.image as string,
      assets,
      ...(typeof input.tagPrefix === "string" ? { tagPrefix: input.tagPrefix } : {}),
    },
  };
}

export type RepoValidationResult =
  | { ok: true; value: ProductManifest[] }
  | { ok: false; errors: string[] };

/** A repo's sweetspot.json: one product object, or `{ "products": [...] }` for a repo with several. */
export function validateRepoManifest(input: unknown): RepoValidationResult {
  if (!isObject(input)) return { ok: false, errors: ["manifest must be an object"] };
  if (!("products" in input)) {
    const one = validateManifest(input);
    return one.ok ? { ok: true, value: [one.value] } : one;
  }
  if (!Array.isArray(input.products) || input.products.length === 0) {
    return { ok: false, errors: ["products must be a non-empty array"] };
  }
  const errors: string[] = [];
  const products: ProductManifest[] = [];
  input.products.forEach((p, i) => {
    const r = validateManifest(p);
    if (r.ok) products.push(r.value);
    else errors.push(...r.errors.map((e) => `products[${i}]: ${e}`));
  });
  const seen = new Set<string>();
  for (const p of products) {
    if (seen.has(p.id)) errors.push(`duplicate product id "${p.id}"`);
    seen.add(p.id);
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: products };
}
