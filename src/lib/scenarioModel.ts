import type { Frame, ScenarioPreset } from "./telemetry";

const FEATURES = [
  "meanSpeed", "speedChange", "speedRange", "meanThrottle", "meanBrake", "peakBrake", "brakeChange",
  "longitudinalMin", "longitudinalMax", "longitudinalRms", "lateralMaxAbs", "lateralRms",
  "yawMaxAbs", "yawMeanAbs", "yawChange", "minimumTire", "tireSpread", "tireDrop",
  "peakRisk", "riskChange", "speedMax",
] as const;

type FeatureName = (typeof FEATURES)[number];
type FeatureVector = Record<FeatureName, number>;
type LabeledVector = { label: string; runId: string; phase: "pre-incident" | "impact"; vector: FeatureVector };

export type ScenarioModel = {
  features: FeatureName[];
  means: Record<LabeledVector["phase"], FeatureVector>;
  scales: Record<LabeledVector["phase"], FeatureVector>;
  examples: LabeledVector[];
  classes: string[];
  runCount: number;
  windowCount: number;
};

export type ScenarioMatch = {
  label: string;
  similarity: number;
  candidates: { label: string; similarity: number }[];
  window: "incident pulse" | "latest telemetry";
  samplesUsed: number;
};

export type OllamaPrediction = {
  prediction: string;
  evidence: string[];
  confidence: number;
  nextAction: string;
  uncertainty: string;
  scene: {
    obstacleType: "none" | "concrete-barrier" | "guardrail" | "second-vehicle" | "animal" | "utility-pole" | "curb-embankment" | "water-slick";
    impactZone: "front" | "front-left" | "front-right" | "rear" | "rear-left" | "rear-right" | "side-left" | "side-right" | "rollover" | "skid-spin" | "skid-fishtail" | "understeer-skid";
    severity: "low" | "moderate" | "severe";
    impactSpeedKmh: number;
    deltaVKmh: number;
    peakGForce: number;
  };
};

const mean = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;

function featureVector(frames: Frame[]): FeatureVector {
  const first = frames[0];
  const last = frames.at(-1);
  const speeds = frames.map((frame) => frame.speed);
  const longG = frames.map((frame) => Number.isFinite(frame.accelX) ? frame.accelX : 0);
  const lateral = frames.map((frame) => Number.isFinite(frame.accelY) ? frame.accelY : 0);
  const lateralG = lateral.map(Math.abs);
  const yaw = frames.map((frame) => Math.abs(frame.yawRate));
  const tireMin = frames.map((frame) => Math.min(...frame.tyre));
  const tireSpread = frames.map((frame) => Math.max(...frame.tyre) - Math.min(...frame.tyre));
  const risks = frames.map((frame) => frame.riskScore);
  const brakes = frames.map((frame) => frame.brake);
  return {
    meanSpeed: mean(speeds),
    speedChange: first && last ? last.speed - first.speed : 0,
    speedRange: speeds.length ? Math.max(...speeds) - Math.min(...speeds) : 0,
    meanThrottle: mean(frames.map((frame) => frame.throttle)),
    meanBrake: mean(brakes),
    peakBrake: Math.max(0, ...brakes),
    brakeChange: first && last ? last.brake - first.brake : 0,
    longitudinalMin: Math.min(0, ...longG),
    longitudinalMax: Math.max(0, ...longG),
    longitudinalRms: Math.sqrt(mean(longG.map((value) => value * value))),
    lateralMaxAbs: Math.max(0, ...lateralG),
    lateralRms: Math.sqrt(mean(lateral.map((value) => value * value))),
    yawMaxAbs: Math.max(0, ...yaw),
    yawMeanAbs: mean(yaw),
    yawChange: first && last ? last.yawRate - first.yawRate : 0,
    minimumTire: Math.min(36, ...tireMin),
    tireSpread: Math.max(0, ...tireSpread),
    tireDrop: first && last ? Math.min(...last.tyre) - Math.min(...first.tyre) : 0,
    peakRisk: Math.max(0, ...risks),
    riskChange: first && last ? last.riskScore - first.riskScore : 0,
    speedMax: Math.max(0, ...speeds),
  };
}

const eventWindow = (frames: Frame[], eventTime: number) =>
  frames.filter((frame) => frame.t >= eventTime - 0.2 && frame.t <= eventTime + 0.2);

function preIncidentWindows(frames: Frame[], onsetTime: number): Frame[][] {
  const eligible = frames.filter((frame) => frame.t < onsetTime - 0.2);
  if (eligible.length < 3) return [];
  const start = eligible[0]!.t;
  const end = eligible.at(-1)!.t;
  const availableDuration = end - start;
  const duration = Math.min(1, availableDuration);
  if (duration <= 0) return [];
  const lastStart = Math.max(start, end - duration);
  const step = Math.max(duration * 0.4, 0.2);
  const starts: number[] = [];
  for (let t = start; t <= lastStart + 1e-6; t += step) starts.push(t);
  if (!starts.length || lastStart - starts.at(-1)! > 0.08) starts.push(lastStart);
  const sampledStarts = starts.length <= 6
    ? starts
    : Array.from({ length: 6 }, (_, i) => starts[Math.round(i * (starts.length - 1) / 5)]!);
  return sampledStarts
    .map((windowStart) => eligible.filter((frame) => frame.t >= windowStart && frame.t <= windowStart + duration + 1e-6))
    .filter((window) => window.length >= 3);
}

const median = (values: number[]) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

const FEATURE_WEIGHTS: Record<FeatureName, number> = {
  meanSpeed: 0.8, speedChange: 0.9, speedRange: 0.65, meanThrottle: 0.45, meanBrake: 0.7, peakBrake: 0.7, brakeChange: 0.65,
  longitudinalMin: 1.1, longitudinalMax: 1.05, longitudinalRms: 0.95, lateralMaxAbs: 1.05, lateralRms: 0.95,
  yawMaxAbs: 0.95, yawMeanAbs: 0.85, yawChange: 0.7, minimumTire: 0.8, tireSpread: 0.65, tireDrop: 0.7,
  peakRisk: 0.65, riskChange: 0.65, speedMax: 0.7,
};

/** Fit a standardized nearest-neighbor scenario classifier to the labeled EDR cases. */
export function trainScenarioModel(presets: ScenarioPreset[]): ScenarioModel {
  const examples: LabeledVector[] = [];
  for (const preset of presets) {
    const onset = preset.frames.find((frame) => (frame.incidentFlag ?? 0) > 0);
    if (!onset) continue;
    const label = preset.title.replace(/\s+variant\s+\d+$/i, "");
    const runId = preset.sourceRunId ?? preset.id;
    const before = preIncidentWindows(preset.frames, onset.t);
    const impact = eventWindow(preset.frames, onset.t);
    before.forEach((window) => examples.push({ label, runId, phase: "pre-incident", vector: featureVector(window) }));
    if (impact.length >= 3) examples.push({ label, runId, phase: "impact", vector: featureVector(impact) });
  }
  const means = { "pre-incident": {} as FeatureVector, impact: {} as FeatureVector };
  const scales = { "pre-incident": {} as FeatureVector, impact: {} as FeatureVector };
  for (const phase of ["pre-incident", "impact"] as const) {
    for (const feature of FEATURES) {
      const byRun = new Map<string, number[]>();
      examples.filter((example) => example.phase === phase).forEach((example) => {
        const values = byRun.get(example.runId) ?? [];
        values.push(example.vector[feature]);
        byRun.set(example.runId, values);
      });
      // Overlapping windows are training variety, not independent observations.
      // Fit robust normalization on one median per CSV run to avoid overweighting long logs.
      const values = [...byRun.values()].map((runValues) => median(runValues));
      const center = median(values);
      const deviations = values.map((value) => Math.abs(value - center));
      const madScale = median(deviations) * 1.4826;
      const q1 = median(values.filter((value) => value <= median(values)));
      const q3 = median(values.filter((value) => value >= median(values)));
      const robustScale = madScale > 1e-8 ? madScale : (q3 - q1) / 1.349;
      means[phase][feature] = center;
      scales[phase][feature] = Math.max(robustScale, 0.05);
    }
  }
  return {
    features: [...FEATURES],
    means,
    scales,
    examples,
    classes: [...new Set(examples.map((example) => example.label))].sort(),
    runCount: new Set(presets.map((preset) => preset.sourceRunId ?? preset.id)).size,
    windowCount: examples.length,
  };
}

export function predictScenario(model: ScenarioModel, frames: Frame[], incidentObserved = false): ScenarioMatch | null {
  if (!model.examples.length || frames.length < 3) return null;
  const orderedFrames = frames.filter((frame) => Number.isFinite(frame.t)).sort((a, b) => a.t - b.t);
  if (orderedFrames.length < 3) return null;
  const marked = orderedFrames.find((frame) => (frame.incidentFlag ?? 0) > 0);
  let window: Frame[];
  let windowType: ScenarioMatch["window"];
  const impactFrame = marked ?? (incidentObserved ? orderedFrames.reduce((peak, frame) => frame.gForce > peak.gForce ? frame : peak) : undefined);
  const phase: LabeledVector["phase"] = impactFrame ? "impact" : "pre-incident";
  if (impactFrame) {
    window = eventWindow(orderedFrames, impactFrame.t);
    windowType = "incident pulse";
  } else {
    const latest = orderedFrames.at(-1)!.t;
    window = orderedFrames.filter((frame) => frame.t >= latest - 1 && frame.t <= latest);
    windowType = "latest telemetry";
  }
  if (window.length < 3) return null;
  const observed = featureVector(window);
  const relevantExamples = model.examples.filter((example) => example.phase === phase);
  const distances = relevantExamples.map((example) => {
    const distance = model.features.reduce((sum, feature) => {
      const delta = (observed[feature] - example.vector[feature]) / model.scales[phase][feature];
      return sum + FEATURE_WEIGHTS[feature] * Math.min(delta * delta, 25);
    }, 0) / model.features.reduce((sum, feature) => sum + FEATURE_WEIGHTS[feature], 0);
    return { label: example.label, runId: example.runId, distance: Math.sqrt(distance) };
  }).sort((a, b) => a.distance - b.distance);

  // A run can contribute many overlapping windows, but only one vote per label/run.
  const perRun = new Map<string, { label: string; distances: number[] }>();
  for (const item of distances) {
    const key = `${item.label}::${item.runId}`;
    const current = perRun.get(key);
    if (current) current.distances.push(item.distance);
    else perRun.set(key, { label: item.label, distances: [item.distance] });
  }
  const byClass = new Map<string, number[]>();
  for (const item of perRun.values()) {
    const values = byClass.get(item.label) ?? [];
    // Synthetic windows from one source CSV count as one evidence source.
    // The median across that source's windows prevents a single lucky window
    // from creating an artificially strong nearest-case result.
    values.push(median(item.distances));
    byClass.set(item.label, values);
  }
  const candidates = [...byClass.entries()]
    .map(([label, values]) => {
      const distance = median(values);
      // This is a descriptive fit score, not a calibrated accident probability.
      const similarity = Math.round(100 * Math.exp(-0.5 * distance));
      return { label, similarity };
    })
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, 3);
  const best = candidates[0];
  if (!best) return null;
  return { label: best.label, similarity: best.similarity, candidates, window: windowType, samplesUsed: window.length };
}
