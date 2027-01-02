// Port of proc_utils.py: single-pass /proc scan with the exact same
// comm/cmdline semantics (comm trimmed+lowercased, cmdline NUL-split,
// empty cmdline for kernel threads, unreadable pids skipped silently).
import * as fs from "node:fs";
import * as path from "node:path";
import {
  BRAVE_NAMES,
  EGLANTINE_NAMES,
  KODI_NAMES,
  STEAM_NAMES,
  YOUTUBE_PROFILE_MARKER,
} from "../shared/config";

export interface ScanStatus {
  kodi: boolean;
  steam: boolean;
  youtube: boolean;
  brave: boolean;
  eglantine: boolean;
  pass_through: boolean;
  any_target: boolean;
}

interface ProcInfo {
  comm: string;
  cmdline: string[];
}

const STEAM_SET = new Set<string>(STEAM_NAMES);
const KODI_SET = new Set<string>(KODI_NAMES);
const BRAVE_SET = new Set<string>(BRAVE_NAMES);
const EGLANTINE_SET = new Set<string>(EGLANTINE_NAMES);

/** Iterate /proc entries the way proc_utils._iter_procs does. */
export function iterProcs(root = "/proc"): ProcInfo[] {
  const out: ProcInfo[] = [];
  let entries: string[];
  try {
    entries = fs.readdirSync(root);
  } catch {
    return out;
  }
  for (const pid of entries) {
    if (!/^\d+$/.test(pid)) continue;
    let comm: string;
    try {
      comm = fs.readFileSync(path.join(root, pid, "comm"), "utf8");
    } catch {
      // FileNotFoundError / ProcessLookupError / PermissionError
      continue;
    }
    comm = comm.trim().toLowerCase();
    let cmdline: string[] = [];
    try {
      const raw = fs.readFileSync(path.join(root, pid, "cmdline"));
      if (raw.length > 0) {
        cmdline = raw.toString("utf8").replace(/\0+$/, "").split("\0");
      }
    } catch {
      cmdline = [];
    }
    out.push({ comm, cmdline });
  }
  return out;
}

export function isAnyRunning(names: readonly string[], root = "/proc"): boolean {
  const set = new Set(names);
  return iterProcs(root).some((p) => set.has(p.comm));
}

/** The condition that should suspend (blank) the AntiMicroX profile: Steam,
 *  Kodi or Eglantine all have native controller support, so the gamepad
 *  should pass straight through to them. */
export function passThroughAppsRunning(root = "/proc"): boolean {
  return iterProcs(root).some(
    (p) => STEAM_SET.has(p.comm) || KODI_SET.has(p.comm) || EGLANTINE_SET.has(p.comm),
  );
}

export function youtubeKioskRunning(root = "/proc"): boolean {
  return iterProcs(root).some(
    (p) => BRAVE_SET.has(p.comm) && p.cmdline.some((a) => a.includes(YOUTUBE_PROFILE_MARKER)),
  );
}

export function braveNormalRunning(root = "/proc"): boolean {
  return iterProcs(root).some(
    (p) => BRAVE_SET.has(p.comm) && !p.cmdline.some((a) => a.includes(YOUTUBE_PROFILE_MARKER)),
  );
}

export function braveRunningAny(root = "/proc"): boolean {
  return iterProcs(root).some((p) => BRAVE_SET.has(p.comm));
}

export function anyTargetAppRunning(root = "/proc"): boolean {
  return iterProcs(root).some(
    (p) =>
      STEAM_SET.has(p.comm) ||
      KODI_SET.has(p.comm) ||
      EGLANTINE_SET.has(p.comm) ||
      BRAVE_SET.has(p.comm),
  );
}

/** Single pass, same elif chain and key order as proc_utils.scan_status. */
export function scanStatus(root = "/proc"): ScanStatus {
  let steam = false;
  let kodi = false;
  let youtube = false;
  let brave = false;
  let eglantine = false;
  for (const { comm, cmdline } of iterProcs(root)) {
    if (STEAM_SET.has(comm)) {
      steam = true;
    } else if (KODI_SET.has(comm)) {
      kodi = true;
    } else if (EGLANTINE_SET.has(comm)) {
      eglantine = true;
    } else if (BRAVE_SET.has(comm)) {
      if (cmdline.some((a) => a.includes(YOUTUBE_PROFILE_MARKER))) {
        youtube = true;
      } else {
        brave = true;
      }
    }
  }
  return {
    kodi,
    steam,
    youtube,
    brave,
    eglantine,
    // Apps whose native controller support means the gamepad should pass
    // straight through to them (AntiMicroX gets blanked).
    pass_through: steam || kodi || eglantine,
    any_target: steam || kodi || youtube || brave || eglantine,
  };
}