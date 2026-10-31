import * as THREE from "three";
import type { IncidentReport } from "@/lib/incident";
import type { Frame } from "@/lib/telemetry";

export type ImpactZone =
  | "front"
  | "front-left"
  | "front-right"
  | "front-offset-25"
  | "front-offset-40"
  | "rear"
  | "rear-left"
  | "rear-right"
  | "side-left"
  | "side-right"
  | "rollover"
  | "tripped-rollover"
  | "skid-spin"
  | "skid-fishtail"
  | "skid-lockup"
  | "understeer-skid"
  | "nominal";

export type DamageConfig = {
  impactZone: ImpactZone;
  severity: "none" | "low" | "moderate" | "severe";
  peakGForce: number;
  deltaV: number;
  impactVector: THREE.Vector3;
  impactCenter: THREE.Vector3;
  crumpleRadius: number;
  maxPenetrationDepth: number;
  stressFactor: number;
  brokenLights: { frontLeft: boolean; frontRight: boolean; rearLeft: boolean; rearRight: boolean };
  poppedHood: boolean;
  poppedBumper: boolean;
  shatteredGlass: boolean;
  structuralIntegrityPct: number;
  // Advanced forensic damage states
  blownTires: { frontLeft: boolean; frontRight: boolean; rearLeft: boolean; rearRight: boolean };
  collapsedSuspension: { frontLeft: boolean; frontRight: boolean; rearLeft: boolean; rearRight: boolean };
  airbagDeployed: boolean;
  fluidLeak: boolean;
  doorSeparation: boolean;
  /** Impact angle in degrees (0 = head-on, 90 = perpendicular T-bone, 75 = oblique pole) */
  impactAngleDeg: number;
  /** Overlap percentage for offset tests (100 = full width, 40 = IIHS moderate, 25 = IIHS small) */
  overlapPct: number;
};

/**
 * Derives 3D physics-based damage parameters from EDR incident report and telemetry frames.
 */
export function calculateDamageConfig(
  report: IncidentReport,
  frames: Frame[],
  sceneOverride?: { impactZone: ImpactZone; peakGForce?: number },
): DamageConfig {
  const measuredPeakG = frames.length > 0 ? Math.max(...frames.map((f) => f.gForce)) : 0.0;
  const peakG = sceneOverride?.peakGForce ?? measuredPeakG;
  const maxAccelX = frames.length > 0 ? Math.max(...frames.map((f) => Math.abs(f.accelX))) : 0.0;
  const minAccelY = frames.length > 0 ? Math.min(...frames.map((f) => f.accelY)) : 0.0;
  const maxAccelY = frames.length > 0 ? Math.max(...frames.map((f) => f.accelY)) : 0.0;
  const deltaV = report.deltaV > 0 ? report.deltaV : Math.max(0, peakG * 14.5);

  let impactZone: ImpactZone = "nominal";
  let impactAngleDeg = 0;
  let overlapPct = 100;
  const headline = (report.headline + " " + report.cause + " " + report.verdict).toLowerCase();

  if (report.status === "no-incident" || report.severity === "none") {
    impactZone = "nominal";
  } else if (headline.includes("tripped rollover") || headline.includes("curb flip") || headline.includes("ditch rollover") || headline.includes("barrel roll")) {
    impactZone = "tripped-rollover";
  } else if (headline.includes("rollover") || headline.includes("roof") || headline.includes("fishhook")) {
    impactZone = "rollover";
  } else if (headline.includes("wet road") || headline.includes("hydroplane") || headline.includes("aquaplane") || headline.includes("offroad skid")) {
    impactZone = "skid-spin";
  } else if (headline.includes("blowout") || headline.includes("tyre failure") || headline.includes("tire failure")) {
    impactZone = "skid-fishtail";
  } else if (headline.includes("runoff") || headline.includes("lane drift")) {
    impactZone = "understeer-skid";
  } else if (headline.includes("curb impact") || headline.includes("pileup")) {
    impactZone = "front";
  } else if (headline.includes("fishtail") || headline.includes("snap oversteer") || headline.includes("oversteer skid")) {
    impactZone = "skid-fishtail";
  } else if (headline.includes("abs lockup") || headline.includes("locked wheel") || headline.includes("emergency brake skid") || headline.includes("braking skid")) {
    impactZone = "skid-lockup";
  } else if (headline.includes("understeer") || headline.includes("plow skid")) {
    impactZone = "understeer-skid";
  } else if (headline.includes("25% overlap") || headline.includes("small overlap")) {
    impactZone = "front-offset-25";
    overlapPct = 25;
  } else if (headline.includes("40% overlap") || headline.includes("moderate overlap") || headline.includes("mpdb")) {
    impactZone = "front-offset-40";
    overlapPct = 40;
  } else if (headline.includes("head-on") || headline.includes("headon") || headline.includes("frontal") || headline.includes("animal strike") || minAccelY < -1.8) {
    if (headline.includes("left") || maxAccelX > 1.2) {
      impactZone = "front-left";
    } else if (headline.includes("right")) {
      impactZone = "front-right";
    } else {
      impactZone = "front";
    }
  } else if (headline.includes("rear-end") || headline.includes("rear end") || headline.includes("rear impact") || maxAccelY > 1.6) {
    impactZone = "rear";
  } else if (headline.includes("t-bone") || headline.includes("side impact") || headline.includes("broadside") || headline.includes("sideswipe") || headline.includes("lateral")) {
    impactAngleDeg = 90;
    if (headline.includes("left") || headline.includes("driver")) {
      impactZone = "side-left";
    } else {
      impactZone = "side-right";
    }
  } else if (headline.includes("pole") && headline.includes("75")) {
    impactZone = "side-left";
    impactAngleDeg = 75;
  } else if (headline.includes("guardrail")) {
    impactZone = "front-left";
    impactAngleDeg = 25;
    overlapPct = 30;
  } else if (headline.includes("spin") || headline.includes("skid")) {
    impactZone = "skid-spin";
  } else {
    // Default based on lateral vs longitudinal G-force
    if (Math.abs(minAccelY) > maxAccelX * 1.5) {
      impactZone = "front";
    } else if (maxAccelX > 1.5) {
      impactZone = "side-left";
    } else {
      impactZone = "front-left";
    }
  }

  if (sceneOverride) impactZone = sceneOverride.impactZone;

  // Define 3D collision focal point and direction vector in vehicle coordinate space (Z = front, X = right, Y = up)
  const impactCenter = new THREE.Vector3();
  const impactVector = new THREE.Vector3();

  switch (impactZone) {
    case "front":
      impactCenter.set(0, 0.45, 2.3);
      impactVector.set(0, -0.05, -1).normalize();
      break;
    case "front-left":
      impactCenter.set(-0.85, 0.45, 2.1);
      impactVector.set(0.35, -0.05, -0.9).normalize();
      break;
    case "front-right":
      impactCenter.set(0.85, 0.45, 2.1);
      impactVector.set(-0.35, -0.05, -0.9).normalize();
      break;
    case "front-offset-25":
      // IIHS 25% small overlap — extreme driver corner
      impactCenter.set(-0.92, 0.42, 2.2);
      impactVector.set(0.55, -0.08, -0.82).normalize();
      break;
    case "front-offset-40":
      // IIHS 40% moderate overlap — driver-side offset
      impactCenter.set(-0.72, 0.44, 2.15);
      impactVector.set(0.42, -0.06, -0.88).normalize();
      break;
    case "rear":
      impactCenter.set(0, 0.5, -2.2);
      impactVector.set(0, 0.05, 1).normalize();
      break;
    case "rear-left":
      impactCenter.set(-0.85, 0.5, -2.0);
      impactVector.set(0.4, 0.05, 0.9).normalize();
      break;
    case "rear-right":
      impactCenter.set(0.85, 0.5, -2.0);
      impactVector.set(-0.4, 0.05, 0.9).normalize();
      break;
    case "side-left":
      impactCenter.set(-1.0, 0.6, 0.1);
      if (impactAngleDeg === 75) {
        impactVector.set(0.97, 0, 0.26).normalize();
      } else {
        impactVector.set(1, 0, 0).normalize();
      }
      break;
    case "side-right":
      impactCenter.set(1.0, 0.6, 0.1);
      impactVector.set(-1, 0, 0).normalize();
      break;
    case "rollover":
      impactCenter.set(-0.2, 1.45, 0.1);
      impactVector.set(0.15, -1, -0.1).normalize();
      break;
    case "tripped-rollover":
      impactCenter.set(-0.35, 1.45, 0.2);
      impactVector.set(0.3, -1, -0.15).normalize();
      break;
    case "skid-spin":
      impactCenter.set(-0.75, 0.35, -1.2);
      impactVector.set(0.8, -0.1, 0.6).normalize();
      break;
    case "skid-fishtail":
      impactCenter.set(0.7, 0.4, -1.8);
      impactVector.set(-0.85, -0.05, 0.5).normalize();
      break;
    case "skid-lockup":
      impactCenter.set(0, 0.3, 2.0);
      impactVector.set(0, -0.2, -0.98).normalize();
      break;
    case "understeer-skid":
      impactCenter.set(0.65, 0.4, 1.9);
      impactVector.set(-0.7, -0.1, -0.7).normalize();
      break;
    case "nominal":
    default:
      impactCenter.set(0, 0.4, 2.3);
      impactVector.set(0, 0, -1);
      break;
  }

  // Magnitude scaling based on severity and G forces
  const sevMult =
    report.severity === "severe" ? 1.0 : report.severity === "moderate" ? 0.65 : report.severity === "low" ? 0.35 : 0.0;

  const crumpleRadius = (1.1 + Math.min(peakG * 0.18, 1.2)) * Math.max(0.4, sevMult);
  const maxPenetrationDepth = (0.28 + Math.min(deltaV * 0.008, 0.55)) * sevMult;
  const stressFactor = Math.min(1.0, (peakG / 4.0) * sevMult);

  // ── Broken Lights ──
  // Side impacts can also shatter the nearest headlamp or taillamp
  const brokenLights = {
    frontLeft:
      (impactZone === "front" || impactZone === "front-left" || impactZone === "side-left") && sevMult >= 0.35,
    frontRight:
      (impactZone === "front" || impactZone === "front-right" || impactZone === "side-right") && sevMult >= 0.35,
    rearLeft:
      (impactZone === "rear" || impactZone === "rear-left" || impactZone === "side-left" || impactZone === "rollover") &&
      sevMult >= 0.35,
    rearRight:
      (impactZone === "rear" || impactZone === "rear-right" || impactZone === "side-right" || impactZone === "rollover") &&
      sevMult >= 0.35,
  };

  const poppedHood = (impactZone.startsWith("front") || impactZone === "rollover") && sevMult >= 0.5;
  // Rear bumper can also be pushed off in a rear-end or rollover
  const poppedBumper =
    (impactZone.startsWith("front") || impactZone.startsWith("rear") || impactZone === "rollover") && sevMult >= 0.4;
  // Glass shatters in any severe+ impact, or in rollovers at moderate
  const shatteredGlass = sevMult >= 0.65 || impactZone === "rollover" || (sevMult >= 0.5 && impactZone.startsWith("side"));
  const structuralIntegrityPct = Math.max(12, Math.round(100 - (peakG * 12 + deltaV * 0.5) * sevMult));

  // ── Blown Tires ──
  // A direct rear impact also flattens the rear tires
  const blownTires = {
    frontLeft:
      (impactZone === "front-left" || impactZone === "side-left" || impactZone === "front") && sevMult >= 0.45,
    frontRight:
      (impactZone === "front-right" || impactZone === "side-right" || impactZone === "front") && sevMult >= 0.45,
    rearLeft:
      (impactZone === "rear-left" || impactZone === "side-left" || impactZone === "rear") && sevMult >= 0.5,
    rearRight:
      (impactZone === "rear-right" || impactZone === "side-right" || impactZone === "rear") && sevMult >= 0.5,
  };

  // ── Suspension Collapse ──
  // Direct rear impact collapses rear corners; rollover collapses all corners
  const collapsedSuspension = {
    frontLeft:
      (impactZone === "front-left" || impactZone === "front" || impactZone === "rollover") && sevMult >= 0.55,
    frontRight:
      (impactZone === "front-right" || impactZone === "front" || impactZone === "rollover") && sevMult >= 0.55,
    rearLeft:
      (impactZone === "rear-left" || impactZone === "side-left" || impactZone === "rear" || impactZone === "rollover") &&
      sevMult >= 0.6,
    rearRight:
      (impactZone === "rear-right" || impactZone === "side-right" || impactZone === "rear" || impactZone === "rollover") &&
      sevMult >= 0.6,
  };

  // ── Airbag Deployment ──
  // Modern vehicles deploy curtain airbags in rear and side impacts too
  const airbagDeployed = impactZone !== "nominal" && (peakG >= 2.0 || sevMult >= 0.5);

  // ── Fluid Leak ──
  // Rear impacts rupture the fuel tank; side impacts can sever coolant hoses
  const fluidLeak =
    (impactZone.startsWith("front") ||
      impactZone.startsWith("rear") ||
      impactZone.startsWith("side") ||
      impactZone === "rollover") &&
    sevMult >= 0.4;

  // ── Door Separation ──
  // Any non-nominal zone at sufficient severity can stress door hinges
  const doorSeparation =
    (impactZone.startsWith("side") ||
      impactZone.startsWith("front") ||
      impactZone.startsWith("rear") ||
      impactZone === "rollover") &&
    sevMult >= 0.5;

  return {
    impactZone,
    severity: report.severity,
    peakGForce: peakG,
    deltaV,
    impactVector,
    impactCenter,
    crumpleRadius,
    maxPenetrationDepth,
    stressFactor,
    brokenLights,
    poppedHood,
    poppedBumper,
    shatteredGlass,
    structuralIntegrityPct,
    blownTires,
    collapsedSuspension,
    airbagDeployed,
    fluidLeak,
    doorSeparation,
    impactAngleDeg,
    overlapPct,
  };
}

// Reusable scratch objects to eliminate GC allocations per frame
const _scratchV = new THREE.Vector3();
const _scratchToCenter = new THREE.Vector3();
const _colSafe = new THREE.Color("#27AE60");
const _colLow = new THREE.Color("#F39C12");
const _colHigh = new THREE.Color("#E74C3C");
const _colCrit = new THREE.Color("#8E44AD");
const _scratchColor = new THREE.Color();

/**
 * Maps linear animation timeline (0..1) to realistic kinetic crash trajectory with
 * approach velocity, impact deceleration impulse, angular yaw rotation, elastic metal rebound, and damper settling.
 */
export function getKineticCrashCurve(
  t: number,
  damage?: DamageConfig,
): {
  deformationProgress: number;
  chassisPitch: number;
  chassisRoll: number;
  chassisYaw: number;
  chassisPos: { x: number; y: number; z: number };
  impactShakeIntensity: number;
  wheelSpin: number;
} {
  const zone = damage?.impactZone ?? "front";
  const penDepth = damage ? Math.min(0.38, damage.maxPenetrationDepth * 0.6) : 0.18;
  // Let the classifier's measured/estimated pulse shape the response without
  // allowing a single outlier to create an implausibly violent trajectory.
  const impulseScale = damage
    ? THREE.MathUtils.clamp(0.68 + Math.min(damage.peakGForce, 7) * 0.06 + Math.min(damage.deltaV, 80) * 0.003, 0.68, 1.25)
    : 1;
  const rearImpact = zone === "rear" || zone === "rear-left" || zone === "rear-right";
  const isNominal = damage?.severity === "none" || zone === "nominal";

  if (t <= 0) {
    return {
      deformationProgress: 0,
      chassisPitch: 0,
      chassisRoll: 0,
      chassisYaw: 0,
      chassisPos: { x: 0, y: 0, z: -3.5 },
      impactShakeIntensity: 0,
      wheelSpin: 0,
    };
  }

  // Phase 1: Pre-impact Approach (t: 0 -> 0.20)
  if (t < 0.2) {
    const p = t / 0.2;
    const currentZ = -3.5 * (1.0 - p);
    let dive = Math.sin(p * Math.PI * 0.5) * -0.06;
    let roll = 0;
    let yaw = 0;
    let posX = 0;

    if (zone === "rollover") {
      // Fishhook steering maneuver: sharp initial turn right then snap left
      yaw = Math.sin(p * Math.PI * 2.0) * 0.15;
      roll = Math.sin(p * Math.PI * 2.0) * -0.12;
      posX = Math.sin(p * Math.PI) * 0.2;
    } else if (zone === "tripped-rollover") {
      yaw = p * 0.22;
      roll = -p * 0.18;
      posX = p * 0.35;
    } else if (zone === "skid-spin") {
      yaw = p * 0.35;
      posX = p * 0.25;
      roll = -p * 0.08;
    } else if (zone === "skid-fishtail") {
      yaw = Math.sin(p * Math.PI * 3.0) * 0.22;
      posX = Math.sin(p * Math.PI * 3.0) * 0.18;
    } else if (zone === "skid-lockup") {
      dive = -0.09 * p; // Severe nose dive under 4-wheel lockup
    } else if (zone === "understeer-skid") {
      yaw = 0.12 * p;
      posX = 0.3 * p;
    }

    return {
      deformationProgress: 0,
      chassisPitch: dive,
      chassisRoll: roll,
      chassisYaw: yaw,
      chassisPos: { x: posX, y: 0, z: currentZ },
      impactShakeIntensity: 0,
      wheelSpin: p * 16.0,
    };
  }

  if (isNominal) {
    const p = (t - 0.2) / 0.8;
    return {
      deformationProgress: 0,
      chassisPitch: 0,
      chassisRoll: 0,
      chassisYaw: 0,
      chassisPos: { x: 0, y: 0, z: p * 3.5 },
      impactShakeIntensity: 0,
      wheelSpin: 16.0 + p * 16.0,
    };
  }

  // Phase 2: Explosive Impact Crush & Deceleration Pulse (t: 0.20 -> 0.68)
  if (t < 0.68) {
    const p = (t - 0.2) / 0.48;
    const impactEase = p * p * (3 - 2 * p);
    const crush = 1.0 - Math.pow(1.0 - p, 3.2);
    // A damped, high-frequency impact pulse reads as body vibration without a hard shake cut.
    const shake = Math.sin(p * Math.PI * 8.0) * Math.exp(-p * 3.8) * 0.055 * impulseScale;

    const currentZ = (rearImpact ? -1 : 1) * penDepth * Math.sin(p * Math.PI * 0.5);

    let pitch = -0.06 + Math.sin(p * Math.PI) * 0.09;
    let roll = Math.sin(p * Math.PI * 8.0) * (1.0 - p) * 0.04;
    let yaw = 0;
    let posX = 0;
    let posY = 0;
    let wheelSpin = 16.0 * (1.0 - p);

    if (zone === "front-offset-25") {
      yaw = 0.52 * Math.sin(p * Math.PI * 0.5);
      roll = -0.1 * Math.sin(p * Math.PI);
      posX = -0.35 * Math.sin(p * Math.PI * 0.5);
    } else if (zone === "front-offset-40") {
      yaw = 0.42 * Math.sin(p * Math.PI * 0.5);
      roll = -0.08 * Math.sin(p * Math.PI);
      posX = -0.28 * Math.sin(p * Math.PI * 0.5);
    } else if (zone === "front-left") {
      yaw = 0.38 * Math.sin(p * Math.PI * 0.5);
      roll = -0.07 * Math.sin(p * Math.PI);
      posX = -0.25 * Math.sin(p * Math.PI * 0.5);
    } else if (zone === "front-right") {
      yaw = -0.38 * Math.sin(p * Math.PI * 0.5);
      roll = 0.07 * Math.sin(p * Math.PI);
      posX = 0.25 * Math.sin(p * Math.PI * 0.5);
    } else if (zone === "side-left") {
      posX = 0.55 * Math.sin(p * Math.PI * 0.5);
      roll = 0.18 * Math.sin(p * Math.PI * 0.5);
      yaw = 0.15 * Math.sin(p * Math.PI);
    } else if (zone === "side-right") {
      posX = -0.55 * Math.sin(p * Math.PI * 0.5);
      roll = -0.18 * Math.sin(p * Math.PI * 0.5);
      yaw = -0.15 * Math.sin(p * Math.PI);
    } else if (zone === "rear-left") {
      yaw = -0.28 * Math.sin(p * Math.PI * 0.5);
      roll = 0.08 * Math.sin(p * Math.PI);
      posX = 0.18 * Math.sin(p * Math.PI * 0.5);
      pitch = 0.08 * Math.sin(p * Math.PI);
    } else if (zone === "rear-right") {
      yaw = 0.28 * Math.sin(p * Math.PI * 0.5);
      roll = -0.08 * Math.sin(p * Math.PI);
      posX = -0.18 * Math.sin(p * Math.PI * 0.5);
      pitch = 0.08 * Math.sin(p * Math.PI);
    } else if (zone === "rollover") {
      // Fishhook Rollover: Vehicle flips onto driver side / roof (180° roll)
      roll = p * Math.PI * 1.15;
      posY = Math.sin(p * Math.PI) * 0.55;
      posX = -0.45 * Math.sin(p * Math.PI * 0.5);
      yaw = p * 0.4;
      pitch = Math.sin(p * Math.PI) * 0.12;
    } else if (zone === "tripped-rollover") {
      // Tripped Curb Rollover: Full 360° violent barrel roll with airborne vault
      roll = -0.18 * (1 - impactEase) + impactEase * Math.PI * 2.0; // Complete 360 degree roll
      posY = Math.sin(p * Math.PI) * 0.95; // Airborne apex
      posX = 0.35 + 0.45 * Math.sin(p * Math.PI * 0.5);
      yaw = 0.22 + 0.43 * impactEase;
      pitch = -0.06 + Math.sin(p * Math.PI * 2.0) * 0.16;
    } else if (zone === "skid-spin") {
      // 360° Uncontrolled Yaw Spin & Drift
      yaw = 0.35 + (Math.PI * 2.0 - 0.35) * impactEase; // Full 360 spin, continuous from approach
      posX = 0.25 + Math.sin(p * Math.PI) * 0.9;
      roll = Math.sin(p * Math.PI * 2.0) * 0.12;
      pitch = -0.04 * (1.0 - p);
      wheelSpin = 24.0; // Wheels spinning out on wet surface
    } else if (zone === "skid-fishtail") {
      // Violent Snap-Oversteer Fishtail Oscillations
      yaw = Math.sin(p * Math.PI * 3.2) * 0.65 * (1.0 - p * 0.4);
      posX = Math.sin(p * Math.PI * 3.2) * 0.55 * (1.0 - p * 0.4);
      roll = -Math.sin(p * Math.PI * 3.2) * 0.15 * (1.0 - p * 0.4);
      pitch = -0.05 * (1.0 - p);
    } else if (zone === "skid-lockup") {
      // Emergency 4-Wheel Lockup Braking Skid
      pitch = -0.09 - 0.02 * Math.sin(p * Math.PI * 0.5); // Hard nosedive
      wheelSpin = 0.0; // Locked wheels!
      yaw = Math.sin(p * Math.PI * 4.0) * 0.03; // Slight tire shimmy
    } else if (zone === "understeer-skid") {
      // Understeer plow: front slides wide
      yaw = 0.12 + 0.20 * Math.sin(p * Math.PI * 0.5);
      posX = 0.30 + 0.65 * Math.sin(p * Math.PI * 0.5);
      roll = -0.08 * Math.sin(p * Math.PI * 0.5);
    } else if (zone === "rear") {
      pitch = 0.08 * Math.sin(p * Math.PI);
    }

    // Tune recoil, body roll and yaw with the predicted/recorded pulse strength.
    pitch *= impulseScale;
    roll *= impulseScale;
    yaw *= impulseScale;
    posX *= impulseScale;
    posY *= impulseScale;

    return {
      // Metal stays permanently deformed after the pulse; the chassis suspension
      // rebounds separately below, so the crumple must never spring back.
      deformationProgress: Math.min(1, crush),
      chassisPitch: pitch,
      chassisRoll: roll,
      chassisYaw: yaw,
      chassisPos: { x: posX, y: posY, z: currentZ },
      impactShakeIntensity: shake,
      wheelSpin,
    };
  }

  // Phase 3: Elastic Rebound, Settle, & Final Rest (t: 0.68 -> 1.0)
  const p = (t - 0.68) / 0.32;
  const settleDecay = Math.exp(-p * 4.2);
  const settleOscillation = Math.cos(p * Math.PI * 6.0) * 0.03 * settleDecay;
  const finalDeform = 1.0 + settleOscillation;

  // Carry the impact displacement across the phase boundary, then ease the vehicle back.
  const reboundEase = p * p * (3 - 2 * p);
  const reboundDirection = rearImpact ? -1 : 1;
  const reboundZ = reboundDirection * (penDepth * (1 - reboundEase) - 0.28 * reboundEase + Math.sin(p * Math.PI * 5.0) * 0.03 * settleDecay);

  let pitch = -0.06 * settleDecay + Math.sin(p * Math.PI * 4.0) * 0.015 * settleDecay;
  let roll = Math.cos(p * Math.PI * 4.0) * 0.01 * settleDecay;
  let yaw = 0;
  let posX = 0;
  let posY = 0;

  if (zone === "front-offset-25") {
    yaw = 0.52 + Math.sin(p * Math.PI * 3.0) * 0.018 * settleDecay;
    posX = -0.35;
  } else if (zone === "front-offset-40") {
    yaw = 0.42 + Math.sin(p * Math.PI * 3.0) * 0.016 * settleDecay;
    posX = -0.28;
  } else if (zone === "front-left") {
    yaw = 0.38 + Math.sin(p * Math.PI * 3.0) * 0.015 * settleDecay;
    posX = -0.25;
  } else if (zone === "front-right") {
    yaw = -0.38 - Math.sin(p * Math.PI * 3.0) * 0.015 * settleDecay;
    posX = 0.25;
  } else if (zone === "side-left") {
    posX = 0.55;
    roll = 0.08 + 0.10 * settleDecay;
  } else if (zone === "side-right") {
    posX = -0.55;
    roll = -0.08 - 0.10 * settleDecay;
  } else if (zone === "rear-left") {
    yaw = -0.28;
    posX = 0.18;
    pitch = 0.04 * settleDecay;
  } else if (zone === "rear-right") {
    yaw = 0.28;
    posX = -0.18;
    pitch = 0.04 * settleDecay;
  } else if (zone === "rollover") {
    roll = Math.PI + 0.15 * Math.PI * settleDecay + Math.sin(p * Math.PI * 3.0) * 0.04 * settleDecay;
    posY = 0;
    posX = -0.45;
    yaw = 0.4;
  } else if (zone === "tripped-rollover") {
    roll = Math.PI * 2.0 + Math.sin(p * Math.PI * 3.0) * 0.03 * settleDecay;
    posY = 0;
    posX = 0.8;
    yaw = 0.65;
  } else if (zone === "skid-spin") {
    yaw = Math.PI * 2.0;
    posX = 0.25;
  } else if (zone === "skid-fishtail") {
    yaw = 0.25 * settleDecay;
    posX = 0.3;
  } else if (zone === "skid-lockup") {
    pitch = -0.09 * settleDecay - 0.01;
  } else if (zone === "understeer-skid") {
    yaw = 0.32;
    posX = 0.95;
  }

  return {
    deformationProgress: Math.max(0.96, Math.min(1.04, finalDeform)),
    chassisPitch: pitch,
    chassisRoll: roll,
    chassisYaw: yaw,
    chassisPos: { x: posX, y: posY, z: reboundZ },
    impactShakeIntensity: settleDecay * 0.02,
    wheelSpin: 16.0,
  };
}

/**
 * Procedurally deforms a Three.js geometry in-place with multi-harmonic metallic
 * sheet buckling (accordion longitudinal folding + transverse ripple shear).
 * Zero memory allocation per frame for butter-smooth 60+ FPS performance.
 */
export function deformGeometry(
  geometry: THREE.BufferGeometry,
  originalPositions: Float32Array,
  damage: DamageConfig,
  progress: number = 1.0,
  partType?: "body" | "hood" | "bumper" | "glass" | "wheel" | "door" | "airbag",
  localImpactCenter: THREE.Vector3 = damage.impactCenter,
  localImpactVector: THREE.Vector3 = damage.impactVector,
): void {
  // Airbag meshes are scale-animated separately; skip vertex deformation to avoid geometry corruption
  if (partType === "airbag") return;
  const posAttr = geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
  if (!posAttr) return;

  const currentPositions = posAttr.array as Float32Array;

  // Reset to original positions when no damage
  if (damage.severity === "none" || damage.maxPenetrationDepth <= 0.001 || progress <= 0) {
    currentPositions.set(originalPositions);
    posAttr.needsUpdate = true;
    geometry.computeVertexNormals();
    return;
  }

  const count = posAttr.count;
  const center = localImpactCenter;
  const dir = localImpactVector;
  const radius = damage.crumpleRadius;
  const maxDepth = damage.maxPenetrationDepth * progress;

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const x = originalPositions[i3]!;
    const y = originalPositions[i3 + 1]!;
    const z = originalPositions[i3 + 2]!;
    _scratchV.set(x, y, z);

    const dist = _scratchV.distanceTo(center);

    if (dist < radius) {
      // Smooth cubic hermite falloff
      const t = 1.0 - dist / radius;
      const falloff = t * t * (3.0 - 2.0 * t);

      // Multi-harmonic metallic sheet crumple simulation
      // 1. Primary longitudinal accordion compression ripples
      const accordionHarmonic = Math.sin((x * dir.z - z * dir.x) * 14.0 + y * 8.0) * 0.08 * t;
      // 2. High-frequency stamped metal plastic buckling
      const microWrinkle = Math.cos(x * 24.0 + z * 20.0 + y * 18.0) * 0.045 * t;
      // 3. Transverse shear sag
      const shearRipple = Math.sin(y * 16.0 + (x + z) * 10.0) * 0.03 * t;

      const totalDisplacement = maxDepth * falloff + (accordionHarmonic + microWrinkle + shearRipple) * maxDepth * 0.45;

      // Displace along impact vector
      _scratchV.addScaledVector(dir, totalDisplacement);

      // Inward lateral buckling towards impact axis
      _scratchToCenter.subVectors(center, _scratchV).normalize();
      _scratchV.addScaledVector(_scratchToCenter, totalDisplacement * 0.28 * falloff);

      // Downward gravity deformation on heavy impacts
      if (damage.severity === "severe" && partType !== "wheel") {
        _scratchV.y -= totalDisplacement * 0.18;
      }
    }

    currentPositions[i3] = _scratchV.x;
    currentPositions[i3 + 1] = _scratchV.y;
    currentPositions[i3 + 2] = _scratchV.z;
  }

  posAttr.needsUpdate = true;
  geometry.computeVertexNormals();
}

/**
 * Computes vertex color attributes for FEA (Finite Element Analysis) stress heatmap in-place.
 * Zero memory allocation per frame.
 */
export function applyStressHeatmap(
  geometry: THREE.BufferGeometry,
  damage: DamageConfig,
  progress: number = 1.0,
): void {
  const posAttr = geometry.getAttribute("position");
  if (!posAttr) return;

  let colorAttr = geometry.getAttribute("color") as THREE.BufferAttribute | undefined;
  if (!colorAttr || colorAttr.count !== posAttr.count) {
    colorAttr = new THREE.BufferAttribute(new Float32Array(posAttr.count * 3), 3);
    geometry.setAttribute("color", colorAttr);
  }

  const colors = colorAttr.array as Float32Array;
  const count = posAttr.count;
  const center = damage.impactCenter;
  const radius = damage.crumpleRadius * 1.5;

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    _scratchV.set(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
    const dist = _scratchV.distanceTo(center);

    let stress = 0.0;
    if (dist < radius && damage.severity !== "none") {
      const t = 1.0 - dist / radius;
      stress = Math.min(1.0, t * damage.stressFactor * progress * 1.4);
    }

    if (stress < 0.25) {
      _scratchColor.lerpColors(_colSafe, _colLow, stress / 0.25);
    } else if (stress < 0.7) {
      _scratchColor.lerpColors(_colLow, _colHigh, (stress - 0.25) / 0.45);
    } else {
      _scratchColor.lerpColors(_colHigh, _colCrit, (stress - 0.7) / 0.3);
    }

    colors[i3] = _scratchColor.r;
    colors[i3 + 1] = _scratchColor.g;
    colors[i3 + 2] = _scratchColor.b;
  }

  colorAttr.needsUpdate = true;
}

/**
 * Generates a procedural radial spiderweb crack alpha/normal map for laminated safety glass.
 */
export function createSpiderwebGlassTexture(): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  ctx.clearRect(0, 0, 512, 512);

  // Impact center
  const cx = 256;
  const cy = 256;

  // Concentric spiderweb rings
  ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
  ctx.lineWidth = 1.8;

  for (let r = 20; r < 240; r += 22 + Math.random() * 8) {
    ctx.beginPath();
    const segments = 16;
    for (let s = 0; s <= segments; s++) {
      const angle = (s / segments) * Math.PI * 2;
      const jitterR = r + (Math.random() - 0.5) * 12;
      const px = cx + Math.cos(angle) * jitterR;
      const py = cy + Math.sin(angle) * jitterR;
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }

  // Radial fracture spokes radiating from impact point
  const rays = 28;
  for (let i = 0; i < rays; i++) {
    const baseAngle = (i / rays) * Math.PI * 2 + (Math.random() - 0.5) * 0.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);

    let curX = cx;
    let curY = cy;
    const steps = 6;
    for (let st = 1; st <= steps; st++) {
      const dist = (st / steps) * 240;
      const angle = baseAngle + (Math.random() - 0.5) * 0.35;
      curX = cx + Math.cos(angle) * dist;
      curY = cy + Math.sin(angle) * dist;
      ctx.lineTo(curX, curY);
    }
    ctx.stroke();
  }

  // Crushed frosted glass center
  const grad = ctx.createRadialGradient(cx, cy, 5, cx, cy, 60);
  grad.addColorStop(0, "rgba(255, 255, 255, 0.95)");
  grad.addColorStop(0.5, "rgba(240, 240, 240, 0.6)");
  grad.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, 60, 0, Math.PI * 2);
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

export interface ForensicTimelineEvent {
  timeMs: number;
  label: string;
  category: "contact" | "glass" | "airbag" | "structure" | "fluids";
  active: boolean;
}

/**
 * Returns chronological sequence of crash events for forensic inspection.
 */
export function getForensicTimelineEvents(progress: number, damage: DamageConfig): ForensicTimelineEvent[] {
  const zone = damage.impactZone;

  if (zone === "rollover" || zone === "tripped-rollover") {
    return [
      { timeMs: 0, label: "T-0.5s: Lateral G Exceeded & Steering Snap", category: "contact", active: progress >= 0.05 },
      { timeMs: 30, label: "T0: Tire Trip / Two-Wheel Lift-Off", category: "contact", active: progress >= 0.20 },
      { timeMs: 65, label: "T0+65ms: Side Curtain Airbag Deployment", category: "airbag", active: progress >= 0.30 && damage.airbagDeployed },
      { timeMs: 120, label: "T0+120ms: Primary Roof Rail Impact & Sparks", category: "structure", active: progress >= 0.45 },
      { timeMs: 180, label: "T0+180ms: A/B Pillar Buckling & Window Blowout", category: "glass", active: progress >= 0.60 && damage.shatteredGlass },
      { timeMs: 240, label: "T0+240ms: Dynamic Barrel Roll Airborne Phase", category: "contact", active: progress >= 0.75 },
      { timeMs: 350, label: "T0+350ms: Inverted Ground Rest & Fuel Cutoff", category: "fluids", active: progress >= 0.90 && damage.fluidLeak },
    ];
  }

  if (zone.startsWith("skid") || zone === "understeer-skid") {
    return [
      { timeMs: 0, label: "T-0.5s: Sudden Steering Input / Loss of Traction", category: "contact", active: progress >= 0.05 },
      { timeMs: 40, label: "T0: High Slip Angle & Heavy Tire Scrub", category: "contact", active: progress >= 0.20 },
      { timeMs: 90, label: "T0+90ms: Uncontrolled Yaw Rotation & Friction Smoke", category: "structure", active: progress >= 0.35 },
      { timeMs: 150, label: "T0+150ms: Emergency ESP / Counter-Steer Rate Spike", category: "airbag", active: progress >= 0.50 },
      { timeMs: 220, label: "T0+220ms: Lateral Drift & 4-Wheel Skid Marks", category: "contact", active: progress >= 0.70 },
      { timeMs: 320, label: "T0+320ms: Kinetic Energy Dissipated & Rest", category: "fluids", active: progress >= 0.90 },
    ];
  }

  return [
    { timeMs: 0, label: "T-0.5s: Pre-impact Braking & Skid", category: "contact", active: progress >= 0.05 },
    { timeMs: 18, label: "T0: Primary Structural Impact & Sparking", category: "contact", active: progress >= 0.18 },
    { timeMs: 25, label: "T0+25ms: Windshield Spiderweb & Headlamp Failure", category: "glass", active: progress >= 0.22 },
    { timeMs: 35, label: "T0+35ms: Driver & Passenger Airbag Deployment", category: "airbag", active: progress >= 0.28 && damage.airbagDeployed },
    { timeMs: 50, label: "T0+50ms: Tire Blowout & Wheel Camber Collapse", category: "structure", active: progress >= 0.35 && Object.values(damage.blownTires).some(Boolean) },
    { timeMs: 80, label: "T0+80ms: Hood Buckle & Bumper Detachment", category: "structure", active: progress >= 0.45 && damage.poppedHood },
    { timeMs: 150, label: "T0+150ms: Kinetic Rebound & Airbag Deflation", category: "airbag", active: progress >= 0.65 },
    { timeMs: 300, label: "T0+300ms: Radiator Steam & Oil / Coolant Leak", category: "fluids", active: progress >= 0.75 && damage.fluidLeak },
  ];
}

