import { test } from "node:test";
import * as assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { formatStatusDict, selftestLines } from "../src/main/selftest";
import { scanStatus } from "../src/main/procScan";

/** Local checkout of the Python original used as the parity baseline;
 *  lives under ~/dev or ~/Dev depending on the machine (PR #2 review). */
function findReferenceProcUtils(): string | null {
  for (const dir of ["dev", "Dev"]) {
    const candidate = path.join(
      os.homedir(),
      dir,
      "gamepad-applauncher-src",
      "proc_utils.py",
    );
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

test("formatStatusDict reproduces the Python dict repr", () => {
  assert.equal(
    formatStatusDict({
      kodi: false,
      steam: false,
      youtube: false,
      brave: false,
      eglantine: false,
      pass_through: false,
      any_target: false,
    }),
    "{'kodi': False, 'steam': False, 'youtube': False, 'brave': False, 'eglantine': False, 'pass_through': False, 'any_target': False}",
  );
  assert.equal(
    formatStatusDict({
      kodi: true,
      steam: false,
      youtube: true,
      brave: false,
      eglantine: true,
      pass_through: true,
      any_target: true,
    }),
    "{'kodi': True, 'steam': False, 'youtube': True, 'brave': False, 'eglantine': True, 'pass_through': True, 'any_target': True}",
  );
});

test("selftest lines have the exact golden shape", () => {
  const allFalse = () =>
    ({
      kodi: false,
      steam: false,
      youtube: false,
      brave: false,
      eglantine: false,
      pass_through: false,
      any_target: false,
    }) as const;
  // root does not exist -> every probe sees no processes (deterministic).
  const lines = selftestLines(allFalse, "/nonexistent-proc-root");
  assert.deepEqual(lines, [
    "Steam running       : False",
    "Kodi running         : False",
    "Eglantine running    : False",
    "Brave (any) running   : False",
    "  - YouTube-TV kiosk  : False",
    "  - normal Brave      : False",
    "",
    "pass_through_apps_running() [suspends AntiMicroX] : False",
    "any_target_app_running() [keeps launcher hidden] : False",
    "",
    "scan_status() [single-pass, used by the hot poll loops]:",
    "  {'kodi': False, 'steam': False, 'youtube': False, 'brave': False, 'eglantine': False, 'pass_through': False, 'any_target': False}",
  ]);
});

test("live parity with python3 proc_utils.py selftest", (t) => {
  const reference = findReferenceProcUtils();
  if (reference === null) {
    t.skip("reference source tree not present");
    return;
  }
  const run = (): string => execFileSync("python3", [reference], { encoding: "utf8" });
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