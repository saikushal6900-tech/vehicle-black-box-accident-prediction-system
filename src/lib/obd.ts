// Real ECU link: talks OBD-II / CAN to an ELM327-class adapter plugged into the
// car's diagnostic port, over Web Serial (USB/Bluetooth serial) or Web Bluetooth
// (BLE dongles). Decoded PIDs are turned into dashboard Frames.
import { rowToFrame } from "./importLog";
import { initialFrame, type Frame } from "./telemetry";

export type EcuStatus = "idle" | "connecting" | "live" | "error" | "closed";
export type EcuTransport = "serial" | "bluetooth";
export type EcuLink = { close: () => Promise<void> | void };

type Pid = { pid: string; field: string; decode: (b: number[]) => number | undefined };

// Standard SAE J1979 mode-01 PIDs.
const PIDS: Pid[] = [
  { pid: "0D", field: "speed_kmh", decode: (b) => b[0] },
  {
    pid: "0C",
    field: "rpm",
    decode: (b) => (b[0] !== undefined && b[1] !== undefined ? (b[0] * 256 + b[1]) / 4 : undefined),
  },
  {
    pid: "11",
    field: "throttle_pct",
    decode: (b) => (b[0] !== undefined ? (b[0] * 100) / 255 : undefined),
  },
  {
    pid: "05",
    field: "engine_temp_c",
    decode: (b) => (b[0] !== undefined ? b[0] - 40 : undefined),
  },
  {
    pid: "2F",
    field: "fuel_pct",
    decode: (b) => (b[0] !== undefined ? (b[0] * 100) / 255 : undefined),
  },
  {
    pid: "42",
    field: "battery_v",
    decode: (b) =>
      b[0] !== undefined && b[1] !== undefined ? (b[0] * 256 + b[1]) / 1000 : undefined,
  },
  // Brake pedal is not a standard PID; many ECUs expose it on 0x45 (relative
  // throttle) inverse or a manufacturer PID, so it is derived below instead.
];

const INIT = ["ATZ", "ATE0", "ATL0", "ATS0", "ATH0", "ATSP0"];

/** Decode an ELM327 text reply for mode 01 into data bytes. */
function decodeReply(text: string, pid: string): number[] | undefined {
  const clean = text
    .replace(/[\r\n>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
  if (!clean || clean.includes("NO DATA") || clean.includes("UNABLE") || clean.includes("ERROR"))
    return undefined;
  const hex = clean.split(" ").filter((t) => /^[0-9A-F]{2}$/.test(t));
  const i = hex.findIndex((h, n) => h === "41" && hex[n + 1] === pid);
  if (i < 0) return undefined;
  return hex.slice(i + 2).map((h) => parseInt(h, 16));
}

type Channel = {
  send: (cmd: string) => Promise<void>;
  onData: (cb: (chunk: string) => void) => void;
  close: () => Promise<void>;
};

interface SerialPortLike {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
}

interface BluetoothGATTCharacteristicLike {
  startNotifications: () => Promise<BluetoothGATTCharacteristicLike>;
  stopNotifications: () => Promise<BluetoothGATTCharacteristicLike>;
  writeValueWithoutResponse: (data: BufferSource) => Promise<void>;
  addEventListener: (type: string, listener: (event: Event) => void) => void;
  value?: DataView;
}

interface BluetoothGATTServiceLike {
  getCharacteristic: (characteristic: string | number) => Promise<BluetoothGATTCharacteristicLike>;
}

interface BluetoothDeviceLike {
  gatt?: {
    connect: () => Promise<{
      getPrimaryService: (service: string | number) => Promise<BluetoothGATTServiceLike>;
      disconnect: () => void;
    }>;
  };
}

async function openSerial(): Promise<Channel> {
  const nav = navigator as Navigator & {
    serial?: { requestPort: () => Promise<SerialPortLike> };
  };
  if (!nav.serial)
    throw new Error(
      "This browser has no Web Serial support — use Chrome or Edge on desktop, or pick the Bluetooth option.",
    );
  const port = await nav.serial.requestPort();
  await port.open({ baudRate: 38400 });
  const encoder = new TextEncoder();
  const writer = port.writable.getWriter();
  const reader = port.readable.getReader();
  const state: { listener: ((c: string) => void) | null } = { listener: null };
  let stopped = false;
  const decoder = new TextDecoder();
  void (async () => {
    while (!stopped) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value && state.listener) state.listener(decoder.decode(value));
    }
  })();
  return {
    send: async (cmd) => {
      await writer.write(encoder.encode(cmd + "\r"));
    },
    onData: (cb) => {
      state.listener = cb;
    },
    close: async () => {
      stopped = true;
      try {
        await reader.cancel();
      } catch {
        /* already closed */
      }
      try {
        writer.releaseLock();
      } catch {
        /* noop */
      }
      await port.close().catch(() => undefined);
    },
  };
}

// Service/characteristic pairs used by the common BLE ELM327 clones.
const BLE_PROFILES = [
  { service: 0xfff0, write: 0xfff2, notify: 0xfff1 },
  { service: 0xffe0, write: 0xffe1, notify: 0xffe1 },
  {
    service: "6e400001-b5a3-f393-e0a9-e50e24dcca9e",
    write: "6e400002-b5a3-f393-e0a9-e50e24dcca9e",
    notify: "6e400003-b5a3-f393-e0a9-e50e24dcca9e",
  },
] as const;

async function openBluetooth(): Promise<Channel> {
  const nav = navigator as Navigator & {
    bluetooth?: {
      requestDevice: (options: {
        acceptAllDevices?: boolean;
        optionalServices?: readonly (string | number)[];
      }) => Promise<BluetoothDeviceLike>;
    };
  };
  if (!nav.bluetooth)
    throw new Error(
      "This browser has no Web Bluetooth support — use Chrome or Edge, or connect the adapter over USB.",
    );
  const device = await nav.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: BLE_PROFILES.map((p) => p.service),
  });
  if (!device.gatt) throw new Error("GATT server is not available on this device.");
  const server = await device.gatt.connect();
  let write: BluetoothGATTCharacteristicLike | null = null;
  let notify: BluetoothGATTCharacteristicLike | null = null;
  for (const p of BLE_PROFILES) {
    try {
      const svc = await server.getPrimaryService(p.service);
      write = await svc.getCharacteristic(p.write);
      notify = await svc.getCharacteristic(p.notify);
      break;
    } catch {
      /* try next profile */
    }
  }
  if (!write || !notify)
    throw new Error("That Bluetooth device does not expose a known OBD-II serial service.");
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const state: { listener: ((c: string) => void) | null } = { listener: null };
  await notify.startNotifications();
  notify.addEventListener("characteristicvaluechanged", (e: Event) => {
    const target = e.target as BluetoothGATTCharacteristicLike | null;
    if (target?.value) {
      state.listener?.(decoder.decode(target.value));
    }
  });
  return {
    send: async (cmd) => {
      if (write) await write.writeValueWithoutResponse(encoder.encode(cmd + "\r"));
    },
    onData: (cb) => {
      state.listener = cb;
    },
    close: async () => {
      try {
        if (notify) await notify.stopNotifications();
      } catch {
        /* noop */
      }
      server.disconnect();
    },
  };
}

/** Connect to the car's OBD-II port and stream decoded Frames. */
export async function connectEcu(
  transport: EcuTransport,
  onFrame: (f: Frame) => void,
  onStatus: (s: EcuStatus, detail?: string) => void,
): Promise<EcuLink> {
  onStatus("connecting", "Waiting for you to pick the adapter…");
  let channel: Channel;
  try {
    channel = transport === "serial" ? await openSerial() : await openBluetooth();
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Could not open the adapter.";
    onStatus("error", msg);
    throw err;
  }

  let buffer = "";
  let resolvePrompt: ((s: string) => void) | null = null;
  channel.onData((chunk) => {
    buffer += chunk;
    if (buffer.includes(">")) {
      const reply = buffer;
      buffer = "";
      resolvePrompt?.(reply);
      resolvePrompt = null;
    }
  });

  const ask = (cmd: string, timeoutMs = 4000) =>
    new Promise<string>((resolve) => {
      const timer = setTimeout(() => {
        resolvePrompt = null;
        resolve("");
      }, timeoutMs);
      resolvePrompt = (s) => {
        clearTimeout(timer);
        resolve(s);
      };
      void channel.send(cmd);
    });

  for (const cmd of INIT) await ask(cmd, 3000);

  let stopped = false;
  let prev: Frame = initialFrame();
  let i = 0;
  const t0 = Date.now();
  onStatus("live", "Reading live OBD-II data from the vehicle.");

  void (async () => {
    while (!stopped) {
      const row: Record<string, number> = { time_s: (Date.now() - t0) / 1000 };
      for (const p of PIDS) {
        if (stopped) return;
        const bytes = decodeReply(await ask("01" + p.pid), p.pid);
        if (!bytes) continue;
        const v = p.decode(bytes);
        if (v !== undefined && Number.isFinite(v)) row[p.field] = v;
      }
      if (stopped) return;
      const speed = row["speed_kmh"] ?? prev.speed;
      const dt = Math.max(0.05, (row["time_s"] ?? 0) - prev.t);
      const decel = (prev.speed - speed) / 3.6 / dt / 9.81; // g of deceleration
      // No standard brake PID: infer pedal effort from closed throttle + decel.
      row["brake_pct"] =
        decel > 0.02 && (row["throttle_pct"] ?? 0) < 5 ? Math.min(100, decel * 120) : 0;
      const f = rowToFrame(row, prev, i++);
      prev = f;
      onFrame(f);
    }
  })();

  return {
    close: async () => {
      stopped = true;
      await channel.close();
      onStatus("idle");
    },
  };
}
