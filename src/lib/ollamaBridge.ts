import type { OllamaPrediction } from "./scenarioModel";

const OLLAMA_URL = process.env["OLLAMA_HOST"] ?? "http://127.0.0.1:11434";
const DEFAULT_MODEL = process.env["OLLAMA_MODEL"] ?? "qwen2.5-coder:7b";
const OLLAMA_ACCESS_HEADERS: Record<string, string> = {};
if (process.env["OLLAMA_ACCESS_CLIENT_ID"] && process.env["OLLAMA_ACCESS_CLIENT_SECRET"]) {
  OLLAMA_ACCESS_HEADERS["CF-Access-Client-Id"] = process.env["OLLAMA_ACCESS_CLIENT_ID"];
  OLLAMA_ACCESS_HEADERS["CF-Access-Client-Secret"] = process.env["OLLAMA_ACCESS_CLIENT_SECRET"];
}

type OllamaModel = { name: string };

async function getTags() {
  const response = await fetch(`${OLLAMA_URL}/api/tags`, {
    headers: OLLAMA_ACCESS_HEADERS,
    signal: AbortSignal.timeout(1800),
  });
  if (!response.ok) throw new Error(`Ollama returned ${response.status}`);
  return (await response.json()) as { models?: OllamaModel[] };
}

export async function getOllamaStatus() {
  try {
    const data = await getTags();
    const models = (data.models ?? []).map((model) => model.name);
    return {
      available: true,
      models,
      model: models.includes(DEFAULT_MODEL) ? DEFAULT_MODEL : models[0] ?? null,
      recommendedModel: DEFAULT_MODEL,
    };
  } catch {
    return { available: false, models: [], model: null, recommendedModel: DEFAULT_MODEL };
  }
}

const reportSchema = {
  type: "object",
  properties: {
    prediction: { type: "string" },
    evidence: { type: "array", items: { type: "string" } },
    confidence: { type: "number" },
    nextAction: { type: "string" },
    uncertainty: { type: "string" },
    scene: {
      type: "object",
      properties: {
        obstacleType: { type: "string", enum: ["none", "concrete-barrier", "guardrail", "second-vehicle", "animal", "utility-pole", "curb-embankment", "water-slick"] },
        impactZone: { type: "string", enum: ["front", "front-left", "front-right", "rear", "rear-left", "rear-right", "side-left", "side-right", "rollover", "skid-spin", "skid-fishtail", "understeer-skid"] },
        severity: { type: "string", enum: ["low", "moderate", "severe"] },
        impactSpeedKmh: { type: "number" },
        deltaVKmh: { type: "number" },
        peakGForce: { type: "number" },
      },
      required: ["obstacleType", "impactZone", "severity", "impactSpeedKmh", "deltaVKmh", "peakGForce"],
    },
  },
  required: ["prediction", "evidence", "confidence", "nextAction", "uncertainty", "scene"],
};

export async function analyzeWithOllama(input: {
  model?: string;
  telemetry: Record<string, number>;
  telemetryWindow: Record<string, number>[];
  labeledCases: Record<string, unknown>[];
  nearestTrainingMatch: Record<string, unknown> | null;
  classifierTraining: Record<string, number>;
  incidentAnalysis: Record<string, unknown>;
}) {
  const status = await getOllamaStatus();
  if (!status.available) throw new Error("Ollama is not running. Start Ollama, then try again.");
  const model = input.model && status.models.includes(input.model) ? input.model : status.model;
  if (!model) throw new Error(`No model is installed. Install one with: ollama pull ${DEFAULT_MODEL}`);

  const response = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json", ...OLLAMA_ACCESS_HEADERS },
    body: JSON.stringify({
      model,
      stream: false,
      format: reportSchema,
      options: { temperature: 0.1, num_ctx: 8192 },
      messages: [
        {
          role: "system",
          content:
            "You are a cautious vehicle event-data-recorder analyst. Use the deterministic incident report and measured telemetry as authoritative; the Ollama response is a short explanatory cross-check. CSV matches are supporting analogies, not real-world validation. If incidentAnalysis.status is not 'incident', you MUST NOT describe a crash as having occurred, invent impact damage, or assign nonzero delta-V. You may report elevated risk only when supported by the supplied telemetry. When an incident is confirmed, do not change its measured severity, impact speed, delta-V, or peak acceleration in the scene; explain the evidence and uncertainty. Do not inflate confidence from synthetic variants or overlapping windows. Keep prediction to one sentence of at most 12 words; provide up to three measured evidence points, one next step, and state uncertainty. Never claim real-world validation. Return only the requested JSON object.",
        },
        {
          role: "user",
          content: JSON.stringify({
            task: "Cross-check the forensic incident analysis using observed telemetry and CSV references; return a concise assessment and bounded scene estimate.",
            currentForensicAnalysis: input.incidentAnalysis,
            currentTelemetry: input.telemetry,
            recentTelemetryWindow: input.telemetryWindow,
            labeledScenarioReferences: input.labeledCases,
            nearestTrainingMatch: input.nearestTrainingMatch,
            classifierTrainingSummary: input.classifierTraining,
          }),
        },
      ],
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`Ollama request failed (${response.status}).`);
  const result = (await response.json()) as { message?: { content?: string } };
  if (!result.message?.content) throw new Error("Ollama returned an empty assessment.");
  const raw = JSON.parse(result.message.content) as Record<string, unknown>;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Ollama returned an invalid assessment format.");
  const rawScene = raw["scene"] && typeof raw["scene"] === "object" ? raw["scene"] as Record<string, unknown> : {};
  const asText = (value: unknown, fallback: string, maxLength = 280) => typeof value === "string" ? value.trim().slice(0, maxLength) : fallback;
  const asNumber = (value: unknown, fallback = 0) => typeof value === "number" && Number.isFinite(value) ? value : fallback;
  const allowedZones = ["front", "front-left", "front-right", "rear", "rear-left", "rear-right", "side-left", "side-right", "rollover", "skid-spin", "skid-fishtail", "understeer-skid"] as const;
  const allowedObstacles = ["none", "concrete-barrier", "guardrail", "second-vehicle", "animal", "utility-pole", "curb-embankment", "water-slick"] as const;
  const allowedSeverities = ["low", "moderate", "severe"] as const;
  const inputStatus = String(input.incidentAnalysis["status"] ?? "");
  const incidentConfirmed = inputStatus === "incident";
  const maxResultantG = Math.max(0, ...input.telemetryWindow.map((row) => Math.hypot(
    Number(row["accelerationLongitudinalG"] ?? 0),
    Number(row["accelerationLateralG"] ?? 0),
  )));
  const maxRiskIndex = Math.max(0, ...input.telemetryWindow.map((row) => Number(row["riskIndex"] ?? 0)));
  const forecastSupported = maxRiskIndex >= 70 || maxResultantG >= 0.85;
  const fallbackPrediction = incidentConfirmed ? "Recorded incident confirmed by telemetry" : forecastSupported ? "Elevated incident risk pattern detected" : "No elevated accident pattern detected";
  const assessment: OllamaPrediction = {
    prediction: "",
    evidence: [],
    confidence: 0,
    nextAction: "",
    uncertainty: "",
    scene: {
      obstacleType: "none",
      impactZone: "front",
      severity: "low",
      impactSpeedKmh: 0,
      deltaVKmh: 0,
      peakGForce: 0,
    },
  };
  const modelPrediction = asText(raw["prediction"], fallbackPrediction, 180);
  assessment.prediction = incidentConfirmed
    ? (/no incident|no crash|no collision|normal driving/i.test(modelPrediction) ? fallbackPrediction : modelPrediction)
    : forecastSupported
      ? (/risk|pattern|possible|elevated/i.test(modelPrediction) && !/confirmed|collision occurred|crash occurred/i.test(modelPrediction) ? modelPrediction : fallbackPrediction)
      : fallbackPrediction;
  // Show verifiable evidence in the UI; let Ollama contribute the interpretation,
  // not invented sensor readings or damage claims.
  assessment.evidence = incidentConfirmed
    ? [
        Number(input.incidentAnalysis["deltaV"] ?? 0) > 0 ? `Recorded ΔV: ${Number(input.incidentAnalysis["deltaV"]).toFixed(1)} km/h.` : null,
        Number(input.incidentAnalysis["impactSpeed"] ?? 0) > 0 ? `Impact speed: ${Number(input.incidentAnalysis["impactSpeed"]).toFixed(1)} km/h.` : null,
        `Peak measured resultant acceleration: ${maxResultantG.toFixed(2)}g.`,
      ].filter((item): item is string => Boolean(item)).slice(0, 3)
    : [
        `Peak telemetry risk: ${maxRiskIndex.toFixed(0)}/100.`,
        `Peak measured resultant acceleration: ${maxResultantG.toFixed(2)}g.`,
        input.nearestTrainingMatch && Number(input.nearestTrainingMatch["similarity"] ?? 0) >= 35
          ? `Closest CSV analogue: ${String(input.nearestTrainingMatch["label"] ?? "scenario")} (${Number(input.nearestTrainingMatch["similarity"]).toFixed(0)}% similarity).`
          : null,
      ].filter((item): item is string => Boolean(item)).slice(0, 3);
  assessment.confidence = Math.max(0, Math.min(incidentConfirmed ? 75 : 65, Math.round(asNumber(raw["confidence"]))));
  assessment.nextAction = asText(raw["nextAction"], incidentConfirmed ? "Review the recorded event and verify sensor integrity." : "Continue monitoring; verify any unusual sensor readings.");
  assessment.uncertainty = asText(raw["uncertainty"], "Model output is an aid; telemetry and classifier evidence remain authoritative.");
  const rawObstacle = String(rawScene["obstacleType"] ?? "none");
  const rawZone = String(rawScene["impactZone"] ?? "front");
  const rawSeverity = String(rawScene["severity"] ?? "low");
  assessment.scene = {
    obstacleType: (allowedObstacles as readonly string[]).includes(rawObstacle) ? rawObstacle as typeof assessment.scene.obstacleType : "none",
    impactZone: (allowedZones as readonly string[]).includes(rawZone) ? rawZone as typeof assessment.scene.impactZone : "front",
    severity: (allowedSeverities as readonly string[]).includes(rawSeverity) ? rawSeverity as typeof assessment.scene.severity : "low",
    impactSpeedKmh: Math.max(0, Math.min(220, asNumber(rawScene["impactSpeedKmh"]))),
    deltaVKmh: Math.max(0, Math.min(100, asNumber(rawScene["deltaVKmh"]))),
    peakGForce: Math.max(0, Math.min(10, asNumber(rawScene["peakGForce"]))),
  };

  if (!incidentConfirmed) {
    // Forecasts must never fabricate a crash pulse or impact scene.
    assessment.scene.obstacleType = "none";
    assessment.scene.impactSpeedKmh = 0;
    assessment.scene.deltaVKmh = 0;
    assessment.scene.peakGForce = Math.round(maxResultantG * 100) / 100;
    assessment.scene.severity = forecastSupported && (maxRiskIndex >= 85 || maxResultantG >= 1.6) ? "moderate" : "low";
    assessment.scene.impactZone = "front";
  } else {
    // Keep the visualization aligned with the deterministic reconstruction.
    const reportSeverity = String(input.incidentAnalysis["severity"] ?? "low");
    assessment.scene.severity = reportSeverity === "severe" ? "severe" : reportSeverity === "moderate" ? "moderate" : "low";
    assessment.scene.deltaVKmh = Math.max(0, Math.min(100, asNumber(input.incidentAnalysis["deltaV"])));
    assessment.scene.impactSpeedKmh = Math.max(0, Math.min(220, asNumber(input.incidentAnalysis["impactSpeed"])));
    assessment.scene.peakGForce = Math.max(0, Math.min(10, maxResultantG));
  }
  if (incidentConfirmed && assessment.scene.obstacleType === "none") {
    const matchedLabel = String(input.nearestTrainingMatch?.["label"] ?? "");
    const matchedCase = input.labeledCases.find((item) => item["scenario"] === matchedLabel);
    const hintedObstacle = String(matchedCase?.["likelyObstacle"] ?? "none");
    if (["concrete-barrier", "guardrail", "second-vehicle", "animal", "utility-pole", "curb-embankment", "water-slick"].includes(hintedObstacle)) {
      assessment.scene.obstacleType = hintedObstacle as typeof assessment.scene.obstacleType;
    }
  }
  if (!incidentConfirmed && !forecastSupported) assessment.confidence = Math.min(assessment.confidence, 35);
  if (!incidentConfirmed) assessment.evidence = assessment.evidence.slice(0, 3);
  return { model, assessment };
}

