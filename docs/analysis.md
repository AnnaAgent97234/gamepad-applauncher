# Migration analysis: `gamepad-applauncher` (Python/GTK4) → Electron

Source studied at `~/dev/gamepad-applauncher-src` (upstream
`https://github.com/AnnaAgent97234/gamepad-applauncher`), commit state as cloned.
All line references below are to that tree. Facts marked **[F]** were observed on
this machine; inferences are marked **[I]**.

## 1. Source architecture

Three independent Python entry points sharing one process-scanning module:

### 1.1 `launcher.py` (462 lines) — the UI

- `Gio.Application` with `application_id = "com.cachyos.GamepadLauncher"`
  (launcher.py:59). GApplication gives **single-instance** semantics: a second
  invocation does not start a new process; it activates the existing instance
  (launcher.py:63-66 handler re-presents the window when the "all targets gone"
  edge case fires, and the default activate path re-presents otherwise).
- Window: `Adw.ApplicationWindow`, title `"Launcher"`, default size
  **1280×650** (launcher.py:70-73).
- Widget tree (launcher.py:76-140):
  `Adw.ToolbarView` + empty `Adw.HeaderBar` (GTK renders the title and a close
  button into it) → content `Gtk.Box` with CSS class `wallpaper` →
  `Gtk.Box` class `launcher-scrim` → `Adw.ToastOverlay` → `Adw.Clamp`
  (`maximum_size=1400`) → `Gtk.FlowBox`.
- FlowBox (launcher.py:120-127): `valign/halign = CENTER`, `homogeneous`,
  `row_spacing = column_spacing = 24`, `max_children_per_line = 5`,
  `selection_mode = SINGLE`, `activate_on_single_click = True`.
- Tiles (launcher.py:142-190): one `Gtk.FlowBoxChild` per app,
  `set_size_request(200, 200)`, CSS class `launcher-tile`; inner vertical box
  (spacing 6, centered): icon `Gtk.Image` 72 px (class `launcher-icon`), label
  (class `launcher-title`), and a label with the text `"●"` (U+25CF, class
  `running-dot`). The child gets CSS class `running` while its target runs.
- App table `APPS` (launcher.py:36-56), order fixed: **kodi, steam, youtube,
  brave**. Each entry: `id`, `label`, `icon_names` (system icon fallbacks) or
  `icon_base` (local file first), `cmd` argv, optional `guard_duplicate`.
  - kodi: icons `["kodi"]`, cmd `["kodi"]`
  - steam: icons `["steam"]`, cmd `["steam"]`
  - youtube: icon_base `"youtube"` (local `icons/youtube.*`), cmd
    `[~/.local/bin/youtube-tv.sh]`, `guard_duplicate: True`
  - brave: icons `["brave-browser", "brave"]`, cmd
    `["brave-browser", "--kiosk", "https://www.youtube.com/tv"]`
- Icon resolution (launcher.py:192-230): local `icons/<icon_base>.<ext>` for
  png/jpg/jpeg/webp/svg first; else each system icon name probed against
  `/usr/share/icons`, `/usr/share/pixmaps`, `/usr/local/share/...`,
  `~/.local/share/...`, `~/.icons`; else a bundled placeholder
  (`icons/launcher.*`? no — placeholder is `Gtk.Image.new_from_icon_name`
  fallback `"application-x-executable"`), and a stderr warning
  `No icon found for <id>; using placeholder`.
- Wallpaper CSS (launcher.py:96-101): `background-image: url("<abs path>")`,
  `background-size: cover`, `background-position: center`, `background-repeat:
  no-repeat`; path from local `icons/wallpaper.<ext>`, else solid
  `@theme_bg_color`.
- CSS block (launcher.py:232-264), verbatim values:
  - `.launcher-scrim { background-color: alpha(black, 0.32); }`
  - `.launcher-tile { padding: 20px; border-radius: 50%; background-color: alpha(black, 0.28); }`
  - `.launcher-tile:selected, .launcher-tile:focus { background-color: alpha(@accent_bg_color, 0.45); outline: 3px solid @accent_color; outline-offset: -3px; }`
  - `.running-dot { opacity: 0; color: @success_color; font-size: 10px; }`
    `.launcher-tile.running .running-dot { opacity: 1; }`
  - `.launcher-title { font-size: 1.45em; margin-top: 10px; font-weight: bold; color: #ffffff; text-shadow: 0 1px 4px rgba(0,0,0,0.7); }`
  Resolved on this system **[F]**: `@accent_bg_color = #2190a4`,
  `@accent_color = #007184`, `@success_color = #007c3d` (pixel-sampled from
  baselines and checked with oklab distance).
- Launch path (launcher.py:360-380): `guard_duplicate` apps first check
  `proc_utils.is_kiosk_running(label)`; if running → toast
  `"<label> is already running"` (launcher.py:367). Otherwise
  `GLib.spawn_command_line_async(cmd)`; on `GLib.Error` → toast
  `"Failed to launch <label>: <e.message>"` (launcher.py:374).
- Toasts (launcher.py:382-390): `Adw.ToastOverlay.add_toast(Adw.Toast.new(msg))`
  with default timeout (~2 s). Toasts **queue** (multiple visible in sequence)
  and render as a dark pill bottom-center with a dismiss `×` **[F]**
  (baseline-toast-*.png).
- Running-state poll (launcher.py:296-330): every
  `POLL_INTERVAL_SECONDS = 2` s, for each app compute running state via
  `proc_utils` (`any` = normal process, `kiosk` = its kiosk form, per
  `guard_duplicate` semantics); toggle the tile's `running` class.
- Fullscreen (launcher.py:267-270, 348-352): `Gtk.EventControllerKey` on the
  window; **F11** toggles `window.fullscreen()`; second F11 restores.
- Quit: `Gio.SimpleAction "quit"` with accelerator `<Control>q`
  (launcher.py:402-405) → `app.quit()`.
- Close → hide (launcher.py:392-400): `connect("close-request")` returns
  `True` after `window.hide()` — the process stays alive (resident launcher).
- Re-present edge case (launcher.py:300-310): when the internal
  `all_targets_gone` flag flips true→false (i.e. every gamepad target process
  disappeared) and the window is hidden, the launcher re-presents itself and
  logs to stderr. With the user's real Brave browser always running,
  `any_target` never becomes false on this machine **[F]**, so this path is
  **Blocked live** here; verified by unit test on the port instead.

**Contradiction logged, not fixed**: `README.md` claims "Escape (B) → Hide
launcher", but `launcher.py` contains **no Escape handler** (only F11, Ctrl+Q,
close-request). The port reproduces the code, not the README.

### 1.2 `proc_utils.py` (136 lines) — process scanning

- `scan_status()` returns a dict keyed by app id with three booleans each:
  `any` (any process whose `comm` or cmdline matches the app's names),
  `kiosk` (the kiosk-form command line seen), `normal`.
- Matching is by `/proc/<pid>/comm` **and** `/proc/<pid>/cmdline` (NUL-joined);
  kiosk detection looks for the kiosk argv fragment (`--kiosk` + target URL for
  brave/youtube-tv).
- `is_kiosk_running(label)` and `is_steam_or_kodi_running()` wrap `scan_status`.
- `__main__` self-test prints a human-readable status table
  (baseline saved: `docs/evidence/proc-utils-selftest-baseline.txt`).

### 1.3 `profile_monitor.py` (132 lines) — AntiMicroX daemon

- D-Bus: bus name `io.github.antimicrox`, interface
  `io.github.antimicrox.InputDevice`, object paths `/InputDevice/0..4`
  (`MAX_DEVICE_PROBE = 5`), call timeout `DBUS_CALL_TIMEOUT_MS = 2000`.
- Methods: `getSDLName()` → out `s` (the monitor does `result.unpack()[0]`,
  which is only a name string if the reply body is `(s)` — confirmed by the
  fake-service baseline), `setActiveSetNumber(i)` → in `i`.
- Sets: `SET_NAV = 0` ("Set 1 (navigation)"), `SET_BLANK = 1`
  ("Set 2 blank/pass-through").
- Loop (every 2 s): if Steam **or** Kodi running → `setActiveSetNumber(SET_BLANK)`;
  else → `SET_NAV`. `last_state` starts `False`, so the first successful cycle
  always issues a set call even when nothing is running.
- Device discovery happens **once**; on D-Bus error the cached index is reset
  to `None` and re-discovery is retried every loop. Discovery probes indices
  0..4 with `getSDLName`; the first path that answers wins and is cached
  (observed: one `getSDLName` call total across a 12 s session).
- Logging: `logging` at INFO with format
  `%(asctime)s %(name)s %(levelname)s: %(message)s`; messages observed in the
  baseline (`docs/evidence/profile-monitor-baseline.log`):
  - `Starting - polling every 2s for Steam/Kodi`
  - `Found controller at /InputDevice/N: <name>`
  - `No AntiMicroX controller found on D-Bus yet (is antimicrox running and the gamepad connected?)`
  - `D-Bus call to AntiMicroX failed (<err>) - will re-discover the device`
  - `Steam/Kodi detected -> AntiMicroX switched to Set 2 (blank)`
  - `Steam/Kodi no longer running -> AntiMicroX switched to Set 1 (navigation)`

### 1.4 Fake-service baseline (parity reference)

AntiMicroX is not installed here. A fake session-bus service
(`getSDLName` → `("Fake Xbox Controller",)`; `setActiveSetNumber` logs its
argument; `/InputDevice/1..4` deliberately absent so probing produces
`GDBus.Error` handoff errors exactly like a real partial bus) was run against
the **original** `profile_monitor.py`. Resulting call sequence
(`docs/evidence/antimicrox-call-baseline.log`):

```
getSDLName /0            (discovery, once)
setActiveSetNumber (0)   (initial sync: nothing running)
setActiveSetNumber (1)   (fake kodi appeared)
setActiveSetNumber (0)   (fake kodi gone)
```

This is the contract the Electron monitor must reproduce.

## 2. Environment facts that shaped the port

- **No root, no sudo** on this machine; `apt-get` unavailable → no new system
  packages (xdotool etc.) can be installed for testing.
- GNOME 48 on Wayland; `DISPLAY=:0` is XWayland (root 5112×3195); portal
  screenshots are 3840×2400 (factor 0.7512 of X root).
- **XTEST pointer injection does not reach XWayland surfaces in this session**
  **[F, conclusive]**: `XWarpPointer`-style warps move the X pointer (verified
  with `XQueryPointer`) and keys are delivered, but synthetic button events
  never arrive at the GTK app (zero log lines / toasts / hide across every
  candidate coordinate model). Synthetic `WM_DELETE` also undeliverable
  (`XSendEvent` → BadValue with mask 0; notify masks segfaulted the helper).
  Consequence: on the **original** app, close→hide unmapping, tile-click
  delivery and Ctrl+Q are recorded **Unverified-live**; all three are verified
  on the Electron side in Phase 4 via main-process APIs and real key events.
- `~/.local/bin/youtube-tv.sh` is **missing** → the youtube tile live-hits the
  spawn-failure toast path (baseline-toast-youtube-fail.png). Kept as-is: the
  port reproduces the failure behavior.
- The user's real Brave browser runs permanently → `any_target` never false →
  re-present transition **Blocked live**; unit-tested instead.
- Visual baselines captured via the xdg-desktop-portal screenshot permission
  (grant stored in `~/.local/share/permission-store/`), frame lag ~1 s:
  `docs/evidence/baseline-{desktop,native,fullscreen,toast-guard,toast-youtube-fail}.png`.
  `baseline-fullscreen.png` contains an unrelated Telegram notification pill
  (environment artifact, noted, not part of the app).

## 3. Port design

### 3.1 Stack rationale

- **Electron 45 + strict TypeScript, vanilla renderer** (no framework): the UI
  is one window with ~4 tiles; a framework adds build weight and no parity
  value. `tsc` only; `node:test` for unit/parity tests.
- **electron-builder** for Linux AppImage/deb (packaging phase).
- Security posture (per Electron hardening): `contextIsolation: true`,
  `sandbox: true`, `nodeIntegration: false`, strict CSP meta in the renderer
  HTML, no raw `ipcRenderer` in the renderer (preload exposes a frozen API),
  sender validation on every IPC message, `setWindowOpenHandler` deny,
  navigation restricted to the app shell.

### 3.2 One package, three roles

| role flag | behavior |
|---|---|
| (default) | launcher window, polling, toasts, fullscreen, hide-on-close |
| `--role=monitor` | profile-monitor daemon: D-Bus set switching, no window, runs until SIGINT/SIGTERM |
| `--role=proc-selftest` | prints the `proc_utils.py` self-test table and exits |

Rationale: the Python project ships three entry points over one codebase; a
single package with a role flag keeps one build, one test surface, and lets the
parity tests import the same modules the runtime uses.

### 3.3 Module map

| Python | TypeScript (this repo) |
|---|---|
| `proc_utils.py` | `src/main/procScan.ts` (pure, `/proc` root injectable for tests) |
| `launcher.py` window/CSS/toasts | `src/renderer/` (index.html, launcher.css, launcher.ts) + `src/main/window.ts` |
| `launcher.py` app/single-instance/fullscreen/quit/hide | `src/main/app.ts` |
| `profile_monitor.py` | `src/main/monitor.ts` (dbus-next client) |
| GApplication single instance | `app.requestSingleInstanceLock()` + `second-instance` → present/focus |
| `Adw.Toast` | renderer toast queue (dark pill, × dismiss, ~2 s, queued) |
| FlowBox tiles | CSS grid/flex row centered, 200 px round tiles, same colors (resolved hex values above) |

### 3.4 Parity decisions and known deltas

- Colors: GTK named colors resolved to the hex values measured on this system;
  the port hardcodes the resolved values (documented) because Electron has no
  libadwaita theme bridge. On a different theme the original would shift color;
  the port will not. Recorded as an intentional difference.
- `GLib.spawn_command_line_async` vs `child_process.spawn`: same argv exec
  semantics; error path parity kept (toast text template identical).
- Icon probing: same directory order and same placeholder fallback
  (`application-x-executable` via a bundled SVG placeholder, since Electron
  cannot query the GTK icon theme); missing-icon stderr warning kept.
- D-Bus: `dbus-next` (pure JS) against the same bus name/interface/paths; the
  monitor test runs against the same fake-service contract as the baseline.
- The monitor's "discovery once, retry on failure" and "first successful cycle
  always calls a set" semantics are ported literally, including the log strings.

## 4. Risks

1. Electron download during `npm install` needs network; if unavailable, the
   build phase is blocked and recorded (not faked).
2. X11-vs-Wayland input quirks for live key tests are mitigated by driving the
   Electron window through main-process APIs plus `GDK_BACKEND`-independent
   synthetic events in-renderer.
3. `dbus-next` API shape (signature/contents) must be validated against the
   fake service before claiming monitor parity (Phase 4 gate).