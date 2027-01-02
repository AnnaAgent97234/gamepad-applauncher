import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  APPS,
  BRAVE_NAMES,
  CLAMP_MAX_WIDTH,
  DBUS_CALL_TIMEOUT_MS,
  EGLANTINE_NAMES,
  KODI_NAMES,
  LOCAL_ICON_EXTENSIONS,
  MAX_DEVICE_PROBE,
  MONITOR_POLL_INTERVAL_MS,
  POLL_INTERVAL_MS,
  SET_BLANK,
  SET_NAV,
  STEAM_NAMES,
  TILE_ICON_SIZE,
  TILE_SIZE,
  WINDOW_HEIGHT,
  WINDOW_TITLE,
  WINDOW_WIDTH,
  YOUTUBE_PROFILE_MARKER,
} from "../src/shared/config";

test("APPS matches launcher.py verbatim", () => {
  assert.deepEqual(APPS, [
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
      iconBase: "eglantine",
      iconNames: ["dev.eglantine.eglantine"],
      command: [path.join(os.homedir(), "Downloads", "eglantine-linux-x86_64-pgo.AppImage")],
    },
  ]);
});

test("constants match the Python originals", () => {
  assert.equal(TILE_SIZE, 200);
  assert.equal(TILE_ICON_SIZE, 72);
  assert.equal(POLL_INTERVAL_MS, 2000);
  assert.equal(WINDOW_TITLE, "Launcher");
  assert.equal(WINDOW_WIDTH, 1504);
  assert.equal(WINDOW_HEIGHT, 750);
  assert.equal(CLAMP_MAX_WIDTH, 1600);
  assert.deepEqual([...STEAM_NAMES], ["steam", "steamwebhelper"]);
  assert.deepEqual([...KODI_NAMES], ["kodi", "kodi.bin", "kodi-standalone"]);
  assert.deepEqual([...BRAVE_NAMES], ["brave", "brave-browser"]);
  assert.deepEqual([...EGLANTINE_NAMES], ["eglantine", "eglantine-linux"]);
  assert.equal(YOUTUBE_PROFILE_MARKER, "BraveYouTubeTV");
  assert.deepEqual([...LOCAL_ICON_EXTENSIONS], ["svg", "png", "jpg", "jpeg", "webp"]);
  assert.equal(MAX_DEVICE_PROBE, 5);
  assert.equal(DBUS_CALL_TIMEOUT_MS, 2000);
  assert.equal(MONITOR_POLL_INTERVAL_MS, 2000);
  assert.equal(SET_NAV, 0);
  assert.equal(SET_BLANK, 1);
});

test("renderer CSS carries the ported visual rules", () => {
  const css = fs.readFileSync(
    path.resolve(__dirname, "..", "..", "src", "renderer", "launcher.css"),
    "utf8",
  );
  // .launcher-scrim alpha(black, 0.32)
  assert.match(css, /#scrim\s*{[^}]*rgba\(0,\s*0,\s*0,\s*0\.32\)/);
  // .launcher-tile alpha(black, 0.28) + 200px circle
  assert.match(css, /\.tile\s*{[^}]*rgba\(0,\s*0,\s*0,\s*0\.28\)/);
  assert.match(css, /\.tile\s*{[^}]*width:\s*200px/);
  // focus/selected: accent ring
  assert.match(css, /\.tile:focus,[\s\S]*?outline:\s*3px solid #007184/);
  assert.match(css, /rgba\(33,\s*144,\s*164,\s*0\.45\)/);
  // running dot: success color, 10px, hidden by default
  assert.match(css, /\.running-dot\s*{[^}]*opacity:\s*0/);
  assert.match(css, /\.running-dot\s*{[^}]*color:\s*#007c3d/);
  assert.match(css, /\.running-dot\s*{[^}]*font-size:\s*10px/);
  // title
  assert.match(css, /\.tile \.title\s*{[^}]*font-size:\s*1\.45em/);
  assert.match(css, /text-shadow:\s*0 1px 4px rgba\(0,\s*0,\s*0,\s*0\.7\)/);
  // grid spacing + icon size
  assert.match(css, /#grid\s*{[^}]*gap:\s*24px/);
  assert.match(css, /\.tile img\s*{[^}]*width:\s*72px/);
  // wallpaper
  assert.match(css, /body\.has-wallpaper\s*{[^}]*url\("\.\.\/\.\.\/icons\/wallpaper\.jpg"\)/);
});

test("index.html enforces a strict CSP", () => {
  const html = fs.readFileSync(
    path.resolve(__dirname, "..", "..", "src", "renderer", "index.html"),
    "utf8",
  );
  assert.match(html, /default-src 'none'/);
  assert.match(html, /script-src 'self'/);
});