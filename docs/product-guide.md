# Making a product visible in the sweetspot center

1. Add the GitHub topic `sweetspot-product` to the repo.
2. Put a `sweetspot.json` in the repo root (on `master`):

```json
{
  "id": "reel-tease",
  "name": "Reel Tease",
  "description": "Tape emulation",
  "image": "docs/screenshot.png",
  "assets": [
    { "platform": "linux", "format": "vst3", "pattern": "reel-tease-*-linux-vst3.zip" },
    { "platform": "linux", "format": "clap", "pattern": "reel-tease-*-linux-clap.zip" }
  ]
}
```

- `id`: lowercase letters, digits and `-`.
- Several products in one repo (like fairy-tapes): use `{ "products": [ ... ] }` with one entry per product and a `tagPrefix` on each (e.g. `"the-stripper-"` for tags like `the-stripper-v1.2.0`). The center then reads each product's newest release whose tag starts with its prefix.
- `image`: path inside the repo on `master`, or a full `https://` URL, shown on the product card.
- `pattern`: glob (`*`) on the release asset name. Each asset is a `.zip`. VST3 and CLAP zips hold the `.vst3` / `.clap` bundle (other files, such as licences, are ignored and never copied into the plugin folder). A `standalone` zip holds exactly one top-level folder or file. Suggested name: `<id>-<version>-<platform>-<format>.zip`.
- `platform`: `linux`, `windows` or `macos`. `format`: `vst3`, `clap` or `standalone`.

3. Publish releases tagged `vMAJOR.MINOR.PATCH` with those assets. From your own release workflow, call the reusable one:

```yaml
jobs:
  build:
    # ... builds the zips and ends with actions/upload-artifact, name: release-files
  publish:
    needs: build
    uses: sweetspot-tools/sweetspot-center/.github/workflows/release.yml@master
    with:
      tag: ${{ github.ref_name }}
      artifact-name: release-files
    secrets:
      CENTER_DISPATCH_TOKEN: ${{ secrets.CENTER_DISPATCH_TOKEN }}
```

`CENTER_DISPATCH_TOKEN` is a token with access to `sweetspot-tools/sweetspot-center` (contents: write), stored as an org secret.

The catalog is rebuilt hourly, on every dispatch and by hand (Actions → catalog → Run workflow). The build fails, and names the repo, when a `sweetspot.json` is invalid or a release tag is not a semantic version.

For each release the catalog reads `sweetspot.json` at the release tag, so the assets a release must carry are the ones declared when it was tagged. Adding a platform to `sweetspot.json` on `master` takes effect with the next release. When it cannot read the manifest at the tag, it uses the one on `master`.

A release may ship fewer platforms than its manifest declares. The build then logs a warning and lists the product with the platforms it has. In the app, users on a missing platform see "Not available on this system", or keep the version they have installed with "<version> not available on this system".
