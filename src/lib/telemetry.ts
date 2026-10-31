// Vehicle black box telemetry model.
// Mirrors a Simulink drive-cycle plant model: throttle/brake -> longitudinal
// dynamics -> speed, RPM, accelerations, GPS dead-reckoning and CAN-bus sensors.

export type Frame = {
  t: number; // seconds since ignition
  speed: number; // km/h
  rpm: number;
  throttle: number; // %
  brake: number; // %
  gear: number;
  lat: number;
  lon: number;
  /** True only when this frame contains a fresh GPS fix or modeled GPS point. */
  gpsFix?: boolean;
  heading: number; // deg
  accelX: number; // g longitudinal
  accelY: number; // g lateral
  yawRate: number; // deg/s
  engineTemp: number; // C
  oilPressure: number; // bar
  fuel: number; // %
  battery: number; // V
  tyre: [number, number, number, number]; // psi
  gForce: number;
  /** Real-time accident risk score: 0 (safe) – 100 (imminent crash). */
  riskScore: number;
  /** Ground-truth event marker carried by labeled EDR CSVs. */
  incidentFlag?: number;
  /** Set after a crash pulse so the replay can hold a safe, stopped post-impact state. */
  postImpact?: boolean;
  /** Scenario name supplied by a labeled training / replay file. */
  scenarioLabel?: string;
};

export type LogEvent = {
  id: number;
  t: number;
  level: "info" | "warn" | "critical";
  code: string;
  message: string;
};

const DT = 0.2; // 5 Hz sample rate

export function initialFrame(): Frame {
  return {
    t: 0,
    speed: 0,
    rpm: 0,
    throttle: 0,
    brake: 0,
    gear: 0,
    lat: 17.4239,
    lon: 78.4738,
    gpsFix: false,
    heading: 42,
    accelX: 0,
    accelY: 0,
    yawRate: 0,
    engineTemp: 42,
    oilPressure: 1.6,
    fuel: 78,
    battery: 13.9,
    tyre: [32.4, 32.1, 31.8, 32.0],
    gForce: 0,
    riskScore: 0,
  };
}

/**
 * Compute a 0–100 accident risk score from current telemetry based on automotive vehicle dynamics:
 * 1. Kamm's Friction Circle Saturation: total acceleration sqrt(ax^2 + ay^2) vs tire adhesion limit.
 * 2. Directional & Yaw Instability: sideslip / oversteer divergence between yaw rate and lateral acceleration.
 * 3. Emergency Longitudinal Deceleration & Jerk: panic braking or collision deceleration pulse.
 * 4. Speed / Kinetic Energy Danger Multiplier: high kinetic energy scales the severity of dynamic perturbations.
 * 5. Mechanical & Component Failure Penalties: TPMS asymmetry, brake-throttle conflict, powertrain anomalies.
 */
export function computeRiskScore(
  speed: number,
  accelX: number,
  accelY: number,
  yawRate: number,
  brake: number,
  throttle: number,
  engineTemp: number,
  tyre: [number, number, number, number],
  battery: number,
  prevAccelX: number = accelX,
): number {
  let risk = 0;

  // 1. Friction Circle Envelope (Kamm's Circle, 0–35 pts)
  // Standard dry asphalt limit mu ~= 0.85g. Beyond 0.7g, tires operate in the non-linear saturation zone.
  const totalG = Math.hypot(accelX, accelY);
  if (totalG > 0.35) {
    // Non-linear escalation as adhesion limit is approached
    const gripRatio = Math.min(1.5, totalG / 0.85);
    risk += Math.min(35, (gripRatio ** 2.2) * 28);
  }

  // 2. Yaw & Directional Instability (0–25 pts)
  // In steady-state cornering: ay ~= v * yawRate. Disparity indicates oversteer spin or understeer plow.
  const speedMs = Math.max(2, speed / 3.6);
  const expectedYawDegS = ((accelY * 9.81) / speedMs) * (180 / Math.PI);
  const yawDivergence = Math.abs(yawRate - expectedYawDegS);
  const absYaw = Math.abs(yawRate);

  if (absYaw > 12 || yawDivergence > 10) {
    const yawStress = Math.max(absYaw / 35, yawDivergence / 25);
    risk += Math.min(25, yawStress * 25);
  }

  // 3. Emergency Deceleration & Longitudinal Jerk (0–25 pts)
  // Severe longitudinal braking (< -0.45g) or violent deceleration impulse
  const decel = Math.abs(Math.min(0, accelX));
  const jerk = Math.abs(accelX - prevAccelX) / DT; // g / second

  if (decel > 0.4) {
    const decelFactor = ((decel - 0.4) / 0.6) * 18;
    risk += Math.min(18, decelFactor);
  }
  if (jerk > 1.2) {
    // High jerk signals emergency collision braking or obstacle contact
    risk += Math.min(12, ((jerk - 1.2) / 2.0) * 12);
  }

  // 4. Kinetic Energy / Speed Severity Multiplier
  // At higher speeds, minor dynamic anomalies (yaw, braking) become catastrophic
  if (speed > 50 && (totalG > 0.4 || absYaw > 15 || decel > 0.4)) {
    const speedMultiplier = Math.min(15, ((speed - 50) / 70) * 15);
    risk += speedMultiplier;
  }

  // 5. Driver Input Panic / Conflicting Pedals (0–10 pts)
  if (brake > 20 && throttle > 30) {
    // Conflicted double-pedal input or throttle runaway
    risk += Math.min(10, (Math.min(brake, throttle) / 100) * 10);
  }

  // 6. Asymmetrical Tire Pressure & Degradation (0–12 pts)
  const minTyre = Math.min(...tyre);
  const tyreDelta = Math.max(...tyre) - minTyre;
  if (minTyre < 26) {
    // Underinflated tire blowout risk
    risk += Math.min(8, ((26 - minTyre) / 8) * 8);
  }
  if (tyreDelta > 4.5) {
    // Asymmetric pressure causes severe yaw pull under braking
    risk += Math.min(6, ((tyreDelta - 4.5) / 5) * 6);
  }

  // 7. Critical Powertrain Health (0–6 pts)
  if (engineTemp > 108) {
    risk += Math.min(4, ((engineTemp - 108) / 10) * 4);
  }
  if (battery < 11.8) {
    risk += Math.min(4, ((11.8 - battery) / 1.5) * 4);
  }

  return Math.round(Math.min(100, Math.max(0, risk)));
}

const GEAR_LIMITS = [0, 30, 55, 85, 120, 160, 220];

function gearFor(speed: number) {
  if (speed < 1) return 0;
  for (let g = 1; g < GEAR_LIMITS.length; g++) {
    if (speed <= (GEAR_LIMITS[g] ?? 999)) return g;
  }
  return 6;
}

// Deterministic-ish pseudo drive cycle driver model
export function step(prev: Frame, mode: "urban" | "highway" | "harsh"): Frame {
  const t = prev.t + DT;
  const target =
    mode === "urban"
      ? 35 + 25 * Math.sin(t / 14) + 8 * Math.sin(t / 3.1)
      : mode === "highway"
        ? 100 + 14 * Math.sin(t / 22)
        : 60 + 55 * Math.sin(t / 5.5) + 20 * Math.sin(t / 1.7);

  const err = Math.max(0, target) - prev.speed;
  const throttle = Math.max(0, Math.min(100, err * (mode === "harsh" ? 9 : 5)));
  const brake = Math.max(0, Math.min(100, -err * (mode === "harsh" ? 10 : 4)));

  // longitudinal dynamics with drag
  const drag = 0.0006 * prev.speed * prev.speed;
  const accelKmhS = throttle * 0.09 - brake * 0.16 - drag;
  const speed = Math.max(0, prev.speed + accelKmhS * DT);
  const accelX = accelKmhS / 3.6 / 9.81;

  const gear = gearFor(speed);
  const rpm =
    gear === 0 ? 760 + Math.sin(t * 3) * 30 : 900 + (speed / (GEAR_LIMITS[gear] ?? 1)) * 5200;

  // steering / heading
  const steer = (mode === "highway" ? 0.6 : 3.2) * Math.sin(t / 6.3) + 0.8 * Math.sin(t / 2.1);
  const yawRate = steer * (speed / 60);
  const heading = (prev.heading + yawRate * DT + 360) % 360;
  const accelY = (((yawRate * Math.PI) / 180) * (speed / 3.6)) / 9.81;

  // GPS dead reckoning
  const dist = (speed / 3.6) * DT; // metres
  const rad = (heading * Math.PI) / 180;
  const lat = prev.lat + (dist * Math.cos(rad)) / 111_320;
  const lon = prev.lon + (dist * Math.sin(rad)) / (111_320 * Math.cos((prev.lat * Math.PI) / 180));

  const engineTemp = Math.min(
    112,
    prev.engineTemp + (0.09 + throttle * 0.0016) - (speed > 60 ? 0.05 : 0),
  );
  const oilPressure = 1.2 + (rpm / 6500) * 3.4;
  const fuel = Math.max(0, prev.fuel - (0.00025 + throttle * 0.000035));
  const battery = 13.6 + Math.sin(t / 9) * 0.4 + (throttle > 60 ? 0.3 : 0);
  const tyre = prev.tyre.map((p, i) =>
    Math.max(24, Math.min(36, p + Math.sin(t / (11 + i * 3)) * 0.02 - (i === 2 ? 0.0035 : 0))),
  ) as Frame["tyre"];

  const gForce = Math.hypot(accelX, accelY);

  const riskScore = computeRiskScore(
    speed,
    accelX,
    accelY,
    yawRate,
    brake,
    throttle,
    engineTemp,
    tyre,
    battery,
    prev.accelX,
  );

  return {
    t,
    speed,
    rpm,
    throttle,
    brake,
    gear,
    lat,
    lon,
    gpsFix: true,
    heading,
    accelX,
    accelY,
    yawRate,
    engineTemp,
    oilPressure,
    fuel,
    battery,
    tyre,
    gForce,
    riskScore,
  };
}

export type ScenarioPreset = {
  id: string;
  /** Shared source trace for synthetic variants; variants are not independent incidents. */
  sourceRunId?: string;
  title: string;
  tag: string;
  badgeColor: string;
  description: string;
  frames: Frame[];
};

/**
 * Generates realistic EDR black box telemetry datasets for standard crash & avoidance scenarios.
 */
export function getScenarioPresets(): ScenarioPreset[] {
  // Scenario 1: High-speed curve entry -> oversteer spin -> barrier collision
  const oversteerFrames: Frame[] = [];
  {
    let speed = 98;
    let heading = 120;
    let lat = 17.4250;
    let lon = 78.4720;
    for (let i = 0; i < 90; i++) {
      const t = +(i * DT).toFixed(2);
      let throttle = 45;
      let brake = 0;
      let ax = 0.05;
      let ay = 0.15;
      let yawRate = 2.5;
      let tyre: [number, number, number, number] = [32.0, 32.2, 31.8, 31.9];

      if (i >= 25 && i < 45) {
        // Entering sharp curve at 112 km/h
        speed = Math.min(114, speed + 1.2);
        throttle = 60;
        yawRate = 18.0;
        ay = 0.72; // Near grip limit
      } else if (i >= 45 && i < 55) {
        // Driver lifts throttle abruptly mid-corner -> dynamic weight transfer -> oversteer breakaway
        throttle = 0;
        brake = 40;
        ax = -0.55;
        yawRate = 44.5; // Rapid spin
        ay = 0.94; // Exceeding tire friction limit
        speed -= 3.5;
      } else if (i >= 55 && i <= 60) {
        // Crash impact with highway guardrail
        speed = Math.max(0, speed - 16);
        brake = 95;
        ax = i === 56 ? -2.95 : i === 57 ? -3.40 : -1.80; // High impact pulse
        ay = i === 56 ? 1.95 : 0.85;
        yawRate = -15.0; // Violent bounce
        tyre = [22.0, 31.8, 14.5, 31.0]; // Front-left & rear-left wheel damage
      } else if (i > 60) {
        // Post-impact rest
        speed = 0;
        throttle = 0;
        brake = 0;
        ax = 0;
        ay = 0;
        yawRate = 0;
        tyre = [18.0, 31.5, 12.0, 30.8];
      }

      const gForce = Math.hypot(ax, ay);
      const prevAx = oversteerFrames.length > 0 ? oversteerFrames[oversteerFrames.length - 1]!.accelX : ax;
      const riskScore = computeRiskScore(speed, ax, ay, yawRate, brake, throttle, 96, tyre, 13.4, prevAx);
      const dist = (speed / 3.6) * DT;
      heading = (heading + yawRate * DT + 360) % 360;
      lat += (dist * Math.cos((heading * Math.PI) / 180)) / 111320;
      lon += (dist * Math.sin((heading * Math.PI) / 180)) / 111320;

      oversteerFrames.push({
        t,
        speed: +speed.toFixed(1),
        rpm: Math.round(speed > 0 ? 1200 + speed * 38 : 0),
        throttle,
        brake,
        gear: gearFor(speed),
        lat: +lat.toFixed(6),
        lon: +lon.toFixed(6),
        heading: +heading.toFixed(1),
        accelX: +ax.toFixed(3),
        accelY: +ay.toFixed(3),
        yawRate: +yawRate.toFixed(2),
        engineTemp: +(92 + i * 0.08).toFixed(1),
        oilPressure: speed > 0 ? 2.8 : 0.8,
        fuel: 68,
        battery: 13.4,
        tyre,
        gForce: +gForce.toFixed(3),
        riskScore,
      });
    }
  }

  // Scenario 2: Highway forward collision (inattention / panic brake too late)
  const forwardImpactFrames: Frame[] = [];
  {
    let speed = 104;
    let heading = 15;
    let lat = 17.4300;
    let lon = 78.4800;
    for (let i = 0; i < 85; i++) {
      const t = +(i * DT).toFixed(2);
      let throttle = 35;
      let brake = 0;
      let ax = 0.0;
      let ay = 0.04;
      let yawRate = 0.5;
      const tyre: [number, number, number, number] = [32.2, 32.1, 32.0, 32.1];

      if (i >= 40 && i < 48) {
        // Driver distracted: vehicle cruising at 102 km/h, stationary queue ahead
        throttle = 25;
        brake = 0;
        ax = 0;
      } else if (i >= 48 && i < 52) {
        // Late reaction panic braking 0.6s before impact
        throttle = 0;
        brake = 100;
        ax = -0.92; // Maximum friction emergency deceleration
        speed -= 5.8;
      } else if (i >= 52 && i <= 56) {
        // Impact at 72 km/h
        speed = Math.max(0, speed - 22);
        brake = 100;
        ax = i === 53 ? -3.85 : i === 54 ? -2.90 : -0.80; // High longitudinal pulse
        ay = 0.35;
      } else if (i > 56) {
        speed = 0;
        throttle = 0;
        brake = 0;
        ax = 0;
        ay = 0;
      }

      const gForce = Math.hypot(ax, ay);
      const prevAx = forwardImpactFrames.length > 0 ? forwardImpactFrames[forwardImpactFrames.length - 1]!.accelX : ax;
      const riskScore = computeRiskScore(speed, ax, ay, yawRate, brake, throttle, 91, tyre, 13.8, prevAx);
      const dist = (speed / 3.6) * DT;
      lat += (dist * Math.cos((heading * Math.PI) / 180)) / 111320;
      lon += (dist * Math.sin((heading * Math.PI) / 180)) / 111320;

      forwardImpactFrames.push({
        t,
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
        engineTemp: 91,
        oilPressure: speed > 0 ? 2.9 : 0.8,
        fuel: 62,
        battery: 13.8,
        tyre,
        gForce: +gForce.toFixed(3),
        riskScore,
      });
    }
  }

  // Scenario 3: Asymmetric rear tire blowout at 110 km/h
  const blowoutFrames: Frame[] = [];
  {
    let speed = 110;
    let heading = 270;
    let lat = 17.4400;
    let lon = 78.4900;
    let rrPressure = 32.0;
    for (let i = 0; i < 90; i++) {
      const t = +(i * DT).toFixed(2);
      let throttle = 40;
      let brake = 0;
      let ax = 0.02;
      let ay = 0.05;
      let yawRate = 0.8;

      if (i >= 35 && i < 55) {
        // Sudden blowout in rear-right tire
        rrPressure = Math.max(11.0, rrPressure - 2.8);
        throttle = 15;
        // Asymmetric drag induces yaw pull to the right (+6 to +14 deg/s)
        yawRate = 12.5;
        ay = 0.48;
        ax = -0.22;
        speed -= 1.8;
      } else if (i >= 55 && i < 70) {
        // Driver countersteers and brakes moderately
        brake = 65;
        throttle = 0;
        yawRate = -8.2;
        ay = -0.62;
        ax = -0.58;
        speed -= 4.2;
      } else if (i >= 70) {
        // Safely pulled onto shoulder
        speed = Math.max(0, speed - 3.5);
        brake = 30;
        yawRate = 0;
        ax = speed > 0 ? -0.25 : 0;
        ay = 0;
      }

      const tyre: [number, number, number, number] = [32.1, 32.3, 31.9, +rrPressure.toFixed(1)];
      const gForce = Math.hypot(ax, ay);
      const prevAx = blowoutFrames.length > 0 ? blowoutFrames[blowoutFrames.length - 1]!.accelX : ax;
      const riskScore = computeRiskScore(speed, ax, ay, yawRate, brake, throttle, 93, tyre, 13.7, prevAx);
      const dist = (speed / 3.6) * DT;
      heading = (heading + yawRate * DT + 360) % 360;
      lat += (dist * Math.cos((heading * Math.PI) / 180)) / 111320;
      lon += (dist * Math.sin((heading * Math.PI) / 180)) / 111320;

      blowoutFrames.push({
        t,
        speed: +speed.toFixed(1),
        rpm: Math.round(speed > 0 ? 1000 + speed * 35 : 750),
        throttle,
        brake,
        gear: gearFor(speed),
        lat: +lat.toFixed(6),
        lon: +lon.toFixed(6),
        heading: +heading.toFixed(1),
        accelX: +ax.toFixed(3),
        accelY: +ay.toFixed(3),
        yawRate: +yawRate.toFixed(2),
        engineTemp: 93,
        oilPressure: 2.7,
        fuel: 54,
        battery: 13.7,
        tyre,
        gForce: +gForce.toFixed(3),
        riskScore,
      });
    }
  }

  // Scenario 4: High-speed swerve avoidance (Near-miss, ESC intervention)
  const swerveFrames: Frame[] = [];
  {
    let speed = 88;
    let heading = 90;
    let lat = 17.4100;
    let lon = 78.4600;
    for (let i = 0; i < 80; i++) {
      const t = +(i * DT).toFixed(2);
      let throttle = 45;
      let brake = 0;
      let ax = 0.04;
      let ay = 0.02;
      let yawRate = 0.4;
      const tyre: [number, number, number, number] = [32.4, 32.2, 32.0, 32.1];

      if (i >= 30 && i < 35) {
        // Sudden highway obstacle -> aggressive left swerve
        throttle = 0;
        brake = 35;
        ax = -0.38;
        ay = 0.76;
        yawRate = 26.5;
        speed -= 1.8;
      } else if (i >= 35 && i < 40) {
        // Counter-steer back to right lane -> ESC intervenes
        brake = 50;
        ax = -0.52;
        ay = -0.74;
        yawRate = -28.0;
        speed -= 2.5;
      } else if (i >= 40 && i < 55) {
        // Stabilizing in adjacent lane
        brake = 15;
        ax = -0.15;
        ay = 0.12;
        yawRate = 2.0;
        speed = Math.max(55, speed - 1.2);
      } else if (i >= 55) {
        // Continued driving safely
        throttle = 35;
        brake = 0;
        ax = 0.08;
        ay = 0.02;
        yawRate = 0.2;
        speed = Math.min(75, speed + 0.8);
      }

      const gForce = Math.hypot(ax, ay);
      const prevAx = swerveFrames.length > 0 ? swerveFrames[swerveFrames.length - 1]!.accelX : ax;
      const riskScore = computeRiskScore(speed, ax, ay, yawRate, brake, throttle, 89, tyre, 13.9, prevAx);
      const dist = (speed / 3.6) * DT;
      heading = (heading + yawRate * DT + 360) % 360;
      lat += (dist * Math.cos((heading * Math.PI) / 180)) / 111320;
      lon += (dist * Math.sin((heading * Math.PI) / 180)) / 111320;

      swerveFrames.push({
        t,
        speed: +speed.toFixed(1),
        rpm: Math.round(1100 + speed * 35),
        throttle,
        brake,
        gear: gearFor(speed),
        lat: +lat.toFixed(6),
        lon: +lon.toFixed(6),
        heading: +heading.toFixed(1),
        accelX: +ax.toFixed(3),
        accelY: +ay.toFixed(3),
        yawRate: +yawRate.toFixed(2),
        engineTemp: 89,
        oilPressure: 2.8,
        fuel: 72,
        battery: 13.9,
        tyre,
        gForce: +gForce.toFixed(3),
        riskScore,
      });
    }
  }

  // Scenario 5: Nominal Highway & City Commute (Safe baseline)
  const nominalFrames: Frame[] = [];
  {
    let current = initialFrame();
    nominalFrames.push(current);
    for (let i = 1; i < 90; i++) {
      current = step(current, i < 45 ? "highway" : "urban");
      nominalFrames.push(current);
    }
  }

  return [
    {
      id: "oversteer",
      title: "Oversteer Spin & Barrier Collision",
      tag: "Severe Crash · 3.4g",
      badgeColor: "#F4827A",
      description: "High-speed turn entry, sudden throttle lift-off inducing rear axle breakaway and guardrail impact.",
      frames: oversteerFrames,
    },
    {
      id: "forward-impact",
      title: "Distracted Driver Forward Collision",
      tag: "Severe Crash · 3.8g",
      badgeColor: "#F4827A",
      description: "Highway cruising with delayed braking reaction (0.4s pre-impact), resulting in high-speed collision.",
      frames: forwardImpactFrames,
    },
    {
      id: "blowout",
      title: "Asymmetrical Rear Tire Blowout",
      tag: "Loss of Control · Emergency Stop",
      badgeColor: "#C9B1D9",
      description: "Rapid pressure drop to 11 psi in rear-right tire creating yaw drag and emergency shoulder evacuation.",
      frames: blowoutFrames,
    },
    {
      id: "swerve-evasion",
      title: "Emergency Obstacle Swerve (ESC Near-Miss)",
      tag: "Near-Miss · 0.76g ESC Recovery",
      badgeColor: "#C9B1D9",
      description: "Violent double lane-change maneuver with counter-steer, successfully stabilized by ESC without collision.",
      frames: swerveFrames,
    },
    {
      id: "nominal",
      title: "Nominal Highway & Urban Drive",
      tag: "Safe Baseline · Nominal 0.18g",
      badgeColor: "#27AE60",
      description: "Nominal drive cycle adhering to speed limits, moderate braking and zero traction limit exceedances.",
      frames: nominalFrames,
    },
  ];
}

export function detectEvents(f: Frame, prev: Frame, nextId: number): LogEvent[] {
  const out: LogEvent[] = [];
  const add = (level: LogEvent["level"], code: string, message: string) =>
    out.push({ id: nextId + out.length, t: f.t, level, code, message });

  if (f.accelX < -0.45 && prev.accelX >= -0.45) add("warn", "DTC-B012", "Harsh braking detected");
  if (f.accelX > 0.4 && prev.accelX <= 0.4) add("warn", "DTC-A007", "Aggressive acceleration");
  if (Math.abs(f.accelY) > 0.45 && Math.abs(prev.accelY) <= 0.45)
    add("warn", "DTC-C031", "High lateral g in corner");
  if (f.gForce > 1.6 && prev.gForce <= 1.6)
    add("critical", "EDR-CRASH", "Crash threshold exceeded — event snapshot frozen");
  if (f.speed > 120 && prev.speed <= 120) add("warn", "SPD-OVR", "Overspeed above 120 km/h");
  if (f.engineTemp > 105 && prev.engineTemp <= 105)
    add("critical", "ENG-OVT", "Coolant over-temperature");
  if (f.tyre.some((p) => p < 28) && !prev.tyre.some((p) => p < 28))
    add("warn", "TPMS-LOW", "Tyre pressure below threshold");
  // ── Predictive risk events ─────────────────────────────────────────────
  if (f.riskScore >= 90 && prev.riskScore < 90)
    add("critical", "RISK-CRIT", `Accident risk critical — score ${f.riskScore}/100`);
  else if (f.riskScore >= 70 && prev.riskScore < 70)
    add("warn", "RISK-HIGH", `Elevated accident risk — score ${f.riskScore}/100`);
  if (Math.floor(f.t) % 60 === 0 && Math.floor(prev.t) % 60 !== 0)
    add("info", "LOG-SYNC", "Telemetry block committed to non-volatile store");
  return out;
}

export function toCSV(frames: Frame[]): string {
  const head =
    "time_s,speed_kmh,rpm,throttle_pct,brake_pct,gear,lat,lon,heading_deg,accel_x_g,accel_y_g,yaw_rate_dps,engine_temp_c,oil_bar,fuel_pct,battery_v,tyre_fl,tyre_fr,tyre_rl,tyre_rr,risk_score";
  const rows = frames.map((f) =>
    [
      f.t.toFixed(2),
      f.speed.toFixed(2),
      f.rpm.toFixed(0),
      f.throttle.toFixed(1),
      f.brake.toFixed(1),
      f.gear,
      f.lat.toFixed(6),
      f.lon.toFixed(6),
      f.heading.toFixed(2),
      f.accelX.toFixed(3),
      f.accelY.toFixed(3),
      f.yawRate.toFixed(2),
      f.engineTemp.toFixed(1),
      f.oilPressure.toFixed(2),
      f.fuel.toFixed(2),
      f.battery.toFixed(2),
      ...f.tyre.map((p) => p.toFixed(1)),
      f.riskScore,
    ].join(","),
  );
  return [head, ...rows].join("\n");
}
