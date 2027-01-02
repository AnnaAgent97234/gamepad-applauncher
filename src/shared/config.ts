// Ported verbatim from launcher.py / proc_utils.py / profile_monitor.py.
// Values marked "resolved" replace GTK named colors with the hex values the
// running libadwaita theme resolves them to on the reference machine.
import * as os from "node:os";
import * as path from "node:path";

export interface AppEntry {
  readonly id: string;
  readonly label: string;
  readonly iconNames?: readonly string[];
  readonly iconBase?: string;
  readonly command: readonly string[];
  readonly guardDuplicate?: boolean;
}

export const APP_ID = "com.cachyos.GamepadLauncher";

export const APPS: readonly AppEntry[] = [
  {
    id: "kodi",
    label: "Kodi",
    iconNames: ["kodi"],
    command: ["kodi"],
  },
  {
    id: "steam",
    label: "Steam",
    iconNames: ["steam"],
    command: ["steam"],
  },
  {
    id: "youtube",
    label: "YouTube",
    iconBase: "youtube",
    command: [path.join(os.homedir(), ".local", "bin", "youtube-tv.sh")],
    guardDuplicate: true,
  },
  {
    id: "brave",
    label: "Brave",
    iconNames: ["brave-browser", "brave-desktop", "brave"],
    command: ["brave"],
  },
  {
    id: "eglantine",
    label: "Eglantine",
    // Switch emulator shipped as an AppImage; the tile icon was extracted
    // from the AppImage itself (icons/eglantine.png), with the AppImage's
    // own icon name as a system-theme fallback.
    iconBase: "eglantine",
    iconNames: ["dev.eglantine.eglantine"],
    command: [path.join(os.homedir(), "Downloads", "eglantine-linux-x86_64-pgo.AppImage")],
  },
];

export const TILE_ICON_SIZE = 72;
export const TILE_SIZE = 200;
export const POLL_INTERVAL_MS = 2000;
export const TILE_SPACING = 24;
export const MAX_CHILDREN_PER_LINE = 5;
export const CLAMP_MAX_WIDTH = 1600;
export const WINDOW_TITLE = "Launcher";
// Sizing for one row of 5 tiles (TILE_SIZE=200, spacing 24): the tile row is
// 5*200 + 4*24 = 1096px wide; 1504 leaves 204px margin on each side.
export const WINDOW_WIDTH = 1504;
export const WINDOW_HEIGHT = 750;

export const LOCAL_ICON_EXTENSIONS = ["svg", "png", "jpg", "jpeg", "webp"] as const;

export const SYSTEM_ICON_GLOBS = [
  "/usr/share/pixmaps/{name}.{ext}",
  "/usr/share/icons/hicolor/*/apps/{name}.{ext}",
  "/usr/local/share/icons/hicolor/*/apps/{name}.{ext}",
  `${os.homedir()}/.local/share/icons/hicolor/*/apps/{name}.{ext}`,
] as const;

// Resolved from the running libadwaita theme (@accent_bg_color, @accent_color,
// @success_color) on the reference machine.
export const RESOLVED_COLORS = {
  accentBg: "#2190a4",
  accent: "#007184",
  success: "#007c3d",
} as const;

// proc_utils.py
export const YOUTUBE_PROFILE_MARKER = "BraveYouTubeTV";
export const STEAM_NAMES = ["steam", "steamwebhelper"] as const;
export const KODI_NAMES = ["kodi", "kodi.bin", "kodi-standalone"] as const;
export const BRAVE_NAMES = ["brave", "brave-browser"] as const;
// Switch emulator, launched as an AppImage. The inner binary is "eglantine";
// "eglantine-linux" covers the truncated AppImage runtime name (comm is
// capped at 15 chars: "eglantine-linux-x86_64-pgo.AppImage").
export const EGLANTINE_NAMES = ["eglantine", "eglantine-linux"] as const;

// profile_monitor.py
export const ANTIMICROX_BUS_NAME = "io.github.antimicrox";
export const ANTIMICROX_IFACE = "io.github.antimicrox.InputDevice";
export const MAX_DEVICE_PROBE = 5;
export const DBUS_CALL_TIMEOUT_MS = 2000;
export const SET_NAV = 0;
export const SET_BLANK = 1;
export const MONITOR_POLL_INTERVAL_MS = 2000;