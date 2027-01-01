// Port of profile_monitor.py: edge-triggered AntiMicroX set switching over
// D-Bus. The D-Bus transport sits behind the AmxClient seam so the state
// machine is unit-testable without a session bus.
import { Message, MessageType, sessionBus, type MessageBus } from "dbus-next";
import {
  ANTIMICROX_BUS_NAME,
  ANTIMICROX_IFACE,
  DBUS_CALL_TIMEOUT_MS,
  MAX_DEVICE_PROBE,
  MONITOR_POLL_INTERVAL_MS,
  SET_BLANK,
  SET_NAV,
} from "../shared/config";
import { scanStatus, type ScanStatus } from "./procScan";

export interface AmxClient {
  getSDLName(objectPath: string): Promise<string>;
  setActiveSetNumber(objectPath: string, setNumber: number): Promise<void>;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  const { promise, reject } = Promise.withResolvers<never>();
  const t = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
  t.unref?.();
  return Promise.race([p, promise]);
}

/** Real AntiMicroX client: explicit D-Bus signatures, same wire shape as
 *  Gio.bus.call_sync(name, path, iface, method, Variant("(i)", (n,))). */
export class DbusAmxClient implements AmxClient {
  private readonly bus: MessageBus;

  constructor(bus?: MessageBus) {
    this.bus = bus ?? sessionBus();
  }

  private async call(
    objectPath: string,
    member: string,
    signature?: string,
    body: unknown[] = [],
  ): Promise<unknown[]> {
    const msg = new Message({
      type: MessageType.METHOD_CALL,
      path: objectPath,
      interface: ANTIMICROX_IFACE,
      member,
      destination: ANTIMICROX_BUS_NAME,
      // exactOptionalPropertyTypes: omit the key entirely when unset.
      ...(signature === undefined ? {} : { signature }),
      body,
    });
    const reply = await withTimeout(this.bus.call(msg), DBUS_CALL_TIMEOUT_MS);
    if (reply === null) throw new Error("no reply from AntiMicroX");
    return reply.body;
  }

  async getSDLName(objectPath: string): Promise<string> {
    const body = await this.call(objectPath, "getSDLName");
    const first = body[0];
    if (typeof first !== "string") throw new Error("unexpected getSDLName reply");
    return first;
  }

  async setActiveSetNumber(objectPath: string, setNumber: number): Promise<void> {
    // Gio convention: the parameter list is the tuple; on the wire each arg
    // keeps its own type, so a single int argument is signature "i".
    await this.call(objectPath, "setActiveSetNumber", "i", [setNumber]);
  }
}

export type LogLevel = "INFO" | "WARNING";

export interface MonitorDeps {
  client: AmxClient;
  scan?: () => ScanStatus;
  log: (level: LogLevel, message: string) => void;
  intervalMs?: number;
}

export class ProfileMonitor {
  private deviceIndex: number | null = null;
  // None = unknown yet, forces an initial sync (profile_monitor.py).
  private lastState: boolean | null = null;
  private timer: NodeJS.Timeout | null = null;
  private readonly scan: () => ScanStatus;
  private readonly intervalMs: number;

  constructor(private readonly deps: MonitorDeps) {
    this.scan = deps.scan ?? scanStatus;
    this.intervalMs = deps.intervalMs ?? MONITOR_POLL_INTERVAL_MS;
  }

  async start(): Promise<void> {
    this.deps.log("INFO", `Starting - polling every ${this.intervalMs / 1000}s for Steam/Kodi`);
    await this.tickOnce();
    this.timer = setInterval(() => {
      void this.tickOnce();
    }, this.intervalMs);
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** One poll cycle; exposed for tests. Mirrors the main() while-loop body. */
  async tickOnce(): Promise<void> {
    const suspended = this.scan().steam_or_kodi;
    if (suspended !== this.lastState) {
      const targetSet = suspended ? SET_BLANK : SET_NAV;
      if (await this.setActiveSet(targetSet)) {
        this.deps.log(
          "INFO",
          `Steam/Kodi ${suspended ? "detected" : "no longer running"} -> AntiMicroX switched to ${
            suspended ? "Set 2 (blank)" : "Set 1 (navigation)"
          }`,
        );
        this.lastState = suspended;
      }
      // On failure last_state is left as-is so we keep retrying every loop.
    }
  }

  private async setActiveSet(setNumber: number): Promise<boolean> {
    if (this.deviceIndex === null) {
      this.deviceIndex = await this.discoverDevice();
      if (this.deviceIndex === null) {
        this.deps.log(
          "WARNING",
          "No AntiMicroX controller found on D-Bus yet " +
            "(is antimicrox running and is the gamepad connected?)",
        );
        return false;
      }
    }
    try {
      await this.deps.client.setActiveSetNumber(`/InputDevice/${this.deviceIndex}`, setNumber);
      return true;
    } catch (e) {
      this.deps.log(
        "WARNING",
        `D-Bus call to AntiMicroX failed (${errorMessage(e)}) - will re-discover the device`,
      );
      this.deviceIndex = null;
      return false;
    }
  }

  private async discoverDevice(): Promise<number | null> {
    for (let index = 0; index < MAX_DEVICE_PROBE; index++) {
      try {
        const name = await this.deps.client.getSDLName(`/InputDevice/${index}`);
        this.deps.log("INFO", `Found controller at /InputDevice/${index}: ${name}`);
        return index;
      } catch {
        continue;
      }
    }
    return null;
  }
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}