# sweetspot center: design

## Intent
Un'app desktop che amministra tutti i prodotti sweetspot-tools: mostra cosa è scaricabile da GitHub, segnala gli aggiornamenti rispetto a quanto installato e guida l'installazione. Contiene anche il sito web e le novità. Come i "center" delle altre case di plugin (Native Access e simili).

## Goals
- Elenco prodotti con versione installata, versione disponibile e badge di stato (aggiornato / aggiornamento / non installato).
- Download degli asset dalle GitHub Releases dei repo dei prodotti, con verifica SHA-256.
- Assistente di installazione: scelta dei formati (VST3, CLAP, standalone), cartella di destinazione per piattaforma, avanzamento, esito.
- "Aggiorna tutto", anche da riga di comando (`--update-all`) senza aprire la finestra, per cron o l'Utilità di pianificazione.
- Sezione sito web (browser incorporato) e sezione novità/changelog.
- Due viste dei prodotti: card con immagine (default) e lista, con interruttore.
- Metadati aggiornati a ogni apertura senza rilasciare il center né toccarne il repo.
- Auto-aggiornamento del center.

## Non-goals
- Nessun account, nessuna licenza o attivazione, nessun pagamento.
- Nessun backend nostro: solo GitHub (Releases, Pages, Actions).

## Anti-goals
- Aggiungere un prodotto non deve richiedere modifiche al center né a un registro a mano.
- Il center non deve toccare file fuori dalle cartelle plugin standard e dalla propria cache.

## Constraints
- Stack: Tauri, frontend web come `sashimi/app` (stesso tooling: Vite, TypeScript, pnpm). Il look Fairy Tapes si rifà in CSS da `fairy-tapes/docs/DESIGN_SYSTEM.md`; il font di `fairy-juce-ui/assets/fonts` si riusa. `fairy-juce-ui` (C++) non è usabile.
- Licenza AGPL-3.0, branch di default `master`.
- Piattaforme: Linux per primo, poi Windows e macOS.
- Nome: sweetspot center, repo `sweetspot-tools/sweetspot-center`.

## Approaches
- A. App JUCE con `fairy-juce-ui`: stesso look dei plugin ma UI, sito, card e rete in C++, molto più costosi. Scartata.
- B. Tauri (scelta): Sashimi è già Tauri, quindi nessuno stack nuovo. Card, sito web incorporato e rete sono lavoro da web; la CI di release e l'updater sono noti.
- C. Solo pagina web con link: non è un assistente di installazione. Scartata.

## Architettura

### Scoperta e censimento (CI)
- Ogni repo prodotto ha il topic GitHub `sweetspot-product` e un `sweetspot.json` nella radice: nome, descrizione breve, immagine, nomi degli asset per piattaforma, formati, cartelle di installazione.
- Un workflow in `sweetspot-center` elenca i repo dell'org con quel topic, legge `sweetspot.json` e l'ultima release, calcola gli SHA-256 degli asset e genera `catalog.json` (prodotti, versioni, URL, checksum, immagini, changelog). Lo pubblica su GitHub Pages.
- Fallisce con un messaggio chiaro se un `sweetspot.json` è invalido o mancano gli asset di una piattaforma.
- Trigger: `cron` orario, `repository_dispatch` lanciato dal workflow di release di ogni prodotto, `workflow_dispatch`.
- Workflow riusabile `release.yml` da richiamare nei repo prodotto: build, nomi degli asset secondo la convenzione, release, dispatch al center.

### Il center (Tauri)
- All'avvio scarica `catalog.json` (una richiesta) e lo tiene in cache per l'uso offline.
- Versione installata: manifest locale scritto dal center a ogni installazione.
- Installazione: download, verifica SHA-256, copia nelle cartelle plugin della piattaforma, aggiornamento del manifest.
- Sito web: webview/iframe della pagina del sito in una sezione dedicata. Novità dal changelog del catalogo.
- Viste prodotti: card (default) e lista, scelta salvata nelle impostazioni.
- `--update-all` (deciso il 2026-12-22): lo stesso eseguibile, senza finestra, aggiorna i prodotti installati nei formati già installati. Scarica sempre il catalogo più recente, così funziona ad app chiusa; senza rete usa la copia in cache. Usa lo stesso `installed.json` e la stessa cache dell'app, nelle cartelle che Tauri ricava da `identifier`. Niente output su console (su Windows l'eseguibile non ne ha): una riga per prodotto in `update-all.log` nella cartella dati e codice d'uscita 0 tutto bene, 1 almeno un errore, 2 non partito.

### Auto-aggiornamento del center
- `tauri-plugin-updater`: controlla `latest.json` allegato all'ultima release di `sweetspot-center`, scarica, verifica la firma e riavvia.
- Chiave di firma generata una volta con `tauri signer generate`, privata nei secret, pubblica nell'app. `tauri-action` in CI crea bundle, `latest.json` e firme.
- Su Linux funziona con l'AppImage; il `.deb` si aggiorna a mano.
- Rilascio: `.AppImage`, `.deb`, `.msi`, `.dmg` sulle GitHub Releases.

## Assunzioni mie (da correggere)
- I repo prodotto e il repo del center sono pubblici: bastano `GITHUB_TOKEN` e nessun token nell'app. Per repo privati servirebbe un PAT o una GitHub App nei secret e un'altra strada per distribuire `latest.json` e gli asset (non inclusa).
- reel-tease non ha release visibili: la convenzione di pubblicazione (`release.yml`) è il primo lavoro.
- Immagini dei prodotti: file nei repo prodotto, copiati o referenziati dal catalogo.

## Lasciato a chi costruisce
- Schema esatto di `sweetspot.json` e `catalog.json`, formato del manifest locale, gestione errori di rete e cache, permessi di scrittura nelle cartelle plugin (Windows/macOS), firma del codice per Windows e macOS, test.
