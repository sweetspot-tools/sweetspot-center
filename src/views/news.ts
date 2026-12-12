import type { ProductView } from "../types";

export function renderNews(root: HTMLElement, products: ProductView[]): void {
  root.replaceChildren();
  const title = document.createElement("h1");
  title.className = "title";
  title.textContent = "News";
  root.append(title);

  const released = products
    .filter((p) => p.version !== null && p.publishedAt !== null)
    .sort((a, b) => Date.parse(b.publishedAt!) - Date.parse(a.publishedAt!));

  if (released.length === 0) {
    const empty = document.createElement("p");
    empty.className = "desc";
    empty.textContent = "No news yet.";
    root.append(empty);
    return;
  }

  for (const p of released) {
    const item = document.createElement("section");
    item.className = "news-item";
    const name = document.createElement("div");
    name.className = "name";
    name.textContent = `${p.name} ${p.version}`;
    const date = document.createElement("div");
    date.className = "ver";
    date.textContent = new Date(p.publishedAt!).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
    const notes = document.createElement("pre");
    notes.className = "notes";
    notes.textContent = p.notes.trim() || "No notes.";
    item.append(name, date, notes);
    root.append(item);
  }
}
