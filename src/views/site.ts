export function renderSite(root: HTMLElement, url: string, open: (url: string) => void): void {
  root.replaceChildren();
  const bar = document.createElement("div");
  bar.className = "head";
  const title = document.createElement("h1");
  title.className = "title";
  title.textContent = "Website";
  const button = document.createElement("button");
  button.className = "action";
  button.dataset.action = "open-browser";
  button.textContent = "Open in browser";
  button.addEventListener("click", () => open(url));
  bar.append(title, button);

  const frame = document.createElement("iframe");
  frame.className = "site";
  frame.src = url;
  frame.title = "sweetspot-tools website";
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups");
  root.append(bar, frame);
}
