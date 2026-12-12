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

/** Installs the update and restarts; resolves to an error message instead of throwing. */
export async function applyUpdate(
  update: { downloadAndInstall(): Promise<void> },
  relaunch: () => Promise<void>,
): Promise<string | null> {
  try {
    await update.downloadAndInstall();
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  await relaunch();
  return null;
}

export function renderUpdateBanner(root: HTMLElement, version: string, onInstall: () => Promise<string | null>): void {
  const banner = document.createElement("div");
  banner.className = "update-banner";
  const text = document.createElement("span");
  text.textContent = `Update available: ${version}`;
  const button = document.createElement("button");
  button.className = "action";
  button.dataset.action = "install-update";
  button.textContent = "Restart to install";
  button.addEventListener("click", () => {
    button.disabled = true;
    text.textContent = `Installing ${version}…`;
    void onInstall().then((error) => {
      button.disabled = false;
      text.textContent = error ? `Couldn't update: ${error}` : `Update available: ${version}`;
    });
  });
  banner.append(text, button);
  root.prepend(banner);
}
