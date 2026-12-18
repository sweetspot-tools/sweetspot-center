import { mkdir, writeFile } from "node:fs/promises";
import process from "node:process";
import { buildCatalog } from "./build";
import { githubSource } from "./github";

const { catalog, problems, warnings } = await buildCatalog(githubSource("sweetspot-tools", process.env.GITHUB_TOKEN), new Date());
await mkdir("dist-catalog", { recursive: true });
await writeFile("dist-catalog/catalog.json", JSON.stringify(catalog, null, 2));
for (const w of warnings) console.log(`::warning::${w}`);
for (const p of problems) console.error(`::error::${p}`);
console.log(`catalog: ${catalog.products.length} products, ${problems.length} problems, ${warnings.length} warnings`);
process.exit(problems.length > 0 ? 1 : 0);
