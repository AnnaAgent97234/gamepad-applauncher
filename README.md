# Gamepad Launcher

A gamepad-driven application launcher for Linux living-room PCs. Five large
tiles — **Kodi**, **Steam**, **YouTube TV**, **Brave**, **Eglantine** —
navigated entirely with a gamepad. AntiMicroX maps the pad to arrow keys and
Enter; a small monitor process switches AntiMicroX between two profile sets
automatically: the navigation set while the launcher is in front, and a blank
(pass-through) set while a media app is running, so the gamepad controls that
app directly.

Electron + TypeScript port of the original Python/GTK launcher.

## Features

- Five tiles: Kodi, Steam, YouTube TV, Brave, Eglantine.
- Full gamepad control: D-pad/stick to move between tiles, A to launch.
- Running indicators: a dot marks tiles whose app is running (2-second `/proc`
  scan).
- Launch-failure toasts (no success toast — the app taking over the screen is
  the success signal).
- Duplicate-launch guard for the YouTube TV tile only.
- Three roles from one binary:

  | Role | Invocation | Purpose |
  |---|---|---|
  | launcher (default) | `gamepad-applauncher` | The tile UI |
  | monitor | `gamepad-applauncher --role=monitor` | Keeps the AntiMicroX set in sync with running apps |
  | selftest | `gamepad-applauncher --role=proc-selftest` | Prints the current process-scan state and exits (debugging) |

## Prerequisites

Reference environment: Arch Linux / CachyOS with GNOME on Wayland. The
deployed units launch the AppImage without an `--ozone-platform` flag;
native Wayland is untested. X11 sessions work too.

- **Node.js ≥ 22** and npm, with network access (for building from source).
- **AntiMicroX** — a build with Qt6 (required for its D-Bus interface), running
  as a user service, with a gamepad profile that has two sets:
  - **Set 1 (navigation)**: D-pad/stick → arrow keys, A → Enter.
  - **Set 2 (blank)**: no mappings — the gamepad passes through to the app.

  Note: AntiMicroX's XML may not list an empty set; confirm in the GUI that
  Set 2 exists and is empty.
- Apps on `PATH`: `kodi`, `steam`, `brave`.
- `~/.local/bin/youtube-tv.sh` — the YouTube TV kiosk script (see example D).
- `~/Downloads/eglantine-linux-x86_64-pgo.AppImage` — the Eglantine app. If
  this file is missing the tile still appears; launching it just shows a
  failure toast.
- `fuse2` to run AppImages.

## How to install

### Build from source

```bash
git clone https://github.com/AnnaAgent97234/gamepad-applauncher.git
cd gamepad-applauncher
git checkout migrate/electron   # remove this line once the branch is merged into main
npm ci
npm run dist
```

`npm run dist` packages `release/linux-unpacked/` plus an AppImage and a
`.deb` in `release/`. The `.deb` targets Debian/Ubuntu only — Arch/CachyOS
users should use the AppImage or the unpacked directory. The packaged app
bundles `dist/`, `src/renderer/` and `icons/` (appId
`com.cachyos.GamepadLauncher`).

Install the AppImage (the path the systemd units expect):

```bash
mkdir -p ~/Applications
cp release/*.AppImage ~/Applications/GamepadLauncher.AppImage
chmod +x ~/Applications/GamepadLauncher.AppImage
```

Or install the unpacked build:

```bash
mkdir -p ~/.local/opt/gamepad-applauncher
cp -a release/linux-unpacked/. ~/.local/opt/gamepad-applauncher/
```

To run from source without packaging: `npm run build && npm start`.

npm note: recent npm versions restrict dependency install scripts by default,
so the Electron binary may not download during `npm ci`. If `npm start`
complains about a missing Electron binary, fetch it with
`node node_modules/electron/install.js`.

### npm scripts

| Script | Purpose |
|---|---|
| `npm run build` | Compile the main, renderer and test TypeScript |
| `npm test` | Build, then run the unit tests. One test (`live parity`) runs the original Python `proc_utils.py` selftest when a sibling `gamepad-applauncher-src` checkout exists; it is skipped otherwise. |
| `npm start` | Run the launcher from source |
| `npm run monitor` | Run the monitor role from source |
| `npm run selftest` | Run the process-scan selftest from source |
| `npm run dist` | Package the AppImage and `.deb` with electron-builder |

### Autostart services

The Electron app runs as two user systemd units. Neither unit is `enable`d —
the only login trigger is the XDG autostart entry below, which starts the
launcher unit; the monitor follows it via `Wants=`.

The AppImage lives at a version-less path so updates never break the unit:
`~/Applications/GamepadLauncher.AppImage`.

`~/.config/systemd/user/gamepad-launcher.service`:

```ini
[Unit]
Description=Gamepad Launcher (Electron)
PartOf=graphical-session.target
After=graphical-session.target
StartLimitIntervalSec=300
StartLimitBurst=5

[Service]
ExecStart=%h/Applications/GamepadLauncher.AppImage
Restart=on-failure
RestartSec=3

[Install]
WantedBy=graphical-session.target
```

`~/.config/systemd/user/gamepad-launcher-monitor.service`:

```ini
[Unit]
Description=Gamepad Launcher - AntiMicroX profile monitor (Electron)
PartOf=graphical-session.target
After=graphical-session.target antimicrox.service
Wants=gamepad-launcher.service

[Service]
ExecStart=%h/Applications/GamepadLauncher.AppImage --role=monitor
Restart=on-failure
RestartSec=3

[Install]
WantedBy=graphical-session.target
```

`~/.config/autostart/gamepad-launcher-electron.desktop` (the login trigger):

```ini
[Desktop Entry]
Type=Application
Name=Gamepad Launcher (autostart)
Exec=systemctl --user start --no-block gamepad-launcher.service
NoDisplay=true
```

`~/.local/bin/gamepad-launcher` (executable wrapper — menu entry and manual
launches go through it so they are supervised too):

```sh
#!/bin/sh
unit=gamepad-launcher.service
if systemctl --user is-active --quiet "$unit"; then
	# Already running: the single-instance lock focuses the window
	exec "$HOME/Applications/GamepadLauncher.AppImage"
fi
systemctl --user reset-failed "$unit" 2>/dev/null
exec systemctl --user start "$unit"
```

The menu entry `~/.local/share/applications/gamepad-launcher-electron.desktop`
points `Exec=` at that wrapper (desktop files do not expand `~` or `%h`) and
at the icon saved in `~/.local/share/icons/`.

Then:

```bash
systemctl --user daemon-reload
systemctl --user start gamepad-launcher
```

Do **not** `enable` the units — the autostart entry is the only login
trigger. Recovery behaviour of the unit:

- `Restart=on-failure` restarts after crashes and signals like `SIGKILL`,
  but **not** after exit code 0 or a clean `SIGTERM` (quit from the UI or
  session shutdown keep the launcher closed).
- After 5 starts in 300 seconds the unit stays `failed`; clear it with
  `systemctl --user reset-failed gamepad-launcher` (the wrapper does this
  automatically on a manual launch).
- Games are launched via `systemd-run --user --scope`, outside the
  launcher's cgroup, so a launcher crash or restart never kills a running
  game.

Keep the existing `antimicrox.service` enabled — the monitor talks to
AntiMicroX over session D-Bus.

### Migration from the Python original

If you ran the Python/GTK version:

1. **Stop and disable the old supervisor first**, then stop the Python
   process — otherwise it respawns:
   `~/.config/autostart/gamepad-launcher.desktop` and
   `~/.config/systemd/user/gamepad-profile-monitor.service`
   (`systemctl --user disable --now gamepad-profile-monitor`).
2. Install the AppImage to `~/Applications/GamepadLauncher.AppImage` and
   `chmod +x` it; save the icon to `~/.local/share/icons/`.
3. Install the two units, the autostart entry and the wrapper above, then:

   ```bash
   systemctl --user daemon-reload
   systemctl --user start gamepad-launcher
   ```

4. Keep `antimicrox.service` as is.
5. Only after the new setup is confirmed working, remove the old Python
   install: `~/.local/share/gamepad-launcher/`, the old
   `~/.local/bin/gamepad-launcher` script, the old autostart and menu
   entries, and the old `gamepad-profile-monitor.service` unit.

## How to use

| Input | Action |
|---|---|
| D-pad / stick (mapped to arrows by AntiMicroX) | Previous/next tile — Up behaves as Left, Down behaves as Right |
| A (Enter) | Launch the selected tile |
| F11 | Toggle fullscreen |
| Ctrl+Q | Quit |
| Window close button | Hide the launcher (the process keeps running) |

The launcher re-appears once **all** target applications (Kodi, Steam,
Eglantine, Brave and the YouTube kiosk) have closed.

## How it works

**Launcher** renders the tiles and launches apps with their configured
command. A 2-second `/proc` scan marks running apps (matching on the process
`comm`, lowercased, truncated to 15 characters); the YouTube kiosk is
identified as a `brave` process whose command line contains the marker
directory `BraveYouTubeTV`. A failed launch produces a toast; the YouTube TV
tile refuses to launch a second instance while its kiosk is running.

**Monitor** (`--role=monitor`) reads the controller's active set from
AntiMicroX over session D-Bus every 2 seconds and corrects drift:

- Kodi, Steam or Eglantine running → set index **1** (UI "Set 2", blank): the
  gamepad passes through so those apps are controlled directly.
- Otherwise → set index **0** (UI "Set 1", navigation).

If a D-Bus call fails (pad unplugged, AntiMicroX restarted), the monitor
re-probes `/InputDevice/0` through `/InputDevice/4` for the first available
device; only the first controller found is managed. D-Bus details: bus name
`io.github.antimicrox`, interface `io.github.antimicrox.InputDevice`, methods
`getSDLName`, `getActiveSetNumber`, `setActiveSetNumber` (Qt6 builds only).

**Selftest** (`--role=proc-selftest`) prints the current scan state
(per-app running flags plus the pass-through/any-target aggregates) and
exits — the unit tests pin this output format.

**Icons**: per tile, first `icons/<iconBase>.{svg,png,jpg,jpeg,webp}`; then
each `iconNames` entry as `svg`/`png` in `/usr/share/pixmaps`, the system
hicolor directories and `~/.local/share/icons/hicolor`; falling back to the
bundled placeholder.

## Examples

### A. First-run checklist

1. `systemctl --user status gamepad-launcher gamepad-launcher-monitor` — both
   `active (running)`.
2. Connect the gamepad. AntiMicroX should show it on **Set 1 (navigation)**.
3. The launcher appears; move with the D-pad; press A on Kodi — Kodi starts.
4. While Kodi runs, the monitor switches AntiMicroX to **Set 2 (blank)** — the
   gamepad now controls Kodi.
5. Close Kodi (and any other target apps) — the launcher re-appears and the
   monitor returns AntiMicroX to Set 1.
6. Unplug and replug the pad: the monitor rediscovers the device and restores
   the correct set.

### B. Add a tile that keeps navigation (e.g. Firefox)

Add the entry to `APPS` in `src/shared/config.ts`:

```ts
{ id: "firefox", label: "Firefox", iconNames: ["firefox"], command: ["firefox"] },
```

Then teach the process scan about it in `src/main/procScan.ts`: add
`"firefox"` to the app set, add `firefox: boolean` to `ScanStatus`, add a
branch in `scanStatus()`, and include it in `any_target` /
`anyTargetAppRunning()` so the launcher re-appears when Firefox is the only
app left running. Mirror the new field in both copies of `ScanStatus`
(`src/preload/preload.ts` and `src/renderer/api.d.ts`).

Notes:

- `id` must equal the `ScanStatus` key.
- Do **not** set `guardDuplicate: true` — the guard always checks the YouTube
  kiosk, so Firefox would be refused whenever YouTube TV is running.
- A sixth tile wraps to a second row.
- `src/main/selftest.ts` hardcodes the app keys (its output lines and the dict
  repr), so extend it too. The `live parity` test compares the selftest output
  against the original Python `proc_utils.py`, which does not know about
  Firefox — adjust that expectation (and the `APPS` expectations and fixtures
  in `test/*.test.ts`) accordingly.

### C. Add a tile that blanks navigation (e.g. a media app)

Everything in example B, plus: add the app to `passThroughAppsRunning()` and
to the `pass_through` aggregate in `scanStatus()` (`src/main/procScan.ts`).
While that app runs, the monitor switches AntiMicroX to the blank set (D-Bus
index 1) so the gamepad controls the app directly.

### D. A script-backed tile: the YouTube TV kiosk

The YouTube TV tile launches a script instead of a binary:
`~/.local/bin/youtube-tv.sh` (the tile's command is the absolute path to it,
so it works regardless of the `PATH` the launcher runs with). The script:

```bash
#!/bin/bash
# Launches YouTube's TV interface in a Brave kiosk window.
#
# Fixes vs the original version:
#   - Uses a dedicated --user-data-dir. Without this, if a normal Brave
#     window is already open, Chromium's single-instance-per-profile lock
#     means this just opens a tab in the *existing* window instead of a
#     real --kiosk instance (and ignores --user-agent). A separate profile
#     lets this run fully independently of the "Brave" launcher tile.
#   - `exec`'d so this script's PID *is* Brave's PID (matters for process
#     monitoring/signal handling - no dangling bash parent left behind).
#   - A couple of quiet-kiosk flags so restore-session/crash bubbles don't
#     pop up and steal focus in the middle of kiosk mode.
#
# NOTE: the profile directory name "BraveYouTubeTV" is used verbatim by
# proc_utils.py to tell this kiosk instance apart from a normal Brave
# window (both show up as process name "brave"). If you rename it here,
# update YOUTUBE_PROFILE_MARKER in proc_utils.py to match.

PROFILE_DIR="$HOME/.config/BraveYouTubeTV"
mkdir -p "$PROFILE_DIR"

exec brave \
  --kiosk \
  --user-data-dir="$PROFILE_DIR" \
  --no-first-run \
  --disable-session-crashed-bubble \
  --disable-infobars \
  --user-agent="Mozilla/5.0 (SMART-TV; Linux; Tizen 5.0) AppleWebKit/538.1 (KHTML, like Gecko) Version/5.0 TV Safari/538.1" \
  "https://www.youtube.com/tv"
```

Two details matter for the rest of the system:

- The dedicated `--user-data-dir="$HOME/.config/BraveYouTubeTV"` is what lets
  the process scan tell this kiosk apart from a normal Brave window — both
  show up as `brave` on `comm`. The scan identifies the kiosk by the marker
  directory in the command line; the constant is `YOUTUBE_PROFILE_MARKER` in
  `src/shared/config.ts`. If you rename the directory here, update that
  constant to match.
- `exec` makes the script's PID be Brave's PID — no dangling bash parent for
  the process scan or signals to trip over.

(The Tizen/SMART-TV user agent is what makes YouTube serve its TV interface;
the quiet-kiosk flags stop restore-session and crash bubbles from stealing
focus mid-kiosk.)

## Known limitations

- Only the first controller found (lowest `/InputDevice/N` index) is managed;
  multi-pad setups are not supported.
- Native Wayland is untested — the reference deployment ran under XWayland
  without forcing `--ozone-platform`.
- The Escape key is not handled: only Ctrl+Q quits, and the window close
  button hides.
- The launcher re-appears only when **all** target apps have closed; since a
  normal Brave window counts as a target, having Brave open blocks
  re-appearance even with Kodi/Steam/Eglantine closed.
- Pointer clicks and the window-manager close button were not exercised live
  on the reference machine (the keyboard/gamepad paths were).
- Toast pill color is an approximation of the original (the wording is exact).
- The monitor role may print a harmless Vulkan warning when run without an
  `--ozone-platform` flag; it does not affect monitoring.
- The `.deb` package targets Debian/Ubuntu; use the AppImage or the unpacked
  build on Arch/CachyOS.