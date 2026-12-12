export type ViewMode = "cards" | "list";

const MODE_KEY = "sweetspot-center.view-mode";

export const SITE_URL = "https://sweetspot-tools.github.io/";

export function loadViewMode(storage: Pick<Storage, "getItem"> = window.localStorage): ViewMode {
  return storage.getItem(MODE_KEY) === "list" ? "list" : "cards";
}

export function saveViewMode(mode: ViewMode, storage: Pick<Storage, "setItem"> = window.localStorage): void {
  storage.setItem(MODE_KEY, mode);
}
