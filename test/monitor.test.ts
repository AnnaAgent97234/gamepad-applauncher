import { test } from "node:test";
import * as assert from "node:assert/strict";
import { ProfileMonitor, type AmxClient, type LogLevel } from "../src/main/monitor";
import type { ScanStatus } from "../src/main/procScan";

function status(steamOrKodi: boolean): ScanStatus {
  return {
    kodi: steamOrKodi,
    steam: false,
    youtube: false,
    brave: false,
    steam_or_kodi: steamOrKodi,
    any_target: steamOrKodi,
  };
}

class FakeClient implements AmxClient {
  readonly setCalls: Array<[string, number]> = [];
  readonly discovered: string[] = [];
  failSet = false;

  constructor(private readonly successAt: number | null) {}

  async getSDLName(objectPath: string): Promise<string> {
    this.discovered.push(objectPath);
    const index = Number(objectPath.slice("/InputDevice/".length));
    if (this.successAt !== null && index === this.successAt) {
      return "Fake Xbox Controller";
    }
    throw new Error(`no device at ${objectPath}`);
  }

  async setActiveSetNumber(objectPath: string, setNumber: number): Promise<void> {
    this.setCalls.push([objectPath, setNumber]);
    if (this.failSet) throw new Error("boom");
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

test("initial sync: discovers at index N, switches to Set 1, edge-triggered", async () => {
  const client = new FakeClient(2);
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
    "INFO: Steam/Kodi no longer running -> AntiMicroX switched to Set 1 (navigation)",
  ]);
  // Same state again: no new D-Bus set call (edge-triggered).
  await h.monitor.tickOnce();
  assert.deepEqual(client.setCalls, [["/InputDevice/2", 0]]);
});

test("edges: kodi appears -> Set 2, gone -> Set 1", async () => {
  const client = new FakeClient(0);
  const h = harness(client);
  await h.monitor.tickOnce();
  h.setSuspended(true);
  await h.monitor.tickOnce();
  assert.deepEqual(client.setCalls, [
    ["/InputDevice/0", 0],
    ["/InputDevice/0", 1],
  ]);
  assert.equal(
    h.logs.at(-1),
    "INFO: Steam/Kodi detected -> AntiMicroX switched to Set 2 (blank)",
  );
  h.setSuspended(false);
  await h.monitor.tickOnce();
  assert.deepEqual(client.setCalls.at(-1), ["/InputDevice/0", 0]);
  assert.equal(
    h.logs.at(-1),
    "INFO: Steam/Kodi no longer running -> AntiMicroX switched to Set 1 (navigation)",
  );
});

test("set failure: warns, re-discovers next cycle, retries", async () => {
  const client = new FakeClient(0);
  client.failSet = true;
  const h = harness(client);
  await h.monitor.tickOnce();
  assert.deepEqual(h.logs, [
    "INFO: Found controller at /InputDevice/0: Fake Xbox Controller",
    "WARNING: D-Bus call to AntiMicroX failed (boom) - will re-discover the device",
  ]);
  // last_state stays unknown, so the next tick retries discovery too.
  // successAt=0 means the first probe succeeds every cycle: 1 probe per tick.
  await h.monitor.tickOnce();
  assert.equal(client.discovered.length, 2);
  assert.equal(client.setCalls.length, 2);
  assert.equal(h.logs.length, 4); // found + failed, twice
});

test("no controller: warns with exact wording, no set call, keeps retrying", async () => {
  const client = new FakeClient(null);
  const h = harness(client);
  await h.monitor.tickOnce();
  assert.deepEqual(client.setCalls, []);
  assert.deepEqual(h.logs, [
    "WARNING: No AntiMicroX controller found on D-Bus yet (is antimicrox running and is the gamepad connected?)",
  ]);
  await h.monitor.tickOnce();
  assert.equal(client.discovered.length, 10); // MAX_DEVICE_PROBE twice
  assert.equal(h.logs.length, 2);
});