import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { relaunch } from "@tauri-apps/plugin-process";
import { check } from "@tauri-apps/plugin-updater";
import "./styles/fairy.css";
import { createApp } from "./app";
import { loadViewMode, saveViewMode } from "./state";
import { applyUpdate, findUpdate, renderUpdateBanner } from "./updater";

const app = document.querySelector<HTMLDivElement>("#app")!;

createApp(app, {
  invoke,
  listen: (cb) => void listen<{ id: string; done: number; total: number }>("install-progress", (e) => cb(e.payload)),
  openUrl: (u) => void openUrl(u),
  loadMode: () => loadViewMode(),
  saveMode: (m) => saveViewMode(m),
});

void findUpdate(check).then((update) => {
  if (update) renderUpdateBanner(app, update.version, () => applyUpdate(update, relaunch));
});
