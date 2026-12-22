# sweetspot center Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un'app Tauri che elenca i prodotti sweetspot-tools da un catalogo generato in CI, segnala gli aggiornamenti, guida l'installazione e si auto-aggiorna.

**Architecture:** Un workflow GitHub scopre i repo con topic `sweetspot-product`, legge il loro `sweetspot.json` e l'ultima release, e pubblica `catalog.json` su Pages. Il backend Rust del center scarica il catalogo (con cache), confronta con il manifest locale delle installazioni, scarica gli asset verificando lo SHA-256 e li copia nelle cartelle plugin. Il frontend TypeScript mostra card/lista, wizard, sito e novità.

**Tech Stack:** Tauri 2, Rust (edition 2024, `reqwest`, `sha2`, `semver`, `zip`, `serde`, `dirs`), TypeScript, Vite, pnpm, Vitest, GitHub Actions (`tauri-action`, `tauri-plugin-updater`).

**Spec:** `docs/superpowers/specs/2026-12-12-sweetspot-center-design.md`

## Global Constraints

- Branch di default `master`; licenza AGPL-3.0; nessuna riga `Co-Authored-By` nei commit.
- Stesso tooling di `sashimi/app`: Vite, TypeScript, pnpm, Tauri 2, edition 2024.
- Piattaforme: Linux per primo (AppImage e `.deb`), poi Windows (`.msi`) e macOS (`.dmg`).
- Repo prodotto e repo del center pubblici: nessun token nell'app, `GITHUB_TOKEN` in CI.
- Topic dei prodotti: `sweetspot-product`; file nella radice del prodotto: `sweetspot.json`.
- Il center non scrive fuori da: `~/.vst3`, `~/.clap`, `~/.local/bin` (Linux), le equivalenti per piattaforma, e la propria cartella dati.
- Testo visibile in inglese (regola di `fairy-tapes/docs/DESIGN_SYSTEM.md`); i mock in italiano erano solo di lavoro. Look Fairy Tapes: ambra `#f0b429` per la scelta attiva, bordi bianchi, niente gradienti lucidi, nessun testo selezionabile.

## Review Focus

- Primo avvio offline senza cache: schermata chiara "Can't reach the catalog", nessun crash.
- Prodotto con topic ma senza release (reel-tease oggi): compare come "Coming soon", non rompe il catalogo.
- Asset mancante per la piattaforma corrente: il prodotto è elencato ma non installabile, con il motivo.
- Checksum diverso o download interrotto: installazione annullata, nessun file toccato nella cartella plugin.
- Versioni non pulite (`v1.3.0`, `1.3.0-beta.1`): normalizzate e confrontate come semver; una pre-release non è "aggiornamento" per chi ha la stabile.
- Cartella di destinazione inesistente o non scrivibile: creata se possibile, altrimenti errore leggibile.
- "Update all" con un prodotto che fallisce: gli altri proseguono e l'esito è riportato per ciascuno.

---

## File Structure

- `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`: frontend (come `sashimi/app`).
- `src-tauri/`: backend Rust. `src/catalog.rs` (tipi e cache), `src/installed.rs` (manifest locale e stato), `src/paths.rs` (cartelle plugin), `src/installer.rs` (download, verifica, copia), `src/commands.rs` (comandi Tauri), `src/lib.rs`.
- `src/`: `main.ts`, `state.ts`, `views/{products,wizard,site,news}.ts`, `styles/fairy.css`.
- `tools/catalog/`: generatore del catalogo (`schema.ts`, `validate.ts`, `build.ts`, `github.ts`, `main.ts`) e `__tests__/`.
- `.github/workflows/`: `catalog.yml`, `release.yml` (riusabile per i prodotti), `app-release.yml` (release del center).

### Task 1: Scaffold e CI minima

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.ts`, `src-tauri/**` (da `sashimi/app`, rinominando `app` in `sweetspot-center`), `.gitignore`, `LICENSE`, `.github/workflows/ci.yml`

**Interfaces:**
- Produces: script `pnpm test` (Vitest), `pnpm build`, `pnpm tauri build`; `cargo test` in `src-tauri`.

- [ ] **Step 1:** Copiare la struttura di `sashimi/app` (senza `node_modules`, `gen`, `Cargo.lock`), rinominare pacchetto e crate in `sweetspot-center` / `sweetspot_center_lib`, aggiungere `vitest` e lo script `test`.
- [ ] **Step 2:** Test di fumo `src/__tests__/smoke.test.ts` con `expect(1 + 1).toBe(2)`; eseguire `pnpm test`. Atteso: PASS.
- [ ] **Step 3:** Eseguire `pnpm build` e `cargo check --manifest-path src-tauri/Cargo.toml`. Atteso: nessun errore.
- [ ] **Step 4:** `ci.yml` su push e PR: `pnpm install`, `pnpm test`, `pnpm build`, `cargo test` (con le dipendenze di sistema Tauri su ubuntu).
- [ ] **Step 5:** Commit `chore: scaffold the tauri app`.

### Task 2: Schemi e validazione di `sweetspot.json`

**Files:**
- Create: `tools/catalog/schema.ts`, `tools/catalog/validate.ts`
- Test: `tools/catalog/__tests__/validate.test.ts`

**Interfaces:**
- Produces (usati da Task 3 e dai tipi Rust del Task 4):
  - `type Platform = "linux" | "windows" | "macos"`; `type Format = "vst3" | "clap" | "standalone"`
  - `interface AssetSpec { platform: Platform; format: Format; pattern: string }` (glob sul nome dell'asset)
  - `interface ProductManifest { id: string; name: string; description: string; image: string; assets: AssetSpec[] }`
  - `interface CatalogAsset { platform: Platform; format: Format; name: string; url: string; sha256: string; size: number }`
  - `interface CatalogProduct { id: string; name: string; description: string; image: string; repo: string; version: string | null; notes: string; publishedAt: string | null; assets: CatalogAsset[] }` (`version` e `publishedAt` sono `null` se non c'è release)
  - `interface Catalog { generatedAt: string; products: CatalogProduct[] }`
  - `validateManifest(input: unknown): { ok: true; value: ProductManifest } | { ok: false; errors: string[] }`

- [ ] **Step 1:** Test: manifest valido → `ok`; id con maiuscole o spazi → errore; formato sconosciuto (`"aax"`) → errore; `assets` vuoto → errore; pattern vuoto → errore.
- [ ] **Step 2:** Eseguire `pnpm vitest run tools/catalog`. Atteso: FAIL (modulo mancante).
- [ ] **Step 3:** Implementare `schema.ts` (solo tipi) e `validate.ts` senza dipendenze esterne. `id` deve rispettare `^[a-z0-9-]+$`.
- [ ] **Step 4:** Rieseguire i test. Atteso: PASS.
- [ ] **Step 5:** Commit `feat: validate product manifests`.

### Task 3: Generatore del catalogo

**Files:**
- Create: `tools/catalog/build.ts`, `tools/catalog/github.ts`, `tools/catalog/main.ts`
- Test: `tools/catalog/__tests__/build.test.ts`

**Interfaces:**
- Consumes: i tipi e `validateManifest` del Task 2.
- Produces:
  - `interface GithubSource { listProductRepos(): Promise<string[]>; readManifest(repo: string): Promise<unknown>; latestRelease(repo: string): Promise<{ tag: string; body: string; publishedAt: string; assets: { name: string; url: string; size: number }[] } | null>; sha256(url: string): Promise<string> }`
  - `buildCatalog(source: GithubSource, now: Date): Promise<{ catalog: Catalog; problems: string[] }>`
  - `normalizeVersion(tag: string): string | null` (toglie `v`, `null` se non è semver)

- [ ] **Step 1:** Test con una `GithubSource` finta: (a) release con asset che combaciano con i pattern → asset con url e sha256 nel catalogo, versione `1.3.0` dal tag `v1.3.0`; (b) repo senza release → prodotto con `version: null` e `assets: []`; (c) manifest invalido → il prodotto è escluso e `problems` lo nomina; (d) pattern senza asset corrispondente per una piattaforma dichiarata → `problems` lo nomina; (e) `normalizeVersion("v1.3.0-beta.1")` → `"1.3.0-beta.1"`, `normalizeVersion("latest")` → `null`.
- [ ] **Step 2:** Eseguire i test. Atteso: FAIL.
- [ ] **Step 3:** Implementare `buildCatalog` e `normalizeVersion`; `github.ts` implementa `GithubSource` con `fetch` e `GITHUB_TOKEN` (org lista repo via `GET /orgs/sweetspot-tools/repos`, filtro per topic); `main.ts` scrive `dist/catalog.json` ed esce con codice 1 se `problems` non è vuoto (il catalogo resta scritto).
- [ ] **Step 4:** Rieseguire i test. Atteso: PASS.
- [ ] **Step 5:** Commit `feat: build the product catalog`.

### Task 4: Workflow del catalogo e release dei prodotti

**Files:**
- Create: `.github/workflows/catalog.yml`, `.github/workflows/release.yml`, `docs/product-guide.md`

**Interfaces:**
- Produces: `catalog.json` su `https://sweetspot-tools.github.io/sweetspot-center/catalog.json` (URL usato dal Task 5); workflow riusabile `release.yml` con ingressi `tag: string` e `artifacts-path: string`.

- [ ] **Step 1:** `catalog.yml`: trigger `schedule` (ogni ora), `repository_dispatch` (tipo `product-released`), `workflow_dispatch`; passi: checkout, pnpm, `pnpm tsx tools/catalog/main.ts`, `actions/upload-pages-artifact` + `actions/deploy-pages`. Il job fallisce se `main.ts` esce con 1.
- [ ] **Step 2:** `release.yml` (`workflow_call`): crea la release con gli artefatti passati e invia `repository_dispatch` a `sweetspot-tools/sweetspot-center` con tipo `product-released`.
- [ ] **Step 3:** `docs/product-guide.md`: come rendere un prodotto visibile (topic, `sweetspot.json`, convenzione dei nomi degli asset, chiamata a `release.yml`), con un esempio per reel-tease.
- [ ] **Step 4:** Verifica a mano: `workflow_dispatch` del catalogo. Atteso: job verde e `catalog.json` raggiungibile. (Richiede Pages attivo sul repo; azione dell'utente.)
- [ ] **Step 5:** Commit `ci: publish the catalog and the reusable release workflow`.

### Task 5: Catalogo nel backend, con cache

**Files:**
- Create: `src-tauri/src/catalog.rs`
- Test: modulo `#[cfg(test)]` in `catalog.rs`

**Interfaces:**
- Consumes: forma di `catalog.json` (Task 2, camelCase).
- Produces:
  - `struct Catalog { generated_at: String, products: Vec<CatalogProduct> }`, `CatalogProduct`, `CatalogAsset` (serde `rename_all = "camelCase"`, campi come in Task 2)
  - `enum CatalogSource { Network, Cache }`
  - `fn load_catalog(fetch: impl Fn() -> Result<String, String>, cache_path: &Path) -> Result<(Catalog, CatalogSource), CatalogError>`; `CatalogError::Unavailable` se rete e cache mancano.

- [ ] **Step 1:** Test: fetch ok → catalogo con `Network` e cache scritta; fetch fallisce con cache valida → `Cache`; fetch fallisce senza cache → `Unavailable`; JSON corrotto dalla rete con cache valida → `Cache`; prodotto con `version: null` si deserializza.
- [ ] **Step 2:** `cargo test catalog`. Atteso: FAIL.
- [ ] **Step 3:** Implementare; scrittura della cache atomica (file temporaneo e rename). `reqwest` entra solo nel comando che passa `fetch` (Task 8).
- [ ] **Step 4:** `cargo test catalog`. Atteso: PASS.
- [ ] **Step 5:** Commit `feat: load the catalog with an offline cache`.

### Task 6: Manifest locale e stato dei prodotti

**Files:**
- Create: `src-tauri/src/installed.rs`
- Test: modulo `#[cfg(test)]` in `installed.rs`

**Interfaces:**
- Consumes: `CatalogProduct` (Task 5).
- Produces:
  - `struct InstalledProduct { id: String, version: String, formats: Vec<String> }`; `struct InstalledManifest { products: Vec<InstalledProduct> }` con `read(path) -> InstalledManifest` (file mancante → vuoto), `write(path)` atomico, `record(&mut self, p: InstalledProduct)`
  - `enum ProductStatus { NotInstalled, UpToDate, UpdateAvailable, ComingSoon, Unsupported }`
  - `fn status(installed: Option<&InstalledProduct>, product: &CatalogProduct, platform: Platform) -> ProductStatus`

- [ ] **Step 1:** Test: nessuna installazione → `NotInstalled`; `1.2.0` contro `1.3.0` → `UpdateAvailable`; uguali → `UpToDate`; `version: null` → `ComingSoon`; nessun asset per la piattaforma → `Unsupported`; installata `1.3.0` e catalogo `1.4.0-beta.1` → `UpToDate`; installata `1.3.0-beta.1` e catalogo `1.3.0` → `UpdateAvailable`; manifest corrotto → trattato come vuoto senza panico.
- [ ] **Step 2:** `cargo test installed`. Atteso: FAIL.
- [ ] **Step 3:** Implementare con `semver` (le pre-release del catalogo non superano una stabile installata).
- [ ] **Step 4:** `cargo test installed`. Atteso: PASS.
- [ ] **Step 5:** Commit `feat: track installed products and compute their status`.

### Task 7: Cartelle plugin e installatore

**Files:**
- Create: `src-tauri/src/paths.rs`, `src-tauri/src/installer.rs`
- Test: moduli `#[cfg(test)]` in entrambi

**Interfaces:**
- Consumes: `CatalogAsset`, `InstalledManifest` (Task 5-6).
- Produces:
  - `fn plugin_dir(platform: Platform, format: Format, home: &Path) -> PathBuf` (Linux: `~/.vst3`, `~/.clap`, `~/.local/bin`; Windows: `%COMMONPROGRAMFILES%\VST3`, `...\CLAP`, `%LOCALAPPDATA%\Programs\sweetspot`; macOS: `~/Library/Audio/Plug-Ins/VST3`, `.../CLAP`, `~/Applications`)
  - `trait Downloader { fn fetch(&self, url: &str, on_progress: &dyn Fn(u64, u64)) -> Result<Vec<u8>, InstallError>; }`
  - `fn install_asset(asset: &CatalogAsset, dl: &dyn Downloader, dest: &Path, on_progress: &dyn Fn(u64, u64)) -> Result<(), InstallError>`
  - `enum InstallError { Download(String), ChecksumMismatch, Extract(String), Destination(String) }`

- [ ] **Step 1:** Test `paths`: i nove percorsi sopra con `home` fittizia.
- [ ] **Step 2:** Test `installer` con `Downloader` finto: zip valido con checksum giusto → file presenti in `dest`; checksum sbagliato → `ChecksumMismatch` e `dest` invariata; download interrotto (errore a metà) → `Download` e `dest` invariata; `dest` inesistente → creata; `dest` non scrivibile → `Destination`; zip con voce `../evil` → `Extract` e nulla fuori da `dest`; reinstallazione sopra una versione precedente → sostituita per intero senza residui.
- [ ] **Step 3:** `cargo test paths installer`. Atteso: FAIL.
- [ ] **Step 4:** Implementare: estrazione in una cartella temporanea accanto a `dest`, poi sostituzione con rename; `reqwest::blocking` per il `Downloader` reale.
- [ ] **Step 5:** `cargo test paths installer`. Atteso: PASS.
- [ ] **Step 6:** Commit `feat: install verified assets into the plugin folders`.

### Task 8: Comandi Tauri

**Files:**
- Create: `src-tauri/src/commands.rs`
- Modify: `src-tauri/src/lib.rs`, `src-tauri/capabilities/default.json`
- Test: `#[cfg(test)]` in `commands.rs` per la logica di `update_all`

**Interfaces:**
- Consumes: Task 5-7.
- Produces (invocati dal frontend con `invoke`):
  - `get_products() -> { source: "network" | "cache", products: ProductView[] }`, con `ProductView { id, name, description, image, version: string | null, installedVersion: string | null, status: "notInstalled" | "upToDate" | "updateAvailable" | "comingSoon" | "unsupported", formats: Format[], notes: string }`
  - `install_product(id: string, formats: Format[])`, evento `install-progress { id, done, total }`
  - `update_all() -> UpdateReport` con `{ id, ok, error? }` per prodotto
  - Errore di `get_products`: stringa `"catalog-unavailable"` quando `CatalogError::Unavailable`.

- [ ] **Step 1:** Test: `update_all` su tre prodotti dove il secondo fallisce → report con tre voci, primo e terzo `ok`, il secondo con errore; nessun prodotto aggiornabile → report vuoto.
- [ ] **Step 2:** `cargo test commands`. Atteso: FAIL.
- [ ] **Step 3:** Implementare i comandi con `CATALOG_URL` costante; dopo ogni installazione riuscita, `record` e `write` del manifest nella cartella dati dell'app.
- [ ] **Step 4:** `cargo test` e `pnpm tauri dev` a mano: `invoke("get_products")` dalla console della webview restituisce l'elenco. Atteso: lista (o `catalog-unavailable` offline).
- [ ] **Step 5:** Commit `feat: expose catalog and install commands`.

### Task 9: Shell, vista prodotti (card e lista) e stile Fairy Tapes

**Files:**
- Create: `src/state.ts`, `src/views/products.ts`, `src/styles/fairy.css`
- Modify: `src/main.ts`, `index.html`
- Test: `src/__tests__/products.test.ts`

**Interfaces:**
- Consumes: `get_products`, `ProductView` (Task 8).
- Produces: `type ViewMode = "cards" | "list"`; `renderProducts(root: HTMLElement, products: ProductView[], mode: ViewMode, handlers: { onInstall(id: string): void; onUpdateAll(): void }): void`; `loadViewMode(): ViewMode` e `saveViewMode(m: ViewMode): void` (`localStorage`, default `"cards"`); `badgeFor(status): { label: string; tone: "ok" | "warn" | "neutral" }` ("Update available", "Up to date", "Not installed", "Coming soon", "Not available on this system").

- [ ] **Step 1:** Test (Vitest + `happy-dom`): `cards` produce una card per prodotto con immagine, nome, badge e pulsante; `list` produce righe; `updateAvailable` mostra "1.2.0 → 1.3.0"; il conteggio degli aggiornamenti compare nell'intestazione e "Update all" è assente a zero aggiornamenti; `comingSoon` e `unsupported` non hanno pulsante di installazione; `loadViewMode()` senza valore salvato → `"cards"`.
- [ ] **Step 2:** `pnpm vitest run src`. Atteso: FAIL.
- [ ] **Step 3:** Implementare con DOM puro (nessun framework); testi tramite `textContent`; CSS con i token Fairy Tapes (bordo bianco, ambra `#f0b429` per l'interruttore di vista attivo, `user-select: none`). Schermata d'errore "Can't reach the catalog" con pulsante Retry per `catalog-unavailable`.
- [ ] **Step 4:** `pnpm vitest run src` e verifica a mano con `pnpm tauri dev`. Atteso: PASS; card e lista commutano e la scelta sopravvive al riavvio.
- [ ] **Step 5:** Commit `feat: products view with cards and list`.

### Task 10: Assistente di installazione

**Files:**
- Create: `src/views/wizard.ts`
- Test: `src/__tests__/wizard.test.ts`

**Interfaces:**
- Consumes: `ProductView`, `install_product`, evento `install-progress` (Task 8).
- Produces: `startWizard(root: HTMLElement, product: ProductView, api: { install(id: string, formats: Format[]): Promise<void>; onProgress(cb: (done: number, total: number) => void): void }): void`, in tre passi: 1 riepilogo e note di versione, 2 scelta formati e cartelle (percorso mostrato per ogni formato), 3 avanzamento ed esito.

- [ ] **Step 1:** Test con `api` finta: "Continue" disabilitato senza formati scelti; passo 2 elenca solo i formati presenti nel prodotto; avanzamento 62% aggiorna la barra; `install` che rifiuta → passo 3 mostra l'errore e "Try again", senza dichiarare successo; successo → "Installed" e ritorno alla lista.
- [ ] **Step 2:** `pnpm vitest run src/__tests__/wizard.test.ts`. Atteso: FAIL.
- [ ] **Step 3:** Implementare.
- [ ] **Step 4:** Test e prova a mano dell'installazione di un prodotto reale. Atteso: PASS e file in `~/.vst3`.
- [ ] **Step 5:** Commit `feat: installation wizard`.

### Task 11: Sezioni sito web e novità

**Files:**
- Create: `src/views/site.ts`, `src/views/news.ts`
- Modify: `src/main.ts`, `src-tauri/tauri.conf.json` (CSP: `frame-src` per il sito)
- Test: `src/__tests__/news.test.ts`

**Interfaces:**
- Consumes: `ProductView.notes`, `version`.
- Produces: `renderNews(root: HTMLElement, products: ProductView[]): void` (note per prodotto, più recenti prima, solo prodotti con `version`); `renderSite(root: HTMLElement, url: string): void` (iframe; sito non raggiungibile → messaggio e link che apre il browser con `plugin-opener`).

- [ ] **Step 1:** Test news: ordina per data, prodotto senza note → riga "No notes", testo delle note inserito con `textContent` (un `<script>` nelle note non viene eseguito).
- [ ] **Step 2:** `pnpm vitest run src/__tests__/news.test.ts`. Atteso: FAIL.
- [ ] **Step 3:** Implementare; l'URL del sito è una costante in `src/state.ts`.
- [ ] **Step 4:** Test e verifica a mano delle due sezioni. Atteso: PASS.
- [ ] **Step 5:** Commit `feat: website and news sections`.

### Task 12: Auto-aggiornamento e release del center

**Files:**
- Create: `.github/workflows/app-release.yml`
- Modify: `src-tauri/Cargo.toml`, `src-tauri/src/lib.rs`, `src-tauri/tauri.conf.json`, `src-tauri/capabilities/default.json`, `src/main.ts`

**Interfaces:**
- Produces: banner "Update available, restart to install" quando `check()` del plugin updater trova una versione più nuova; release con `.AppImage`, `.deb`, `.msi`, `.dmg` e `latest.json`.

- [ ] **Step 1:** Aggiungere `tauri-plugin-updater` e `tauri-plugin-process`; endpoint `https://github.com/sweetspot-tools/sweetspot-center/releases/latest/download/latest.json`; chiave pubblica in `tauri.conf.json`.
- [ ] **Step 2:** Generare la coppia di chiavi con `pnpm tauri signer generate` (azione dell'utente) e inserire la privata nei secret `TAURI_SIGNING_PRIVATE_KEY` e `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
- [ ] **Step 3:** `app-release.yml` su tag `v*`: matrice ubuntu, windows, macos con `tauri-apps/tauri-action` (`includeUpdaterJson: true`).
- [ ] **Step 4:** Verifica: tag `v0.1.0` seguito da `v0.1.1`; con la 0.1.0 installata compare il banner e l'aggiornamento si applica. Atteso: app riavviata alla 0.1.1.
- [ ] **Step 5:** Commit `feat: self-update and release workflow`.

---

### Task 13: Aggiornamento da riga di comando

**Files:** `src-tauri/src/cli.rs` (nuovo), `src-tauri/src/main.rs`, `src-tauri/src/commands.rs`, `README.md`

- [x] **Step 1:** Test: `update_installed` aggiorna solo i prodotti installati con versione più nuova e solo nei loro formati; codice d'uscita 0/1 e righe del log; `identifier` uguale a `tauri.conf.json`; percorsi di manifest e cache uguali a quelli di Tauri.
- [x] **Step 2:** `cli.rs` con `update_installed`, condiviso col comando `update_all` dell'app; `main.rs` esegue `--update-all` prima di avviare Tauri.
- [x] **Step 3:** Verifica a mano su Linux senza display: catalogo scaricato in cache, The Stripper finto 0.1.0 aggiornato alla 0.2.0 in `~/.vst3`, manifest aggiornato, codice 0.
- [ ] **Step 4:** Verifica su Windows e macOS.

---

## Fuori dal piano (dal design, "lasciato a chi costruisce")

Firma del codice per Windows e macOS, e l'adozione di `release.yml` nei repo dei prodotti (reel-tease per primo): lavoro nei rispettivi repo, a valle di Task 4.
