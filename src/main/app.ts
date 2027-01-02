// Electron main process: three roles in one package.
//   (default)  launcher window
//   --role=monitor        AntiMicroX profile monitor daemon (no window)
//   --role=proc-selftest  print the proc_utils selftest table and exit
import { app, BrowserWindow, ipcMain, Menu, type IpcMainInvokeEvent } from "electron";
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import {
  APPS,
  LOCAL_ICON_EXTENSIONS,
  POLL_INTERVAL_MS,
  SYSTEM_ICON_GLOBS,
  WINDOW_HEIGHT,
  WINDOW_TITLE,
  WINDOW_WIDTH,
  type AppEntry,
} from "../shared/config";
import { youtubeKioskRunning, scanStatus } from "./procScan";
import { runSelftest } from "./selftest";
import { DbusAmxClient, ProfileMonitor } from "./monitor";

type Role = "launcher" | "monitor" | "proc-selftest";

function roleFromArgv(): Role {
  const arg = process.argv.find((a) => a.startsWith("--role="));
  const value = arg === undefined ? undefined : arg.slice("--role=".length);
  if (value === "monitor") return "monitor";
  if (value === "proc-selftest") return "proc-selftest";
  return "launcher";
}

const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
const ICONS_DIR = path.join(REPO_ROOT, "icons");
const INDEX_HTML = path.join(REPO_ROOT, "src", "renderer", "index.html");
const INDEX_URL = pathToFileURL(INDEX_HTML).href;

function errMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Python list repr, e.g. ['kodi'] - used verbatim in stderr messages. */
function pyListRepr(items: readonly string[]): string {
  return `[${items.map((i) => `'${i}'`).join(", ")}]`;
}

function findLocalIconFile(base: string): string | null {
  for (const ext of LOCAL_ICON_EXTENSIONS) {
    const candidate = path.join(ICONS_DIR, `${base}.${ext}`);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

/** Expand one of the fixed SYSTEM_ICON_GLOBS patterns (single "*" segment). */
function expandGlob(pattern: string): string[] {
  const parts = pattern.split("/");
  const star = parts.indexOf("*");
  if (star === -1) return fs.existsSync(pattern) ? [pattern] : [];
  const base = parts.slice(0, star).join("/") || "/";
  let dirs: string[];
  try {
    dirs = fs.readdirSync(base);
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const dir of dirs) {
    if (dir.startsWith(".")) continue; // python glob skips hidden entries
    const candidate = [...parts.slice(0, star), dir, ...parts.slice(star + 1)].join("/");
    if (fs.existsSync(candidate)) out.push(candidate);
  }
  return out;
}

function findSystemIconFile(name: string): string | null {
  for (const glob of SYSTEM_ICON_GLOBS) {
    for (const ext of ["svg", "png"]) {
      const pattern = glob.replace("{name}", name).replace("{ext}", ext);
      const matches = expandGlob(pattern);
      if (matches.length > 0) return matches[0] as string;
    }
  }
  return null;
}

function resolveIconFile(entry: AppEntry): string {
  if (entry.iconBase !== undefined) {
    const local = findLocalIconFile(entry.iconBase);
    if (local !== null) return local;
    process.stderr.write(
      `[launcher] no ${entry.iconBase}.* file found in ${ICONS_DIR}\n`,
    );
  }
  // Python's load_icon_image falls through to the icon names when the local
  // file is missing; keep the same chain here.
  if (entry.iconNames !== undefined) {
    for (const name of entry.iconNames) {
      const system = findSystemIconFile(name);
      if (system !== null) return system;
    }
    process.stderr.write(
      `[launcher] no icon found for '${entry.id}' (tried ${pyListRepr(entry.iconNames)}), using a placeholder\n`,
    );
  }
  // GTK fell back to the themed "application-x-executable" icon; the port
  // ships a placeholder of the same role (recorded delta: no icon-theme
  // lookup in Electron).
  return path.join(ICONS_DIR, "placeholder.svg");
}

function sendToast(win: BrowserWindow | null, message: string): void {
  win?.webContents.send("launcher:toast", message);
}

function launchCommand(entry: AppEntry, win: BrowserWindow | null): void {
  const [bin, ...args] = entry.command;
  if (bin === undefined) return;
  const repr = pyListRepr(entry.command);
  const fail = (e: unknown): void => {
    process.stderr.write(`[launcher] failed to launch ${repr}: ${errMessage(e)}\n`);
    sendToast(win, `Failed to launch ${entry.label}: ${errMessage(e)}`);
  };
  const spawnDirect = (): void => {
    try {
      const child = spawn(bin, args, { stdio: "ignore" });
      child.on("error", fail);
      child.unref();
    } catch (e) {
      fail(e);
    }
  };
  try {
    // Run the target app in its own transient scope, outside this process's
    // cgroup: when the launcher is restarted by its supervisor (or crashes),
    // systemd kills the whole service cgroup, which would take a running game
    // down with it. The scope keeps the game alive across launcher restarts.
    const child = spawn(
      "systemd-run",
      ["--user", "--scope", "--quiet", "--", bin, ...args],
      { stdio: "ignore" },
    );
    child.on("error", (e) => {
      // systemd-run unavailable (not a systemd session): fall back to a
      // plain spawn, matching the old behaviour.
      process.stderr.write(
        `[launcher] systemd-run failed (${errMessage(e)}), launching ${repr} directly\n`,
      );
      spawnDirect();
    });
    child.unref();
  } catch (e) {
    fail(e);
  }
}

function isTrustedSender(event: IpcMainInvokeEvent): boolean {
  return event.senderFrame?.url === INDEX_URL;
}

function createLauncherWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    title: WINDOW_TITLE,
    icon: path.join(ICONS_DIR, "launcher.jpg"),
    webPreferences: {
      preload: path.join(__dirname, "..", "preload", "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  // close-request hides instead of quitting (resident launcher, parity).
  win.on("close", (event) => {
    // app.quit() closes windows; without the flag the hide would swallow
    // the quit (the original GTK app destroys its window on quit).
    if (quitting || forceDestroy) return;
    event.preventDefault();
    win.hide();
  });
  void win.loadFile(INDEX_HTML);
  return win;
}

let quitting = false;
// Set while replacing a crashed window: destroy() must not be intercepted
// by the hide-on-close handler above.
let forceDestroy = false;

function registerLauncherIpc(getWindow: () => BrowserWindow | null): void {
  const apps = APPS.map((entry) => ({
    id: entry.id,
    label: entry.label,
    iconUrl: pathToFileURL(resolveIconFile(entry)).href,
  }));
  const hasWallpaper = findLocalIconFile("wallpaper") !== null;
  if (!hasWallpaper) {
    process.stderr.write(
      `[launcher] no wallpaper.* file found in ${ICONS_DIR} - using the default theme background\n`,
    );
  }

  ipcMain.handle("launcher:init", (event) => {
    if (!isTrustedSender(event)) return null;
    return { apps, hasWallpaper, status: scanStatus() };
  });

  ipcMain.handle("launcher:launch", (event, id: unknown) => {
    if (!isTrustedSender(event)) return;
    const entry = APPS.find((a) => a.id === id);
    if (entry === undefined) return;
    const win = BrowserWindow.fromWebContents(event.sender);
    if (entry.guardDuplicate === true && youtubeKioskRunning()) {
      sendToast(win, `${entry.label} is already running`);
      return;
    }
    launchCommand(entry, win);
  });

  ipcMain.handle("launcher:toggle-fullscreen", (event) => {
    if (!isTrustedSender(event)) return;
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win !== null) win.setFullScreen(!win.isFullScreen());
  });

  ipcMain.handle("launcher:quit", (event) => {
    if (!isTrustedSender(event)) return;
    quitting = true;
    app.quit();
  });
}

function startLauncher(): void {
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  // Electron funnels SIGTERM/SIGINT and session logout through app.quit().
  // Without this, the window close handler below hides the window and
  // swallows every quit request, leaving the process alive until SIGKILL.
  app.on("before-quit", () => {
    quitting = true;
  });
  // The original Gtk.ApplicationWindow has no menu bar.
  Menu.setApplicationMenu(null);
  let win: BrowserWindow | null = createLauncherWindow();
  registerLauncherIpc(() => BrowserWindow.getAllWindows()[0] ?? null);

  // Renderer crash recovery: replace the dead window in place. If the
  // renderer keeps crashing (3+ in 60s), exit non-zero so the supervisor
  // restarts the whole app instead of looping on a broken window.
  let rendererCrashTimes: number[] = [];
  win.webContents.on("render-process-gone", (_event, details) => {
    if (details.reason === "clean-exit") return;
    const now = Date.now();
    rendererCrashTimes = rendererCrashTimes.filter((t) => now - t <= 60_000);
    rendererCrashTimes.push(now);
    process.stderr.write(
      `[launcher] renderer gone (${details.reason}) - ${rendererCrashTimes.length} crash(es) in the last 60s\n`,
    );
    if (rendererCrashTimes.length >= 3) {
      process.stderr.write(
        "[launcher] repeated renderer crashes - exiting non-zero for the supervisor to restart\n",
      );
      app.exit(1);
      return;
    }
    if (win !== null && !win.isDestroyed()) {
      forceDestroy = true;
      win.destroy();
      forceDestroy = false;
    }
    win = createLauncherWindow();
  });

  app.on("second-instance", () => {
    // do_activate() re-presents the window on every activation.
    if (win !== null && !win.isDestroyed()) {
      win.show();
      win.focus();
    }
  });

  // Poll worker: same edge semantics as the original poll thread.
  let wasRunning = scanStatus().any_target;
  setInterval(() => {
    if (win === null || win.isDestroyed()) return;
    const current = win;
    const status = scanStatus();
    const running = status.any_target;
    if (wasRunning && !running) {
      process.stderr.write("[launcher] all target apps closed - re-presenting launcher\n");
      current.show();
      current.focus();
    }
    wasRunning = running;
    current.webContents.send("launcher:state", status);
  }, POLL_INTERVAL_MS);
}

function main(): void {
  const role = roleFromArgv();
  if (role === "proc-selftest") {
    runSelftest();
    app.exit(0);
    return;
  }
  app.setAppUserModelId("com.cachyos.GamepadLauncher");
  if (role === "monitor") {
    const monitor = new ProfileMonitor({
      client: new DbusAmxClient(),
      log: (level, message) => {
        process.stderr.write(
          `${pythonTimestamp()} gamepad-profile-monitor ${level}: ${message}\n`,
        );
      },
    });
    void monitor.start();
    const stop = (): void => {
      monitor.stop();
      app.exit(0);
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
    return;
  }
  app.whenReady().then(startLauncher);
}

/** Python logging asctime format: "2027-01-01 15:24:22,794". */
function pythonTimestamp(): string {
  const d = new Date();
  const p = (n: number, w = 2): string => String(n).padStart(w, "0");
  return (
    `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ` +
    `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())},` +
    `${p(d.getMilliseconds(), 3)}`
  );
}

main();