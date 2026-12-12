import type { Format, ProductView } from "../types";

export interface WizardApi {
  install(id: string, formats: Format[]): Promise<void>;
  onProgress(cb: (done: number, total: number) => void): void;
  folderFor(format: Format): string;
}

const FORMAT_LABEL: Record<Format, string> = { vst3: "VST3", clap: "CLAP", standalone: "Standalone" };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label: string, action: string, onClick: () => void): HTMLButtonElement {
  const b = el("button", "action", label);
  b.dataset.action = action;
  b.addEventListener("click", onClick);
  return b;
}

export function startWizard(root: HTMLElement, product: ProductView, api: WizardApi, onClose: () => void): void {
  const chosen = new Set<Format>(product.formats);
  let setProgress: (done: number, total: number) => void = () => {};
  api.onProgress((done, total) => setProgress(done, total));

  const frame = (step: number, title: string): HTMLElement => {
    root.replaceChildren();
    const box = el("div", "wizard");
    box.append(el("h1", "title", title), el("div", "ver", `Step ${step} of 3`));
    root.append(box);
    return box;
  };

  const summary = (): void => {
    const box = frame(1, `Install ${product.name} ${product.version ?? ""}`.trim());
    box.append(el("pre", "notes", product.notes || "No release notes."));
    const actions = el("div", "wiz-actions");
    actions.append(button("Cancel", "cancel", onClose), button("Continue", "next", pickFormats));
    box.append(actions);
  };

  const pickFormats = (): void => {
    const box = frame(2, "Formats and folders");
    const next = button("Continue", "next", run);
    for (const f of product.formats) {
      const line = el("label", "format-line");
      const check = el("input");
      check.type = "checkbox";
      check.dataset.format = f;
      check.checked = chosen.has(f);
      check.addEventListener("change", () => {
        if (check.checked) chosen.add(f);
        else chosen.delete(f);
        next.disabled = chosen.size === 0;
      });
      line.append(check, el("span", "name", FORMAT_LABEL[f]), el("span", "ver", api.folderFor(f)));
      box.append(line);
    }
    next.disabled = chosen.size === 0;
    const actions = el("div", "wiz-actions");
    actions.append(button("Back", "back", summary), next);
    box.append(actions);
  };

  const run = (): void => {
    const box = frame(3, `Installing ${product.name}`);
    const label = el("div", "ver", "Downloading…");
    const bar = el("div", "bar");
    const fill = el("i");
    bar.append(fill);
    box.append(label, bar);
    setProgress = (done, total) => {
      if (total <= 0) return;
      const pct = Math.min(100, Math.round((done / total) * 100));
      fill.style.width = `${pct}%`;
      label.textContent = `Downloading… ${pct}%`;
    };
    const formats = product.formats.filter((f) => chosen.has(f));
    api.install(product.id, formats).then(
      () => {
        label.textContent = "Installed";
        fill.style.width = "100%";
        box.append(button("Done", "done", onClose));
      },
      (e) => {
        label.textContent = `Couldn't install: ${String(e)}`;
        const actions = el("div", "wiz-actions");
        actions.append(button("Cancel", "cancel", onClose), button("Try again", "retry", run));
        box.append(actions);
      },
    );
  };

  summary();
}
