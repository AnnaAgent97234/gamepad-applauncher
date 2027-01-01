import { test } from "node:test";
import * as assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { formatStatusDict, selftestLines } from "../src/main/selftest";
import { scanStatus } from "../src/main/procScan";

const PY_PROC_UTILS = path.join(
  os.homedir(),
  "dev",
  "gamepad-applauncher-src",
  "proc_utils.py",
);

test("formatStatusDict reproduces the Python dict repr", () => {
  assert.equal(
    formatStatusDict({
      kodi: false,
      steam: false,
      youtube: false,
      brave: false,
      steam_or_kodi: false,
      any_target: false,
    }),
    "{'kodi': False, 'steam': False, 'youtube': False, 'brave': False, 'steam_or_kodi': False, 'any_target': False}",
  );
  assert.equal(
    formatStatusDict({
      kodi: true,
      steam: false,
      youtube: true,
      brave: false,
      steam_or_kodi: true,
      any_target: true,
    }),
    "{'kodi': True, 'steam': False, 'youtube': True, 'brave': False, 'steam_or_kodi': True, 'any_target': True}",
  );
});

test("selftest lines have the exact golden shape", () => {
  const allFalse = () =>
    ({
      kodi: false,
      steam: false,
      youtube: false,
      brave: false,
      steam_or_kodi: false,
      any_target: false,
    }) as const;
  // root does not exist -> every probe sees no processes (deterministic).
  const lines = selftestLines(allFalse, "/nonexistent-proc-root");
  assert.deepEqual(lines, [
    "Steam running       : False",
    "Kodi running         : False",
    "Brave (any) running   : False",
    "  - YouTube-TV kiosk  : False",
    "  - normal Brave      : False",
    "",
    "steam_or_kodi_running() [suspends AntiMicroX] : False",
    "any_target_app_running() [keeps launcher hidden] : False",
    "",
    "scan_status() [single-pass, used by the hot poll loops]:",
    "  {'kodi': False, 'steam': False, 'youtube': False, 'brave': False, 'steam_or_kodi': False, 'any_target': False}",
  ]);
});

test("live parity with python3 proc_utils.py selftest", (t) => {
  if (!fs.existsSync(PY_PROC_UTILS)) {
    t.skip("reference source tree not present");
    return;
  }
  const run = (): string => execFileSync("python3", [PY_PROC_UTILS], { encoding: "utf8" });
  const before = run();
  const port = selftestLines(() => scanStatus()).join("\n") + "\n";
  const after = run();
  if (before !== after) {
    // /proc changed under us (a target app started/stopped); parity of a
    // moving target is not assertable. Format parity is covered above.
    t.diagnostic("proc state changed during the run - skipping live parity assert");
    return;
  }
  assert.equal(port, before);
});