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
- `image`: path inside the repo, shown on the product card.
- `pattern`: glob (`*`) on the release asset name. Each asset is a `.zip` holding the plugin bundle, or the app for `standalone`.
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

The catalog is rebuilt hourly, on every dispatch and by hand (Actions → catalog → Run workflow). The build fails, and names the repo, when a `sweetspot.json` is invalid or a declared platform has no matching asset.
