/**
 * CrashTestScenarios.ts
 *
 * Comprehensive library of 12 real-world standardized crash test scenarios
 * modeled after official NHTSA NCAP, IIHS, and Euro NCAP test protocols.
 *
 * Each scenario provides pre-generated telemetry frames with physically-accurate
 * G-forces, Delta-V, approach speeds, impact pulses, and kinematics so the 3D
 * AccidentReconstruction component can faithfully simulate every major crash mode
 * that occurs on public roads.
 *
 * References:
 *  - NHTSA NCAP: 49 CFR Part 571 (FMVSS 208, 214, 216)
 *  - IIHS Crashworthiness: https://www.iihs.org/ratings/about-our-tests
 *  - Euro NCAP: https://www.euroncap.com/en/vehicle-safety/the-ratings-explained/
 */

import type { Frame } from "@/lib/telemetry";
import { computeRiskScore } from "@/lib/telemetry";
import type { ObstacleType } from "./ObstacleEngine";
import type { VehicleBodyStyle } from "./VehicleModels";
import type { ImpactZone } from "./damageEngine";

// ─── Types ────────────────────────────────────────────────────────────────────

export type CrashTestStandard = "NHTSA" | "IIHS" | "EuroNCAP" | "Rollover" | "Skid & Spin" | "Real-World";

export interface CrashTestScenario {
  id: string;
  title: string;
  standard: CrashTestStandard;
  standardBadge: string;        // e.g. "NHTSA NCAP FMVSS 208"
  description: string;
  /** Pre-generated telemetry frames */
  frames: Frame[];
  /** Recommended vehicle body style */
  vehicleStyle: VehicleBodyStyle;
  /** Obstacle to place in the scene */
  obstacleType: ObstacleType;
  /** Impact zone on the subject vehicle */
  impactZone: ImpactZone;
  /** Test impact speed in km/h */
  impactSpeedKmh: number;
  /** Impact angle in degrees (0 = head-on, 90 = perpendicular T-bone) */
  impactAngleDeg: number;
  /** Overlap percentage for offset tests (100 = full width) */
  overlapPct: number;
  /** Expected peak G-force */
  expectedPeakG: number;
  /** Expected Delta-V km/h */
  expectedDeltaV: number;
  /** Expected severity classification */
  expectedSeverity: "low" | "moderate" | "severe";
  /** Badge color for UI */
  badgeColor: string;
  /** Short tag line */
  tag: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const DT = 0.2; // 5 Hz sample rate (matches telemetry.ts)

function gearFor(speed: number): number {
  if (speed < 1) return 0;
  const limits = [0, 30, 55, 85, 120, 160, 220];
  for (let g = 1; g < limits.length; g++) {
    if (speed <= (limits[g] ?? 999)) return g;
  }
  return 6;
}

/**
 * Build a complete Frame from partial dynamic values, carrying forward
 * GPS dead-reckoning and standard sensor channels.
 */
function buildFrame(
  t: number,
  speed: number,
  throttle: number,
  brake: number,
  ax: number,
  ay: number,
  yawRate: number,
  tyre: [number, number, number, number],
  engineTemp: number,
  battery: number,
  prevLat: number,
  prevLon: number,
  prevHeading: number,
  prevAx: number,
): { frame: Frame; lat: number; lon: number; heading: number } {
  const gForce = Math.hypot(ax, ay);
  const heading = (prevHeading + yawRate * DT + 360) % 360;
  const dist = (speed / 3.6) * DT;
  const rad = (heading * Math.PI) / 180;
  const lat = prevLat + (dist * Math.cos(rad)) / 111320;
  const lon = prevLon + (dist * Math.sin(rad)) / (111320 * Math.cos((prevLat * Math.PI) / 180));
  const riskScore = computeRiskScore(speed, ax, ay, yawRate, brake, throttle, engineTemp, tyre, battery, prevAx);

  return {
    frame: {
      t: +t.toFixed(2),
      speed: +speed.toFixed(1),
      rpm: Math.round(speed > 0 ? 1100 + speed * 36 : 0),
      throttle,
      brake,
      gear: gearFor(speed),
      lat: +lat.toFixed(6),
      lon: +lon.toFixed(6),
      heading: +heading.toFixed(1),
      accelX: +ax.toFixed(3),
      accelY: +ay.toFixed(3),
      yawRate: +yawRate.toFixed(2),
      engineTemp,
      oilPressure: speed > 0 ? 2.8 : 0.8,
      fuel: 65,
      battery,
      tyre,
      gForce: +gForce.toFixed(3),
      riskScore,
    },
    lat,
    lon,
    heading,
  };
}

// ─── Scenario Generators ─────────────────────────────────────────────────────

/**
 * 1. NHTSA Full Frontal Rigid Barrier — 56 km/h (35 mph) into fixed wall
 */
function generateNHTSAFullFrontal(): Frame[] {
  const frames: Frame[] = [];
  let speed = 56, lat = 17.425, lon = 78.472, heading = 0, prevAx = 0;
  const tyre: [number, number, number, number] = [32.2, 32.1, 31.9, 32.0];

  for (let i = 0; i < 80; i++) {
    const t = i * DT;
    let throttle = 30, brake = 0, ax = 0.02, ay = 0.02, yawRate = 0.1;
    let curTyre = [...tyre] as [number, number, number, number];

    if (i >= 30 && i < 38) {
      // Steady approach at 56 km/h
      throttle = 15; brake = 0; ax = 0;
    } else if (i >= 38 && i < 42) {
      // Impact pulse — 56 km/h full frontal into rigid barrier
      speed = Math.max(0, speed - 16);
      brake = 0; throttle = 0;
      ax = i === 39 ? -4.2 : i === 40 ? -5.8 : i === 41 ? -3.1 : -2.0;
      ay = 0.15;
      curTyre = [28.0, 28.5, 31.5, 31.8];
    } else if (i >= 42) {
      speed = 0; throttle = 0; brake = 0; ax = 0; ay = 0; yawRate = 0;
      curTyre = [24.0, 25.0, 31.0, 31.5];
    }

    const r = buildFrame(t, speed, throttle, brake, ax, ay, yawRate, curTyre, 92, 13.6, lat, lon, heading, prevAx);
    frames.push(r.frame);
    lat = r.lat; lon = r.lon; heading = r.heading; prevAx = ax;
  }
  return frames;
}

/**
 * 2. IIHS Moderate Overlap (40%) — 64 km/h into deformable barrier
 */
function generateIIHSModerateOverlap(): Frame[] {
  const frames: Frame[] = [];
  let speed = 64, lat = 17.430, lon = 78.480, heading = 0, prevAx = 0;
  const tyre: [number, number, number, number] = [32.0, 32.2, 31.8, 32.0];

  for (let i = 0; i < 80; i++) {
    const t = i * DT;
    let throttle = 35, brake = 0, ax = 0.01, ay = 0.02, yawRate = 0.2;
    let curTyre = [...tyre] as [number, number, number, number];

    if (i >= 32 && i < 40) {
      throttle = 10; ax = 0;
    } else if (i >= 40 && i < 45) {
      // 40% overlap impact — driver-side offset deformable barrier
      speed = Math.max(0, speed - 14);
      throttle = 0; brake = 0;
      ax = i === 41 ? -3.6 : i === 42 ? -4.8 : i === 43 ? -3.2 : -1.5;
      ay = i === 41 ? 0.85 : 0.45; // Lateral component from offset
      yawRate = 8.5; // Vehicle yaws from offset impact
      curTyre = [22.0, 32.0, 30.0, 31.8];
    } else if (i >= 45) {
      speed = 0; throttle = 0; brake = 0; ax = 0; ay = 0; yawRate = 0;
      curTyre = [18.0, 31.5, 28.0, 31.5];
    }

    const r = buildFrame(t, speed, throttle, brake, ax, ay, yawRate, curTyre, 91, 13.7, lat, lon, heading, prevAx);
    frames.push(r.frame);
    lat = r.lat; lon = r.lon; heading = r.heading; prevAx = ax;
  }
  return frames;
}

/**
 * 3. IIHS Small Overlap (25%) — 64 km/h into rigid barrier corner
 */
function generateIIHSSmallOverlap(): Frame[] {
  const frames: Frame[] = [];
  let speed = 64, lat = 17.435, lon = 78.475, heading = 2, prevAx = 0;
  const tyre: [number, number, number, number] = [32.1, 32.0, 31.9, 32.1];

  for (let i = 0; i < 80; i++) {
    const t = i * DT;
    let throttle = 32, brake = 0, ax = 0.01, ay = 0.01, yawRate = 0.1;
    let curTyre = [...tyre] as [number, number, number, number];

    if (i >= 35 && i < 42) {
      throttle = 8; ax = 0;
    } else if (i >= 42 && i < 48) {
      // 25% small overlap — extreme driver-corner impact
      speed = Math.max(0, speed - 12);
      throttle = 0; brake = 0;
      ax = i === 43 ? -3.2 : i === 44 ? -4.5 : i === 45 ? -3.8 : -1.8;
      ay = i === 43 ? 1.2 : i === 44 ? 0.95 : 0.55; // High lateral from corner scrape
      yawRate = 12.5; // Severe yaw from corner engagement
      curTyre = [14.0, 32.0, 28.0, 31.8];
    } else if (i >= 48) {
      speed = 0; throttle = 0; brake = 0; ax = 0; ay = 0; yawRate = 0;
      curTyre = [11.0, 31.5, 26.0, 31.5];
    }

    const r = buildFrame(t, speed, throttle, brake, ax, ay, yawRate, curTyre, 90, 13.8, lat, lon, heading, prevAx);
    frames.push(r.frame);
    lat = r.lat; lon = r.lon; heading = r.heading; prevAx = ax;
  }
  return frames;
}

/**
 * 4. NHTSA Side MDB T-Bone — 62 km/h moving barrier at 90°
 */
function generateNHTSASideMDB(): Frame[] {
  const frames: Frame[] = [];
  let speed = 0, lat = 17.440, lon = 78.490, heading = 90, prevAx = 0;
  const tyre: [number, number, number, number] = [32.2, 32.0, 32.1, 32.0];

  for (let i = 0; i < 80; i++) {
    const t = i * DT;
    let throttle = 0, brake = 0, ax = 0, ay = 0, yawRate = 0;
    let curTyre = [...tyre] as [number, number, number, number];

    if (i >= 30 && i < 35) {
      // Vehicle is stationary; struck by 62 km/h side MDB
      speed = i * 3.5; // Vehicle gets pushed laterally
      ax = 0.15;
      ay = i === 31 ? 4.2 : i === 32 ? 5.5 : i === 33 ? 3.8 : 1.5;
      yawRate = 15.0;
      curTyre = [32.0, 32.0, 30.0, 28.0];
    } else if (i >= 35 && i < 42) {
      // Post-impact lateral slide and settle
      speed = Math.max(0, speed - 4);
      ax = 0.05;
      ay = Math.max(0, 1.5 - (i - 35) * 0.2);
      yawRate = Math.max(0, 15 - (i - 35) * 2.2);
      curTyre = [31.5, 31.8, 26.0, 24.0];
    } else if (i >= 42) {
      speed = 0; ax = 0; ay = 0; yawRate = 0;
      curTyre = [31.0, 31.5, 22.0, 20.0];
    }

    const r = buildFrame(t, speed, throttle, brake, ax, ay, yawRate, curTyre, 88, 13.9, lat, lon, heading, prevAx);
    frames.push(r.frame);
    lat = r.lat; lon = r.lon; heading = r.heading; prevAx = ax;
  }
  return frames;
}

/**
 * 5. NHTSA Side Pole (75°) — 32 km/h into 25cm rigid pole
 */
function generateNHTSASidePole(): Frame[] {
  const frames: Frame[] = [];
  let speed = 32, lat = 17.445, lon = 78.485, heading = 75, prevAx = 0;
  const tyre: [number, number, number, number] = [32.0, 32.1, 31.8, 32.0];

  for (let i = 0; i < 70; i++) {
    const t = i * DT;
    let throttle = 0, brake = 0, ax = 0, ay = 0.02, yawRate = 0;
    let curTyre = [...tyre] as [number, number, number, number];

    if (i < 25) {
      // Vehicle pulled sideways toward pole at 32 km/h
      ax = 0; ay = 0.05;
    } else if (i >= 25 && i < 30) {
      // Pole penetration into driver door
      speed = Math.max(0, speed - 7);
      ax = -0.8;
      ay = i === 26 ? 3.8 : i === 27 ? 4.5 : i === 28 ? 2.8 : 1.2;
      yawRate = 6.0;
      curTyre = [30.0, 32.0, 24.0, 31.5];
    } else if (i >= 30) {
      speed = 0; ax = 0; ay = 0; yawRate = 0;
      curTyre = [28.0, 31.8, 20.0, 31.0];
    }

    const r = buildFrame(t, speed, throttle, brake, ax, ay, yawRate, curTyre, 85, 14.0, lat, lon, heading, prevAx);
    frames.push(r.frame);
    lat = r.lat; lon = r.lon; heading = r.heading; prevAx = ax;
  }
  return frames;
}

/**
 * 6. Euro NCAP Frontal MPDB — 50+50 km/h offset progressive deformable barrier
 */
function generateEuroNCAPFrontalMPDB(): Frame[] {
  const frames: Frame[] = [];
  let speed = 50, lat = 17.450, lon = 78.470, heading = 5, prevAx = 0;
  const tyre: [number, number, number, number] = [32.2, 32.0, 31.9, 32.1];

  for (let i = 0; i < 80; i++) {
    const t = i * DT;
    let throttle = 28, brake = 0, ax = 0.01, ay = 0.02, yawRate = 0.2;
    let curTyre = [...tyre] as [number, number, number, number];

    if (i >= 30 && i < 38) {
      throttle = 12; ax = 0;
    } else if (i >= 38 && i < 44) {
      // 50% overlap MPDB impact (effective closing speed = 100 km/h)
      speed = Math.max(0, speed - 10);
      throttle = 0; brake = 0;
      ax = i === 39 ? -3.8 : i === 40 ? -5.2 : i === 41 ? -4.0 : -2.2;
      ay = i === 39 ? 0.65 : 0.35;
      yawRate = 7.0;
      curTyre = [24.0, 32.0, 30.0, 31.5];
    } else if (i >= 44) {
      speed = 0; throttle = 0; brake = 0; ax = 0; ay = 0; yawRate = 0;
      curTyre = [20.0, 31.5, 28.0, 31.0];
    }

    const r = buildFrame(t, speed, throttle, brake, ax, ay, yawRate, curTyre, 90, 13.7, lat, lon, heading, prevAx);
    frames.push(r.frame);
    lat = r.lat; lon = r.lon; heading = r.heading; prevAx = ax;
  }
  return frames;
}

/**
 * 7. Rear-End High-Speed — 80 km/h rear impact from following vehicle
 */
function generateRearEndHighSpeed(): Frame[] {
  const frames: Frame[] = [];
  let speed = 15, lat = 17.455, lon = 78.495, heading = 180, prevAx = 0;
  const tyre: [number, number, number, number] = [32.1, 32.0, 31.8, 32.0];

  for (let i = 0; i < 80; i++) {
    const t = i * DT;
    let throttle = 10, brake = 20, ax = -0.05, ay = 0.02, yawRate = 0.2;
    let curTyre = [...tyre] as [number, number, number, number];

    if (i >= 28 && i < 35) {
      // Stationary / crawling in traffic, struck from behind at 80 km/h
      speed = Math.min(55, speed + 8);
      throttle = 0; brake = 0;
      ax = i === 29 ? 3.5 : i === 30 ? 4.8 : i === 31 ? 3.2 : 1.5; // Positive ax = forward jolt
      ay = 0.25;
      yawRate = 4.0;
      curTyre = [32.0, 32.0, 24.0, 22.0];
    } else if (i >= 35 && i < 45) {
      // Post-impact deceleration
      speed = Math.max(0, speed - 6);
      brake = 80; throttle = 0;
      ax = -0.55;
      yawRate = Math.max(0, 4 - (i - 35) * 0.5);
      curTyre = [31.8, 31.5, 20.0, 18.0];
    } else if (i >= 45) {
      speed = 0; throttle = 0; brake = 0; ax = 0; ay = 0; yawRate = 0;
      curTyre = [31.5, 31.0, 18.0, 16.0];
    }

    const r = buildFrame(t, speed, throttle, brake, ax, ay, yawRate, curTyre, 89, 13.8, lat, lon, heading, prevAx);
    frames.push(r.frame);
    lat = r.lat; lon = r.lon; heading = r.heading; prevAx = ax;
  }
  return frames;
}

/**
 * 8. Head-On Two-Vehicle — 56+56 km/h closing speed (112 km/h total)
 */
function generateHeadOnTwoVehicle(): Frame[] {
  const frames: Frame[] = [];
  let speed = 56, lat = 17.460, lon = 78.465, heading = 10, prevAx = 0;
  const tyre: [number, number, number, number] = [32.2, 32.1, 31.9, 32.0];

  for (let i = 0; i < 85; i++) {
    const t = i * DT;
    let throttle = 30, brake = 0, ax = 0.02, ay = 0.01, yawRate = 0.1;
    let curTyre = [...tyre] as [number, number, number, number];

    if (i >= 35 && i < 40) {
      // Last-second evasion attempt fails
      throttle = 0; brake = 85;
      ax = -0.75;
      yawRate = 5.0;
      speed -= 3;
    } else if (i >= 40 && i < 46) {
      // Devastating head-on impact (closing speed ~112 km/h)
      speed = Math.max(0, speed - 12);
      throttle = 0; brake = 0;
      ax = i === 41 ? -6.2 : i === 42 ? -8.5 : i === 43 ? -5.8 : i === 44 ? -3.2 : -1.5;
      ay = i === 41 ? 0.45 : 0.2;
      yawRate = 4.5;
      curTyre = [18.0, 20.0, 28.0, 30.0];
    } else if (i >= 46) {
      speed = 0; throttle = 0; brake = 0; ax = 0; ay = 0; yawRate = 0;
      curTyre = [12.0, 14.0, 24.0, 26.0];
    }

    const r = buildFrame(t, speed, throttle, brake, ax, ay, yawRate, curTyre, 93, 13.5, lat, lon, heading, prevAx);
    frames.push(r.frame);
    lat = r.lat; lon = r.lon; heading = r.heading; prevAx = ax;
  }
  return frames;
}

/**
 * 9. Rollover (Fishhook Maneuver) — NHTSA dynamic rollover at 72 km/h
 */
function generateRolloverFishhook(): Frame[] {
  const frames: Frame[] = [];
  let speed = 72, lat = 17.465, lon = 78.460, heading = 45, prevAx = 0;
  const tyre: [number, number, number, number] = [32.0, 32.2, 31.8, 32.0];

  for (let i = 0; i < 90; i++) {
    const t = i * DT;
    let throttle = 40, brake = 0, ax = 0.03, ay = 0.05, yawRate = 1.0;
    let curTyre = [...tyre] as [number, number, number, number];

    if (i >= 25 && i < 32) {
      // Fishhook phase 1: sharp left steer
      throttle = 0; brake = 10;
      ax = -0.15;
      ay = 0.82; yawRate = 28.0;
      speed -= 1;
    } else if (i >= 32 && i < 38) {
      // Fishhook phase 2: sharp counter-steer right — trip initiation
      throttle = 0; brake = 20;
      ax = -0.35;
      ay = -0.95; yawRate = -35.0;
      speed -= 2;
    } else if (i >= 38 && i < 48) {
      // Rollover: vehicle tips and rolls
      speed = Math.max(0, speed - 5);
      throttle = 0; brake = 0;
      ax = i < 42 ? -1.8 : -0.8;
      ay = i < 42 ? 2.5 : i < 45 ? -2.2 : 1.5; // Alternating lateral as vehicle rolls
      yawRate = 45.0;
      curTyre = [15.0, 28.0, 12.0, 26.0];
    } else if (i >= 48) {
      // Vehicle at rest (on roof or side)
      speed = 0; throttle = 0; brake = 0;
      ax = 0; ay = 0; yawRate = 0;
      curTyre = [10.0, 22.0, 8.0, 20.0];
    }

    const r = buildFrame(t, speed, throttle, brake, ax, ay, yawRate, curTyre, 94, 13.4, lat, lon, heading, prevAx);
    frames.push(r.frame);
    lat = r.lat; lon = r.lon; heading = r.heading; prevAx = ax;
  }
  return frames;
}

/**
 * 10. Intersection T-Bone (Red Light) — 72 km/h side impact from running vehicle
 */
function generateIntersectionTBone(): Frame[] {
  const frames: Frame[] = [];
  let speed = 25, lat = 17.470, lon = 78.475, heading = 270, prevAx = 0;
  const tyre: [number, number, number, number] = [32.2, 32.0, 32.1, 32.0];

  for (let i = 0; i < 80; i++) {
    const t = i * DT;
    let throttle = 15, brake = 0, ax = 0.05, ay = 0.02, yawRate = 0.3;
    let curTyre = [...tyre] as [number, number, number, number];

    if (i >= 30 && i < 36) {
      // Subject vehicle is crossing intersection; red-light runner strikes passenger side at 72 km/h
      speed = Math.min(40, speed + 5);
      throttle = 0; brake = 0;
      ax = 0.3;
      ay = i === 31 ? -4.5 : i === 32 ? -5.8 : i === 33 ? -3.5 : -1.8;
      yawRate = -18.0;
      curTyre = [32.0, 28.0, 31.5, 22.0];
    } else if (i >= 36 && i < 45) {
      // Post-impact lateral slide
      speed = Math.max(0, speed - 5);
      ax = -0.15;
      ay = Math.max(-0.5, -1.5 + (i - 36) * 0.15);
      yawRate = Math.max(-2, -18 + (i - 36) * 2);
      curTyre = [31.5, 24.0, 31.0, 18.0];
    } else if (i >= 45) {
      speed = 0; throttle = 0; brake = 0; ax = 0; ay = 0; yawRate = 0;
      curTyre = [31.0, 20.0, 30.5, 14.0];
    }

    const r = buildFrame(t, speed, throttle, brake, ax, ay, yawRate, curTyre, 87, 14.0, lat, lon, heading, prevAx);
    frames.push(r.frame);
    lat = r.lat; lon = r.lon; heading = r.heading; prevAx = ax;
  }
  return frames;
}

/**
 * 11. Highway Guardrail Impact — 100 km/h at 25° angle
 */
function generateHighwayGuardrail(): Frame[] {
  const frames: Frame[] = [];
  let speed = 100, lat = 17.475, lon = 78.480, heading = 25, prevAx = 0;
  const tyre: [number, number, number, number] = [32.1, 32.2, 31.8, 32.0];

  for (let i = 0; i < 85; i++) {
    const t = i * DT;
    let throttle = 45, brake = 0, ax = 0.02, ay = 0.03, yawRate = 0.5;
    let curTyre = [...tyre] as [number, number, number, number];

    if (i >= 28 && i < 34) {
      // Driver drifts toward guardrail — loss of attention
      throttle = 25;
      yawRate = 8.0;
      ay = 0.35;
    } else if (i >= 34 && i < 40) {
      // Guardrail scrape and redirect at 25° angle
      speed = Math.max(45, speed - 10);
      throttle = 0; brake = 60;
      ax = i === 35 ? -2.2 : i === 36 ? -3.1 : -1.5;
      ay = i === 35 ? 1.8 : i === 36 ? 2.4 : 1.2;
      yawRate = -12.0; // Guardrail redirects vehicle back
      curTyre = [26.0, 32.0, 24.0, 31.5];
    } else if (i >= 40 && i < 55) {
      // Post-redirect recovery
      speed = Math.max(30, speed - 3);
      brake = 45; throttle = 0;
      ax = -0.35;
      ay = Math.max(0, 0.5 - (i - 40) * 0.04);
      yawRate = Math.max(-1, -12 + (i - 40) * 0.9);
      curTyre = [22.0, 31.8, 20.0, 31.0];
    } else if (i >= 55) {
      speed = Math.max(0, speed - 5);
      brake = 30; throttle = 0;
      ax = speed > 0 ? -0.2 : 0;
      ay = 0; yawRate = 0;
      curTyre = [20.0, 31.5, 18.0, 30.5];
    }

    const r = buildFrame(t, speed, throttle, brake, ax, ay, yawRate, curTyre, 95, 13.5, lat, lon, heading, prevAx);
    frames.push(r.frame);
    lat = r.lat; lon = r.lon; heading = r.heading; prevAx = ax;
  }
  return frames;
}

/**
 * 12. Utility Pole / Fixed Object — 48 km/h head-on into pole
 */
function generateUtilityPoleImpact(): Frame[] {
  const frames: Frame[] = [];
  let speed = 48, lat = 17.480, lon = 78.470, heading = 350, prevAx = 0;
  const tyre: [number, number, number, number] = [32.0, 32.1, 31.9, 32.0];

  for (let i = 0; i < 75; i++) {
    const t = i * DT;
    let throttle = 25, brake = 0, ax = 0.01, ay = 0.01, yawRate = 0.1;
    let curTyre = [...tyre] as [number, number, number, number];

    if (i >= 28 && i < 34) {
      // Driver drifts onto shoulder toward pole
      throttle = 10;
      yawRate = 3.0;
    } else if (i >= 34 && i < 39) {
      // Concentrated frontal pole impact at 48 km/h
      speed = Math.max(0, speed - 12);
      throttle = 0; brake = 0;
      ax = i === 35 ? -3.5 : i === 36 ? -4.8 : i === 37 ? -3.0 : -1.2;
      ay = 0.3;
      yawRate = 5.0;
      curTyre = [20.0, 30.0, 28.0, 31.0];
    } else if (i >= 39) {
      speed = 0; throttle = 0; brake = 0; ax = 0; ay = 0; yawRate = 0;
      curTyre = [16.0, 28.0, 26.0, 30.5];
    }

    const r = buildFrame(t, speed, throttle, brake, ax, ay, yawRate, curTyre, 88, 13.9, lat, lon, heading, prevAx);
    frames.push(r.frame);
    lat = r.lat; lon = r.lon; heading = r.heading; prevAx = ax;
  }
  return frames;
}

/**
 * 13. Tripped Rollover (Curb Strike & Barrel Roll) — 80 km/h tripping onto curb
 */
function generateTrippedRolloverCurb(): Frame[] {
  const frames: Frame[] = [];
  let speed = 80, lat = 17.485, lon = 78.475, heading = 35, prevAx = 0;
  const tyre: [number, number, number, number] = [32.0, 32.2, 31.8, 32.0];

  for (let i = 0; i < 90; i++) {
    const t = i * DT;
    let throttle = 45, brake = 0, ax = 0.02, ay = 0.05, yawRate = 0.5;
    let curTyre = [...tyre] as [number, number, number, number];

    if (i >= 26 && i < 33) {
      // Vehicle drifts right toward curb at 80 km/h
      throttle = 15;
      yawRate = 12.0;
      ay = 0.45;
    } else if (i >= 33 && i < 40) {
      // Right wheels strike 15cm concrete curbstone — violent trip impulse
      speed = Math.max(45, speed - 8);
      throttle = 0; brake = 0;
      ax = i === 34 ? -2.4 : -1.2;
      ay = i === 34 ? 3.8 : i === 35 ? 4.2 : 2.0; // Violent lateral trip G
      yawRate = 48.0;
      curTyre = [31.5, 12.0, 31.0, 10.0]; // Right tires burst/flat
    } else if (i >= 40 && i < 55) {
      // Full 360° airborne barrel roll across grass verge
      speed = Math.max(0, speed - 6);
      ax = -0.6;
      ay = Math.sin((i - 40) * 0.4) * 2.8;
      yawRate = 35.0;
      curTyre = [14.0, 8.0, 12.0, 6.0];
    } else if (i >= 55) {
      // Settle at rest after rollover
      speed = 0; throttle = 0; brake = 0; ax = 0; ay = 0; yawRate = 0;
      curTyre = [10.0, 6.0, 8.0, 5.0];
    }

    const r = buildFrame(t, speed, throttle, brake, ax, ay, yawRate, curTyre, 96, 13.2, lat, lon, heading, prevAx);
    frames.push(r.frame);
    lat = r.lat; lon = r.lon; heading = r.heading; prevAx = ax;
  }
  return frames;
}

/**
 * 14. Ditch / Slope Vaulting Rollover — 65 km/h departure into embankment
 */
function generateRolloverDitchSlope(): Frame[] {
  const frames: Frame[] = [];
  let speed = 65, lat = 17.490, lon = 78.480, heading = 320, prevAx = 0;
  const tyre: [number, number, number, number] = [32.1, 32.0, 31.9, 32.1];

  for (let i = 0; i < 85; i++) {
    const t = i * DT;
    let throttle = 35, brake = 0, ax = 0.02, ay = 0.02, yawRate = 0.2;
    let curTyre = [...tyre] as [number, number, number, number];

    if (i >= 28 && i < 35) {
      // Drifts off paved lane onto soft ditch embankment
      throttle = 0; brake = 30;
      ax = -0.35;
      ay = 0.65;
      yawRate = 18.0;
    } else if (i >= 35 && i < 48) {
      // Vehicle rolls 180° onto its roof in ditch slope
      speed = Math.max(0, speed - 6);
      ax = -1.5;
      ay = 3.2;
      yawRate = 32.0;
      curTyre = [18.0, 20.0, 16.0, 18.0];
    } else if (i >= 48) {
      // Inverted roof rest position
      speed = 0; throttle = 0; brake = 0; ax = 0; ay = 0; yawRate = 0;
      curTyre = [12.0, 14.0, 10.0, 12.0];
    }

    const r = buildFrame(t, speed, throttle, brake, ax, ay, yawRate, curTyre, 92, 13.4, lat, lon, heading, prevAx);
    frames.push(r.frame);
    lat = r.lat; lon = r.lon; heading = r.heading; prevAx = ax;
  }
  return frames;
}

/**
 * 15. Wet Road Hydroplaning & 360° Uncontrolled Spin — 95 km/h
 */
function generateHydroplane360Spins(): Frame[] {
  const frames: Frame[] = [];
  let speed = 95, lat = 17.495, lon = 78.485, heading = 0, prevAx = 0;
  const tyre: [number, number, number, number] = [32.0, 32.0, 32.0, 32.0];

  for (let i = 0; i < 90; i++) {
    const t = i * DT;
    let throttle = 50, brake = 0, ax = 0.01, ay = 0.02, yawRate = 0.1;
    let curTyre = [...tyre] as [number, number, number, number];

    if (i >= 26 && i < 33) {
      // Vehicle hits standing water puddle — front tires aquaplane (zero traction)
      throttle = 0; brake = 20;
      ax = -0.15;
      ay = 0.55;
      yawRate = 14.0;
    } else if (i >= 33 && i < 52) {
      // Uncontrolled 360° spin & lateral slide at 95 km/h
      speed = Math.max(15, speed - 5);
      throttle = 0; brake = 80;
      ax = -0.55;
      ay = Math.sin((i - 33) * 0.4) * 2.6;
      yawRate = 42.0; // High yaw spin rate
      curTyre = [28.0, 28.0, 26.0, 26.0];
    } else if (i >= 52 && i < 65) {
      // Friction scrub to halt
      speed = Math.max(0, speed - 4);
      ax = -0.3; ay = 0.2; yawRate = 6.0;
      curTyre = [24.0, 24.0, 22.0, 22.0];
    } else if (i >= 65) {
      speed = 0; throttle = 0; brake = 0; ax = 0; ay = 0; yawRate = 0;
      curTyre = [22.0, 22.0, 20.0, 20.0];
    }

    const r = buildFrame(t, speed, throttle, brake, ax, ay, yawRate, curTyre, 89, 13.8, lat, lon, heading, prevAx);
    frames.push(r.frame);
    lat = r.lat; lon = r.lon; heading = r.heading; prevAx = ax;
  }
  return frames;
}

/**
 * 16. Snap-Oversteer Fishtail Skid — 85 km/h high-speed lane change oscillation
 */
function generateSnapOversteerFishtail(): Frame[] {
  const frames: Frame[] = [];
  let speed = 85, lat = 17.500, lon = 78.490, heading = 15, prevAx = 0;
  const tyre: [number, number, number, number] = [32.2, 32.2, 32.0, 32.0];

  for (let i = 0; i < 85; i++) {
    const t = i * DT;
    let throttle = 40, brake = 0, ax = 0.02, ay = 0.02, yawRate = 0.1;
    let curTyre = [...tyre] as [number, number, number, number];

    if (i >= 25 && i < 32) {
      // Swerve left
      throttle = 10;
      ay = 0.85; yawRate = 26.0;
    } else if (i >= 32 && i < 40) {
      // Snap oversteer rebound right — fishtail cycle 1
      throttle = 0; brake = 40;
      ax = -0.45;
      ay = -1.25; yawRate = -38.0;
      curTyre = [31.0, 30.0, 26.0, 25.0];
    } else if (i >= 40 && i < 50) {
      // Counter-steer pendulum cycle 2
      speed = Math.max(25, speed - 7);
      brake = 60;
      ax = -0.65;
      ay = 0.95; yawRate = 24.0;
      curTyre = [29.0, 28.0, 22.0, 21.0];
    } else if (i >= 50 && i < 65) {
      // Dampening out to halt
      speed = Math.max(0, speed - 5);
      brake = 50;
      ax = -0.4; ay = 0; yawRate = 2.0;
      curTyre = [28.0, 27.0, 20.0, 19.0];
    } else if (i >= 65) {
      speed = 0; throttle = 0; brake = 0; ax = 0; ay = 0; yawRate = 0;
      curTyre = [26.0, 25.0, 18.0, 17.0];
    }

    const r = buildFrame(t, speed, throttle, brake, ax, ay, yawRate, curTyre, 94, 13.6, lat, lon, heading, prevAx);
    frames.push(r.frame);
    lat = r.lat; lon = r.lon; heading = r.heading; prevAx = ax;
  }
  return frames;
}

/**
 * 17. 4-Wheel Emergency ABS Lockup Braking Skid — 110 km/h to 0 km/h
 */
function generateABSLockupBrakingSkid(): Frame[] {
  const frames: Frame[] = [];
  let speed = 110, lat = 17.505, lon = 78.495, heading = 0, prevAx = 0;
  const tyre: [number, number, number, number] = [32.0, 32.0, 32.0, 32.0];

  for (let i = 0; i < 80; i++) {
    const t = i * DT;
    let throttle = 55, brake = 0, ax = 0.02, ay = 0.01, yawRate = 0.0;
    let curTyre = [...tyre] as [number, number, number, number];

    if (i >= 25 && i < 48) {
      // 100% Emergency Braking — 4 wheels locked, heavy tire smoke & friction skid
      speed = Math.max(0, speed - 10);
      throttle = 0; brake = 100;
      ax = -0.98; // Maximum tire-road friction limit
      ay = (Math.random() - 0.5) * 0.08;
      yawRate = (Math.random() - 0.5) * 1.5;
      curTyre = [26.0, 26.0, 25.0, 25.0]; // Hot flat-spotted rubber
    } else if (i >= 48) {
      // Stopped at zero
      speed = 0; throttle = 0; brake = 0; ax = 0; ay = 0; yawRate = 0;
      curTyre = [24.0, 24.0, 23.0, 23.0];
    }

    const r = buildFrame(t, speed, throttle, brake, ax, ay, yawRate, curTyre, 98, 13.5, lat, lon, heading, prevAx);
    frames.push(r.frame);
    lat = r.lat; lon = r.lon; heading = r.heading; prevAx = ax;
  }
  return frames;
}

/**
 * 18. Understeer Plow Skid into Shoulder — 78 km/h saturated front tires
 */
function generateUndersteerPlowSkid(): Frame[] {
  const frames: Frame[] = [];
  let speed = 78, lat = 17.510, lon = 78.500, heading = 45, prevAx = 0;
  const tyre: [number, number, number, number] = [32.1, 32.1, 31.9, 31.9];

  for (let i = 0; i < 80; i++) {
    const t = i * DT;
    let throttle = 35, brake = 0, ax = 0.02, ay = 0.02, yawRate = 0.2;
    let curTyre = [...tyre] as [number, number, number, number];

    if (i >= 26 && i < 42) {
      // Sharp left turn attempted at excessive speed — front tires push wide (understeer plow)
      speed = Math.max(30, speed - 4);
      throttle = 0; brake = 60;
      ax = -0.45;
      ay = 0.78; // Saturated lateral grip
      yawRate = 6.0; // Limited yaw despite high steering angle
      curTyre = [22.0, 24.0, 31.0, 31.0]; // Front tires overheated/scrubbed
    } else if (i >= 42 && i < 55) {
      // Sliding broadside into gravel shoulder
      speed = Math.max(0, speed - 5);
      brake = 80;
      ax = -0.65; ay = 0.3; yawRate = 2.0;
      curTyre = [18.0, 20.0, 28.0, 28.0];
    } else if (i >= 55) {
      speed = 0; throttle = 0; brake = 0; ax = 0; ay = 0; yawRate = 0;
      curTyre = [16.0, 18.0, 26.0, 26.0];
    }

    const r = buildFrame(t, speed, throttle, brake, ax, ay, yawRate, curTyre, 93, 13.7, lat, lon, heading, prevAx);
    frames.push(r.frame);
    lat = r.lat; lon = r.lon; heading = r.heading; prevAx = ax;
  }
  return frames;
}

// ─── Scenario Registry ────────────────────────────────────────────────────────

export function getCrashTestScenarios(): CrashTestScenario[] {
  return [
    // ── Rollover Scenarios ──
    {
      id: "rollover-fishhook",
      title: "NHTSA Fishhook Rollover",
      standard: "Rollover",
      standardBadge: "NHTSA FMVSS 216 · 72 km/h",
      description: "NHTSA dynamic rollover protocol using the Fishhook steering maneuver at 72 km/h. Tests vehicle's static stability factor (SSF), two-wheel lift threshold, and roof crush resistance.",
      frames: generateRolloverFishhook(),
      vehicleStyle: "suv",
      obstacleType: "none",
      impactZone: "rollover",
      impactSpeedKmh: 72,
      impactAngleDeg: 0,
      overlapPct: 0,
      expectedPeakG: 3.5,
      expectedDeltaV: 40,
      expectedSeverity: "severe",
      badgeColor: "#E67E22",
      tag: "Rollover · NHTSA Fishhook",
    },
    {
      id: "tripped-rollover-curb",
      title: "Tripped Curb Strike & Barrel Roll",
      standard: "Rollover",
      standardBadge: "Tripped Rollover · 80 km/h",
      description: "Vehicle drifts onto roadside curb at 80 km/h; right wheels strike 15cm curbstone initiating a violent 360° airborne barrel roll across the grass verge and road.",
      frames: generateTrippedRolloverCurb(),
      vehicleStyle: "suv",
      obstacleType: "curb-embankment",
      impactZone: "tripped-rollover",
      impactSpeedKmh: 80,
      impactAngleDeg: 15,
      overlapPct: 20,
      expectedPeakG: 4.2,
      expectedDeltaV: 55,
      expectedSeverity: "severe",
      badgeColor: "#D35400",
      tag: "Rollover · Tripped Curb 360°",
    },
    {
      id: "rollover-ditch-slope",
      title: "Ditch Embankment Vault & Inversion",
      standard: "Rollover",
      standardBadge: "Slope Vault · 65 km/h",
      description: "Vehicle departs roadway at 65 km/h into a ditch embankment, tripping sideways and vaulting 180° onto its roof structure with full pillar compression.",
      frames: generateRolloverDitchSlope(),
      vehicleStyle: "sedan",
      obstacleType: "curb-embankment",
      impactZone: "rollover",
      impactSpeedKmh: 65,
      impactAngleDeg: 25,
      overlapPct: 30,
      expectedPeakG: 3.2,
      expectedDeltaV: 45,
      expectedSeverity: "severe",
      badgeColor: "#C0392B",
      tag: "Rollover · Ditch Inversion",
    },

    // ── Skid & Loss of Control Scenarios ──
    {
      id: "skid-hydroplane-360",
      title: "Wet Aquaplaning & 360° Spin",
      standard: "Skid & Spin",
      standardBadge: "Hydroplane · 95 km/h · 360°",
      description: "High-speed water slick encounter at 95 km/h causes zero-traction front tire aquaplaning, triggering an uncontrolled 360° yaw spin and broadside skid.",
      frames: generateHydroplane360Spins(),
      vehicleStyle: "sedan",
      obstacleType: "water-slick",
      impactZone: "skid-spin",
      impactSpeedKmh: 95,
      impactAngleDeg: 0,
      overlapPct: 0,
      expectedPeakG: 2.8,
      expectedDeltaV: 60,
      expectedSeverity: "moderate",
      badgeColor: "#2980B9",
      tag: "Skid · 360° Hydroplane Spin",
    },
    {
      id: "skid-oversteer-fishtail",
      title: "Snap Oversteer Fishtail Skid",
      standard: "Skid & Spin",
      standardBadge: "Fishtail · 85 km/h · Snap Oversteer",
      description: "Emergency obstacle avoidance at 85 km/h triggers violent pendulum snap-oversteer oscillations with tire friction smoke and heavy lateral drift marks.",
      frames: generateSnapOversteerFishtail(),
      vehicleStyle: "coupe",
      obstacleType: "none",
      impactZone: "skid-fishtail",
      impactSpeedKmh: 85,
      impactAngleDeg: 0,
      overlapPct: 0,
      expectedPeakG: 2.5,
      expectedDeltaV: 50,
      expectedSeverity: "moderate",
      badgeColor: "#8E44AD",
      tag: "Skid · Snap Oversteer",
    },
    {
      id: "skid-abs-lockup",
      title: "4-Wheel ABS Lockup Braking Skid",
      standard: "Skid & Spin",
      standardBadge: "Emergency Stop · 110 km/h · Locked Wheels",
      description: "Maximum threshold emergency braking at 110 km/h with ABS failure, producing 4-wheel locked rubber skid tracks, dense tire friction smoke, and extreme nosedive.",
      frames: generateABSLockupBrakingSkid(),
      vehicleStyle: "sedan",
      obstacleType: "none",
      impactZone: "skid-lockup",
      impactSpeedKmh: 110,
      impactAngleDeg: 0,
      overlapPct: 0,
      expectedPeakG: 1.1,
      expectedDeltaV: 110,
      expectedSeverity: "moderate",
      badgeColor: "#7F8C8D",
      tag: "Skid · 4-Wheel ABS Lockup",
    },
    {
      id: "understeer-plow-skid",
      title: "Understeer Cornering Plow Skid",
      standard: "Skid & Spin",
      standardBadge: "Understeer Plow · 78 km/h",
      description: "Excessive entry speed into a curve saturates front tire adhesion, causing the vehicle to plow straight ahead off the paved shoulder despite full steering lock.",
      frames: generateUndersteerPlowSkid(),
      vehicleStyle: "sedan",
      obstacleType: "none",
      impactZone: "understeer-skid",
      impactSpeedKmh: 78,
      impactAngleDeg: 25,
      overlapPct: 0,
      expectedPeakG: 1.8,
      expectedDeltaV: 45,
      expectedSeverity: "low",
      badgeColor: "#16A085",
      tag: "Skid · Understeer Plow",
    },

    // ── Standard Crash Tests (NHTSA, IIHS, Euro NCAP, Real-World) ──
    {
      id: "nhtsa-full-frontal",
      title: "NHTSA Full Frontal Rigid Barrier",
      standard: "NHTSA",
      standardBadge: "FMVSS 208 · 35 mph",
      description: "Full-width frontal impact into a fixed rigid barrier at 56 km/h (35 mph). The most fundamental crash test evaluating crumple zone performance and frontal occupant protection.",
      frames: generateNHTSAFullFrontal(),
      vehicleStyle: "sedan",
      obstacleType: "concrete-barrier",
      impactZone: "front",
      impactSpeedKmh: 56,
      impactAngleDeg: 0,
      overlapPct: 100,
      expectedPeakG: 5.8,
      expectedDeltaV: 56,
      expectedSeverity: "severe",
      badgeColor: "#E74C3C",
      tag: "NHTSA NCAP · Full Frontal",
    },
    {
      id: "iihs-small-overlap",
      title: "IIHS 25% Small Overlap",
      standard: "IIHS",
      standardBadge: "IIHS SOF · 40 mph",
      description: "25% driver-side small overlap into a rigid barrier at 64 km/h (40 mph). Simulates narrow offset collisions with poles, trees, or vehicle corners.",
      frames: generateIIHSSmallOverlap(),
      vehicleStyle: "sedan",
      obstacleType: "concrete-barrier",
      impactZone: "front-left",
      impactSpeedKmh: 64,
      impactAngleDeg: 0,
      overlapPct: 25,
      expectedPeakG: 4.5,
      expectedDeltaV: 64,
      expectedSeverity: "severe",
      badgeColor: "#E67E22",
      tag: "IIHS · 25% Small Overlap",
    },
    {
      id: "iihs-moderate-overlap",
      title: "IIHS 40% Moderate Overlap",
      standard: "IIHS",
      standardBadge: "IIHS ODB · 40 mph",
      description: "40% driver-side overlap into a stationary deformable barrier at 64 km/h (40 mph). Tests structural integrity under offset loading conditions.",
      frames: generateIIHSModerateOverlap(),
      vehicleStyle: "sedan",
      obstacleType: "concrete-barrier",
      impactZone: "front-left",
      impactSpeedKmh: 64,
      impactAngleDeg: 0,
      overlapPct: 40,
      expectedPeakG: 4.8,
      expectedDeltaV: 64,
      expectedSeverity: "severe",
      badgeColor: "#E67E22",
      tag: "IIHS · 40% Offset",
    },
    {
      id: "nhtsa-side-mdb",
      title: "NHTSA Side MDB T-Bone",
      standard: "NHTSA",
      standardBadge: "FMVSS 214 · 38.5 mph",
      description: "3,015 lb moving deformable barrier strikes the stationary vehicle at 90° on the driver side at 62 km/h (38.5 mph). Evaluates door intrusion protection.",
      frames: generateNHTSASideMDB(),
      vehicleStyle: "sedan",
      obstacleType: "second-vehicle",
      impactZone: "side-left",
      impactSpeedKmh: 62,
      impactAngleDeg: 90,
      overlapPct: 100,
      expectedPeakG: 5.5,
      expectedDeltaV: 32,
      expectedSeverity: "severe",
      badgeColor: "#E74C3C",
      tag: "NHTSA · Side T-Bone",
    },
    {
      id: "nhtsa-side-pole",
      title: "NHTSA Side Pole (75°)",
      standard: "NHTSA",
      standardBadge: "FMVSS 214 · 20 mph · 75°",
      description: "Vehicle pulled sideways into a 25 cm rigid pole at 32 km/h (20 mph) and 75° angle. Targets the driver head/torso area.",
      frames: generateNHTSASidePole(),
      vehicleStyle: "sedan",
      obstacleType: "utility-pole",
      impactZone: "side-left",
      impactSpeedKmh: 32,
      impactAngleDeg: 75,
      overlapPct: 100,
      expectedPeakG: 4.5,
      expectedDeltaV: 25,
      expectedSeverity: "moderate",
      badgeColor: "#E74C3C",
      tag: "NHTSA · Side Pole 75°",
    },
    {
      id: "euroncap-mpdb",
      title: "Euro NCAP Frontal MPDB",
      standard: "EuroNCAP",
      standardBadge: "MPDB · 50+50 km/h",
      description: "50% overlap mobile progressive deformable barrier test where both the vehicle and a 1400 kg trolley travel at 50 km/h (closing speed 100 km/h).",
      frames: generateEuroNCAPFrontalMPDB(),
      vehicleStyle: "sedan",
      obstacleType: "concrete-barrier",
      impactZone: "front-left",
      impactSpeedKmh: 50,
      impactAngleDeg: 0,
      overlapPct: 50,
      expectedPeakG: 5.2,
      expectedDeltaV: 50,
      expectedSeverity: "severe",
      badgeColor: "#2980B9",
      tag: "Euro NCAP · MPDB Frontal",
    },
    {
      id: "rear-end-highway",
      title: "Rear-End High-Speed Impact",
      standard: "Real-World",
      standardBadge: "80 km/h Rear Strike",
      description: "Subject vehicle is stationary in traffic and struck from behind by a vehicle traveling at 80 km/h. Tests rear crumple zone and whiplash protection.",
      frames: generateRearEndHighSpeed(),
      vehicleStyle: "sedan",
      obstacleType: "second-vehicle",
      impactZone: "rear",
      impactSpeedKmh: 80,
      impactAngleDeg: 0,
      overlapPct: 100,
      expectedPeakG: 4.8,
      expectedDeltaV: 45,
      expectedSeverity: "severe",
      badgeColor: "#8E44AD",
      tag: "Real-World · Rear-End",
    },
    {
      id: "head-on-two-vehicle",
      title: "Head-On Two-Vehicle Collision",
      standard: "Real-World",
      standardBadge: "56+56 km/h Head-On",
      description: "Two vehicles collide head-on, each traveling at 56 km/h (112 km/h closing speed). The most devastating real-world crash configuration.",
      frames: generateHeadOnTwoVehicle(),
      vehicleStyle: "sedan",
      obstacleType: "second-vehicle",
      impactZone: "front",
      impactSpeedKmh: 112,
      impactAngleDeg: 0,
      overlapPct: 80,
      expectedPeakG: 8.5,
      expectedDeltaV: 56,
      expectedSeverity: "severe",
      badgeColor: "#C0392B",
      tag: "Real-World · Head-On",
    },
    {
      id: "intersection-tbone",
      title: "Intersection T-Bone (Red Light)",
      standard: "Real-World",
      standardBadge: "72 km/h · 90° T-Bone",
      description: "Subject vehicle is crossing an intersection when a red-light-running vehicle strikes the passenger side at 72 km/h.",
      frames: generateIntersectionTBone(),
      vehicleStyle: "sedan",
      obstacleType: "second-vehicle",
      impactZone: "side-right",
      impactSpeedKmh: 72,
      impactAngleDeg: 90,
      overlapPct: 100,
      expectedPeakG: 5.8,
      expectedDeltaV: 35,
      expectedSeverity: "severe",
      badgeColor: "#C0392B",
      tag: "Real-World · T-Bone",
    },
    {
      id: "highway-guardrail",
      title: "Highway Guardrail Redirect",
      standard: "Real-World",
      standardBadge: "100 km/h · 25° Angle",
      description: "Vehicle departing the travel lane strikes a W-beam guardrail at 100 km/h and 25° angle. Tests guardrail redirection and integrity.",
      frames: generateHighwayGuardrail(),
      vehicleStyle: "sedan",
      obstacleType: "guardrail",
      impactZone: "front-left",
      impactSpeedKmh: 100,
      impactAngleDeg: 25,
      overlapPct: 30,
      expectedPeakG: 3.1,
      expectedDeltaV: 35,
      expectedSeverity: "moderate",
      badgeColor: "#8E44AD",
      tag: "Real-World · Guardrail",
    },
    {
      id: "utility-pole-fixed",
      title: "Utility Pole / Fixed Object",
      standard: "Real-World",
      standardBadge: "48 km/h · Pole Strike",
      description: "Vehicle departs the roadway and strikes a utility pole head-on at 48 km/h. Concentrated point-load intrusion test.",
      frames: generateUtilityPoleImpact(),
      vehicleStyle: "sedan",
      obstacleType: "utility-pole",
      impactZone: "front",
      impactSpeedKmh: 48,
      impactAngleDeg: 0,
      overlapPct: 15,
      expectedPeakG: 4.8,
      expectedDeltaV: 48,
      expectedSeverity: "severe",
      badgeColor: "#8E44AD",
      tag: "Real-World · Pole Strike",
    },
  ];
}

export function getScenariosByCategory(category: "all" | "rollover" | "skid" | "standard"): CrashTestScenario[] {
  const all = getCrashTestScenarios();
  if (category === "rollover") {
    return all.filter((s) => s.standard === "Rollover");
  }
  if (category === "skid") {
    return all.filter((s) => s.standard === "Skid & Spin");
  }
  if (category === "standard") {
    return all.filter((s) => s.standard === "NHTSA" || s.standard === "IIHS" || s.standard === "EuroNCAP");
  }
  return all;
}
