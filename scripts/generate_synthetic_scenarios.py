#!/usr/bin/env python3
"""Create deterministic, correlated synthetic variants of the supplied EDR traces.

These are augmentation examples derived from simulations, not independent real-world
records. Event markers and each source scenario's event timing are preserved.
"""

from __future__ import annotations

import csv
import math
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "src/data/scenarios"
OUTPUT = SOURCE / "augmented"
VARIANTS_PER_SCENARIO = 8


def smooth_noise(count: int, rng: random.Random, sigma: float, persistence: float = 0.82) -> list[float]:
    """Low-frequency sensor drift; correlated noise avoids implausible frame jitter."""
    values: list[float] = []
    previous = 0.0
    innovation = sigma * math.sqrt(1 - persistence**2)
    for _ in range(count):
        previous = persistence * previous + rng.gauss(0, innovation)
        values.append(previous)
    return values


def clip(value: float, low: float, high: float) -> float:
    return min(high, max(low, value))


def create_variant(source: Path, destination: Path, seed: int) -> int:
    rng = random.Random(seed)
    with source.open(newline="", encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle)
        fields = reader.fieldnames
        if not fields:
            raise ValueError(f"Missing CSV header: {source}")
        rows = list(reader)

    n = len(rows)
    speed_scale = rng.uniform(0.94, 1.06)
    handling_scale = rng.uniform(0.88, 1.12)
    heading_offset = rng.uniform(-9, 9)
    origin_lat = float(rows[0]["lat"])
    origin_lon = float(rows[0]["lon"])
    lat_shift, lon_shift = rng.uniform(-0.003, 0.003), rng.uniform(-0.003, 0.003)
    angle = math.radians(rng.uniform(-4, 4))
    cos_lat = max(0.1, math.cos(math.radians(origin_lat)))

    noise = {
        "speed_kmh": smooth_noise(n, rng, 0.55),
        "rpm": smooth_noise(n, rng, 32),
        "throttle_pct": smooth_noise(n, rng, 1.4),
        "brake_pct": smooth_noise(n, rng, 1.8),
        "lat": smooth_noise(n, rng, 0.0000025),
        "lon": smooth_noise(n, rng, 0.0000025),
        "heading_deg": smooth_noise(n, rng, 0.65),
        "accel_x_g": smooth_noise(n, rng, 0.018),
        "accel_y_g": smooth_noise(n, rng, 0.018),
        "yaw_rate_dps": smooth_noise(n, rng, 0.65),
        "engine_temp_c": smooth_noise(n, rng, 0.08),
        "oil_bar": smooth_noise(n, rng, 0.018),
        "fuel_pct": smooth_noise(n, rng, 0.025),
        "battery_v": smooth_noise(n, rng, 0.025),
    }
    tire_offsets = [rng.uniform(-0.55, 0.55) for _ in range(4)]
    tire_noise = [smooth_noise(n, rng, 0.045) for _ in range(4)]
    ambient_temp_offset = rng.uniform(-1.5, 1.5)
    oil_scale = rng.uniform(0.94, 1.06)
    fuel_offset = rng.uniform(-1.2, 1.2)
    battery_offset = rng.uniform(-0.12, 0.12)
    generated: list[dict[str, str]] = []

    for i, raw in enumerate(rows):
        row = dict(raw)

        def val(name: str) -> float:
            return float(raw[name])

        # Keep the same maneuver and event-marker timing while varying its conditions.
        row["speed_kmh"] = f"{clip(val('speed_kmh') * speed_scale + noise['speed_kmh'][i], 0, 220):.2f}"
        row["rpm"] = f"{clip(val('rpm') * (0.96 + (speed_scale - 1) * 0.45) + noise['rpm'][i], 650, 8500):.0f}"
        row["throttle_pct"] = f"{clip(val('throttle_pct') + noise['throttle_pct'][i], 0, 100):.2f}"
        row["brake_pct"] = f"{clip(val('brake_pct') + noise['brake_pct'][i], 0, 100):.2f}"

        # Rotate and translate the same local GPS path instead of making unrelated jumps.
        dx = (val("lon") - origin_lon) * cos_lat
        dy = val("lat") - origin_lat
        row["lat"] = f"{origin_lat + lat_shift + dx * math.sin(angle) + dy * math.cos(angle) + noise['lat'][i]:.7f}"
        row["lon"] = f"{origin_lon + lon_shift + (dx * math.cos(angle) - dy * math.sin(angle)) / cos_lat + noise['lon'][i]:.7f}"
        row["heading_deg"] = f"{(val('heading_deg') + heading_offset + noise['heading_deg'][i]) % 360:.2f}"

        for channel in ("accel_x_g", "accel_y_g", "yaw_rate_dps"):
            row[channel] = f"{val(channel) * handling_scale + noise[channel][i]:.4f}"
        row["engine_temp_c"] = f"{clip(val('engine_temp_c') + ambient_temp_offset + noise['engine_temp_c'][i], -20, 160):.2f}"
        row["oil_bar"] = f"{clip(val('oil_bar') * oil_scale + noise['oil_bar'][i], 0, 10):.2f}"
        row["fuel_pct"] = f"{clip(val('fuel_pct') + fuel_offset + noise['fuel_pct'][i], 0, 100):.2f}"
        row["battery_v"] = f"{clip(val('battery_v') + battery_offset + noise['battery_v'][i], 8, 16):.2f}"
        for tire_index, channel in enumerate(("tyre_fl", "tyre_fr", "tyre_rl", "tyre_rr")):
            row[channel] = f"{clip(val(channel) + tire_offsets[tire_index] + tire_noise[tire_index][i], 0, 60):.2f}"
        generated.append(row)

    with destination.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, lineterminator="\n")
        writer.writeheader()
        writer.writerows(generated)
    return n


def main() -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    sources = sorted(path for path in SOURCE.glob("SIMULATED_*.csv") if "_variant_" not in path.stem)
    if len(sources) != 14:
        raise SystemExit(f"Expected 14 original scenario CSVs; found {len(sources)} in {SOURCE}")
    total_rows = 0
    for source in sources:
        base = source.stem
        for variant in range(3, 3 + VARIANTS_PER_SCENARIO):
            name = f"{base}_variant_{variant:02d}.csv"
            total_rows += create_variant(source, OUTPUT / name, seed=20261031 + variant * 1009 + sum(map(ord, base)))
    print(f"Created {len(sources) * VARIANTS_PER_SCENARIO} synthetic traces with {total_rows:,} telemetry rows in {OUTPUT}")


if __name__ == "__main__":
    main()
