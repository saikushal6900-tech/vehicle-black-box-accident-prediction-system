// Parse a real black-box / ECU / CAN-bus log (CSV or JSON) into Frame[].
import { computeRiskScore, initialFrame, type Frame } from "./telemetry";

type AliasKey = Exclude<keyof Frame, "gpsFix" | "postImpact"> | "tyreFl" | "tyreFr" | "tyreRl" | "tyreRr";

const ALIASES: Record<AliasKey, string[]> = {
  t: ["t", "time", "time_s", "timestamp", "seconds", "elapsed", "sec"],
  speed: ["speed", "speed_kmh", "vehicle_speed", "vss", "velocity", "kph", "km/h"],
  rpm: ["rpm", "engine_rpm", "engine_speed", "n_eng"],
  throttle: ["throttle", "throttle_pct", "tps", "pedal", "accel_pedal", "throttle_position"],
  brake: ["brake", "brake_pct", "brake_pressure", "brake_pedal"],
  gear: ["gear", "gear_pos", "current_gear"],
  lat: ["lat", "latitude", "gps_lat"],
  lon: ["lon", "lng", "long", "longitude", "gps_lon"],
  heading: ["heading", "heading_deg", "course", "bearing", "yaw"],
  accelX: ["accel_x_g", "accelx", "accel_x", "ax", "long_accel", "longitudinal_accel"],
  accelY: ["accel_y_g", "accely", "accel_y", "ay", "lat_accel", "lateral_accel"],
  yawRate: ["yaw_rate_dps", "yawrate", "yaw_rate", "gyro_z"],
  engineTemp: ["engine_temp_c", "coolant", "coolant_temp", "ect", "engine_temp"],
  oilPressure: ["oil_bar", "oil_pressure", "oil"],
  fuel: ["fuel_pct", "fuel", "fuel_level"],
  battery: ["battery_v", "battery", "vbat", "voltage"],
  tyre: [],
  gForce: ["gforce", "g_force"],
  riskScore: ["risk_score", "riskscore", "risk"],
  incidentFlag: ["incident_flag", "incident", "crash_flag", "event_flag"],
  scenarioLabel: [],
  tyreFl: ["tyre_fl", "tire_fl", "tpms_fl", "fl"],
  tyreFr: ["tyre_fr", "tire_fr", "tpms_fr", "fr"],
  tyreRl: ["tyre_rl", "tire_rl", "tpms_rl", "rl"],
  tyreRr: ["tyre_rr", "tire_rr", "tpms_rr", "rr"],
};

const norm = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[\s\-()]+/g, "_")
    .replace(/_+/g, "_");

function pick(row: Record<string, number>, keys: string[]): number | undefined {
  for (const k of keys) {
    const v = row[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return undefined;
}

function parseCSV(text: string): Record<string, number>[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) throw new Error("File has no data rows.");
  const delim =
    (lines[0]!.match(/;/g)?.length ?? 0) > (lines[0]!.match(/,/g)?.length ?? 0) ? ";" : ",";
  const header = lines[0]!.split(delim).map((h) => norm(h.replace(/^"|"$/g, "")));
  return lines.slice(1).map((line) => {
    const cells = line.split(delim);
    const row: Record<string, number> = {};
    header.forEach((h, i) => {
      const raw = (cells[i] ?? "").trim().replace(/^"|"$/g, "");
      const n = Number(raw);
      if (raw !== "" && Number.isFinite(n)) row[h] = n;
    });
    return row;
  });
}

function parseJSON(text: string): Record<string, number>[] {
  const data = JSON.parse(text) as unknown;
  const arr = Array.isArray(data)
    ? data
    : Array.isArray((data as { frames?: unknown[] }).frames)
      ? (data as { frames: unknown[] }).frames
      : Array.isArray((data as { data?: unknown[] }).data)
        ? (data as { data: unknown[] }).data
        : null;
  if (!arr) throw new Error("JSON must be an array of samples (or { frames: [...] }).");
  return arr.map((o) => {
    const row: Record<string, number> = {};
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
      if (typeof v === "string" && v.trim() === "") continue;
      const n = Number(v);
      if (Number.isFinite(n)) row[norm(k)] = n;
    }
    return row;
  });
}

export type ImportResult = { frames: Frame[]; matched: string[]; rows: number };

export function parseLogFile(filename: string, text: string): ImportResult {
  const rows =
    filename.toLowerCase().endsWith(".json") ||
    text.trim().startsWith("[") ||
    text.trim().startsWith("{")
      ? parseJSON(text)
      : parseCSV(text);
  if (rows.length === 0) throw new Error("No parsable numeric rows found.");

  const present = new Set<string>();
  rows.slice(0, 20).forEach((r) => Object.keys(r).forEach((k) => present.add(k)));
  const matched: string[] = [];
  (Object.keys(ALIASES) as (keyof typeof ALIASES)[]).forEach((field) => {
    if (ALIASES[field].some((a) => present.has(a))) matched.push(field);
  });
  if (!matched.includes("speed") && !matched.includes("rpm") && !matched.includes("lat"))
    throw new Error("Could not find a speed, rpm or GPS column in this log.");

  const base = initialFrame();
  let prev: Frame = base;
  const frames: Frame[] = rows.map((r, i) => {
    const f = rowToFrame(r, prev, i);
    prev = f;
    return f;
  });

  if (/^SIMULATED_.+\.csv$/i.test(filename)) {
    const scenarioLabel = filename
      .replace(/^SIMULATED_/i, "")
      .replace(/\.csv$/i, "")
      .split(/[_\s-]+/)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ");
    frames.forEach((frame) => { frame.scenarioLabel = scenarioLabel; });
  }

  return { frames, matched, rows: frames.length };
}

/** Normalise an arbitrary object of ECU channel names into a numeric row. */
export function normalizeSample(obj: Record<string, unknown>): Record<string, number> {
  const row: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === "string" && v.trim() === "") continue;
    const n = Number(v);
    if (Number.isFinite(n)) row[norm(k)] = n;
  }
  return row;
}

/** Convert one normalised row into a Frame, deriving what the log does not carry. */
export function rowToFrame(r: Record<string, number>, prev: Frame, i: number): Frame {
  const t = pick(r, ALIASES.t) ?? i * 0.2;
  const speed = pick(r, ALIASES.speed) ?? prev.speed;
  const dt = Math.max(0.01, t - prev.t);
  const accelX = pick(r, ALIASES.accelX) ?? (speed - prev.speed) / 3.6 / dt / 9.81;
  const heading = pick(r, ALIASES.heading) ?? prev.heading;
  const yawRate = pick(r, ALIASES.yawRate) ?? (heading - prev.heading) / dt;
  const accelY = pick(r, ALIASES.accelY) ?? (((yawRate * Math.PI) / 180) * (speed / 3.6)) / 9.81;
  const latitude = pick(r, ALIASES.lat);
  const longitude = pick(r, ALIASES.lon);
  const gpsFix = latitude !== undefined && longitude !== undefined &&
    latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
  const f: Frame = {
    t,
    speed,
    rpm: pick(r, ALIASES.rpm) ?? prev.rpm,
    throttle: pick(r, ALIASES.throttle) ?? 0,
    brake: pick(r, ALIASES.brake) ?? 0,
    gear: pick(r, ALIASES.gear) ?? 0,
    lat: latitude ?? prev.lat,
    lon: longitude ?? prev.lon,
    gpsFix,
    heading,
    accelX,
    accelY,
    yawRate,
    engineTemp: pick(r, ALIASES.engineTemp) ?? prev.engineTemp,
    oilPressure: pick(r, ALIASES.oilPressure) ?? prev.oilPressure,
    fuel: pick(r, ALIASES.fuel) ?? prev.fuel,
    battery: pick(r, ALIASES.battery) ?? prev.battery,
    tyre: [
      pick(r, ALIASES.tyreFl) ?? prev.tyre[0],
      pick(r, ALIASES.tyreFr) ?? prev.tyre[1],
      pick(r, ALIASES.tyreRl) ?? prev.tyre[2],
      pick(r, ALIASES.tyreRr) ?? prev.tyre[3],
    ],
    gForce: 0,
    riskScore: 0,
  };
  f.gForce = pick(r, ALIASES.gForce) ?? Math.hypot(f.accelX, f.accelY);
  f.riskScore = pick(r, ALIASES.riskScore) ?? computeRiskScore(
    f.speed,
    f.accelX,
    f.accelY,
    f.yawRate,
    f.brake,
    f.throttle,
    f.engineTemp,
    f.tyre,
    f.battery,
    prev.accelX,
  );
  const incidentFlag = pick(r, ALIASES.incidentFlag);
  if (incidentFlag !== undefined) f.incidentFlag = incidentFlag;
  // Keep the measured impact frame intact for forensic analysis, then hold the
  // vehicle stopped on following samples. Preserve remaining health readings.
  if (prev.postImpact) {
    return {
      ...f,
      speed: 0,
      rpm: 0,
      throttle: 0,
      brake: 0,
      gear: 0,
      lat: prev.lat,
      lon: prev.lon,
      gpsFix: prev.gpsFix ?? gpsFix,
      heading: prev.heading,
      accelX: 0,
      accelY: 0,
      yawRate: 0,
      oilPressure: 0,
      gForce: 0,
      riskScore: 0,
      postImpact: true,
    };
  }
  if (f.gForce > 1.6 || Math.abs(f.accelX) > 1.6) f.postImpact = true;
  return f;
}
