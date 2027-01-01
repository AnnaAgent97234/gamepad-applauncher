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
];

export const TILE_ICON_SIZE = 72;
export const TILE_SIZE = 200;
export const POLL_INTERVAL_MS = 2000;
export const TILE_SPACING = 24;
export const MAX_CHILDREN_PER_LINE = 5;
export const CLAMP_MAX_WIDTH = 1400;
export const WINDOW_TITLE = "Launcher";
export const WINDOW_WIDTH = 1280;
export const WINDOW_HEIGHT = 650;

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

// profile_monitor.py
export const ANTIMICROX_BUS_NAME = "io.github.antimicrox";
export const ANTIMICROX_IFACE = "io.github.antimicrox.InputDevice";
export const MAX_DEVICE_PROBE = 5;
export const DBUS_CALL_TIMEOUT_MS = 2000;
export const SET_NAV = 0;
export const SET_BLANK = 1;
export const MONITOR_POLL_INTERVAL_MS = 2000;