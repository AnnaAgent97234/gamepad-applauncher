// Renderer: builds tiles from the init payload, applies running-state pushes,
// queues toasts, and handles gamepad-friendly keys (F11, Ctrl+Q, arrows).
const grid = document.getElementById("grid") as HTMLDivElement;
const toastBox = document.getElementById("toasts") as HTMLDivElement;

interface Tile {
  el: HTMLButtonElement;
  id: string;
}

let tiles: Tile[] = [];

const TOAST_TIMEOUT_MS = 2000;
const toastQueue: string[] = [];
let toastShowing = false;

function applyState(status: ScanStatus): void {
  for (const tile of tiles) {
    const running = status[tile.id as keyof ScanStatus] === true;
    tile.el.classList.toggle("running", running);
  }
}

function selectTile(tile: Tile): void {
  for (const t of tiles) t.el.classList.toggle("selected", t === tile);
  tile.el.focus();
}

function nextToast(): void {
  const message = toastQueue.shift();
  if (message === undefined) {
    toastShowing = false;
    return;
  }
  toastShowing = true;
  const el = document.createElement("div");
  el.className = "toast";
  const span = document.createElement("span");
  span.textContent = message;
  const close = document.createElement("button");
  close.className = "toast-close";
  close.type = "button";
  close.textContent = "\u00d7";
  close.setAttribute("aria-label", "Dismiss");
  const timer = setTimeout(() => {
    el.remove();
    nextToast();
  }, TOAST_TIMEOUT_MS);
  close.addEventListener("click", () => {
    clearTimeout(timer);
    el.remove();
    nextToast();
  });
  el.append(span, close);
  toastBox.appendChild(el);
}

function showToast(message: string): void {
  toastQueue.push(message);
  if (!toastShowing) nextToast();
}

function onKey(event: KeyboardEvent): void {
  if (event.key === "F11") {
    event.preventDefault();
    void window.api.toggleFullscreen();
    return;
  }
  if (event.ctrlKey && (event.key === "q" || event.key === "Q")) {
    event.preventDefault();
    void window.api.quit();
    return;
  }
  if (tiles.length === 0) return;
  const dirs: Record<string, number> = {
    ArrowLeft: -1,
    ArrowUp: -1,
    ArrowRight: 1,
    ArrowDown: 1,
  };
  const dir = dirs[event.key];
  if (dir === undefined) return;
  event.preventDefault();
  const current = tiles.findIndex((t) => t.el === document.activeElement);
  const next = (((current === -1 ? 0 : current) + dir) % tiles.length + tiles.length) % tiles.length;
  const tile = tiles[next];
  if (tile !== undefined) selectTile(tile);
}

async function main(): Promise<void> {
  const payload = await window.api.init();
  if (payload === null) return;
  if (payload.hasWallpaper) document.body.classList.add("has-wallpaper");
  for (const app of payload.apps) {
    const btn = document.createElement("button");
    btn.className = "tile";
    btn.type = "button";
    btn.dataset.id = app.id;
    const img = document.createElement("img");
    img.src = app.iconUrl;
    img.alt = "";
    const label = document.createElement("span");
    label.className = "title";
    label.textContent = app.label;
    const dot = document.createElement("span");
    dot.className = "running-dot";
    dot.textContent = "\u25cf";
    btn.append(img, label, dot);
    btn.addEventListener("click", () => {
      const tile = tiles.find((t) => t.el === btn);
      if (tile !== undefined) selectTile(tile);
      void window.api.launch(app.id);
    });
    grid.appendChild(btn);
    tiles.push({ el: btn, id: app.id });
  }
  applyState(payload.status);
  window.api.onState(applyState);
  window.api.onToast(showToast);
  window.addEventListener("keydown", onKey);
  const first = tiles[0];
  if (first !== undefined) selectTile(first);
}

void main();