import type { UpdateReportEntry } from "../types";

export type UpdateOutcome = UpdateReportEntry[] | { error: string };

export function renderUpdateReport(parent: HTMLElement, outcome: UpdateOutcome, nameOf: (id: string) => string): void {
  const box = document.createElement("div");
  box.className = "report";
  const line = (text: string, ok: boolean) => {
    const row = document.createElement("div");
    row.className = ok ? "ver" : "ver fail";
    row.textContent = text;
    box.append(row);
  };
  if (!Array.isArray(outcome)) {
    line(`Couldn't update: ${outcome.error}`, false);
  } else if (outcome.length === 0) {
    line("Everything is up to date.", true);
  } else {
    for (const r of outcome) line(r.ok ? `${nameOf(r.id)}: updated` : `${nameOf(r.id)}: ${r.error ?? "failed"}`, r.ok);
  }
  parent.prepend(box);
}
