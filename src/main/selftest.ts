// Port of the `python3 proc_utils.py` selftest: identical output lines,
// including the Python dict repr of scan_status().
import { EGLANTINE_NAMES } from "../shared/config";
import {
  anyTargetAppRunning,
  braveNormalRunning,
  braveRunningAny,
  isAnyRunning,
  passThroughAppsRunning,
  scanStatus,
  youtubeKioskRunning,
  type ScanStatus,
} from "./procScan";

// Python renders booleans capitalized; the selftest output must match.
export function pyBool(v: boolean): string {
  return v ? "True" : "False";
}

/** Python dict repr: single quotes, capitalized booleans, source key order. */
export function formatStatusDict(s: ScanStatus): string {
  const parts = [
    `'kodi': ${pyBool(s.kodi)}`,
    `'steam': ${pyBool(s.steam)}`,
    `'youtube': ${pyBool(s.youtube)}`,
    `'brave': ${pyBool(s.brave)}`,
    `'eglantine': ${pyBool(s.eglantine)}`,
    `'pass_through': ${pyBool(s.pass_through)}`,
    `'any_target': ${pyBool(s.any_target)}`,
  ];
  return `{${parts.join(", ")}}`;
}

export function selftestLines(scan: () => ScanStatus, root = "/proc"): string[] {
  const s = scan();
  return [
    `Steam running       : ${pyBool(s.steam)}`,
    `Kodi running         : ${pyBool(s.kodi)}`,
    `Eglantine running    : ${pyBool(isAnyRunning(EGLANTINE_NAMES, root))}`,
    `Brave (any) running   : ${pyBool(braveRunningAny(root))}`,
    `  - YouTube-TV kiosk  : ${pyBool(s.youtube)}`,
    `  - normal Brave      : ${pyBool(braveNormalRunning(root))}`,
    "",
    `pass_through_apps_running() [suspends AntiMicroX] : ${pyBool(passThroughAppsRunning(root))}`,
    `any_target_app_running() [keeps launcher hidden] : ${pyBool(anyTargetAppRunning(root))}`,
    "",
    "scan_status() [single-pass, used by the hot poll loops]:",
    // python: print(" ", scan_status()) -> two spaces before the dict.
    `  ${formatStatusDict(s)}`,
  ];
}

export function runSelftest(): void {
  const lines = selftestLines(() => scanStatus());
  process.stdout.write(lines.join("\n") + "\n");
}