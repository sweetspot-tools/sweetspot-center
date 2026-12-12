export interface PendingUpdate {
  version: string;
}

/** Resolves to the pending update, or null when current or when the check fails (offline). */
export async function findUpdate<T extends PendingUpdate>(check: () => Promise<T | null>): Promise<T | null> {
  try {
    return await check();
  } catch {
    return null;
  }
}

export function renderUpdateBanner(root: HTMLElement, version: string, onInstall: () => void): void {
  const banner = document.createElement("div");
  banner.className = "update-banner";
  const text = document.createElement("span");
  text.textContent = `Update available: ${version}`;
  const button = document.createElement("button");
  button.className = "action";
  button.dataset.action = "install-update";
  button.textContent = "Restart to install";
  button.addEventListener("click", onInstall);
  banner.append(text, button);
  root.prepend(banner);
}
