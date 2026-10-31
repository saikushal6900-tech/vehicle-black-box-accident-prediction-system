import type { IncidentReport as Report, FactorCategory } from "@/lib/incident";
import type { OllamaPrediction, ScenarioMatch } from "@/lib/scenarioModel";
import { useCallback, useEffect, useRef, useState } from "react";


const SEVERITY_MAP: Record<
  Report["severity"],
  { shadow: string; textColor: string; badge: string; label: string; icon: string; description: string }
> = {
  none: {
    shadow: "shadow-none",
    textColor: "text-accent",
    badge: "bg-accent/10 text-accent border border-accent/30",
    label: "NOMINAL",
    icon: "✓",
    description: "All telemetry channels within safe operating limits. No incident conditions detected.",
  },
  low: {
    shadow: "shadow-none",
    textColor: "text-accent",
    badge: "bg-accent/10 text-accent border border-accent/30",
    label: "LOW RISK / NEAR-MISS",
    icon: "⚠",
    description: "Elevated dynamics detected. Emergency evasive maneuver or intervention threshold approached.",
  },
  moderate: {
    shadow: "shadow-none",
    textColor: "text-destructive",
    badge: "bg-destructive/10 text-destructive border border-destructive/30",
    label: "MODERATE IMPACT",
    icon: "⚡",
    description: "Confirmed dynamic exceedance. Collision or trajectory departure reconstructed from EDR black box records.",
  },
  severe: {
    shadow: "shadow-none",
    textColor: "text-destructive",
    badge: "bg-destructive/10 text-destructive border border-destructive/30",
    label: "SEVERE COLLISION",
    icon: "☠",
    description: "High-severity collision reconstructed. Multi-system threshold breach with high Delta-V impact pulse.",
  },
};

const CATEGORY_MAP: Record<FactorCategory, { label: string; badge: string }> = {
  trigger: { label: "TRIGGER EVENT", badge: "bg-destructive/10 text-destructive border border-destructive/30" },
  "vehicle-state": { label: "VEHICLE DYNAMICS", badge: "bg-accent/10 text-accent border border-accent/30" },
  "driver-action": { label: "DRIVER INPUT", badge: "bg-warn/10 text-warn border border-warn/30" },
  mechanical: { label: "MECHANICAL FAULT", badge: "bg-secondary text-foreground border border-border" },
};

const TREND_MAP = {
  rising:  { textColor: "text-destructive", label: "↑ Rising",  detail: "Risk score increasing — deteriorating conditions leading up to the event." },
  falling: { textColor: "text-ok", label: "↓ Falling", detail: "Risk score decreasing — conditions stabilising after the peak event." },
  stable:  { textColor: "text-accent", label: "→ Stable",  detail: "Consistent risk profile throughout the recording window." },
};

function WeightBar({ weight }: { weight: number }) {
  const pct = Math.round(weight * 100);
  const color = pct >= 80 ? "var(--destructive)" : pct >= 60 ? "var(--warn)" : "var(--ok)";
  return (
    <div
      className="report-weight-track mt-1.5 h-2 w-full overflow-hidden rounded-full"
      style={{ boxShadow: "none" }}
    >
      <div
        className="h-full rounded-full transition-all duration-500"
        style={{ width: `${pct}%`, backgroundColor: color }}
      />
    </div>
  );
}

function MetricCell({ label, value, highlight }: { label: string; value: string; highlight?: boolean | undefined }) {
  return (
    <div
      className="incident-metric-cell rounded-2xl px-4 py-3"
      style={{ boxShadow: "none" }}
    >
      <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`mt-0.5 text-base font-extrabold tabular-nums ${highlight ? "text-destructive" : "text-foreground"}`}>{value}</div>
    </div>
  );
}

type OllamaStatus = { available: boolean; models: string[]; model: string | null; recommendedModel: string };

export function IncidentReportPanel({
  report,
  telemetry,
  telemetryWindow,
  labeledCases,
  scenarioMatch,
  trainingExampleCount,
  trainingAugmentedCount,
  trainingClassCount,
  trainingReady,
  trainingError,
  onPrediction,
}: {
  report: Report;
  telemetry: Record<string, number>;
  telemetryWindow: Record<string, number>[];
  labeledCases: Record<string, unknown>[];
  scenarioMatch: ScenarioMatch | null;
  trainingExampleCount: number;
  trainingAugmentedCount: number;
  trainingClassCount: number;
  trainingReady: boolean;
  trainingError: string | null;
  onPrediction: (prediction: OllamaPrediction | null) => void;
}) {
  const s = SEVERITY_MAP[report.severity];
  const trend = TREND_MAP[report.riskTrend];
  const isIncident = report.status === "incident" && report.severity !== "low";
  const isNearMiss = report.status === "incident" && report.severity === "low";
  const isInitializing = report.classificationLabel === "INSUFFICIENT TELEMETRY SAMPLES";
  const riskScore = telemetry["riskScore"] ?? 0;
  const [ollama, setOllama] = useState<OllamaStatus | null>(null);
  const [assessment, setAssessment] = useState<OllamaPrediction | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const lastAutoAssessmentKey = useRef<string | null>(null);
  const forecastQueued = useRef(false);
  const forecastLatched = useRef(false);

  useEffect(() => {
    let mounted = true;
    fetch("/api/ollama/status")
      .then((response) => response.ok ? response.json() as Promise<OllamaStatus> : null)
      .then((status) => { if (mounted && status) setOllama(status); })
      .catch(() => { if (mounted) setOllama(null); });
    return () => { mounted = false; };
  }, []);

  const runLocalAssessment = useCallback(async () => {
    setAiBusy(true);
    setAiError(null);
    setAssessment(null);
    onPrediction(null);
    try {
      const response = await fetch("/api/ollama/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: ollama?.model,
          telemetry,
          telemetryWindow,
          labeledCases,
          nearestTrainingMatch: scenarioMatch,
          classifierTraining: {
            independentSourceRuns: trainingExampleCount,
            syntheticAugmentedTraces: trainingAugmentedCount,
            incidentTypes: trainingClassCount,
          },
          incidentAnalysis: {
            status: isIncident ? "incident" : "no-incident",
            severity: report.severity,
            classification: report.classification,
            headline: report.headline,
            verdict: report.verdict,
            forensicSummary: report.forensicSummary,
            cause: report.cause,
            confidence: report.confidence,
            atTime: report.atTime,
            deltaV: report.deltaV,
            impactSpeed: report.impactSpeed,
            impactEnergyKj: report.impactEnergyKj,
            peakRisk: report.peakRisk,
            factors: report.factors.slice(0, 5),
          },
        }),
      });
      const result = await response.json() as { assessment?: OllamaPrediction; error?: string };
      if (!response.ok || !result.assessment) throw new Error(result.error ?? "Local model analysis failed.");
      setAssessment(result.assessment);
      onPrediction(result.assessment);
    } catch (error) {
      setAiError(error instanceof Error ? error.message : "Local model analysis failed.");
      if (String(error).includes("Ollama is not running")) setOllama((current) => current ? { ...current, available: false } : null);
    } finally {
      setAiBusy(false);
    }
  }, [labeledCases, ollama?.model, onPrediction, report, scenarioMatch, telemetry, telemetryWindow, trainingAugmentedCount, trainingClassCount, trainingExampleCount]);

  // Queue an Ollama forecast when risk rises, then call once when model/training are ready.
  // Re-arm only after conditions settle, avoiding a request on every telemetry frame.
  useEffect(() => {
    if (report.status === "incident" && report.severity !== "low") {
      forecastQueued.current = false;
      forecastLatched.current = false;
      return;
    }
    if (riskScore < 55) {
      forecastQueued.current = false;
      forecastLatched.current = false;
      if (lastAutoAssessmentKey.current === "risk-forecast") lastAutoAssessmentKey.current = null;
    } else if (riskScore >= 70 && !forecastLatched.current) {
      forecastQueued.current = true;
    }
  }, [report.severity, report.status, riskScore]);

  // Cross-check each confirmed incident or rising high-risk episode once.
  useEffect(() => {
    if (!ollama?.available || !ollama.model || !trainingReady || telemetryWindow.length < 3 || aiBusy) return;
    const confirmedIncident = report.status === "incident" && report.severity !== "low";
    if (!confirmedIncident && !forecastQueued.current) return;
    const eventBucket = report.atTime === null ? "event" : (Math.round(report.atTime * 2) / 2).toFixed(1);
    const key = confirmedIncident ? `${report.classification}:${eventBucket}` : "risk-forecast";
    if (lastAutoAssessmentKey.current === key) return;
    lastAutoAssessmentKey.current = key;
    if (!confirmedIncident) {
      forecastQueued.current = false;
      forecastLatched.current = true;
    }
    void runLocalAssessment();
  }, [aiBusy, ollama?.available, ollama?.model, report.atTime, report.classification, report.severity, report.status, runLocalAssessment, telemetryWindow.length, trainingReady]);

  return (
    <section
      className={`panel incident-report-panel p-6 ${s.shadow} transition-all duration-300`}
    >
      {/* ── Header ─────────────────────────────────────────────── */}
      <div className="incident-report-header flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-muted-foreground">
              EDR-2600 · SAE J1698 Forensic Reconstruction Engine
            </span>
            {report.classificationLabel && (
              <span className="rounded-md bg-accent/10 px-2 py-0.5 text-[10px] font-mono font-bold tracking-wider text-accent border border-accent/30">
                {isInitializing ? "DATA COLLECTION" : report.classificationLabel}
              </span>
            )}
          </div>
          <h2 className={`mt-1.5 flex items-center gap-2 text-xl font-black tracking-tight md:text-2xl ${s.textColor}`}>
            <span>{s.icon}</span>
            {isInitializing ? "Waiting for vehicle data" : report.headline}
          </h2>
          <p className="mt-1 max-w-2xl text-xs font-medium leading-relaxed text-muted-foreground">{isInitializing ? "Connect an ECU stream or upload a log to begin." : s.description}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {isInitializing ? <>
            <span className="rounded-full px-3 py-1.5 text-foreground font-bold tabular-nums neu-sm" style={{ background: "var(--secondary)" }}>{telemetryWindow.length} / 3 samples</span>
          </> : <>
          <span className={`rounded-full px-3 py-1.5 text-xs font-bold uppercase tracking-widest neu-sm ${s.badge}`}>
            {s.label}
          </span>
          {report.atTime !== null && (
            <span className="rounded-full px-3 py-1.5 text-foreground font-bold tabular-nums neu-sm" style={{ background: "var(--secondary)" }}>
              Event @ T+{report.atTime.toFixed(2)}s
            </span>
          )}
          <span className="rounded-full px-3 py-1.5 text-foreground font-bold tabular-nums neu-sm" style={{ background: "var(--secondary)" }}>
            {report.confidence}% confidence
          </span>
          <span className={`rounded-full px-3 py-1.5 font-bold tabular-nums neu-sm ${trend.textColor}`} style={{ background: "var(--secondary)" }}>
            {trend.label}
          </span>
          </>}
        </div>
      </div>

      {/* ── High-Level Forensic Verdict ──────────────────────────── */}
      <div
        className={`report-verdict mt-5 rounded-2xl p-5 ${isIncident ? "has-incident" : "is-nominal"}`}
        style={{ boxShadow: "none" }}
      >
        <div className="incident-finding-bar flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
          <div className="text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
            {isInitializing ? "Live telemetry" : isIncident ? "Incident analysis" : isNearMiss ? "Near-miss analysis" : "Telemetry analysis"}
          </div>
          <div className="incident-finding-actions flex flex-wrap items-center gap-2">
            {isInitializing ? <span className={`incident-model-status ${ollama?.available && trainingReady ? "is-ready" : ""}`}><i />{ollama === null ? "CHECKING" : ollama.available && trainingReady ? "AI READY" : "AI SETUP NEEDED"}</span> : <>
              {report.deltaV > 0 && <span className="font-mono text-xs font-black text-destructive">Crash Pulse ΔV: {report.deltaV} km/h</span>}
              <span className={`incident-model-status ${ollama?.available && trainingReady ? "is-ready" : ""}`}><i />{ollama === null ? "AI CHECKING" : !trainingReady ? "CSV MODEL LOADING" : ollama.available ? "AI ONLINE" : "AI OFFLINE"}</span>
              <button
                type="button"
                onClick={() => void runLocalAssessment()}
                disabled={!ollama?.available || !ollama.model || !trainingReady || aiBusy || telemetryWindow.length < 3}
                className="incident-analysis-action"
              >
                {aiBusy ? <><i className="incident-prediction-spinner" />Reviewing</> : assessment ? "Refresh review" : "Review with AI"}
              </button>
            </>}
          </div>
        </div>

        {isInitializing ? <div className="incident-waiting-state">
          <strong>Three samples needed to start</strong>
          <p>Additional readings help distinguish normal driving from an incident.</p>
        </div> : <>
        {/* Primary Verdict Callout */}
        <div className="mt-3 text-sm font-bold leading-relaxed text-foreground">
          {report.verdict}
        </div>

        {/* Detailed Scientific Physical Breakdown */}
        <p className="mt-2.5 text-xs font-medium leading-relaxed text-muted-foreground border-l-2 border-accent pl-3 py-0.5">
          {report.forensicSummary}
        </p>

        {scenarioMatch && (
          <div className="incident-integrated-evidence mt-3">
            <span className="incident-evidence-label">Closest CSV pattern</span>
            <strong>{scenarioMatch.label}</strong>
            <span className="incident-similarity">{scenarioMatch.similarity}% fit</span>
            <span className="incident-match-note">Reference resemblance, not crash probability</span>
          </div>
        )}

        {(assessment || aiError || (ollama && !ollama.available) || (ollama?.available && !ollama.model)) && (
          <div className="incident-ai-review mt-3">
            <div className="incident-ai-review-heading"><span>{isIncident ? "AI-assisted incident review" : isNearMiss ? "AI-assisted near-miss review" : riskScore >= 70 ? "AI-assisted risk forecast" : "AI-assisted telemetry review"}</span>{assessment && <span>{Math.max(0, Math.min(100, Math.round(assessment.confidence)))}% model confidence</span>}</div>
            {assessment && <>
              <p className="incident-ai-finding">{assessment.prediction}</p>
              {assessment.evidence.length > 0 && <p className="incident-ai-evidence">{assessment.evidence.slice(0, 2).join(" · ")}</p>}
              <details className="incident-evidence-details"><summary>Model notes &amp; recommended action</summary>
                <p><strong>Next step:</strong> {assessment.nextAction}</p>
                <p className="incident-uncertainty">{assessment.uncertainty}</p>
                {assessment.scene.obstacleType !== "none" && <p className="incident-scene-detail">Scene estimate · {assessment.scene.severity} · {assessment.scene.impactZone.replaceAll("-", " ")} · {assessment.scene.obstacleType.replaceAll("-", " ")}</p>}
              </details>
            </>}
            {aiBusy && !assessment && <p className="incident-ai-evidence">Cross-checking telemetry, forensic findings, and labeled CSV cases…</p>}
            {aiError && <p role="alert" className="incident-prediction-error">{aiError}</p>}
            {ollama && !ollama.available && <details className="incident-model-help"><summary>Connect local model</summary><p>Start Ollama and install <code>{ollama.recommendedModel}</code>: <code>ollama serve</code> · <code>ollama pull {ollama.recommendedModel}</code></p></details>}
            {ollama?.available && !ollama.model && <details className="incident-model-help"><summary>Install a model</summary><p><code>ollama pull {ollama.recommendedModel}</code></p></details>}
          </div>
        )}

        {/* Avoidability & Counterfactual Assessment */}
        {report.avoidanceAnalysis && (
          <div className="mt-3.5 rounded-xl bg-secondary p-3.5 border border-border text-xs font-medium leading-relaxed text-foreground">
            <span className="font-extrabold text-accent uppercase tracking-wider text-[11px] block mb-1">
              Counterfactual Avoidance Analysis
            </span>
            {report.avoidanceAnalysis}
          </div>
        )}

        {/* Peak Risk Bar */}
        {report.peakRisk > 0 && (
          <div className="mt-4 flex items-center gap-3">
            <span className="shrink-0 text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
              Peak Accident Risk Index
            </span>
            <div
              className="h-2.5 flex-1 overflow-hidden rounded-full"
              style={{ boxShadow: "none" }}
            >
              <div
                className="h-full rounded-full transition-all duration-700"
                style={{
                  width: `${report.peakRisk}%`,
                  background: report.peakRisk >= 75
                    ? "linear-gradient(90deg,var(--destructive),#b9433a)"
                    : report.peakRisk >= 45
                    ? "linear-gradient(90deg,var(--warn),#b7833b)"
                    : "var(--ok)",
                }}
              />
            </div>
            <span
              className={`shrink-0 text-sm font-extrabold tabular-nums ${
                report.peakRisk >= 75 ? "text-destructive" : report.peakRisk >= 45 ? "text-warn" : "text-ok"
              }`}
            >
              {report.peakRisk}/100
            </span>
          </div>
        )}
        </>}
      </div>

      {!isInitializing && ollama?.available && ollama.model && <p className="incident-model-footnote">Ollama review · CSV-trained reference model</p>}
      {trainingError && <p className="incident-prediction-error" role="status">CSV classifier could not load: {trainingError}</p>}

      {/* ── Grid: Factors + Metrics ────────────────────────────── */}
      {!isInitializing && (
      <div className="report-content-grid mt-5 grid gap-5 lg:grid-cols-[1.3fr_1fr]">

        {/* Contributing Factors */}
        <div>
          <div className="mb-3 flex items-center justify-between text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
            <span>Ranked Contributing Factors</span>
            <span className="rounded-full px-2.5 py-0.5 text-[10px] font-bold text-muted-foreground neu-sm" style={{ background: "var(--secondary)" }}>
              SAE Pre-Event Window (T-5s)
            </span>
          </div>

          {report.factors.length === 0 ? (
            <div
              className="report-empty-state rounded-2xl px-4 py-4 text-xs font-bold text-ok"
              style={{ boxShadow: "none" }}
            >
              ✓ No abnormal channels detected. Vehicle remained safely inside nominal traction envelope.
            </div>
          ) : (
            <div className="space-y-3">
              {report.factors.slice(0, 6).map((fa) => {
                const pct = Math.round(fa.weight * 100);
                const isCrit = pct >= 85;
                const isWarn = pct >= 65 && !isCrit;
                const cat = CATEGORY_MAP[fa.category] ?? CATEGORY_MAP["vehicle-state"];

                return (
                  <div
                    key={fa.label}
                    className="report-factor-row rounded-2xl px-4 py-3.5"
                    style={{ boxShadow: "none" }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: isCrit ? "var(--destructive)" : isWarn ? "var(--warn)" : "var(--ok)" }}
                        />
                        <span className="text-xs font-extrabold text-foreground">{fa.label}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wider uppercase ${cat.badge}`}>
                          {cat.label}
                        </span>
                        <span
                          className="text-xs font-extrabold tabular-nums"
                          style={{ color: isCrit ? "var(--destructive)" : isWarn ? "var(--warn)" : "var(--ok)" }}
                        >
                          {pct}%
                        </span>
                      </div>
                    </div>

                    <WeightBar weight={fa.weight} />

                    <p className="mt-2 text-xs font-medium leading-relaxed text-muted-foreground">{fa.detail}</p>

                    {fa.telemetryEvidence && (
                      <div className="mt-2 font-mono text-[10px] font-bold text-accent bg-accent/10 rounded px-2.5 py-1 inline-block border border-accent/30">
                        Evidence: {fa.telemetryEvidence}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Metrics + Recommendation */}
        <div className="space-y-4">
          <div>
            <div className="mb-3 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
              Key Telemetry Dynamics Metrics
            </div>
            <div className="incident-metrics-grid grid grid-cols-2 gap-3">
              {report.metrics.map((m) => (
                <MetricCell
                  key={m.label}
                  label={m.label}
                  value={m.value}
                  highlight={m.highlight}
                />
              ))}
            </div>
          </div>

          {/* Action Directives */}
          <div
            className="report-subpanel rounded-2xl p-4"
            style={{ boxShadow: "none" }}
          >
            <div className={`mb-2 text-[11px] font-black uppercase tracking-widest ${isIncident ? "text-destructive" : "text-ok"}`}>
              {isIncident ? "⚡ Required Forensic Actions" : isNearMiss ? "⚠ Near-miss guidance" : "✓ Safety Compliance Directives"}
            </div>
            <p className="text-xs font-medium leading-relaxed text-foreground">{report.recommendation}</p>
          </div>

          {/* Forensic Metadata */}
          <details className="report-subpanel report-metadata rounded-2xl p-4">
            <summary>
              <span>EDR Record Metadata</span>
              <span className="metadata-hint">Technical details</span>
            </summary>
            <div className="metadata-details space-y-1.5 text-xs text-muted-foreground">
              <div className="flex justify-between">
                <span>Forensic Spec</span>
                <span className="font-bold text-foreground">SAE J1698 / ISO 26262 ASIL-D</span>
              </div>
              <div className="flex justify-between">
                <span>Pre-Event Window</span>
                <span className="font-bold text-foreground">T-5.0s to T0 (5 Hz sampling)</span>
              </div>
              <div className="flex justify-between">
                <span>Delta-V Computation</span>
                <span className="font-bold text-foreground">Impact Velocity Integral ∫a(t)dt</span>
              </div>
              <div className="flex justify-between">
                <span>Reconstruction Verdict</span>
                <span className={`font-black ${isIncident ? "text-destructive" : "text-ok"}`}>
                  {isIncident ? (report.severity === "severe" ? "CRITICAL COLLISION" : "INCIDENT CONFIRMED") : isNearMiss ? "NEAR MISS" : "NOMINAL OPERATION"}
                </span>
              </div>
            </div>
          </details>
        </div>
      </div>
      )}
    </section>
  );
}
