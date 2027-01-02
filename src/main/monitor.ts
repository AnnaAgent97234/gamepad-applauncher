// Port of profile_monitor.py: level-triggered AntiMicroX set switching over
// D-Bus. Every poll reads the gamepad's actual active set and corrects any
// mismatch, so controller power-cycles self-heal. The D-Bus transport sits
// behind the AmxClient seam so the state machine is unit-testable without a
// session bus.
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
  getActiveSetNumber(objectPath: string): Promise<number>;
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

  async getActiveSetNumber(objectPath: string): Promise<number> {
    const body = await this.call(objectPath, "getActiveSetNumber");
    const first = body[0];
    if (typeof first !== "number") throw new Error("unexpected getActiveSetNumber reply");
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
  private deviceWasPresent = false;
  private timer: NodeJS.Timeout | null = null;
  private readonly scan: () => ScanStatus;
  private readonly intervalMs: number;

  constructor(private readonly deps: MonitorDeps) {
    this.scan = deps.scan ?? scanStatus;
    this.intervalMs = deps.intervalMs ?? MONITOR_POLL_INTERVAL_MS;
  }

  async start(): Promise<void> {
    this.deps.log(
      "INFO",
      `Starting - polling every ${this.intervalMs / 1000}s for Steam/Kodi/Eglantine (level-triggered)`,
    );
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
    const suspended = this.scan().pass_through;
    const targetSet = suspended ? SET_BLANK : SET_NAV;

    // Reading the active set doubles as device-presence detection: it
    // (re-)discovers the controller after a power-cycle and reports null
    // whenever the gamepad or AntiMicroX is unreachable.
    const actualSet = await this.getActiveSet();
    const devicePresent = actualSet !== null;

    if (devicePresent && !this.deviceWasPresent) {
      this.deps.log(
        "INFO",
        `Controller (re)connected - AntiMicroX is on ${setLabel(actualSet)}, desired is ${setLabel(targetSet)}`,
      );
    }
    this.deviceWasPresent = devicePresent;

    if (devicePresent && actualSet !== targetSet) {
      if (await this.setActiveSet(targetSet)) {
        this.deps.log(
          "INFO",
          `AntiMicroX corrected ${setLabel(actualSet)} -> ${setLabel(targetSet)} (Steam/Kodi/Eglantine ${
            suspended ? "running" : "not running"
          })`,
        );
      }
      // On a failed D-Bus call we simply retry on the next cycle.
    }
  }

  /** The gamepad's current active set number, or null if unreachable. */
  private async getActiveSet(): Promise<number | null> {
    const index = await this.ensureDevice();
    if (index === null) return null;
    try {
      return await this.deps.client.getActiveSetNumber(`/InputDevice/${index}`);
    } catch (e) {
      this.deps.log(
        "WARNING",
        `D-Bus getActiveSetNumber failed (${errorMessage(e)}) - will re-discover the device`,
      );
      this.deviceIndex = null;
      return null;
    }
  }

  private async setActiveSet(setNumber: number): Promise<boolean> {
    const index = await this.ensureDevice();
    if (index === null) {
      this.deps.log(
        "WARNING",
        "No AntiMicroX controller found on D-Bus yet " +
          "(is antimicrox running and is the gamepad connected?)",
      );
      return false;
    }
    try {
      await this.deps.client.setActiveSetNumber(`/InputDevice/${index}`, setNumber);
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

  /** (Re-)discovers the controller when the index is unknown. Called on
   *  every poll: AntiMicroX unregisters the D-Bus object on disconnect and
   *  registers a fresh one on reconnect, so a power-cycled gamepad is found
   *  again automatically. */
  private async ensureDevice(): Promise<number | null> {
    if (this.deviceIndex !== null) return this.deviceIndex;
    for (let index = 0; index < MAX_DEVICE_PROBE; index++) {
      try {
        const name = await this.deps.client.getSDLName(`/InputDevice/${index}`);
        this.deps.log("INFO", `Found controller at /InputDevice/${index}: ${name}`);
        this.deviceIndex = index;
        return index;
      } catch {
        continue;
      }
    }
    return null;
  }
}

function setLabel(setNumber: number): string {
  if (setNumber === SET_BLANK) return "Set 2 (blank)";
  if (setNumber === SET_NAV) return "Set 1 (navigation)";
  return `Set ${setNumber + 1}`;
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}