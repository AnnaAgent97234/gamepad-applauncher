import { test } from "node:test";
import * as assert from "node:assert/strict";
import { ProfileMonitor, type AmxClient, type LogLevel } from "../src/main/monitor";
import type { ScanStatus } from "../src/main/procScan";

function status(passThrough: boolean): ScanStatus {
  return {
    kodi: false,
    steam: false,
    youtube: false,
    brave: false,
    eglantine: false,
    pass_through: passThrough,
    any_target: passThrough,
  };
}

class FakeClient implements AmxClient {
  readonly setCalls: Array<[string, number]> = [];
  readonly discovered: string[] = [];
  failSet = false;
  failGet = false;
  devicePresent = true;
  /** The set the "gamepad" is currently on; setActiveSetNumber moves it. */
  activeSet = 0;

  constructor(private readonly successAt: number | null) {}

  async getSDLName(objectPath: string): Promise<string> {
    this.discovered.push(objectPath);
    const index = Number(objectPath.slice("/InputDevice/".length));
    if (this.devicePresent && this.successAt !== null && index === this.successAt) {
      return "Fake Xbox Controller";
    }
    throw new Error(`no device at ${objectPath}`);
  }

  async getActiveSetNumber(objectPath: string): Promise<number> {
    if (!this.devicePresent) throw new Error(`no device at ${objectPath}`);
    if (this.failGet) throw new Error("boom-get");
    return this.activeSet;
  }

  async setActiveSetNumber(objectPath: string, setNumber: number): Promise<void> {
    this.setCalls.push([objectPath, setNumber]);
    if (this.failSet) throw new Error("boom");
    this.activeSet = setNumber;
  }
}

function harness(client: AmxClient): {
  monitor: ProfileMonitor;
  logs: string[];
  setSuspended: (v: boolean) => void;
} {
  const logs: string[] = [];
  let suspended = false;
  const monitor = new ProfileMonitor({
    client,
    scan: () => status(suspended),
    log: (level: LogLevel, message: string) => {
      logs.push(`${level}: ${message}`);
    },
  });
  return { monitor, logs, setSuspended: (v: boolean) => void (suspended = v) };
}

test("initial sync: discovers at index N, corrects a drifted set", async () => {
  const client = new FakeClient(2);
  client.activeSet = 1; // drifted to Set 2 (blank) while nothing runs
  const h = harness(client);
  await h.monitor.tickOnce();
  assert.deepEqual(client.setCalls, [["/InputDevice/2", 0]]);
  assert.deepEqual(client.discovered, [
    "/InputDevice/0",
    "/InputDevice/1",
    "/InputDevice/2",
  ]);
  assert.deepEqual(h.logs, [
    "INFO: Found controller at /InputDevice/2: Fake Xbox Controller",
    "INFO: Controller (re)connected - AntiMicroX is on Set 2 (blank), desired is Set 1 (navigation)",
    "INFO: AntiMicroX corrected Set 2 (blank) -> Set 1 (navigation) (Steam/Kodi/Eglantine not running)",
  ]);
  // Level-triggered: now that actual == target, the next cycle is silent.
  await h.monitor.tickOnce();
  assert.deepEqual(client.setCalls, [["/InputDevice/2", 0]]);
  assert.equal(h.logs.length, 3);
});

test("level-triggered: corrections follow pass_through, silent when aligned", async () => {
  const client = new FakeClient(0);
  const h = harness(client);
  await h.monitor.tickOnce();
  // Already on the desired set: no set call, just the presence announcement.
  assert.deepEqual(client.setCalls, []);
  assert.deepEqual(h.logs, [
    "INFO: Found controller at /InputDevice/0: Fake Xbox Controller",
    "INFO: Controller (re)connected - AntiMicroX is on Set 1 (navigation), desired is Set 1 (navigation)",
  ]);

  h.setSuspended(true);
  await h.monitor.tickOnce();
  assert.deepEqual(client.setCalls.at(-1), ["/InputDevice/0", 1]);
  assert.equal(
    h.logs.at(-1),
    "INFO: AntiMicroX corrected Set 1 (navigation) -> Set 2 (blank) (Steam/Kodi/Eglantine running)",
  );
  await h.monitor.tickOnce(); // aligned again: silent
  assert.equal(client.setCalls.length, 1);

  h.setSuspended(false);
  await h.monitor.tickOnce();
  assert.deepEqual(client.setCalls.at(-1), ["/InputDevice/0", 0]);
  assert.equal(
    h.logs.at(-1),
    "INFO: AntiMicroX corrected Set 2 (blank) -> Set 1 (navigation) (Steam/Kodi/Eglantine not running)",
  );
});

test("set failure: warns, re-discovers and retries next cycle", async () => {
  const client = new FakeClient(0);
  client.failSet = true;
  client.activeSet = 1; // mismatch so a set call is attempted
  const h = harness(client);
  await h.monitor.tickOnce();
  assert.deepEqual(h.logs, [
    "INFO: Found controller at /InputDevice/0: Fake Xbox Controller",
    "INFO: Controller (re)connected - AntiMicroX is on Set 2 (blank), desired is Set 1 (navigation)",
    "WARNING: D-Bus call to AntiMicroX failed (boom) - will re-discover the device",
  ]);
  // A failed set resets the cached index, so the next cycle re-discovers.
  await h.monitor.tickOnce();
  assert.equal(client.setCalls.length, 2);
  assert.equal(client.discovered.length, 2);
  assert.equal(h.logs.length, 5); // found+presence+warn, then found+warn
  assert.equal(
    h.logs.at(-1),
    "WARNING: D-Bus call to AntiMicroX failed (boom) - will re-discover the device",
  );
});

test("get failure: warns, re-discovers the device next cycle", async () => {
  const client = new FakeClient(0);
  client.failGet = true;
  const h = harness(client);
  await h.monitor.tickOnce();
  assert.deepEqual(client.setCalls, []);
  assert.deepEqual(h.logs, [
    "INFO: Found controller at /InputDevice/0: Fake Xbox Controller",
    "WARNING: D-Bus getActiveSetNumber failed (boom-get) - will re-discover the device",
  ]);
  client.failGet = false;
  await h.monitor.tickOnce();
  // Device index was reset, so discovery ran again; now aligned -> silent.
  assert.equal(client.discovered.length, 2);
  assert.deepEqual(client.setCalls, []);
  assert.equal(h.logs.length, 4);
  assert.equal(
    h.logs.at(-1),
    "INFO: Controller (re)connected - AntiMicroX is on Set 1 (navigation), desired is Set 1 (navigation)",
  );
});

test("controller power-cycle: silent while gone, re-discovered on return", async () => {
  const client = new FakeClient(0);
  const h = harness(client);
  await h.monitor.tickOnce();
  assert.equal(h.logs.length, 2); // found + presence

  client.devicePresent = false;
  await h.monitor.tickOnce();
  assert.deepEqual(client.setCalls, []);
  assert.equal(h.logs.length, 3);
  assert.equal(
    h.logs.at(-1),
    "WARNING: D-Bus getActiveSetNumber failed (no device at /InputDevice/0) - will re-discover the device",
  );
  await h.monitor.tickOnce(); // still gone: silent probe loop
  assert.equal(h.logs.length, 3);
  assert.equal(client.discovered.length, 6); // 1 + 0 + MAX_DEVICE_PROBE probes

  client.devicePresent = true;
  await h.monitor.tickOnce();
  assert.equal(client.discovered.length, 7); // re-probed index 0
  assert.equal(h.logs.length, 5);
  assert.equal(h.logs.at(-2), "INFO: Found controller at /InputDevice/0: Fake Xbox Controller");
  assert.equal(
    h.logs.at(-1),
    "INFO: Controller (re)connected - AntiMicroX is on Set 1 (navigation), desired is Set 1 (navigation)",
  );
  assert.deepEqual(client.setCalls, []); // never drifted: nothing to correct
});