import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  anyTargetAppRunning,
  braveNormalRunning,
  braveRunningAny,
  iterProcs,
  isAnyRunning,
  scanStatus,
  passThroughAppsRunning,
  youtubeKioskRunning,
} from "../src/main/procScan";

function makeProc(root: string, pid: string, comm: string, cmdline: string[] | null): void {
  const dir = path.join(root, pid);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "comm"), `${comm}\n`);
  if (cmdline === null) {
    fs.writeFileSync(path.join(dir, "cmdline"), Buffer.alloc(0));
  } else {
    fs.writeFileSync(path.join(dir, "cmdline"), Buffer.from(`${cmdline.join("\0")}\0`));
  }
}

function makeRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "procscan-"));
}

test("iterProcs: digits-only pids, comm trim+lower, cmdline NUL-split, kernel threads", () => {
  const root = makeRoot();
  makeProc(root, "100", "kodi.bin\n", ["kodi.bin"]);
  makeProc(root, "200", "  BRAVE  \n", ["brave", "--flag"]);
  makeProc(root, "300", "brave\n", null); // kernel thread: empty cmdline
  fs.mkdirSync(path.join(root, "notes.txt")); // non-digit dir skipped
  fs.mkdirSync(path.join(root, "999x")); // non-digit dir skipped
  const procs = iterProcs(root);
  assert.deepEqual(procs.map((p) => p.comm).sort(), ["brave", "brave", "kodi.bin"]);
  const brave = procs.find((p) => p.comm === "brave" && p.cmdline.length > 0);
  assert.deepEqual(brave?.cmdline, ["brave", "--flag"]);
  const kernelThread = procs.find((p) => p.cmdline.length === 0);
  assert.equal(kernelThread?.comm, "brave");
});

test("scanStatus: full fixture matches per-app classification", () => {
  const root = makeRoot();
  makeProc(root, "100", "kodi.bin\n", ["kodi.bin"]);
  makeProc(root, "200", "brave\n", ["brave", "--user-data-dir=/home/x/BraveYouTubeTV", "--kiosk"]);
  makeProc(root, "300", "brave-browser\n", ["brave-browser"]);
  makeProc(root, "400", "steam\n", ["steam"]);
  makeProc(root, "500", "eglantine-linux\n", ["./eglantine-linux-x86_64-pgo.AppImage"]);
  const status = scanStatus(root);
  assert.deepEqual(status, {
    kodi: true,
    steam: true,
    youtube: true,
    brave: true,
    eglantine: true,
    pass_through: true,
    any_target: true,
  });
  assert.equal(isAnyRunning(["kodi.bin", "kodi-standalone"], root), true);
  assert.equal(passThroughAppsRunning(root), true);
  assert.equal(youtubeKioskRunning(root), true);
  assert.equal(braveNormalRunning(root), true);
  assert.equal(braveRunningAny(root), true);
  assert.equal(anyTargetAppRunning(root), true);
});

test("scanStatus: eglantine alone passes through", () => {
  const root = makeRoot();
  makeProc(root, "500", "eglantine\n", ["./eglantine-linux-x86_64-pgo.AppImage"]);
  assert.deepEqual(scanStatus(root), {
    kodi: false,
    steam: false,
    youtube: false,
    brave: false,
    eglantine: true,
    pass_through: true,
    any_target: true,
  });
});

test("scanStatus: kiosk-only brave is youtube, not brave", () => {
  const root = makeRoot();
  makeProc(root, "200", "brave\n", ["brave", "--user-data-dir=/x/BraveYouTubeTV"]);
  const status = scanStatus(root);
  assert.equal(status.youtube, true);
  assert.equal(status.brave, false);
  assert.equal(braveNormalRunning(root), false);
  assert.equal(braveRunningAny(root), true);
});

test("scanStatus: normal brave alone is any_target, not pass_through", () => {
  const root = makeRoot();
  makeProc(root, "200", "brave\n", ["brave", "--user-data-dir=/home/x/Brave"]);
  assert.deepEqual(scanStatus(root), {
    kodi: false,
    steam: false,
    youtube: false,
    brave: true,
    eglantine: false,
    pass_through: false,
    any_target: true,
  });
});

test("scanStatus: empty root is all false", () => {
  const root = makeRoot();
  assert.deepEqual(scanStatus(root), {
    kodi: false,
    steam: false,
    youtube: false,
    brave: false,
    eglantine: false,
    pass_through: false,
    any_target: false,
  });
  assert.equal(passThroughAppsRunning(root), false);
  assert.equal(anyTargetAppRunning(root), false);
});