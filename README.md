# Sweetspot Center

A desktop app that installs and updates the [Sweetspot Tools](https://github.com/sweetspot-tools) products from their GitHub releases, with the news and the website in the same window. It also updates itself.

> Version 1.0.0. The products are still being given their first releases, so for now the list shows them as coming soon. The Windows and macOS builds are not code-signed: Windows shows a SmartScreen warning and macOS asks you to allow the app in System Settings.

## What it does

- Lists the products with the installed version, the available version and a status: up to date, update available, not installed, coming soon, not available on this system.
- Installs and updates them: pick the formats (VST3, CLAP, standalone), see the folder each one goes to, and follow the download. Every file is checked against its SHA-256 before anything is copied.
- Updates everything in one go ("Update all") and reports the outcome for each product.
- Shows the release notes of every product and the Sweetspot Tools website.
- Shows the products as cards with their picture, or as a list.

Plug-ins are installed for the current user, so no administrator rights are needed:

| | Linux | macOS | Windows |
|---|---|---|---|
| VST3 | `~/.vst3` | `~/Library/Audio/Plug-Ins/VST3` | `%LOCALAPPDATA%\Programs\Common\VST3` |
| CLAP | `~/.clap` | `~/Library/Audio/Plug-Ins/CLAP` | `%LOCALAPPDATA%\Programs\Common\CLAP` |
| Standalone | `~/.local/bin` | `~/Applications` | `%LOCALAPPDATA%\Programs\sweetspot` |

## How it works

There is no server. A workflow in this repository builds a catalog every hour, whenever a product publishes a release, and on demand:

1. It lists the repositories of the organization with the topic `sweetspot-product`.
2. It reads the `sweetspot.json` in each of them and the latest release.
3. It writes `catalog.json`, with the version, the assets and their checksums, and publishes it on GitHub Pages.

The app downloads that one file when it opens, keeps a copy for when you are offline, and compares it with what it installed. Adding a product needs no change here.

## Updating from the command line

`sweetspot-center --update-all` updates every installed product, in the formats already installed, without opening the window. It downloads the latest catalog first, so it works with the app closed; offline it uses the copy kept by the app. It writes one line per product to `update-all.log` in the app's data folder and exits with 0 when every update succeeded, 1 when one failed, 2 when it could not run at all.

Every night at 3:17 with cron (Linux, macOS):

```
17 3 * * * /path/to/sweetspot-center --update-all
```

On Windows, with the Task Scheduler:

```
schtasks /create /sc daily /st 03:17 /tn "Sweetspot update" /tr "\"C:\path\to\sweetspot-center.exe\" --update-all"
```

The data folder is `~/.local/share/it.sweetspot.center` on Linux, `~/Library/Application Support/it.sweetspot.center` on macOS and `%APPDATA%\it.sweetspot.center` on Windows.

## Adding a product

See [docs/product-guide.md](docs/product-guide.md): the topic, the `sweetspot.json`, the names of the release assets, and the reusable release workflow.

## Development

Tauri 2, Rust, TypeScript and Vite. You need Node, pnpm, a Rust toolchain and [the Tauri system dependencies](https://tauri.app/start/prerequisites/).

```bash
pnpm install
pnpm tauri dev      # run the app
pnpm test           # frontend and catalog generator tests
cargo test --manifest-path src-tauri/Cargo.toml
```

The design and the implementation plan are in [docs/superpowers](docs/superpowers).

## Releasing

Tag `vMAJOR.MINOR.PATCH` on `master`. The workflow runs the tests, checks that the tag matches the versions in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json` and that the updater key is set, builds the Linux, Windows and macOS packages, and publishes them with the files the updater needs. The signing key is generated once with `pnpm tauri signer generate`: the public key goes in `src-tauri/tauri.conf.json`, the private key and its password in the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

## License

AGPL-3.0, see [LICENSE](LICENSE).
