import { useState } from "react";
import { Cpu, ShieldAlert, Zap, Radio, Layers, Activity } from "lucide-react";

interface ShowcaseStep {
  id: string;
  stepNumber: string;
  badge: string;
  title: string;
  serifSubtitle: string;
  description: string;
  metrics: { label: string; value: string; unit: string }[];
  features: string[];
}

const SHOWCASE_STEPS: ShowcaseStep[] = [
  {
    id: "powertrain",
    stepNumber: "01",
    badge: "POWERTRAIN // DUAL AXIAL-FLUX",
    title: "Instantaneous Torque Vectoring",
    serifSubtitle: "Pure Physics, Digitally Orchestrated",
    description:
      "Independent silicon-carbide inverters deliver dynamic power distribution to each wheel under 2 milliseconds. Torque biasing eliminates understeer before human perception can register lateral deviation.",
    metrics: [
      { label: "Combined Torque", value: "1,450", unit: "Nm" },
      { label: "Vector Response", value: "1.8", unit: "ms" },
      { label: "Motor Efficiency", value: "98.4", unit: "%" },
    ],
    features: [
      "Dual 800V axial-flux electric stators with direct oil cooling",
      "Cell-to-pack structural rigidity rating of 45,000 Nm/degree",
      "Dynamic regenerative deceleration up to 0.45G without mechanical pad wear",
    ],
  },
  {
    id: "sensors",
    stepNumber: "02",
    badge: "PERCEPTION // NEURAL SENSORY MATRIX",
    title: "Omnidirectional Radar & LiDAR Fusion",
    serifSubtitle: "Zero Blindspots Across All Weather Horizons",
    description:
      "A 360-degree sensory sphere combining Solid-State LiDAR, 77GHz millimeter-wave Doppler radars, and 12 high-dynamic-range stereo cameras fed directly into the onboard vehicle computing node.",
    metrics: [
      { label: "Point Cloud Rate", value: "2.4M", unit: "pts/s" },
      { label: "Radar Range", value: "300", unit: "m" },
      { label: "Latency", value: "4.2", unit: "ms" },
    ],
    features: [
      "Sub-centimeter obstacle clustering in dense fog, torrential rain, and darkness",
      "Direct hardware timestamping synced with EDR-2600 black box flash storage",
      "Micro-vibration compensation via 6-axis IMU chassis filters",
    ],
  },
  {
    id: "prediction",
    stepNumber: "03",
    badge: "INTELLIGENCE // ACCIDENT PREDICTION KERNEL",
    title: "Predictive Incident Mitigation",
    serifSubtitle: "Anticipating Collisions Before Contact",
    description:
      "The incident monitor evaluates acceleration, yaw, braking, speed, and tire pressure in real time. Its classifier uses 14 original simulated EDR cases plus 126 correlated synthetic variants across 14 event types, with a local Ollama model cross-checking recent signals and the closest CSV match.",
    metrics: [
      { label: "Labeled Runs", value: "28", unit: "CSV" },
      { label: "Event Types", value: "14", unit: "scenario classes" },
      { label: "Telemetry Rate", value: "50", unit: "Hz" },
    ],
    features: [
      "Instantaneous tensioning of active seat restraint pyrotechnics",
      "Autonomous evasive steering assist with electronic stability override",
      "Automated MATLAB & Simulink incident reconstruction script synthesis",
    ],
  },
];

export function TechShowcase() {
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const current = SHOWCASE_STEPS[activeStepIndex]!;

  return (
    <section id="tech" className="relative w-full border-b border-border/50 bg-background py-20 lg:py-28">
      {/* High-tech background accents */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(196,161,255,0.06),transparent_50%)]" />

      <div className="mx-auto max-w-7xl px-6 sm:px-8">
        {/* Section Header with Bold Serif Style */}
        <div className="max-w-2xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-border/80 bg-card px-3 py-1 text-[11px] font-mono font-semibold uppercase tracking-widest text-accent">
            <Cpu className="h-3 w-3" />
            <span>Tech Showcase // Scrollytelling</span>
          </div>
          <h2 className="mt-4 text-3xl font-black tracking-tight text-foreground sm:text-5xl font-serif">
            ENGINEERED FOR THE{" "}
            <span className="italic text-transparent bg-clip-text bg-gradient-to-r from-accent to-primary">
              UNPREDICTABLE.
            </span>
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
            Live dynamics checks, a classifier fitted to labeled EDR samples, and local Ollama forecasts connect vehicle signals with forensic incident analysis.
          </p>
        </div>

        {/* Step Selector Tabs (Scrollytelling Navigation) */}
        <div className="mt-10 grid grid-cols-1 gap-3 border-b border-border/70 pb-6 sm:grid-cols-3">
          {SHOWCASE_STEPS.map((step, idx) => {
            const isActive = idx === activeStepIndex;
            return (
              <button
                key={step.id}
                onClick={() => setActiveStepIndex(idx)}
                className={`flex flex-col items-start rounded-xl p-4 text-left transition-all cursor-pointer ${
                  isActive
                    ? "bg-card border border-accent/40 shadow-md ring-1 ring-accent/30"
                    : "border border-border/50 bg-card/40 hover:bg-card/80 hover:border-border"
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <span
                    className={`font-mono text-xs font-bold ${
                      isActive ? "text-accent" : "text-muted-foreground"
                    }`}
                  >
                    STEP // {step.stepNumber}
                  </span>
                  {isActive && (
                    <span className="h-2 w-2 rounded-full bg-accent animate-ping" />
                  )}
                </div>
                <span className="mt-2 text-sm font-bold text-foreground">{step.title}</span>
                <span className="mt-0.5 text-xs text-muted-foreground">{step.serifSubtitle}</span>
              </button>
            );
          })}
        </div>

        {/* Interactive Showcase Layout */}
        <div className="mt-10 grid items-center gap-8 lg:grid-cols-12 lg:gap-12">
          {/* Left Column: Bold Serif Narrative & Deep Data */}
          <div className="flex flex-col justify-center lg:col-span-6">
            <div className="inline-flex items-center gap-2 self-start rounded-md bg-accent/10 px-2.5 py-1 text-[11px] font-mono font-semibold tracking-wider text-accent uppercase">
              {current.badge}
            </div>

            <h3 className="mt-3 text-2xl font-bold tracking-tight text-foreground sm:text-3xl font-serif">
              {current.serifSubtitle}
            </h3>

            <p className="mt-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
              {current.description}
            </p>

            {/* Metrics Ribbon */}
            <div className="mt-8 grid grid-cols-3 gap-3 rounded-xl border border-border/70 bg-card p-4 shadow-sm">
              {current.metrics.map((metric, i) => (
                <div key={i} className="text-left">
                  <div className="text-[11px] font-medium text-muted-foreground uppercase">
                    {metric.label}
                  </div>
                  <div className="mt-1 flex items-baseline gap-1">
                    <span className="font-mono text-xl font-black text-foreground sm:text-2xl">
                      {metric.value}
                    </span>
                    <span className="text-xs font-semibold text-accent">{metric.unit}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Feature Checklist */}
            <ul className="mt-6 space-y-2.5">
              {current.features.map((feature, i) => (
                <li key={i} className="flex items-start gap-3 text-xs text-muted-foreground sm:text-sm">
                  <div className="mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
                    <span className="text-[10px] font-bold">✓</span>
                  </div>
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Right Column: High-Tech Interactive 3D/CAD Telemetry Simulation Panel */}
          <div className="relative rounded-2xl border border-border/80 bg-card/90 p-6 shadow-xl lg:col-span-6 backdrop-blur-md">
            {/* Top Toolbar */}
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-destructive" />
                <span className="h-2.5 w-2.5 rounded-full bg-warn" />
                <span className="h-2.5 w-2.5 rounded-full bg-ok" />
                <span className="ml-2 font-mono text-[11px] font-medium text-muted-foreground uppercase">
                  SIMULATION TERMINAL // {current.id.toUpperCase()}
                </span>
              </div>
              <span className="rounded bg-accent/10 px-2 py-0.5 font-mono text-[10px] font-bold text-accent">
                LIVE 60 FPS
              </span>
            </div>

            {/* Visual CAD Representation */}
            <div className="relative mt-5 flex min-h-[340px] flex-col items-center justify-center overflow-hidden rounded-xl border border-border/60 bg-background/90 p-6">
              {/* Animated scanning beam */}
              <div className="pointer-events-none absolute inset-x-0 h-1 bg-gradient-to-r from-transparent via-accent to-transparent opacity-50 animate-pulse top-1/4" />

              {activeStepIndex === 0 && (
                <div className="relative flex w-full flex-col items-center justify-center text-center">
                  <div className="relative flex h-44 w-44 items-center justify-center rounded-full border-2 border-dashed border-accent/40 animate-[spin_20s_linear_infinite]">
                    <div className="h-32 w-32 rounded-full border border-primary/40" />
                    <div className="absolute h-20 w-20 rounded-full bg-accent/10 flex items-center justify-center">
                      <Zap className="h-10 w-10 text-accent animate-pulse" />
                    </div>
                  </div>

                  <div className="mt-6 grid w-full grid-cols-2 gap-3 text-left">
                    <div className="rounded-lg border border-border/60 bg-card/60 p-3">
                      <span className="text-[10px] uppercase text-muted-foreground">Front Induction</span>
                      <div className="font-mono text-xs font-bold text-foreground">380 kW · 650 Nm</div>
                      <div className="mt-1 h-1.5 w-full rounded-full bg-border overflow-hidden">
                        <div className="h-full bg-accent w-[78%]" />
                      </div>
                    </div>
                    <div className="rounded-lg border border-border/60 bg-card/60 p-3">
                      <span className="text-[10px] uppercase text-muted-foreground">Rear Vector Stator</span>
                      <div className="font-mono text-xs font-bold text-foreground">420 kW · 800 Nm</div>
                      <div className="mt-1 h-1.5 w-full rounded-full bg-border overflow-hidden">
                        <div className="h-full bg-primary w-[92%]" />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeStepIndex === 1 && (
                <div className="relative flex w-full flex-col items-center justify-center text-center">
                  {/* Radar Wave Pulse Circles */}
                  <div className="relative flex h-44 w-44 items-center justify-center">
                    <span className="absolute h-40 w-40 rounded-full border border-primary/30 animate-ping" />
                    <span className="absolute h-32 w-32 rounded-full border border-accent/40 animate-pulse" />
                    <span className="absolute h-20 w-20 rounded-full border border-accent/60" />
                    <Radio className="h-8 w-8 text-accent z-10" />
                  </div>

                  <div className="mt-4 grid w-full grid-cols-3 gap-2 text-center font-mono">
                    <div className="rounded-lg border border-border/60 bg-card/60 p-2">
                      <div className="text-[10px] text-muted-foreground uppercase">LiDAR</div>
                      <div className="text-xs font-bold text-accent">Active 360°</div>
                    </div>
                    <div className="rounded-lg border border-border/60 bg-card/60 p-2">
                      <div className="text-[10px] text-muted-foreground uppercase">4D Doppler</div>
                      <div className="text-xs font-bold text-primary">77 GHz</div>
                    </div>
                    <div className="rounded-lg border border-border/60 bg-card/60 p-2">
                      <div className="text-[10px] text-muted-foreground uppercase">Stereo Vision</div>
                      <div className="text-xs font-bold text-ok">12 Cams</div>
                    </div>
                  </div>
                </div>
              )}

              {activeStepIndex === 2 && (
                <div className="relative flex w-full flex-col items-center justify-center text-center">
                  <div className="flex h-36 w-full items-center justify-center">
                    <div className="flex items-center gap-4">
                      <div className="flex flex-col items-center">
                        <div className="h-12 w-12 rounded-xl border border-destructive/50 bg-destructive/10 flex items-center justify-center text-destructive shadow-lg">
                          <ShieldAlert className="h-6 w-6 animate-pulse" />
                        </div>
                        <span className="mt-1 font-mono text-[10px] text-muted-foreground">CRITICAL IMU</span>
                      </div>
                      <div className="h-0.5 w-12 bg-border relative">
                        <div className="absolute inset-0 bg-accent animate-pulse" />
                      </div>
                      <div className="flex flex-col items-center">
                        <div className="h-12 w-12 rounded-xl border border-accent/50 bg-accent/10 flex items-center justify-center text-accent shadow-lg">
                          <Layers className="h-6 w-6" />
                        </div>
                        <span className="mt-1 font-mono text-[10px] text-muted-foreground">EDR CORE</span>
                      </div>
                      <div className="h-0.5 w-12 bg-border relative">
                        <div className="absolute inset-0 bg-ok animate-pulse" />
                      </div>
                      <div className="flex flex-col items-center">
                        <div className="h-12 w-12 rounded-xl border border-ok/50 bg-ok/10 flex items-center justify-center text-ok shadow-lg">
                          <Activity className="h-6 w-6" />
                        </div>
                        <span className="mt-1 font-mono text-[10px] text-muted-foreground">MATLAB BRIDGE</span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 w-full rounded-lg border border-border/60 bg-card/80 p-3 text-left">
                    <div className="flex items-center justify-between text-[11px] font-mono">
                      <span className="text-muted-foreground">AUTO-CAPTURE PROTOCOL:</span>
                      <span className="text-ok font-bold">ARMED &amp; MONITORING</span>
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      Continuous 10-second rolling circular memory with non-volatile flash freeze on collision trigger.
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Status Bar */}
            <div className="mt-4 flex items-center justify-between text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-ok" />
                <span>Simulink Dynamic Model Sync Active</span>
              </span>
              <span className="font-mono">Subsystem 0{activeStepIndex + 1} of 03</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
