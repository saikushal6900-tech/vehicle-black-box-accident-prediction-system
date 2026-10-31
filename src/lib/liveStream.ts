// Live ECU telemetry over a WebSocket. Each message may be a JSON object, an
// array of objects, an NDJSON chunk, or a "key=value,key=value" text line.
import { normalizeSample, rowToFrame } from "./importLog";
import { initialFrame, type Frame } from "./telemetry";

export type LiveStatus = "idle" | "connecting" | "live" | "error" | "closed";

function samplesFromMessage(raw: string): Record<string, number>[] {
  const text = raw.trim();
  if (!text) return [];
  if (text.startsWith("{") || text.startsWith("[")) {
    const out: Record<string, number>[] = [];
    const vehicleSignalKeys = new Set([
      "speed", "speed_kmh", "vehicle_speed", "rpm", "engine_rpm", "throttle", "throttle_pct",
      "brake", "brake_pct", "accel_x_g", "accel_y_g", "yaw_rate_dps", "lat", "latitude", "lon",
      "longitude", "tyre_fl", "tyre_fr", "tyre_rl", "tyre_rr", "tire_fl", "tire_fr", "tire_rl", "tire_rr",
    ]);
    for (const line of text.split(/\r?\n/)) {
      const l = line.trim();
      if (!l) continue;
      try {
        const parsed = JSON.parse(l) as unknown;
        const list = Array.isArray(parsed) ? parsed : [parsed];
        for (const o of list) {
          if (!o || typeof o !== "object") continue;
          const record = o as Record<string, unknown>;
          const nested = record["data"] && typeof record["data"] === "object" ? record["data"] as Record<string, unknown> : {};
          const metrics = nested["metrics"] && typeof nested["metrics"] === "object" ? nested["metrics"] as Record<string, unknown> : {};
          const row = normalizeSample({ ...record, ...nested, ...metrics });
          if (Object.keys(row).some((key) => vehicleSignalKeys.has(key))) out.push(row);
        }
      } catch {
        /* ignore malformed frame */
      }
    }
    return out;
  }
  // key=value pairs
  const row: Record<string, number> = {};
  for (const pair of text.split(/[,;\s]+/)) {
    const [k, v] = pair.split("=");
    if (!k || v === undefined) continue;
    const n = Number(v);
    if (Number.isFinite(n)) row[k] = n;
  }
  const norm = normalizeSample(row);
  return Object.keys(norm).length ? [norm] : [];
}

export type LiveClient = { close: () => void };

export function connectLiveStream(
  url: string,
  onFrame: (f: Frame) => void,
  onStatus: (s: LiveStatus, detail?: string) => void,
): LiveClient {
  let prev: Frame = initialFrame();
  let i = 0;
  let closed = false;
  onStatus("connecting");

  let ws: WebSocket;
  try {
    ws = new WebSocket(url);
  } catch (err) {
    onStatus("error", err instanceof Error ? err.message : "Invalid stream address.");
    return { close: () => undefined };
  }

  ws.onopen = () => onStatus("live");
  ws.onerror = () =>
    onStatus(
      "error",
      "Could not reach the stream. Check the address and that it is reachable over wss://.",
    );
  ws.onclose = () => {
    if (!closed) onStatus("closed", "Stream disconnected.");
  };
  ws.onmessage = (ev) => {
    const data = typeof ev.data === "string" ? ev.data : "";
    for (const row of samplesFromMessage(data)) {
      const f = rowToFrame(row, prev, i++);
      prev = f;
      onFrame(f);
    }
  };

  return {
    close: () => {
      closed = true;
      ws.close();
      onStatus("idle");
    },
  };
}
