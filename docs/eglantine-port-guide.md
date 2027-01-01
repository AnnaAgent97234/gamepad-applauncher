# Porting Eglantine Support and the Controller-Profile Fix to the Electron Port

> **Purpose:** After every step is complete, the Electron port (`migrate/electron`)
> carries the same fifth tile (Eglantine), the same pass-through detection keys
> and the same level-triggered AntiMicroX profile monitor as the Python original
> at commit `aad85ce` (PR #3), with all parity tests green.

## Contents

- [Prerequisites](#prerequisites)
- [Steps](#steps)
  - [1. Sync the Python reference sources](#1-sync-the-python-reference-sources)
  - [2. Extend shared config: APPS, detection names, window size](#2-extend-shared-config-apps-detection-names-window-size)
  - [3. Extend the process scanner](#3-extend-the-process-scanner)
  - [4. Rewrite the profile monitor to level-triggered](#4-rewrite-the-profile-monitor-to-level-triggered)
  - [5. Update the selftest output](#5-update-the-selftest-output)
  - [6. Fix the icon fallback chain](#6-fix-the-icon-fallback-chain)
  - [7. Sync renderer types and bundle the icon](#7-sync-renderer-types-and-bundle-the-icon)
  - [8. Update the parity tests](#8-update-the-parity-tests)
  - [9. Update README and the parity matrix](#9-update-readme-and-the-parity-matrix)
  - [10. Build and run the test suite](#10-build-and-run-the-test-suite)
  - [11. Verify live](#11-verify-live)
- [Optimizations](#optimizations)
- [Safety and maintenance](#safety-and-maintenance)
  - [Troubleshooting](#troubleshooting)
- [Final checklist](#final-checklist)
- [Sources](#sources)

## Prerequisites

- [ ] Hardware: none beyond a Linux desktop session (GNOME/Wayland or X11) for live checks
- [ ] Software and accounts: Node.js + npm (repo toolchain), `python3` (reference selftest parity only), git with access to `origin` (GitHub)
- [ ] Environment: working copies at `~/dev/gamepad-applauncher` (Electron port) and `~/dev/gamepad-applauncher-src` (Python reference); remote `origin/main` reachable
- [ ] Cost and time: no cost; roughly one to two hours including live verification

## Steps

### 1. Sync the Python reference sources

The Electron repo keeps the Python original at its root for parity reference,
and the live selftest-parity test shells out to the reference tree. Both are
pre-PR#3; bring them to `aad85ce` first so every later step has one source of
truth.

```bash
cd ~/dev/gamepad-applauncher
git fetch origin
git checkout origin/main -- launcher.py proc_utils.py profile_monitor.py
cd ~/dev/gamepad-applauncher-src
git fetch origin
git checkout origin/main   # dbf0a4c -> aad85ce; untracked files are kept
```

**Expected:** `grep -c EGLANTINE proc_utils.py` prints a positive count in both
trees; `git -C ~/dev/gamepad-applauncher status --short` lists exactly the
three root `.py` files as modified.

### 2. Extend shared config: APPS, detection names, window size

In `src/shared/config.ts`, add the Eglantine tile after the Brave entry, add
the detection name set, and resize the window for a five-tile row
(5 × 200 px tiles + 4 × 24 px gaps = 1096 px, plus 204 px margin each side).

```ts
export const EGLANTINE_NAMES = ["eglantine", "eglantine-linux"] as const;
```

APPS entry (mirrors `origin/main:launcher.py`):

```ts
{
    id: "eglantine",
    label: "Eglantine",
    iconBase: "eglantine",
    iconNames: ["dev.eglantine.eglantine"],
    command: [path.join(os.homedir(), "Downloads", "eglantine-linux-x86_64-pgo.AppImage")],
},
```

Constants: `WINDOW_WIDTH` 1504, `WINDOW_HEIGHT` 750, `CLAMP_MAX_WIDTH` 1600.

**Expected:** `npm run build` succeeds with the new entry; the APPS array has
five entries in the order kodi, steam, youtube, brave, eglantine.

### 3. Extend the process scanner

In `src/main/procScan.ts`:

- Add `eglantine: boolean` to `ScanStatus` and rename the legacy pass-through
  key to `pass_through` (semantics widen to steam ∨ kodi ∨ eglantine).
- Add `EGLANTINE_SET` handling to the `/proc` elif chain, between Kodi and
  Brave, exactly as `origin/main:proc_utils.py` orders it.
- Rename `steamOrKodiRunning` to `passThroughAppsRunning`
  (steam ∨ kodi ∨ eglantine).
- Include Eglantine in `anyTargetAppRunning` (pass-through ∨ any Brave).

**Expected:** `scanStatus()` returns seven keys — `kodi, steam, youtube,
brave, eglantine, pass_through, any_target` — in that order, matching the
Python dict repr.

### 4. Rewrite the profile monitor to level-triggered

In `src/main/monitor.ts`, replace the edge-triggered logic with the Python
`aad85ce` loop:

- Add `getActiveSetNumber(objectPath: string): Promise<number>` to the
  `AmxClient` interface and implement it in `DbusAmxClient` (call
  `getActiveSetNumber` on the device object, parse the first reply value).
- Each poll: compute the target set from `scan().pass_through`; read the
  actual set via `getActiveSetNumber` (re-discover the device when the index
  is unknown; reset the index and treat the device as absent when the D-Bus
  call fails); if the device is present and the actual set differs from the
  target, call `setActiveSetNumber` and log the correction.
- Drop the `lastState` edge bookkeeping. Log wording, verbatim from
  `origin/main:profile_monitor.py`:
  - startup: `Starting - polling every 2s for Steam/Kodi/Eglantine (level-triggered)`
  - presence transition: `Controller (re)connected - AntiMicroX is on <actual>, desired is <target>`
  - correction: `AntiMicroX corrected <actual> -> <target> (Steam/Kodi/Eglantine running|not running)`
  - `set_label` helper: `Set 2 (blank)` / `Set 1 (navigation)` / `Set N+1`.
- Keep the no-controller cycle silent: probing five device objects without
  logging a warning is the new Python behavior; the old
  "No AntiMicroX controller found" warning only remains inside the set-call
  path.

**Expected:** with a fake AntiMicroX D-Bus service, a gamepad power-cycle no
longer desynchronizes the profile: the next poll re-discovers the device and
corrects the set; unit tests for the new loop pass.

### 5. Update the selftest output

In `src/main/selftest.ts`, mirror the new `proc_utils.py` selftest exactly:

- Add the `Eglantine running    :` line (copy the spacing from the Python
  source verbatim; the colon alignment is part of the parity contract).
- Rename the suspension line to
  `pass_through_apps_running() [suspends AntiMicroX] :`.
- Extend `formatStatusDict` with `eglantine` and `pass_through` in the Python
  key order.

**Expected:** `npm run selftest -- --role=proc-selftest` output is
character-identical to `python3 ~/dev/gamepad-applauncher-src/proc_utils.py`
when no target app changes state mid-run.

### 6. Fix the icon fallback chain

Python's `load_icon_image` tries the local `icons/<base>.*` file first, then
the icon names (system theme, then system files), then the placeholder. The
port's `resolveIconFile` in `src/main/app.ts` is exclusive per field. Make the
iconBase branch fall through to the iconNames lookup when no local file
exists, keeping the existing stderr warnings.

**Expected:** an entry with both `iconBase` and `iconNames` resolves the local
file when present (Eglantine) and falls back to the theme name otherwise
instead of jumping straight to the placeholder.

### 7. Sync renderer types and bundle the icon

- `src/renderer/api.d.ts`: add `eglantine: boolean` and rename the legacy key
  to `pass_through` in the `ScanStatus` interface. The renderer itself needs
  no change: running dots key by tile id, so the new tile wires up
  automatically.
- Copy the icon asset:

```bash
git checkout origin/main -- icons/eglantine.png
```

**Expected:** `icons/eglantine.png` exists (~239 KB) and `tsc` accepts the
renderer types.

### 8. Update the parity tests

Update the four test files to the new contract — never re-pin the old strings:

- `test/configParity.test.ts`: five-entry APPS deepEqual (Eglantine last),
  window constants 1504/750, `EGLANTINE_NAMES`.
- `test/procScan.test.ts`: fixture with an Eglantine process (comm
  `eglantine-linux`), `pass_through` key, `passThroughAppsRunning` assertions.
- `test/monitor.test.ts`: `FakeClient` gains `getActiveSetNumber`; rewrite the
  four tests for level-triggered semantics (read every tick, correct only on
  mismatch, silent when no controller, re-discovery after failure).
- `test/selftest.test.ts`: golden lines and dict repr with the new keys and
  the Eglantine line.

**Expected:** `npm test` builds and every test file passes.

### 9. Update README and the parity matrix

- `README.md`: five tiles (add Eglantine), window 1504×750, pass-through
  wording "Steam, Kodi or Eglantine running?", prerequisites line for the
  AppImage, optional-icons line for `icons/eglantine.*` — mirroring the
  `aad85ce` README changes adapted to the Electron port.
- `docs/parity-matrix.md`: update F-02 (window 1504×750), F-06 (five tiles),
  F-20 (level-triggered monitor), F-21 (selftest keys); add the Eglantine
  tile/pass-through row with honest verification statuses.

**Expected:** no remaining "four tiles" or legacy-size claims in either file.

### 10. Build and run the test suite

```bash
cd ~/dev/gamepad-applauncher
npm run build
npm test
```

**Expected:** both commands exit 0; the test count grows or stays (no test
deleted without replacement).

### 11. Verify live

```bash
# launcher: five tiles, Eglantine icon resolves, dots work
npm start -- --ozone-platform=x11

# monitor role against a fake AntiMicroX D-Bus service (or real one):
npm run monitor -- --role=monitor

# selftest parity against the reference tree:
npm run selftest -- --role=proc-selftest
```

**Expected:** the window shows one centered row of five circular tiles
(kodi, steam, youtube, brave, eglantine) with the Eglantine PNG icon and no
`no eglantine.* file found` stderr line; the monitor logs the level-triggered
startup line and corrects set mismatches; the selftest output matches the
reference `proc_utils.py` output.

## Optimizations

- **Single `/proc` pass per consumer:** `scan_status()` returns every flag in
  one scan; the launcher poll worker and the monitor read the dict instead of
  calling per-app helpers. Keep new consumers on `scanStatus()` for the same
  reason (the Python docstring at `proc_utils.py:99-110` states it).
- **Level-triggered beats edge-triggered for power cycles:** reading the
  actual set every poll makes the monitor self-healing — a controller that was
  powered off mid-suspension is re-discovered and corrected within one cycle,
  which the old edge logic could not do.

## Safety and maintenance

- **Security:** the Eglantine tile spawns an AppImage from `~/Downloads`;
  AppImages are self-contained executables — only point the tile at a
  trusted, checksum-verified file. No secrets are involved anywhere in this
  port.
- **Maintenance:** when the Eglantine AppImage filename changes, update the
  `command` in `src/shared/config.ts` and the README prerequisite line
  together; when AntiMicroX changes its D-Bus interface, re-check all three
  method signatures in `src/main/monitor.ts`.

### Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `[launcher] no eglantine.* file found in …/icons` | icon asset not copied | Re-run `git checkout origin/main -- icons/eglantine.png` (step 7) |
| Live selftest-parity test fails on the Eglantine line | reference tree still pre-PR#3 | Update `~/dev/gamepad-applauncher-src` to `origin/main` (step 1) |
| Monitor never logs "Controller (re)connected" | no AntiMicroX D-Bus service or gamepad off | Start AntiMicroX with a connected gamepad; silent probing is expected without it |
| Window too small for five tiles on a narrow display | clamp width not honored by the WM | `CLAMP_MAX_WIDTH` is declarative in the port; rely on the WM or lower `WINDOW_WIDTH` deliberately and record the delta |

## Final checklist

- [ ] `npm test` exits 0 with the updated parity tests (step 8)
- [ ] `npm run selftest -- --role=proc-selftest` output is identical to the reference `proc_utils.py` output (step 5)
- [ ] Live launcher shows five tiles with the Eglantine icon and no icon stderr warning (step 11)
- [ ] Monitor role logs the level-triggered startup line and corrects a forced set mismatch (step 11)
- [ ] `README.md` and `docs/parity-matrix.md` mention Eglantine and 1504×750 with no legacy claims (step 9)
- [ ] Changes committed on `migrate/electron` (PR #2), no direct push to `main`

## Sources

- Commit `aad85ce` "feat: add Eglantine tile (AppImage launcher) with pass-through controller support (#3)" in `~/dev/gamepad-applauncher` (read via `git show`, retrieved 2027-01-01)
- https://github.com/AnnaAgent97234/gamepad-applauncher/pull/3 (retrieved 2027-01-01)
- https://github.com/AnnaAgent97234/gamepad-applauncher/pull/2 (Electron port branch under review, retrieved 2027-01-01)