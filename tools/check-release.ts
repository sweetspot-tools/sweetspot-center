import { readFileSync } from "node:fs";
import process from "node:process";

/** Problems that would make a release unusable; empty when it is safe to publish. */
export function checkRelease(tag: string, tauriConf: string, cargoToml: string, packageJson: string): string[] {
  const problems: string[] = [];
  const m = /^v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(tag);
  if (!m) return [`tag "${tag}" must look like vMAJOR.MINOR.PATCH`];
  const version = m[1];

  const conf = JSON.parse(tauriConf);
  if (conf.version !== version) problems.push(`src-tauri/tauri.conf.json is ${conf.version}, tag is ${version}`);
  const cargo = /^version\s*=\s*"([^"]+)"/m.exec(cargoToml)?.[1];
  if (cargo !== version) problems.push(`src-tauri/Cargo.toml is ${cargo}, tag is ${version}`);
  const pkg = JSON.parse(packageJson).version;
  if (pkg !== version) problems.push(`package.json is ${pkg}, tag is ${version}`);

  const pubkey: string = conf.plugins?.updater?.pubkey ?? "";
  if (!pubkey || pubkey.startsWith("REPLACE_WITH")) problems.push("plugins.updater.pubkey is a placeholder: run `pnpm tauri signer generate` and put the public key in tauri.conf.json");
  return problems;
}

if (process.argv[1]?.endsWith("check-release.ts")) {
  const problems = checkRelease(
    process.argv[2] ?? "",
    readFileSync("src-tauri/tauri.conf.json", "utf8"),
    readFileSync("src-tauri/Cargo.toml", "utf8"),
    readFileSync("package.json", "utf8"),
  );
  for (const p of problems) console.error(`::error::${p}`);
  process.exit(problems.length > 0 ? 1 : 0);
}
