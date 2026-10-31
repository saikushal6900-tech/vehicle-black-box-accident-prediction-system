#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const scenarioDir = join(projectRoot, "src/data/scenarios");
const host = process.env["ECU_STREAM_HOST"] ?? "127.0.0.1";
const port = Number(process.env["ECU_STREAM_PORT"] ?? 8765);
const files = [
  "SIMULATED_animal_strike.csv",
  "SIMULATED_brake_failure_runoff.csv",
  "SIMULATED_curb_impact_lowspeed.csv",
  "SIMULATED_fatigue_lane_drift_runoff.csv",
  "SIMULATED_frontal_collision.csv",
  "SIMULATED_highway_headon_collision.csv",
  "SIMULATED_intersection_broadside.csv",
  "SIMULATED_multi_vehicle_pileup.csv",
  "SIMULATED_overtaking_sideswipe.csv",
  "SIMULATED_rear_end_impact.csv",
  "SIMULATED_rollover.csv",
  "SIMULATED_side_impact.csv",
  "SIMULATED_tyre_blowout.csv",
  "SIMULATED_wet_road_skid_offroad.csv",
];

function parseRows(text) {
  const lines = text.trim().split(/\r?\n/);
  const headers = lines.shift().split(",");
  return lines.map((line) => {
    const values = line.split(",");
    return Object.fromEntries(headers.map((header, index) => [header, Number(values[index]) || 0]));
  });
}

function sampleAtFiveHz(rows) {
  const buckets = new Map();
  for (const row of rows) {
    const bucket = Math.round(row.time_s * 5);
    const group = buckets.get(bucket) ?? [];
    group.push(row);
    buckets.set(bucket, group);
  }
  return [...buckets.entries()].sort(([a], [b]) => a - b).map(([, group]) => {
    const eventRows = group.filter((row) => row.incident_flag > 0);
    return (eventRows.length ? eventRows : group).reduce((peak, row) =>
      Math.abs(row.accel_x_g) > Math.abs(peak.accel_x_g) ? row : peak,
    );
  });
}

const scenarios = new Map();
for (const filename of files) {
  const slug = basename(filename).replace(/^SIMULATED_/, "").replace(/\.csv$/i, "");
  scenarios.set(slug, sampleAtFiveHz(parseRows(await readFile(join(scenarioDir, filename), "utf8"))));
}

const server = new WebSocketServer({ host, port });
server.on("connection", (socket, request) => {
  const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);
  const requested = url.searchParams.get("scenario") ?? "frontal_collision";
  const slug = scenarios.has(requested) ? requested : "frontal_collision";
  const rows = scenarios.get(slug);
  let index = 0;
  let cycle = 0;
  console.log(`ECU demo connected · ${slug}`);
  socket.send(JSON.stringify({ type: "stream", scenario: slug, synthetic: true, sampleRateHz: 5 }));

  const timer = setInterval(() => {
    if (socket.readyState !== socket.OPEN) return;
    const source = rows[index];
    const row = { ...source, time_s: +(source.time_s + cycle * (rows.at(-1).time_s + 0.02)).toFixed(2) };
    socket.send(JSON.stringify(row));
    index += 1;
    if (index >= rows.length) {
      index = 0;
      cycle += 1;
    }
  }, 200);
  socket.on("close", () => clearInterval(timer));
});

server.on("listening", () => {
  console.log(`Synthetic ECU stream ready at ws://${host}:${port}/stream?scenario=frontal_collision`);
  console.log(`Loaded ${scenarios.size} labeled EDR scenarios. Ctrl+C to stop.`);
});
