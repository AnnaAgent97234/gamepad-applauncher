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
| F-01 | Single instance; re-invoke re-presents existing window | Verified (source launcher.py:59-66; GApplication semantics) | Not started | Port: `requestSingleInstanceLock` + `second-instance`; verify in Phase 4 |
| F-02 | Window title "Launcher", default 1280×650 | Verified (source :70-73; baseline-native.png) | Not started | |
| F-03 | Header bar shows title + close button | Verified (baseline-native.png) | Not started | Port uses WM titlebar (frame:true); visual parity checked in Phase 4 |
| F-04 | Wallpaper cover/center background | Verified (source :96-101; baselines) | Not started | |
| F-05 | Scrim alpha(black,0.32) | Verified (source CSS; baseline pixel sample) | Not started | |
| F-06 | FlowBox: 4 tiles kodi,steam,youtube,brave; spacing 24; ≤5/row; centered; single selection | Verified (source :120-190; baseline) | Not started | |
| F-07 | Tile 200×200 circle, alpha(black,0.28), padding 20 | Verified (source CSS; baseline) | Not started | |
| F-08 | Icon 72px; local `icons/<base>.*` → system dirs → placeholder + stderr warning | Verified (source :192-230; baseline) | Not started | Placeholder = bundled SVG (Electron cannot read GTK icon theme): recorded delta |
| F-09 | Tile label bold white, 1.45em, text-shadow | Verified (source CSS; baseline) | Not started | |
| F-10 | Running dot ● green (#007c3d) under running tiles | Verified (source CSS + :296-330; baseline shows dots under kiosk+brave) | Not started | |
| F-11 | Focus/selected ring accent (#007184, 3px, offset -3px); first tile focused on map | Verified (source CSS + :332-346; baseline-native ring) | Not started | |
| F-12 | Click/activate tile → spawn cmd | Partial (source :360-380; toast baselines prove handler wiring; click delivery Unverified-live: XTEST pointer dead in this session) | Not started | Verify on port via real click + main-process spawn in Phase 4 |
| F-13 | youtube guard: kiosk running → toast "<label> is already running" | Verified (source :367; baseline-toast-guard.png) | Not started | |
| F-14 | Spawn failure → toast "Failed to launch <label>: <msg>" + stderr | Verified (source :374; baseline-toast-youtube-fail.png; live youtube-tv.sh missing) | Not started | |
| F-15 | F11 toggles fullscreen | Verified (source :267-270,348-352; live F11 via XTEST keys twice; baseline-fullscreen.png) | Not started | |
| F-16 | Ctrl+Q quits | Unverified-live (source :402-405; XTEST key delivered but app never exited — key went to WM focus, not the XWayland surface) | Not started | Verify on port with real key event in Phase 4 |
| F-17 | Close button → hide, process stays alive | Partial (process-alive-after-close attempts Verified via ps; true unmapping Unverified-live: synthetic WM_DELETE undeliverable) | Not started | Verify hide + `Map State`-equivalent (isVisible) on port in Phase 4 |
| F-18 | 2 s poll of running states (any/kiosk/normal per app) | Verified (source :296-330; proc baseline docs/evidence/proc-utils-selftest-baseline.txt) | Not started | |
| F-19 | Re-present when all targets gone then return (hidden window) | Blocked live (user's Brave keeps any_target true forever) | Not started | Unit test with injected scan on port, Phase 4 |
| F-20 | Monitor: D-Bus AntiMicroX set switching (0 nav / 1 blank), discover-once + retry, first-cycle sync | Verified against fake service (docs/evidence/antimicrox-call-baseline.log + profile-monitor-baseline.log) | Not started | Port test replays same contract in Phase 4 |
| F-21 | proc-selftest CLI output parity | Verified baseline saved (docs/evidence/proc-utils-selftest-baseline.txt) | Not started | |
| F-22 | Toast UI: bottom-center dark pill, × dismiss, ~2 s, queued | Verified (baseline-toast-*.png) | Not started | |
| F-23 | Log/stderr message parity (monitor + launcher warnings) | Verified (baseline logs) | Not started | |
| F-24 | Bundle icons/ + wallpaper assets | Verified (icons present in source tree) | Not started | |

## Recorded intentional deltas

1. **Colors**: GTK `@accent_*`/`@success_color` resolved to measured hex
   (#2190a4 / #007184 / #007c3d) and hardcoded in the port; original would
   follow the system theme, port will not. (analysis.md §3.4)
2. **Placeholder icon**: bundled SVG instead of GTK icon-theme lookup.
3. **Header bar**: WM-drawn titlebar instead of Adw.HeaderBar CSD; title +
   close button semantics preserved.
4. **README "Escape hides"**: not implemented in either (source has no Escape
   handler); README contradiction logged in analysis.md §1.1.

## Environment limitations affecting verification

- XTEST pointer injection and synthetic WM_DELETE do not reach XWayland
  surfaces in this session (analysis.md §2) → F-12/F-16/F-17 original-side
  live verification impossible; port-side verification uses main-process APIs.
- No root → no xvfb/xdotool for alternate input paths.
- Real Brave running → F-19 blocked live on original.