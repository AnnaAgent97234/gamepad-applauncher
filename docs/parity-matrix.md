# Parity matrix: Python original vs Electron port

Statuses: **Verified** / **Unverified** / **Partial** / **Blocked** / **Not started**.
"Original" column = behavior of the Python app as established by source read +
live observation in `~/dev/gamepad-applauncher-src`. "Port" column = this repo's
Electron implementation and its verification. Evidence paths are relative to
this repo. The matrix is updated at each phase gate; a feature is Verified only
when both columns are Verified (or the difference is an explicitly recorded
intentional delta).

| ID | Feature | Original | Port | Notes / evidence |
|----|---------|----------|------|-------------------|
| F-01 | Single instance; re-invoke re-presents existing window | Verified (source launcher.py:59-66; GApplication semantics) | Verified | Live: second instance exits 0 immediately, first instance stays alive, `_NET_ACTIVE_WINDOW` = launcher client (session log 2027-01-01) |
| F-02 | Window title "Launcher", default 1504×750 (PR #3 resize) | Verified (source launcher.py:216 `set_default_size(1504, 750)`; baseline-native.png) | Verified | Live 2027-01-01: `_NET_WM_NAME` = "Launcher" (xprop); renderer viewport 1504×750 CSS px (CDP `window.innerWidth/innerHeight`); xwininfo client 4512×2250 device px = 1504×750 × 3 scale; docs/evidence/electron-launcher-eglantine.png |
| F-03 | Header bar shows title + close button | Verified (baseline-native.png) | Verified | WM titlebar with title + close button in electron-launcher.png; CSD replaced per delta 3 |
| F-04 | Wallpaper cover/center background | Verified (source :96-101; baselines) | Verified | Wallpaper visible in electron-launcher.png (CSS `body.has-wallpaper`) |
| F-05 | Scrim alpha(black,0.32) | Verified (source CSS; baseline pixel sample) | Verified | CSS scrim; visual parity in electron-launcher.png |
| F-06 | FlowBox: 5 tiles kodi,steam,youtube,brave,eglantine; spacing 24; ≤5/row; centered; single selection | Verified (source :120-190 at aad85ce; baseline) | Verified | Live 2027-01-01 (CDP DOM): 5 tiles 200×200 in one centered row (y=275; x=204/428/652/876/1100; gap 24; centered in 1504 px); eglantine icon resolves to bundled icons/eglantine.png; docs/evidence/electron-launcher-eglantine.png |
| F-07 | Tile 200×200 circle, alpha(black,0.28), padding 20 | Verified (source CSS; baseline) | Verified | Circular tiles in electron-launcher.png |
| F-08 | Icon 72px; local `icons/<base>.*` → system dirs → placeholder + stderr warning | Verified (source :192-230; baseline) | Verified | Live stderr parity `[launcher] no icon found for 'kodi' (tried ['kodi']), using a placeholder` (+steam); real youtube/brave icons in electron-launcher.png; delta 2 |
| F-09 | Tile label bold white, 1.45em, text-shadow | Verified (source CSS; baseline) | Verified | Labels in electron-launcher.png |
| F-10 | Running dot ● green (#007c3d) under running tiles | Verified (source CSS + :296-330; baseline shows dots under kiosk+brave) | Verified | Green dot under Brave in electron-launcher.png via `launcher:state` push |
| F-11 | Focus/selected ring accent (#007184, 3px, offset -3px); first tile focused on map | Verified (source CSS + :332-346; baseline-native ring) | Verified | Ring moves Kodi→Steam on ArrowRight: docs/evidence/electron-selection.png |
| F-12 | Click/activate tile → spawn cmd | Partial (source :360-380; toast baselines prove handler wiring; click delivery Unverified-live: XTEST pointer dead in this session) | Partial | Keyboard activation Verified-live (Enter on selected tile → spawn attempt → toast); pointer click Unverified-live (same XTEST-pointer limitation as original) |
| F-13 | youtube guard: kiosk running → toast "<label> is already running" | Verified (source :367; baseline-toast-guard.png) | Verified | Live: fake kiosk proc (comm `brave` + `BraveYouTubeTV` in cmdline) → Enter on YouTube → toast "YouTube is already running": docs/evidence/electron-youtube-guard.png (wording identical to source :367) |
| F-14 | Spawn failure → toast "Failed to launch <label>: <msg>" + stderr | Verified (source :374; baseline-toast-youtube-fail.png; live youtube-tv.sh missing) | Verified | Live for kodi (`spawn kodi ENOENT`) and youtube (missing `youtube-tv.sh`): docs/evidence/electron-launch-toast.png, electron-youtube-missing-script.png + stderr parity |
| F-15 | F11 toggles fullscreen | Verified (source :267-270,348-352; live F11 via XTEST keys twice; baseline-fullscreen.png) | Verified | Live F11 twice via XTEST; `_NET_WM_STATE_FULLSCREEN` set then cleared; docs/evidence/electron-fullscreen.png |
| F-16 | Ctrl+Q quits | Unverified-live (source :402-405; XTEST ctrl+q sent during original testing but no exit observed; the earlier "key went to WM focus" explanation is discarded — XTEST modifier combos were later proven to reach the port app) | Verified | Port bug found+fixed live: `app.quit()`'s close events were swallowed by close→hide (window hid, process lived); fixed with `quitting` flag (src/main/app.ts:151,199); retest: XTEST ctrl+q → process exits 0, `_NET_CLIENT_LIST` empty |
| F-17 | Close button → hide, process stays alive | Partial (process-alive-after-close attempts Verified via ps; true unmapping Unverified-live: synthetic WM_DELETE undeliverable) | Partial | Hide-on-close handler behavior observed live during the F-16 bug episode (window unmapped, process resident); WM-originated close undeliverable in this session (synthetic WM_DELETE ignored by mutter; Alt+F4 XTEST combo produces no WM action) — same limitation as original |
| F-18 | 2 s poll of running states (any/kiosk/normal per app) | Verified (source :296-330; proc baseline docs/evidence/proc-utils-selftest-baseline.txt) | Verified | `launcher:state` pushes drive live dots; scan output diff-identical to baseline (see F-21) |
| F-19 | Re-present when all targets gone then return (hidden window) | Blocked live (user's Brave keeps any_target true forever) | Unverified | Re-present edge (any_target true→false) unreachable live while user's Brave runs; re-present-on-activation path Verified via F-01; code path src/main/app.ts poll worker |
| F-20 | Monitor: D-Bus AntiMicroX set switching (0 nav / 1 blank), level-triggered (re-discover device each poll, read `getActiveSetNumber`, correct mismatches) | Verified against fake service at dbf0a4c (docs/evidence/antimicrox-call-baseline.log + profile-monitor-baseline.log); aad85ce rewrites to level-triggered | Partial | Level-triggered rewrite ported faithfully from aad85ce (src/main/monitor.ts); 5 unit tests green incl. power-cycle/re-discovery and D-Bus failure paths; old fake-service baseline predates the rewrite — live re-run pending |
| F-21 | proc-selftest CLI output parity (aad85ce keys: `pass_through`, `eglantine`) | Verified (baseline regenerated from the aad85ce reference tree, diff-clean) | Verified | Live parity green 2027-01-01: port selftest output == Python aad85ce output on live /proc (test/selftest.test.ts, whole suite green); baseline docs/evidence/proc-utils-selftest-baseline.txt regenerated |
| F-22 | Toast UI: bottom-center dark pill, × dismiss, ~2 s, queued | Verified (baseline-toast-*.png) | Verified | Pill + × visible in electron-launch-toast.png / electron-youtube-guard.png; color approximation per delta 5 |
| F-23 | Log/stderr message parity (monitor + launcher warnings) | Verified (baseline logs) | Verified | Live stderr lines match originals (`no icon found`, `failed to launch`, monitor `gamepad-profile-monitor LEVEL:` with python-style timestamps) |
| F-24 | Bundle icons/ + wallpaper assets | Verified (icons present in source tree) | Verified | Bundled icons used live (youtube.png real icon; placeholder.svg fallback); icons/eglantine.png bundled from aad85ce and confirmed as the live tile icon source (CDP, 2027-01-01) |

## Recorded intentional deltas

1. **Colors**: GTK `@accent_*`/`@success_color` resolved to measured hex
   (#2190a4 / #007184 / #007c3d) and hardcoded in the port; original would
   follow the system theme, port will not. (analysis.md §3.4)
2. **Placeholder icon**: bundled SVG instead of GTK icon-theme lookup.
3. **Header bar**: WM-drawn titlebar instead of Adw.HeaderBar CSD; title +
   close button semantics preserved.
4. **README "Escape hides"**: not implemented in either (source has no Escape
   handler); README contradiction logged in analysis.md §1.1.
5. **Toast surface**: port pill uses `rgba(45,45,45,0.95)` as a visual
   approximation of the GTK pill; toast wordings match the source strings
   exactly (verified live for launch-failure and duplicate-guard toasts).
6. **Launch flag**: on this GNOME/XWayland session the port must be launched
   with `--ozone-platform=x11` for X11-tool-based verification (title state,
   XTEST keys, portal screenshots); without the flag the app runs but the
   X11 verification tooling cannot see it.

## Port bugs found and fixed during verification (parity fixes, not deltas)

1. **D-Bus call signature** (src/main/monitor.ts:65-68): `setActiveSetNumber`
   was sent with signature `"(i)"`, producing
   `D-Bus call to AntiMicroX failed (expecting an array for signature '(i)'
   (got number))` on every cycle. Fixed to signature `"i"` with body
   `[setNumber]` (Gio convention: the parameter list is the tuple; on the wire
   each argument keeps its own type). Verified live against the fake service.
2. **Quit swallowed by close→hide** (src/main/app.ts:147-154,197-201):
   `app.quit()` emits window `close` events; the hide-on-close handler
   `preventDefault()`ed them, converting Ctrl+Q into a hide (window unmapped,
   process alive). The original GTK app destroys its window on programmatic
   quit, so Ctrl+Q exits there. Fixed with a module-level `quitting` flag
   bypassing the hide during quit. Verified live: Ctrl+Q now exits with 0.
3. **Icon fallback chain** (src/main/app.ts:95-98): `resolveIconFile` used
   `else if` for the iconNames pass, so a tile with both `iconBase` and
   `iconNames` whose local `<base>.*` file was missing never tried the
   iconNames candidates. Python's `load_icon_image` chain falls through
   unconditionally. Changed `else if` → `if` (needed for the Eglantine tile:
   bundled `icons/eglantine.png` first, `dev.eglantine.eglantine` desktop
   entry second). Verified live 2027-01-01: eglantine tile icon src = bundled
   icons/eglantine.png (CDP), no placeholder warning in stderr.

## Environment limitations affecting verification

- XTEST pointer injection and synthetic WM_DELETE do not reach XWayland
  surfaces in this session (analysis.md §2) → F-12/F-16/F-17 original-side
  live verification impossible; port-side verification uses main-process APIs
  and XTEST keyboard events (which do deliver, modifiers included).
- Alt+F4 sent via XTEST produces no observable WM action in this session
  (Ctrl combos demonstrably reach the app), so the WM close-button path stays
  Unverified-live on both sides.
- No root → no xvfb/xdotool for alternate input paths.
- Real Brave running → F-19 blocked live on original, Unverified-live on port.
- The monitor role without `--ozone-platform=x11` prints a harmless
  `--ozone-platform=wayland is not compatible with Vulkan` ERROR line (no
  window in that role).