import { parseLogFile } from "@/lib/importLog";
import type { ScenarioPreset } from "@/lib/telemetry";

const scenarioFiles = import.meta.glob<string>("./scenarios/*.csv", {
  eager: true,
  query: "?raw",
  import: "default",
});
const augmentedTrainingFiles = import.meta.glob<string>("./scenarios/augmented/*.csv", {
  eager: true,
  query: "?raw",
  import: "default",
});

const titleFromFilename = (filename: string) =>
  filename
    .replace(/^SIMULATED_/, "")
    .replace(/\.csv$/i, "")
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

/** The supplied labeled EDR records are the source of truth for demo scenarios. */
export function getScenarioPresets(): ScenarioPreset[] {
  return Object.entries(scenarioFiles)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, csv]) => {
      const filename = path.split("/").pop() ?? path;
      const title = titleFromFilename(filename);
      const { frames } = parseLogFile(filename, csv);
      frames.forEach((frame) => {
        frame.scenarioLabel = title;
      });
      const firstEvent = frames.find((frame) => (frame.incidentFlag ?? 0) > 0);
      return {
        id: filename.replace(/\.csv$/i, ""),
        sourceRunId: filename.replace(/_variant_\d+\.csv$/i, "").replace(/\.csv$/i, ""),
        title,
        tag: firstEvent ? `Labeled event · ${firstEvent.t.toFixed(1)} s` : "Labeled telemetry",
        badgeColor: "#d7ff62",
        description: `${frames.length} recorded ECU samples · ${firstEvent ? `event marker at ${firstEvent.t.toFixed(1)} s` : "no event marker"}`,
        frames,
      };
    });
}

/** Synthetic, source-derived traces train the classifier without appearing as extra replay choices. */
export function getAugmentedTrainingPresets(): ScenarioPreset[] {
  return Object.entries(augmentedTrainingFiles)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, csv]) => {
      const filename = path.split("/").pop() ?? path;
      const title = titleFromFilename(filename);
      const { frames } = parseLogFile(filename, csv);
      frames.forEach((frame) => { frame.scenarioLabel = title; });
      return {
        id: filename.replace(/\.csv$/i, ""),
        sourceRunId: filename.replace(/_variant_\d+\.csv$/i, "").replace(/\.csv$/i, ""),
        title,
        tag: "Synthetic training trace",
        badgeColor: "#d7ff62",
        description: `${frames.length} augmented ECU samples · derived from the matching source scenario`,
        frames,
      };
    });
}

export function getScenarioReferenceProfiles(presets: ScenarioPreset[] = getScenarioPresets()) {
  return presets.map(({ title, frames }) => {
    const onset = Math.max(0, frames.findIndex((frame) => (frame.incidentFlag ?? 0) > 0));
    const onsetTime = frames[onset]?.t ?? 0;
    const preIncident = frames.filter((frame) => frame.t >= onsetTime - 1 && frame.t < onsetTime);
    const window = frames.filter((frame) => frame.t >= onsetTime - 0.2 && frame.t <= onsetTime + 0.2);
    const preEventFrames = frames.filter((frame) => frame.t < onsetTime - 0.2);
    const preEventStart = preEventFrames[0]?.t ?? 0;
    const preEventEnd = preEventFrames.at(-1)?.t ?? 0;
    const trainingWindowDuration = Math.min(1, Math.max(0, preEventEnd - preEventStart));
    const trainingWindowStarts: number[] = [];
    if (trainingWindowDuration > 0) {
      const lastStart = Math.max(preEventStart, preEventEnd - trainingWindowDuration);
      for (let t = preEventStart; t <= lastStart + 1e-6; t += Math.max(trainingWindowDuration * 0.4, 0.2)) {
        trainingWindowStarts.push(t);
      }
      if (!trainingWindowStarts.length || lastStart - trainingWindowStarts.at(-1)! > 0.08) trainingWindowStarts.push(lastStart);
    }
    const sampledTrainingStarts = trainingWindowStarts.length <= 6
      ? trainingWindowStarts
      : Array.from({ length: 6 }, (_, i) => trainingWindowStarts[Math.round(i * (trainingWindowStarts.length - 1) / 5)]!);
    const trainingWindows = sampledTrainingStarts.map((start) => {
      const samples = preEventFrames.filter((frame) => frame.t >= start && frame.t <= start + trainingWindowDuration + 1e-6);
      const first = samples[0];
      const last = samples.at(-1);
      return {
        startSeconds: +start.toFixed(2),
        durationSeconds: +trainingWindowDuration.toFixed(2),
        sampleCount: samples.length,
        meanSpeedKmh: +(samples.reduce((sum, frame) => sum + frame.speed, 0) / Math.max(1, samples.length)).toFixed(1),
        speedChangeKmh: +((last?.speed ?? 0) - (first?.speed ?? 0)).toFixed(1),
        meanThrottlePercent: +(samples.reduce((sum, frame) => sum + frame.throttle, 0) / Math.max(1, samples.length)).toFixed(1),
        peakBrakePercent: +Math.max(0, ...samples.map((frame) => frame.brake)).toFixed(1),
        peakLongitudinalG: +Math.max(0, ...samples.map((frame) => Math.abs(frame.accelX))).toFixed(2),
        peakLateralG: +Math.max(0, ...samples.map((frame) => Math.abs(frame.accelY))).toFixed(2),
        peakYawRateDps: +Math.max(0, ...samples.map((frame) => Math.abs(frame.yawRate))).toFixed(1),
        minimumTirePressurePsi: +Math.min(36, ...samples.map((frame) => Math.min(...frame.tyre))).toFixed(1),
        peakRiskIndex: +Math.max(0, ...samples.map((frame) => frame.riskScore)).toFixed(0),
      };
    }).filter((sample) => sample.sampleCount >= 3);
    const caseName = title.toLowerCase();
    const likelyObstacle = caseName.includes("animal")
      ? "animal"
      : caseName.includes("wet")
        ? "water-slick"
        : caseName.includes("curb") || caseName.includes("runoff") || caseName.includes("rollover")
          ? "curb-embankment"
          : caseName.includes("collision") || caseName.includes("broadside") || caseName.includes("sideswipe") || caseName.includes("pileup") || caseName.includes("impact")
            ? "second-vehicle"
            : "none";
    const likelyImpactZone = caseName.includes("rollover")
      ? "rollover"
      : caseName.includes("wet") || caseName.includes("skid")
        ? "skid-spin"
        : caseName.includes("runoff") || caseName.includes("lane drift")
          ? "understeer-skid"
          : caseName.includes("rear end")
            ? "rear"
            : caseName.includes("side") || caseName.includes("broadside") || caseName.includes("sideswipe")
              ? "side-left"
              : "front";
    return {
      scenario: title,
      likelyObstacle,
      likelyImpactZone,
      eventTimeSeconds: onsetTime,
      speedBeforeEventKmh: frames[Math.max(0, onset - 1)]?.speed ?? 0,
      preIncidentWindow: {
        durationSeconds: 1,
        meanSpeedKmh: +(preIncident.reduce((sum, frame) => sum + frame.speed, 0) / Math.max(1, preIncident.length)).toFixed(1),
        peakLongitudinalG: +Math.max(0, ...preIncident.map((frame) => Math.abs(frame.accelX))).toFixed(2),
        peakLateralG: +Math.max(0, ...preIncident.map((frame) => Math.abs(frame.accelY))).toFixed(2),
        peakYawRateDps: +Math.max(0, ...preIncident.map((frame) => Math.abs(frame.yawRate))).toFixed(1),
        maxBrakePercent: +Math.max(0, ...preIncident.map((frame) => frame.brake)).toFixed(0),
        minimumTirePressurePsi: +Math.min(36, ...preIncident.map((frame) => Math.min(...frame.tyre))).toFixed(1),
        peakRiskIndex: +Math.max(0, ...preIncident.map((frame) => frame.riskScore)).toFixed(0),
      },
      preIncidentTrainingWindows: trainingWindows,
      peakLongitudinalG: +Math.max(...window.map((frame) => Math.abs(frame.accelX))).toFixed(2),
      peakLateralG: +Math.max(...window.map((frame) => Math.abs(frame.accelY))).toFixed(2),
      peakYawRateDps: +Math.max(...window.map((frame) => Math.abs(frame.yawRate))).toFixed(1),
      minimumTirePressurePsi: +Math.min(...window.map((frame) => Math.min(...frame.tyre))).toFixed(1),
      maxBrakePercent: +Math.max(...window.map((frame) => frame.brake)).toFixed(0),
    };
  });
}
