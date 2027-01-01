# Gamepad Launcher (Electron port)

Gamepad-oriented application launcher with AntiMicroX profile switching.
Electron + strict-TypeScript port of the Python/GTK original
(`~/dev/gamepad-applauncher-src`, upstream
`AnnaAgent97234/gamepad-applauncher`). No Python at runtime.

## What it does

- Fullscreen-friendly launcher window (1504×750, wallpaper + scrim) with five
  tiles: **Kodi**, **Steam**, **YouTube TV**, **Brave**, **Eglantine**.
- Arrow keys move a selection ring; **Enter** launches; **F11** toggles
  fullscreen; **Ctrl+Q** quits (the window hides on close and the process
  stays alive, matching the original).
- When Kodi, Steam or Eglantine closes, the launcher re-presents itself
  automatically.
- The Eglantine tile launches `~/Downloads/eglantine-linux-x86_64-pgo.AppImage`
  (the install path the original expects).
- Duplicate-launch guard: while the YouTube TV kiosk browser runs, launching
  YouTube again toasts "YouTube is already running".
- Launch failures toast `Failed to launch <label>: <msg>` and log to stderr.
- Green dots under tiles whose apps are running (2 s process scan).
- **Monitor role** (`--role=monitor`): switches the AntiMicroX profile set on
  the D-Bus session bus — set 0 (nav) while Kodi/Steam/Eglantine run, set 1
  (blank) otherwise — mirroring `profile_monitor.py`.
- **proc-selftest role** (`--role=proc-selftest`): prints the same running-state
  table as the original's `proc_utils` selftest and exits (parity harness).

## Build, run, test

```sh
npm ci
npm run build        # tsc, strict, two projects (main+renderer, tests)
npm test             # build + node --test dist/test/
npm start            # launcher
npm run monitor      # D-Bus profile monitor
npm run selftest     # running-state table, exits 0
npm run dist         # electron-builder → release/ (AppImage + deb)
```

On GNOME/XWayland sessions launch with `--ozone-platform=x11`
(`npx electron . --ozone-platform=x11`): the app itself runs either way, but
the X11 verification tooling used during the migration (window state via xprop,
XTEST key injection, portal screenshots) only sees X11 surfaces.

## Migration documents

- `docs/analysis.md` — source study of the original (structure, behaviors,
  contradictions such as the README "Escape hides" claim that the original
  code never implemented).
- `docs/parity-matrix.md` — feature-by-feature parity status (F-01…F-24),
  recorded intentional deltas, port bugs found and fixed during verification,
  and environment limitations.
- `docs/evidence/` — screenshots, logs and selftest baselines from both
  original and port.

## Known limitations (recorded in the parity matrix)

- Pointer-click and WM close-button paths could not be exercised live in the
  verification environment (XTEST pointer injection and synthetic WM_DELETE do
  not reach XWayland surfaces); keyboard activation and programmatic
  close/hide were verified instead.
- The re-present-when-all-targets-closed edge is unreachable live while a
  target app (e.g. the user's Brave) is running; the re-present-on-activation
  path is verified.
- Icons: local `icons/<base>.*` files are used when present; otherwise a
  bundled placeholder SVG (the original queried the GTK icon theme).
  `icons/eglantine.png` ships with the port, so the Eglantine tile uses its
  real icon.
- Toast pill color is a visual approximation of the GTK pill; toast wordings
  match the original strings exactly.
- The monitor role without `--ozone-platform=x11` prints a harmless Vulkan
  warning line (that role creates no window).

## Packaging

`npm run dist` produces `release/Gamepad Launcher-*.AppImage` and `.deb`
(appId `com.cachyos.GamepadLauncher`, category Game). The packaged app bundles
`dist/` (compiled main/renderer/tests), `src/renderer/` (HTML/CSS) and
`icons/`; the 512×512 app icon lives in `build/icon.png` (build resources,
not shipped in the app payload).