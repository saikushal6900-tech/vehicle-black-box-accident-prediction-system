import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Gauge } from "@/components/blackbox/Gauge";
import { TrackMap } from "@/components/blackbox/TrackMap";
import { EventLog, GMeter, Stat, TyrePanel } from "@/components/blackbox/Panels";
import {
  detectEvents,
  initialFrame,
  step,
  toCSV,
  type Frame,
  type LogEvent,
} from "@/lib/telemetry";
import { parseLogFile } from "@/lib/importLog";
import { predictScenario, type OllamaPrediction, type ScenarioModel } from "@/lib/scenarioModel";
import { analyzeIncident } from "@/lib/incident";
import { IncidentReportPanel } from "@/components/blackbox/IncidentReport";
import { CursorAura } from "@/components/blackbox/CursorAura";
import { AccidentReconstruction3D } from "@/components/blackbox/3d/AccidentReconstruction3D";

import { ErrorBoundary } from "@/components/blackbox/ErrorBoundary";
import { matlabIncidentScript } from "@/lib/matlabScript";
import { simulinkModelScript } from "@/lib/simulinkModel";
import { connectLiveStream, type LiveClient, type LiveStatus } from "@/lib/liveStream";
import { connectEcu, type EcuLink, type EcuStatus, type EcuTransport } from "@/lib/obd";

const TITLE = "DRIVE / EDR-2600 — Vehicle Intelligence";
const DESC =
  "A real-time vehicle intelligence workspace for drive telemetry, GPS, crash reconstruction, sensor health and forensic incident analysis.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESC },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: BlackBox,
});
const NO_SOURCE = "No source connected — upload a log or connect the car";

type MatlabLocalState = {
  installed: boolean;
  version: string | null;
  executablePath: string | null;
  workingDir: string;
};

type MatlabRunResult = {
  success: boolean;
  durationMs: number;
  stdout: string;
  stderr: string;
  incidentReport?: string | undefined;
  filesWritten: string[];
  error?: string | undefined;
};

type TrainingWorkerMessage = {
  type: "ready" | "error";
  model?: ScenarioModel;
  labeledCases?: Record<string, unknown>[];
  augmentedCount?: number;
  classCount?: number;
  message?: string;
};

function BlackBox() {
  // Scroll animation refs — permanent visibility without fading
  // Scroll animation refs removed — all sections are always visible
  const [trainingData, setTrainingData] = useState<{
    model: ScenarioModel | null;
    labeledCases: Record<string, unknown>[];
    augmentedCount: number;
    classCount: number;
    error: string | null;
  }>({ model: null, labeledCases: [], augmentedCount: 0, classCount: 0, error: null });
  useEffect(() => {
    const worker = new Worker(new URL("../workers/scenarioTrainingWorker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<TrainingWorkerMessage>) => {
      if (event.data.type === "ready" && event.data.model) {
        setTrainingData({
          model: event.data.model,
          labeledCases: event.data.labeledCases ?? [],
          augmentedCount: event.data.augmentedCount ?? 0,
          classCount: event.data.classCount ?? 0,
          error: null,
        });
      } else if (event.data.type === "error") {
        setTrainingData((current) => ({ ...current, error: event.data.message ?? "CSV classifier unavailable." }));
      }
    };
    worker.postMessage({ type: "train" });
    return () => worker.terminate();
  }, []);
  const { model: scenarioModel, labeledCases, augmentedCount: trainingAugmentedCount, classCount: trainingClassCount, error: trainingError } = trainingData;
  const [frames, setFrames] = useState<Frame[]>([initialFrame()]);
  const [overviewPhase, setOverviewPhase] = useState<"idle" | "loading" | "result">("idle");
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [events, setEvents] = useState<LogEvent[]>([]);
  const [showStats, setShowStats] = useState(false);
  const [showAlert, setShowAlert] = useState(false);
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<Frame[] | null>(null);
  const [ollamaPrediction, setOllamaPrediction] = useState<OllamaPrediction | null>(null);
  const [source, setSource] = useState(NO_SOURCE);
  const [importError, setImportError] = useState<string | null>(null);
  const [speedX, setSpeedX] = useState(1);
  const [matlab, setMatlab] = useState<{
    csvName: string;
    csvData: string;
    mName: string;
    mScript: string;
    slName: string;
    slScript: string;
    command: string;
  } | null>(null);
  const [matlabStatus, setMatlabStatus] = useState<string | null>(null);
  const [matlabExecuting, setMatlabExecuting] = useState(false);
  const [matlabResult, setMatlabResult] = useState<MatlabRunResult | null>(null);
  const [matlabLocal, setMatlabLocal] = useState<MatlabLocalState | null>(null);
  const [modalTab, setModalTab] = useState<"quick" | "console" | "report" | "code">("quick");
  const [filesSaved, setFilesSaved] = useState(false);
  const [streamUrl, setStreamUrl] = useState(import.meta.env["VITE_ECU_STREAM_URL"] ?? "");
  const [liveStatus, setLiveStatus] = useState<LiveStatus>("idle");
  const [streamNote, setStreamNote] = useState<string | null>(null);
  const [ecuStatus, setEcuStatus] = useState<EcuStatus>("idle");
  const [ecuNote, setEcuNote] = useState<string | null>(null);
  const ecuRef = useRef<EcuLink | null>(null);
  const liveRef = useRef<LiveClient | null>(null);
  const idRef = useRef(1);
  const cursorRef = useRef(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const roadMotionRef = useRef<HTMLVideoElement>(null);
  const overviewPhaseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let savedTheme: "dark" | "light" = "dark";
    try {
      const stored = window.localStorage.getItem("edr-dashboard-theme");
      if (stored === "light" || stored === "dark") savedTheme = stored;
    } catch { /* Keep the default theme when storage is unavailable. */ }
    setTheme(savedTheme);
    document.documentElement.dataset["theme"] = savedTheme;
  }, []);

  const toggleTheme = () => {
    const nextTheme = theme === "dark" ? "light" : "dark";
    setTheme(nextTheme);
    document.documentElement.dataset["theme"] = nextTheme;
    try { window.localStorage.setItem("edr-dashboard-theme", nextTheme); } catch { /* Theme still changes for this session. */ }
  };

  const startOverviewLoad = () => {
    if (overviewPhaseTimerRef.current !== null) window.clearTimeout(overviewPhaseTimerRef.current);
    setOverviewPhase("loading");
  };
  const finishOverviewLoad = (success = true) => {
    if (overviewPhaseTimerRef.current !== null) window.clearTimeout(overviewPhaseTimerRef.current);
    overviewPhaseTimerRef.current = window.setTimeout(() => {
      setOverviewPhase(success ? "result" : "idle");
      if (success) {
        overviewPhaseTimerRef.current = window.setTimeout(() => setOverviewPhase("idle"), 2600);
      }
    }, 650);
  };

  useEffect(() => () => {
    if (overviewPhaseTimerRef.current !== null) window.clearTimeout(overviewPhaseTimerRef.current);
  }, []);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncRoadMotion = () => {
      if (preference.matches) roadMotionRef.current?.pause();
      else void roadMotionRef.current?.play().catch(() => {});
    };
    syncRoadMotion();
    preference.addEventListener("change", syncRoadMotion);
    return () => preference.removeEventListener("change", syncRoadMotion);
  }, []);

  useEffect(() => {
    const root = document.querySelector("main.min-h-screen");
    if (!root) return;
    const targets = root.querySelectorAll<HTMLElement>([
      ".dashboard-nav", ".dashboard-actions", ".dashboard-connections", ".dashboard-report",
      ".dashboard-crashlab", ".section-kicker-overview", ".overview-flow", "#section-gauges",
      ".section-kicker-trends", "#section-charts", ".section-kicker-safety", "#section-gforce-tires", ":scope > footer",
    ].join(","));
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || typeof IntersectionObserver === "undefined") return;

    targets.forEach((target, index) => {
      target.classList.add("scroll-reveal");
      target.style.setProperty("--scroll-reveal-delay", `${Math.min(index % 3, 2) * 70}ms`);
    });
    root.classList.add("scroll-motion-ready");

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("scroll-visible");
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.06, rootMargin: "0px 0px -48px 0px" });
    targets.forEach((target) => observer.observe(target));

    const sectionTargets = root.querySelectorAll<HTMLElement>(
      ".dashboard-report, .dashboard-crashlab, .section-kicker-overview, #section-gauges, .section-kicker-trends, #section-charts, .section-kicker-safety, #section-gforce-tires",
    );
    const sectionObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        entry.target.classList.toggle("scroll-active", entry.isIntersecting);
      });
    }, { threshold: 0, rootMargin: "-34% 0px -52% 0px" });
    sectionTargets.forEach((target) => sectionObserver.observe(target));

    return () => {
      observer.disconnect();
      sectionObserver.disconnect();
      root.classList.remove("scroll-motion-ready");
      targets.forEach((target) => {
        target.classList.remove("scroll-reveal", "scroll-visible", "scroll-active");
        target.style.removeProperty("--scroll-reveal-delay");
      });
      sectionTargets.forEach((target) => target.classList.remove("scroll-active"));
    };
  }, []);

  // Probe local MATLAB connectivity on mount
  useEffect(() => {
    fetch("/api/matlab/status")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: MatlabLocalState | null) => {
        if (data && data.installed) {
          setMatlabLocal(data);
        } else {
          setMatlabLocal({
            installed: false,
            version: null,
            executablePath: null,
            workingDir: "Downloads",
          });
        }
      })
      .catch(() => {
        setMatlabLocal({
          installed: false,
          version: null,
          executablePath: null,
          workingDir: "Downloads",
        });
      });
  }, []);

  // Playback loop: handles both recorded EDR logs and live vehicle plant simulation
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setFrames((prev) => {
        const last = prev[prev.length - 1]!;
        if (log) {
          const i = cursorRef.current + 1;
          if (i >= log.length) {
            setRunning(false);
            return prev;
          }
          cursorRef.current = i;
          const next = log[i]!;
          if (next.gForce > 1.6 || Math.abs(next.accelX) > 1.4 || next.riskScore >= 85) {
            setShowAlert(true);
          }
          const ev = detectEvents(next, last, idRef.current);
          if (ev.length) {
            idRef.current += ev.length;
            setEvents((e) => [...ev.reverse(), ...e].slice(0, 120));
          }
          return [...prev, next].slice(-1200);
        } else {
          // Continuous live vehicle dynamics model
          const next = step(last, "highway");
          if (next.gForce > 1.6 || Math.abs(next.accelX) > 1.4 || next.riskScore >= 85) {
            setShowAlert(true);
          }
          const ev = detectEvents(next, last, idRef.current);
          if (ev.length) {
            idRef.current += ev.length;
            setEvents((e) => [...ev.reverse(), ...e].slice(0, 120));
          }
          return [...prev, next].slice(-1200);
        }
      });
    }, 200 / speedX);
    return () => clearInterval(id);
  }, [running, log, speedX]);

  // Analyze only telemetry already seen by the dashboard. The uploaded log remains
  // the playback source, but future samples must not leak into the live report or AI.
  const analysisFrames = frames;
  const report = useMemo(() => analyzeIncident(analysisFrames), [analysisFrames]);
  const scenarioMatch = useMemo(
    () => scenarioModel ? predictScenario(
      scenarioModel,
      analysisFrames,
      report.status === "incident" && report.severity !== "low",
    ) : null,
    [scenarioModel, analysisFrames, report.status],
  );

  // Automatically activate collision alert when collision conditions are confirmed
  useEffect(() => {
    if (report.status === "incident" && (report.severity === "severe" || report.severity === "moderate")) {
      setShowAlert(true);
    } else if (report.status === "no-incident") {
      setShowAlert(false);
    }
  }, [report.status, report.severity]);

  // Overview instrumentation follows the frame currently being replayed or received live.
  // Keep the full imported log in analysisFrames for whole-incident forensic analysis only.
  const f = frames[frames.length - 1] ?? initialFrame();
  const chart = useMemo(
    () =>
      frames.slice(-150).map((x) => ({
        t: x.t.toFixed(1),
        speed: +x.speed.toFixed(1),
        rpm: Math.round(x.rpm),
        accel: +(x.accelX * 100).toFixed(1),
        temp: +x.engineTemp.toFixed(1),
      })),
    [frames],
  );

  const saveBlob = (content: string, filename: string, type: string) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Frames captured so far, minus the idle placeholder row the dashboard starts with.
  const captured = useMemo(() => (frames.length > 1 ? frames.slice(1) : frames), [frames]);
  const liveCapture = ecuStatus === "live" || liveStatus === "live";

  const download = useCallback(() => {
    saveBlob(toCSV(captured), `blackbox_log_${Date.now()}.csv`, "text/csv");
  }, [captured]);

  const openInMatlab = useCallback(() => {
    const stamp = Date.now();
    const prefix = liveCapture ? "blackbox_live" : "blackbox_log";
    const csvName = `${prefix}_${stamp}.csv`;
    const mName = `blackbox_analysis_${stamp}.m`;
    const slName = `blackbox_simulink_${stamp}.m`;
    const csvData = toCSV(captured);
    const mScript = matlabIncidentScript(csvName);
    const slScript = simulinkModelScript(csvName, mName);

    setMatlab({
      csvName,
      csvData,
      mName,
      mScript,
      slName,
      slScript,
      command: `cd(fullfile(char(java.lang.System.getProperty('user.home')),'Downloads')); run('${slName}')`,
    });
    setMatlabStatus(null);
    setMatlabResult(null);
    setFilesSaved(false);
    setModalTab("quick");
  }, [captured, liveCapture]);

  const saveMatlabFiles = useCallback(() => {
    if (!matlab) return;
    saveBlob(matlab.csvData, matlab.csvName, "text/csv");
    setTimeout(() => saveBlob(matlab.mScript, matlab.mName, "text/plain"), 250);
    setTimeout(() => saveBlob(matlab.slScript, matlab.slName, "text/plain"), 500);
    setFilesSaved(true);
    setMatlabStatus(
      `Three files saved to your Downloads folder — ${captured.length} samples${liveCapture ? " captured live from the car" : ""}.`,
    );
  }, [matlab, captured, liveCapture]);

  const runLiveInMatlab = async (mode: "simulink" | "analysis" = "simulink") => {
    if (!matlab) return;
    setMatlabExecuting(true);
    setMatlabStatus(
      mode === "simulink"
        ? "Building and simulating Simulink model in local MATLAB…"
        : "Executing MATLAB incident analysis…",
    );
    try {
      const res = await fetch("/api/matlab/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          csvName: matlab.csvName,
          csvData: matlab.csvData,
          mName: matlab.mName,
          mScript: matlab.mScript,
          slName: matlab.slName,
          slScript: matlab.slScript,
          mode,
        }),
      });
      const data: MatlabRunResult = await res.json();
      setMatlabResult(data);
      if (data.success) {
        setMatlabStatus(
          `MATLAB run completed successfully in ${(data.durationMs / 1000).toFixed(1)}s.`,
        );
        setModalTab("console");
      } else {
        setMatlabStatus(`MATLAB run exited with an error: ${data.error || data.stderr}`);
        setModalTab("console");
      }
    } catch (err) {
      setMatlabStatus(
        err instanceof Error ? err.message : "Failed to communicate with local MATLAB runner.",
      );
    } finally {
      setMatlabExecuting(false);
    }
  };

  const launchDesktop = async () => {
    if (!matlab) return;
    setMatlabStatus("Launching MATLAB Desktop application with black box files…");
    try {
      const res = await fetch("/api/matlab/launch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          csvName: matlab.csvName,
          csvData: matlab.csvData,
          mName: matlab.mName,
          mScript: matlab.mScript,
          slName: matlab.slName,
          slScript: matlab.slScript,
          mode: "simulink",
        }),
      });
      const data = await res.json();
      if (data.success) {
        setMatlabStatus(data.message || "MATLAB Desktop launched successfully!");
      } else {
        // Fallback to browser URL protocol
        window.location.href = `matlab:${encodeURIComponent(matlab.command)}`;
        setMatlabStatus(
          "MATLAB desktop triggered. If it did not open automatically, copy the command below and paste it into MATLAB.",
        );
      }
    } catch {
      window.location.href = `matlab:${encodeURIComponent(matlab.command)}`;
      setMatlabStatus(
        "MATLAB desktop triggered. If it did not open, you can also use 'Run in MATLAB Live' or MATLAB Online.",
      );
    }
  };

  const launchOnline = () => {
    if (!matlab) return;
    if (!filesSaved) saveMatlabFiles();
    void navigator.clipboard?.writeText(`run('${matlab.slName}')`).catch(() => undefined);
    window.open("https://matlab.mathworks.com/", "_blank", "noopener");
    setMatlabStatus(
      `MATLAB Online opened. Drag ${matlab.csvName}, ${matlab.mName} and ${matlab.slName} into the Files pane, then paste the copied command to build and run the Simulink model.`,
    );
  };

  const copyCommand = () => {
    if (!matlab) return;
    void navigator.clipboard?.writeText(matlab.command).catch(() => undefined);
    setMatlabStatus("Command copied — paste it into the MATLAB Command Window.");
  };

  const connectStream = () => {
    liveRef.current?.close();
    const url = streamUrl.trim();
    if (!url) return;
    setLog(null);
    cursorRef.current = 0;
    setFrames([initialFrame()]);
    setEvents([]);
    idRef.current = 1;
    setRunning(false);
    setSource(`Live ECU stream · ${url}`);
    liveRef.current = connectLiveStream(
      url,
      (next) => {
        setFrames((prev) => {
          const last = prev[prev.length - 1]!;
          const ev = detectEvents(next, last, idRef.current);
          if (ev.length) {
            idRef.current += ev.length;
            setEvents((e) => [...ev.reverse(), ...e].slice(0, 120));
          }
          return [...prev, next].slice(-1200);
        });
      },
      (s, detail) => {
        setLiveStatus(s);
        setStreamNote(detail ?? null);
      },
    );
  };

  const disconnectStream = () => {
    liveRef.current?.close();
    liveRef.current = null;
    setLiveStatus("idle");
    setStreamNote(null);
    setSource(NO_SOURCE);
    setRunning(false);
  };

  const connectAdapter = async (transport: EcuTransport) => {
    await ecuRef.current?.close();
    ecuRef.current = null;
    liveRef.current?.close();
    liveRef.current = null;
    setLiveStatus("idle");
    setLog(null);
    cursorRef.current = 0;
    setFrames([initialFrame()]);
    setEvents([]);
    idRef.current = 1;
    setRunning(false);
    setSource(transport === "serial" ? "OBD-II adapter · USB" : "OBD-II adapter · Bluetooth");
    try {
      ecuRef.current = await connectEcu(
        transport,
        (next) => {
          setFrames((prev) => {
            const last = prev[prev.length - 1]!;
            const ev = detectEvents(next, last, idRef.current);
            if (ev.length) {
              idRef.current += ev.length;
              setEvents((e) => [...ev.reverse(), ...e].slice(0, 120));
            }
            return [...prev, next].slice(-1200);
          });
        },
        (s, detail) => {
          setEcuStatus(s);
          setEcuNote(detail ?? null);
        },
      );
    } catch {
      setSource(NO_SOURCE);
      setRunning(false);
    }
  };

  const disconnectAdapter = () => {
    void ecuRef.current?.close();
    ecuRef.current = null;
    setEcuStatus("idle");
    setEcuNote(null);
    setSource(NO_SOURCE);
    setRunning(false);
  };

  useEffect(
    () => () => {
      liveRef.current?.close();
      void ecuRef.current?.close();
    },
    [],
  );

  const reset = () => {
    startOverviewLoad();
    setOllamaPrediction(null);
    setFrames([log ? log[0]! : initialFrame()]);
    setEvents([]);
    idRef.current = 1;
    cursorRef.current = 0;
    finishOverviewLoad();
  };

  const onFile = async (file: File) => {
    startOverviewLoad();
    setImportError(null);
    setOllamaPrediction(null);
    let loaded = false;
    try {
      const text = await file.text();
      const { frames: parsed, matched, rows } = parseLogFile(file.name, text);
      setLog(parsed);
      cursorRef.current = 0;
      setFrames([parsed[0]!]);
      setEvents([]);
      idRef.current = 1;
      setRunning(true);
      setSource(`${file.name} · ${rows} samples · ${matched.length} channels`);
      loaded = true;
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Could not read this file.");
    } finally {
      finishOverviewLoad(loaded);
    }
  };

  return (
    <main className="min-h-screen px-4 py-6 md:px-8 relative">
      <CursorAura />


      {/* Top Alert Banner */}
      <div id="section-alert" className={`grid transition-[grid-template-rows,margin] duration-300 ease-out ${showAlert ? "grid-rows-[1fr] mb-6" : "grid-rows-[0fr] mb-0"}`}>
        <div className="overflow-hidden relative">
          <div className="bg-red-600 rounded-lg shadow-xl shadow-red-600/30 w-full py-3.5 px-5 flex flex-wrap items-center justify-between gap-3 animate-elastic-bounce">
            <div className="flex items-center gap-3">
              <svg className="w-7 h-7 text-white animate-pulse shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <div>
                <span className="text-sm md:text-base font-black tracking-[0.15em] uppercase text-white animate-flash-text block">
                  CRITICAL COLLISION WARNING · EDR ACTIVE INTERVENTION
                </span>
                <span className="text-xs text-white/90 font-medium mt-0.5 block">
                  {report.status === "incident"
                    ? `${report.headline} · Peak G-Force: ${Math.max(...frames.map(x => x.gForce)).toFixed(2)}g${report.deltaV > 0 ? ` · Crash Pulse ΔV: ${report.deltaV} km/h` : ""}`
                    : "Severe structural impact pulse registered on CAN-bus · Snapshot frozen"}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 ml-auto">
              {report.atTime !== null && (
                <span className="rounded bg-black/30 px-2.5 py-1 text-xs font-mono font-bold text-white">
                  T+{report.atTime.toFixed(1)}s
                </span>
              )}
              <button
                onClick={() => setShowAlert(false)}
                className="rounded p-1.5 text-white/80 hover:text-white hover:bg-white/20 transition-colors"
                title="Dismiss Warning"
              >
                ✕
              </button>
            </div>
          </div>
        </div>
      </div>

      <header
        id="section-top"
        className="hero-intro mb-5"
      >
        <div className="hero-road" aria-hidden="true">
          <video ref={roadMotionRef} className="hero-road-motion" autoPlay muted loop playsInline preload="auto" poster="/assets/foggy-road.jpg">
            <source src="/assets/road-motion.mov" type="video/quicktime" />
          </video>
        </div>
        <div className="hero-copy">
          <div className="hero-masthead">
            <span>VEHICLE SAFETY / FORENSIC TELEMETRY</span>
            <i />
            <span>EDR-2600 · DRIVE SYSTEMS</span>
          </div>
          <h1 className="hero-title" aria-label="Vehicle Black Box Accident Prediction System">
            <span className="hero-word-row" aria-hidden="true">
              <span>Vehicle</span><span>Black</span><span>Box</span>
            </span>
            <em className="hero-word-row" aria-hidden="true">
              <span>Accident</span><span>Prediction</span><span>System</span>
            </em>
          </h1>
          <p className="hero-description">
            Live vehicle telemetry, event recording, and incident analysis.
          </p>
          <p className="hero-source"><span className="hero-source-dot" />{source}</p>
        </div>
      </header>

      <nav className="dashboard-nav" aria-label="Dashboard sections">
        <a href="#section-incident">Overview</a>
        <a href="#section-3d-lab">Crash lab</a>
        <a href="#section-gauges">Vehicle signals</a>
        <a href="#section-charts">Telemetry</a>
        <span className="nav-session"><i /> SESSION {String(f.t.toFixed(0)).padStart(4, "0")}</span>
        <button
          type="button"
          className="theme-toggle"
          onClick={toggleTheme}
          aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
          aria-pressed={theme === "light"}
          title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
        >
          {theme === "dark" ? (
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" /></svg>
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 15.2A8.6 8.6 0 0 1 8.8 3.5 8.7 8.7 0 1 0 20.5 15.2Z" /><path d="M16 3v4m-2-2h4" /></svg>
          )}
          <span>{theme === "dark" ? "Light" : "Dark"}</span>
        </button>
      </nav>

      <div className="dashboard-actions mb-4 flex flex-wrap items-center gap-2">
        <input
          ref={fileRef}
          type="file"
          accept=".csv,.txt,.json,.log"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void onFile(file);
            e.target.value = "";
          }}
        />
        {/* Upload */}
        <button
          onClick={() => fileRef.current?.click()}
          className="action-highlight action-upload flex items-center gap-1.5 rounded-md border border-primary/60 bg-primary/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-primary transition hover:bg-primary/20"
        >
          <svg
            className="h-3.5 w-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M4 16v1a2 2 0 002 2h12a2 2 0 002-2v-1M12 12V4m0 0L8 8m4-4l4 4"
            />
          </svg>
          Upload Log
        </button>

        {/* Playback speed */}
        {log && (
          <div className="flex items-center gap-1">
            {[1, 2, 5, 10].map((s) => (
              <button
                key={s}
                onClick={() => setSpeedX(s)}
                className={`rounded px-2.5 py-1.5 text-xs transition ${
                  speedX === s
                    ? "bg-accent/20 text-accent ring-1 ring-accent/50"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {s}×
              </button>
            ))}
          </div>
        )}

        <div className="ml-auto flex flex-wrap gap-2">
          {/* Pause / Resume */}
          <button
            onClick={() => setRunning((r) => !r)}
            className="flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs uppercase tracking-wider transition hover:border-accent"
          >
            {running ? (
              <svg className="h-3 w-3" fill="currentColor" viewBox="0 0 24 24">
                <rect x="6" y="4" width="4" height="16" rx="1" />
                <rect x="14" y="4" width="4" height="16" rx="1" />
              </svg>
            ) : (
              <svg className="h-3 w-3" fill="currentColor" viewBox="0 0 24 24">
                <path d="M8 5v14l11-7z" />
              </svg>
            )}
            {running ? "Pause" : "Play"}
          </button>

          {/* Reset */}
          <button
            onClick={reset}
            className="flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs uppercase tracking-wider transition hover:border-accent"
          >
            <svg
              className="h-3 w-3"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.2}
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M4 4v5h5M20 20v-5h-5M4 9a9 9 0 0114.83-3.83M20 15a9 9 0 01-14.83 3.83"
              />
            </svg>
            Reset
          </button>

          {/* More Stats */}
          <button
            onClick={() => setShowStats(true)}
            className="flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs uppercase tracking-wider transition hover:border-accent"
          >
            <svg
              className="h-3 w-3"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h7" />
            </svg>
            More Stats
          </button>

          {/* Simulate Alert */}
          <button
            onClick={() => setShowAlert((a) => !a)}
            className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs uppercase tracking-wider transition ${
              showAlert
                ? "border-red-500 text-red-500 bg-red-500/10"
                : "border-border text-muted-foreground hover:border-red-500 hover:text-red-500"
            }`}
          >
            <svg
              className="h-3 w-3"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            Alert
          </button>

          {/* Export CSV */}
          <button
            onClick={download}
            className="action-highlight action-export flex items-center gap-1.5 rounded-md bg-accent/20 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-accent ring-1 ring-accent/30 transition hover:bg-accent/30"
          >
            <svg
              className="h-3 w-3"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M4 16v1a2 2 0 002 2h12a2 2 0 002-2v-1M12 4v12m0 0l-4-4m4 4l4-4"
              />
            </svg>
            Export CSV
          </button>

          {/* MATLAB */}
          <button
            onClick={openInMatlab}
            className="action-matlab flex items-center gap-1.5 rounded-md border border-primary/60 bg-primary/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-primary transition hover:bg-primary/20"
          >
            <span className="h-2 w-2 rounded-full bg-primary animate-pulse" />
            MATLAB
          </button>
        </div>
      </div>

      {/* ── Live Connections ─────────────────────────────────────── */}
      <div className="panel dashboard-connections mb-4">
        <section className="connection-module ecu-stream-module" aria-labelledby="stream-title">
          <div className="connection-heading">
            <div>
              <span className="connection-eyebrow">LIVE DATA</span>
              <h2 id="stream-title">ECU stream</h2>
            </div>
            <span className={`connection-status ${liveStatus}`}>
              <i />
              {liveStatus === "live" ? "Live" : liveStatus === "connecting" ? "Connecting" : liveStatus === "error" ? "Offline" : "Idle"}
            </span>
          </div>
          <div className="connection-controls stream-controls">
            <input
              value={streamUrl}
              onChange={(e) => setStreamUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") connectStream();
              }}
              placeholder="wss://telemetry-gateway/stream"
              aria-label="ECU telemetry stream URL"
            />
            {liveStatus === "live" || liveStatus === "connecting" ? (
              <button onClick={disconnectStream} className="connection-primary">Disconnect</button>
            ) : (
              <button onClick={connectStream} className="connection-primary">Connect stream</button>
            )}
          </div>
        </section>

        <section className="connection-module adapter-module" aria-labelledby="adapter-title">
          <div className="connection-heading">
            <div>
              <span className="connection-eyebrow">HARDWARE</span>
              <h2 id="adapter-title">Vehicle adapter</h2>
            </div>
            <span className={`connection-status ${ecuStatus}`}>
              <i />
              {ecuStatus === "live" ? "Connected" : ecuStatus === "connecting" ? "Connecting" : ecuStatus === "error" ? "Offline" : "OBD-II"}
            </span>
          </div>
          <div className="connection-controls adapter-controls">
            {ecuStatus === "live" || ecuStatus === "connecting" ? (
              <button onClick={disconnectAdapter} className="adapter-choice">Disconnect adapter</button>
            ) : (
              <>
                <button onClick={() => void connectAdapter("serial")} className="adapter-choice">USB</button>
                <button onClick={() => void connectAdapter("bluetooth")} className="adapter-choice">Bluetooth</button>
              </>
            )}
          </div>
        </section>

        {(streamNote || ecuNote) && (
          <p className={`connection-note ${liveStatus === "error" || ecuStatus === "error" ? "is-error" : ""}`}>
            {streamNote ?? ecuNote}
          </p>
        )}
      </div>

      {importError && (
        <p className="mb-4 rounded-md border border-destructive/50 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {importError}
        </p>
      )}

      <div
        id="section-incident"
        className="dashboard-report mb-4"
      >
        <ErrorBoundary componentName="Incident Analysis Report">
          <IncidentReportPanel
            report={report}
            telemetry={{
              speedKmh: f.speed,
              accelLongitudinalG: f.accelX,
              accelLateralG: f.accelY,
              yawRateDegreesPerSecond: f.yawRate,
              brakePercent: f.brake,
              throttlePercent: f.throttle,
              tirePressurePsi: Math.min(...f.tyre),
              riskScore: f.riskScore,
            }}
            telemetryWindow={analysisFrames.slice(-50).map((sample) => ({
              timeSeconds: sample.t,
              speedKmh: sample.speed,
              accelerationLongitudinalG: sample.accelX,
              accelerationLateralG: sample.accelY,
              yawRateDegreesPerSecond: sample.yawRate,
              brakePercent: sample.brake,
              throttlePercent: sample.throttle,
              minimumTirePressurePsi: Math.min(...sample.tyre),
              riskIndex: sample.riskScore,
            }))}
            labeledCases={labeledCases}
            scenarioMatch={scenarioMatch}
            trainingExampleCount={scenarioModel?.runCount ?? 0}
            trainingAugmentedCount={trainingAugmentedCount}
            trainingClassCount={trainingClassCount}
            trainingReady={!!scenarioModel}
            trainingError={trainingError}
            onPrediction={setOllamaPrediction}
          />
        </ErrorBoundary>
      </div>

      {/* High-Fidelity Interactive 3D Accident Reconstruction */}
      <div id="section-3d-lab" className="dashboard-crashlab mb-4">
        <ErrorBoundary componentName="3D Accident Reconstruction Simulation">
          <AccidentReconstruction3D report={report} frames={log ?? frames} prediction={ollamaPrediction} />
        </ErrorBoundary>
      </div>

      <div className="section-kicker section-kicker-overview">
        <span className="section-index">01</span>
        <div><span className="section-eyebrow">LIVE TELEMETRY</span><h2>Vehicle overview</h2></div>
      </div>
      {overviewPhase !== "idle" && (
        <div className={`overview-flow is-${overviewPhase}`} role="status" aria-live="polite">
          <div className="overview-flow-track" aria-label="Telemetry processing steps">
            <div className="overview-flow-step step-collect">
              <span className="overview-flow-icon">01</span><span>Collect</span>
            </div>
            <span className="overview-flow-link" />
            <div className="overview-flow-step step-analyze">
              <span className="overview-flow-icon">02</span><span>Analyze</span>
            </div>
            <span className="overview-flow-link" />
            <div className="overview-flow-step step-result">
              <span className="overview-flow-icon">03</span><span>Overview</span>
            </div>
          </div>
          <div className="overview-flow-output">
            <i />
            {overviewPhase === "loading"
              ? "Reading telemetry and scoring events…"
              : `Analysis ready · ${frames.length} frames · Risk ${f.riskScore.toFixed(0)}/100 · ${events.length} events`}
          </div>
        </div>
      )}
      <section
        id="section-gauges"
        className={`overview-data-grid grid gap-4 lg:grid-cols-[1fr_1fr_1fr] ${overviewPhase !== "idle" ? `is-${overviewPhase}` : ""}`}
      >
        <div className="panel overview-gauge-panel flex items-center justify-around p-4">
          <Gauge value={f.speed} max={220} label="Vehicle Speed" unit="km/h" />
          <Gauge value={f.rpm} max={7000} label="Engine RPM" unit="rpm" redline={5800} size={150} />
        </div>
        <ErrorBoundary componentName="Track GPS Map">
          <TrackMap frames={frames} source={source} />
        </ErrorBoundary>
        <div className="overview-stat-grid grid grid-cols-2 gap-3">
          <Stat label="Gear" value={f.gear === 0 ? "N" : String(f.gear)} />
          <Stat label="Throttle" value={f.throttle.toFixed(0)} unit="%" />
          <Stat
            label="Brake"
            value={f.brake.toFixed(0)}
            unit="%"
            status={f.brake > 60 ? "warn" : "ok"}
          />
          <Stat label="Yaw Rate" value={f.yawRate.toFixed(1)} unit="°/s" />
          <Stat
            label="Coolant"
            value={f.engineTemp.toFixed(0)}
            unit="°C"
            status={f.engineTemp > 105 ? "bad" : f.engineTemp > 95 ? "warn" : "ok"}
          />
          <Stat
            label="Oil Press."
            value={f.oilPressure.toFixed(2)}
            unit="bar"
            status={f.oilPressure < 0.8 ? "bad" : f.oilPressure < 1.2 ? "warn" : "ok"}
          />
          <Stat
            label="Fuel"
            value={f.fuel.toFixed(1)}
            unit="%"
            status={f.fuel < 12 ? "warn" : "ok"}
          />
          <Stat
            label="Battery"
            value={f.battery.toFixed(1)}
            unit="V"
            status={f.battery < 11.8 ? "bad" : f.battery < 12.3 ? "warn" : "ok"}
          />
        </div>
      </section>

      <div className="section-kicker section-kicker-trends">
        <span className="section-index">02</span>
        <div><span className="section-eyebrow">PERFORMANCE</span><h2>Telemetry trends</h2></div>
      </div>
      <section
        id="section-charts"
        className="telemetry-trends-grid mt-4 grid gap-4 lg:grid-cols-[2fr_1fr]"
      >
        <div className="panel telemetry-chart-panel p-4">
          <div className="telemetry-chart-heading">
            <div>
              <span className="telemetry-chart-kicker">DYNAMICS · CHANNEL 01</span>
              <div className="label-xs">Speed trace <span>· km/h</span></div>
            </div>
            <div className="telemetry-chart-readout"><i /><span>LIVE SPEED</span><strong>{f.speed.toFixed(0)}<small>km/h</small></strong></div>
          </div>
          <div className="telemetry-chart-stage">
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={chart} margin={{ top: 8, right: 8, left: -16, bottom: 2 }}>
              <defs>
                <linearGradient id="spd" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#d9fb72" stopOpacity={0.3} />
                  <stop offset="60%" stopColor="#d9fb72" stopOpacity={0.09} />
                  <stop offset="100%" stopColor="#d9fb72" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="rgba(208,220,205,.09)" strokeDasharray="3 7" />
              <XAxis
                dataKey="t"
                tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                minTickGap={40}
                axisLine={{ stroke: "rgba(208,220,205,.14)" }}
                tickLine={false}
                tickFormatter={(t: number) => `${Number(t).toFixed(0)}s`}
              />
              <YAxis tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} width={34} axisLine={false} tickLine={false} domain={[0, (max: number) => Math.max(20, Math.ceil(max / 20) * 20)]} />
              <Tooltip
                contentStyle={{
                  background: "rgba(17,22,18,.96)",
                  border: "1px solid rgba(217,251,114,.24)",
                  borderRadius: 10,
                  fontSize: 12,
                  boxShadow: "0 12px 34px rgba(0,0,0,.35)",
                }}
                labelFormatter={(t) => `T+${Number(t).toFixed(1)}s`}
              />
              <Area
                type="monotone"
                dataKey="speed"
                stroke="#d9fb72"
                fill="url(#spd)"
                strokeWidth={1}
                dot={false}
                activeDot={{ r: 5, fill: "#eaff9d", stroke: "#1b201b", strokeWidth: 3 }}
                isAnimationActive={false}
              />
              <Line type="monotone" dataKey="speed" stroke="#e7ff9f" strokeWidth={2} dot={false} activeDot={false} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
          <div className="chart-live-edge" aria-hidden="true" />
          </div>
        </div>
        <GMeter x={f.accelX} y={f.accelY} />
      </section>

      <div className="section-kicker section-kicker-safety">
        <span className="section-index">03</span>
        <div><span className="section-eyebrow">SYSTEM HEALTH</span><h2>Safety &amp; diagnostics</h2></div>
      </div>
      <section
        id="section-gforce-tires"
        className="safety-grid mt-4 grid gap-4 lg:grid-cols-[1fr_1fr_1fr]"
      >
        <div className="panel gforce-chart-panel p-4">
          <div className="gforce-chart-heading">
            <div><span className="telemetry-chart-kicker">CHASSIS · CHANNEL 02</span><div className="label-xs">Longitudinal <span>· g</span></div></div>
            <div className="telemetry-chart-readout"><i /><span>LIVE LOAD</span><strong>{f.accelX.toFixed(2)}<small>g</small></strong></div>
          </div>
          <div className="gforce-chart-stage">
          <ResponsiveContainer width="100%" height={170}>
            <AreaChart data={chart} margin={{ top: 8, right: 8, left: -16, bottom: 2 }}>
              <defs><linearGradient id="longG" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#d9fb72" stopOpacity={0.25} /><stop offset="100%" stopColor="#d9fb72" stopOpacity={0} /></linearGradient></defs>
              <CartesianGrid vertical={false} stroke="rgba(208,220,205,.09)" strokeDasharray="3 7" />
              <XAxis
                dataKey="t"
                tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                minTickGap={40}
                axisLine={{ stroke: "rgba(208,220,205,.14)" }}
                tickLine={false}
                tickFormatter={(t: number) => `${Number(t).toFixed(0)}s`}
              />
              <YAxis tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} width={34} axisLine={false} tickLine={false} domain={[-4, 4]} />
              <Tooltip
                contentStyle={{
                  background: "rgba(17,22,18,.96)",
                  border: "1px solid rgba(217,251,114,.24)",
                  borderRadius: 10,
                  fontSize: 12,
                  boxShadow: "0 12px 34px rgba(0,0,0,.35)",
                }}
                labelFormatter={(t) => `T+${Number(t).toFixed(1)}s`}
              />
              <Area type="monotone" dataKey="accel" stroke="#d9fb72" fill="url(#longG)" strokeWidth={1} dot={false} activeDot={{ r: 4, fill: "#eaff9d", stroke: "#1b201b", strokeWidth: 2 }} isAnimationActive={false} />
              <Line
                type="monotone"
                dataKey="accel"
                stroke="#e7ff9f"
                dot={false}
                strokeWidth={1.8}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
          <div className="chart-live-edge" aria-hidden="true" />
          </div>
        </div>
        <TyrePanel tyre={f.tyre} />
        <EventLog events={events} />
      </section>

      {matlab ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4 backdrop-blur-md animate-modal-backdrop">
          <div className="panel flex max-h-[90vh] w-full max-w-2xl flex-col p-6 shadow-2xl animate-modal-popup">
            {/* Header */}
            <div className="mb-4 flex items-center justify-between border-b border-border/70 pb-3">
              <div>
                <div className="label-xs flex items-center gap-2">
                  <span>MATLAB & SIMULINK INTEGRATION</span>
                  {matlabLocal?.installed ? (
                    <span className="rounded bg-ok/20 px-2 py-0.5 text-[10px] font-bold text-ok">
                      {matlabLocal.version || "LOCAL MATLAB CONNECTED"}
                    </span>
                  ) : (
                    <span className="rounded bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                      REMOTE / EXPORT MODE
                    </span>
                  )}
                </div>
                <h2 className="mt-1 text-base font-bold text-foreground">
                  Automotive Incident & Dynamics Bridge
                </h2>
              </div>
              <button
                onClick={() => {
                  setMatlab(null);
                  setMatlabStatus(null);
                  setMatlabResult(null);
                }}
                className="rounded-md border border-border px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                ✕
              </button>
            </div>

            {/* Navigation Tabs */}
            <div className="mb-4 flex border-b border-border/60 text-xs">
              <button
                onClick={() => setModalTab("quick")}
                className={`border-b-2 px-4 py-2 font-medium transition-colors ${
                  modalTab === "quick"
                    ? "border-accent text-accent"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                ⚡ Quick Actions
              </button>
              <button
                onClick={() => setModalTab("console")}
                className={`flex items-center gap-1.5 border-b-2 px-4 py-2 font-medium transition-colors ${
                  modalTab === "console"
                    ? "border-accent text-accent"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                <span>💻 Terminal Output</span>
                {matlabResult ? (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${matlabResult.success ? "bg-ok" : "bg-destructive"}`}
                  />
                ) : null}
              </button>
              <button
                onClick={() => setModalTab("report")}
                className={`border-b-2 px-4 py-2 font-medium transition-colors ${
                  modalTab === "report"
                    ? "border-accent text-accent"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                📄 Incident Report
              </button>
              <button
                onClick={() => setModalTab("code")}
                className={`border-b-2 px-4 py-2 font-medium transition-colors ${
                  modalTab === "code"
                    ? "border-accent text-accent"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                ⚙️ Command & Files
              </button>
            </div>

            {/* Tab Body */}
            <div className="flex-1 overflow-y-auto pr-1 text-xs">
              {modalTab === "quick" && (
                <div className="space-y-4">
                  <div className="rounded-lg border border-border/70 bg-card/60 p-3.5">
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Drive snapshot holding{" "}
                      <span className="font-semibold text-accent">{captured.length}</span> telemetry
                      samples{liveCapture ? " captured live from vehicle CAN-bus." : "."} Three
                      synchronized files are ready to bridge:
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-2 text-[11px] font-mono">
                      <span className="rounded bg-accent/10 px-2 py-1 text-accent">
                        📊 {matlab.csvName}
                      </span>
                      <span className="rounded bg-accent/10 px-2 py-1 text-accent">
                        📜 {matlab.mName}
                      </span>
                      <span className="rounded bg-accent/10 px-2 py-1 text-accent">
                        🔄 {matlab.slName}
                      </span>
                    </div>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <button
                      onClick={() => void runLiveInMatlab("simulink")}
                      disabled={matlabExecuting}
                      className="flex flex-col items-start rounded-lg border border-accent bg-accent/15 p-3 text-left transition hover:bg-accent/25 disabled:opacity-50"
                    >
                      <div className="flex items-center gap-2 font-bold text-accent">
                        {matlabExecuting ? (
                          <span className="h-3 w-3 animate-spin rounded-full border-2 border-accent border-t-transparent" />
                        ) : (
                          <span>⚡ Run in MATLAB Live</span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Executes Simulink model & incident analysis directly in your local MATLAB
                        engine.
                      </p>
                    </button>

                    <button
                      onClick={() => void launchDesktop()}
                      disabled={matlabExecuting}
                      className="flex flex-col items-start rounded-lg border border-primary/60 bg-primary/10 p-3 text-left transition hover:bg-primary/20 disabled:opacity-50"
                    >
                      <div className="font-bold text-primary">🚀 Launch MATLAB Desktop GUI</div>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Opens the native MATLAB application with the workspace and Simulink Scope
                        viewer.
                      </p>
                    </button>

                    <button
                      onClick={saveMatlabFiles}
                      className="flex flex-col items-start rounded-lg border border-border bg-card/40 p-3 text-left transition hover:border-accent hover:bg-card/70"
                    >
                      <div className="font-semibold text-foreground">
                        💾 {filesSaved ? "Save Files Again" : "Download 3 Files"}
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Saves CSV, incident script and Simulink builder to your Downloads folder.
                      </p>
                    </button>

                    <button
                      onClick={launchOnline}
                      className="flex flex-col items-start rounded-lg border border-border bg-card/40 p-3 text-left transition hover:border-accent hover:bg-card/70"
                    >
                      <div className="font-semibold text-foreground">🌐 Open in MATLAB Online</div>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Copies runner command and opens MathWorks cloud environment.
                      </p>
                    </button>
                  </div>
                </div>
              )}

              {modalTab === "console" && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="label-xs">MATLAB Engine Console Output</span>
                    <button
                      onClick={() => void runLiveInMatlab("simulink")}
                      disabled={matlabExecuting}
                      className="rounded border border-accent/60 bg-accent/10 px-2.5 py-1 text-[11px] text-accent hover:bg-accent/20 disabled:opacity-50"
                    >
                      {matlabExecuting ? "Executing…" : "↻ Re-run in MATLAB"}
                    </button>
                  </div>

                  {matlabExecuting ? (
                    <div className="flex flex-col items-center justify-center rounded-lg border border-border bg-card/40 p-8 text-center">
                      <div className="h-6 w-6 animate-spin rounded-full border-2 border-accent border-t-transparent" />
                      <p className="mt-3 text-xs text-foreground font-semibold">
                        MATLAB R2026a is executing Simulink simulation...
                      </p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Building block diagram, simulating plant dynamics and ranking contributing
                        factors.
                      </p>
                    </div>
                  ) : matlabResult ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between rounded bg-card/60 px-3 py-1.5 text-[11px]">
                        <span
                          className={
                            matlabResult.success
                              ? "text-ok font-semibold"
                              : "text-destructive font-semibold"
                          }
                        >
                          {matlabResult.success ? "✓ MATLAB Run Succeeded" : "✕ MATLAB Run Failed"}
                        </span>
                        <span className="text-muted-foreground">
                          Execution time: {(matlabResult.durationMs / 1000).toFixed(2)}s
                        </span>
                      </div>
                      <pre className="max-h-72 overflow-x-auto rounded-lg border border-border bg-black/70 p-3 font-mono text-[11px] leading-relaxed text-zinc-200">
                        {matlabResult.stdout || matlabResult.stderr || "No output returned."}
                      </pre>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed border-border p-6 text-center text-muted-foreground">
                      No run executed yet. Click{" "}
                      <button
                        onClick={() => void runLiveInMatlab("simulink")}
                        className="text-accent underline hover:opacity-80"
                      >
                        Run in MATLAB Live
                      </button>{" "}
                      to simulate this drive.
                    </div>
                  )}
                </div>
              )}

              {modalTab === "report" && (
                <div className="space-y-3">
                  <div className="label-xs">Root-Cause Incident Report (incident_report.txt)</div>
                  <pre className="max-h-80 overflow-x-auto rounded-lg border border-border bg-black/60 p-3 font-mono text-[11px] leading-relaxed text-zinc-200">
                    {matlabResult?.incidentReport ||
                      report.headline +
                        "\nSeverity: " +
                        report.severity.toUpperCase() +
                        "\nConfidence: " +
                        report.confidence +
                        "%\n\nCause:\n" +
                        report.cause +
                        "\n\nRecommendation:\n" +
                        report.recommendation}
                  </pre>
                </div>
              )}

              {modalTab === "code" && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="label-xs">MATLAB Command Window Line</span>
                    <button
                      onClick={copyCommand}
                      className="rounded border border-border px-2 py-0.5 text-[11px] hover:border-accent"
                    >
                      Copy command
                    </button>
                  </div>
                  <pre className="overflow-x-auto rounded-lg border border-border bg-card/60 p-2.5 font-mono text-[11px] text-accent">
                    {matlab.command}
                  </pre>

                  <div className="label-xs mt-3">Target Working Directory</div>
                  <p className="rounded border border-border bg-card/40 p-2 text-[11px] text-muted-foreground">
                    {matlabLocal?.workingDir || "~/Downloads"}
                  </p>
                </div>
              )}
            </div>

            {/* Footer status message */}
            {matlabStatus ? (
              <div className="mt-4 rounded border border-accent/40 bg-accent/10 px-3 py-2 text-xs text-accent">
                {matlabStatus}
              </div>
            ) : null}

            {/* Footer Buttons */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
              <span className="text-[11px] text-muted-foreground">
                Connected Engine:{" "}
                <strong className="text-foreground">
                  {matlabLocal?.version || "MATLAB R2026a"}
                </strong>
              </span>
              <button
                onClick={() => {
                  setMatlab(null);
                  setMatlabStatus(null);
                  setMatlabResult(null);
                }}
                className="rounded border border-border px-4 py-1.5 text-xs uppercase tracking-wider hover:border-accent"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <footer className="mt-6 flex items-center justify-center gap-2 text-xs font-semibold text-foreground/75">
        <span
          style={{
            background: "linear-gradient(90deg, var(--color-primary) 0%, var(--color-accent) 100%)",
            WebkitBackgroundClip: "text",
            WebkitTextFillColor: "transparent",
            fontWeight: 800,
          }}
        >
          EDR-2600
        </span>
        <span>·</span>
        <span>Vehicle Black Box &amp; Incident Analysis System</span>
      </footer>

      {/* Off-canvas Sidebar Backdrop */}
      <div
        className={`fixed inset-0 z-40 bg-black/60 transition-opacity duration-[350ms] ease-in-out ${
          showStats ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        }`}
        onClick={() => setShowStats(false)}
      />
      
      {/* Off-canvas Sidebar */}
      <div
        className={`fixed inset-y-0 left-0 z-50 w-[30vw] min-w-[300px] flex flex-col border-r border-border/50 bg-background shadow-2xl transition-transform duration-[350ms] ease-in-out ${
          showStats ? "translate-x-0 animate-slide-in-left" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between border-b border-border/70 p-5">
          <h2 className="text-base font-bold tracking-tight text-foreground">Extended Telemetry</h2>
          <button
            onClick={() => setShowStats(false)}
            className="rounded-md border border-border/50 px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            ✕
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          <p className="text-xs text-muted-foreground">Session aggregated metrics</p>
          <div className="mt-5 space-y-4">
            <div className="rounded-lg border border-border/50 bg-card p-4">
              <div className="label-xs mb-1.5">Max Speed Recorded</div>
              <div className="text-xl font-bold text-accent">
                {frames.length > 0 ? Math.max(...frames.map(f => f.speed)).toFixed(1) : "0.0"} <span className="text-sm font-normal text-muted-foreground">km/h</span>
              </div>
            </div>
            <div className="rounded-lg border border-border/50 bg-card p-4">
              <div className="label-xs mb-1.5">Peak RPM</div>
              <div className="text-xl font-bold text-primary">
                {frames.length > 0 ? Math.max(...frames.map(f => f.rpm)).toFixed(0) : "0"} <span className="text-sm font-normal text-muted-foreground">rpm</span>
              </div>
            </div>
            <div className="rounded-lg border border-border/50 bg-card p-4">
              <div className="label-xs mb-1.5">Max Lateral G-Force</div>
              <div className="text-xl font-bold text-foreground">
                {frames.length > 0 ? Math.max(...frames.map(f => Math.abs(f.accelX))).toFixed(2) : "0.00"} <span className="text-sm font-normal text-muted-foreground">g</span>
              </div>
            </div>
            <div className="rounded-lg border border-border/50 bg-card p-4">
              <div className="label-xs mb-1.5">Max Braking G-Force</div>
              <div className="text-xl font-bold text-destructive">
                {frames.length > 0 ? Math.max(...frames.map(f => f.accelY < 0 ? Math.abs(f.accelY) : 0)).toFixed(2) : "0.00"} <span className="text-sm font-normal text-muted-foreground">g</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
