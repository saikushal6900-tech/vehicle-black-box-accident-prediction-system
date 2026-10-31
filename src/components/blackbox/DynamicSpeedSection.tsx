import { useState, useEffect } from "react";
import { Gauge, Flame, Wind, Activity, Zap } from "lucide-react";

interface SpeedMode {
  id: string;
  name: string;
  speedKmH: number;
  rpm: number;
  gForce: number;
  downforceKg: number;
  aeroWingDeg: number;
  description: string;
}

const SPEED_MODES: SpeedMode[] = [
  {
    id: "cruise",
    name: "Urban Kinetic",
    speedKmH: 72,
    rpm: 2400,
    gForce: 0.32,
    downforceKg: 120,
    aeroWingDeg: 8,
    description: "Low-drag urban cruising with active energy regeneration.",
  },
  {
    id: "sprint",
    name: "Apex Velocity",
    speedKmH: 198,
    rpm: 6200,
    gForce: 1.15,
    downforceKg: 380,
    aeroWingDeg: 24,
    description: "Maximum lateral vectoring through neon city canyon corridors.",
  },
  {
    id: "warp",
    name: "Hyper Overdrive",
    speedKmH: 334,
    rpm: 9800,
    gForce: 1.92,
    downforceKg: 690,
    aeroWingDeg: 42,
    description: "Peak dual-motor discharge with aerodynamic ground effect suction.",
  },
];

export function DynamicSpeedSection() {
  const [activeMode, setActiveMode] = useState<SpeedMode>(SPEED_MODES[1]!);
  const [blurEffect, setBlurEffect] = useState(true);
  const [isBoosting, setIsBoosting] = useState(false);
  const [currentSpeed, setCurrentSpeed] = useState(activeMode.speedKmH);

  // Smooth numeric counter animation on mode change
  useEffect(() => {
    let start = currentSpeed;
    const end = activeMode.speedKmH;
    const duration = 600;
    const startTime = performance.now();

    const updateCounter = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      // ease out cubic
      const eased = 1 - Math.pow(1 - progress, 3);
      setCurrentSpeed(Math.round(start + (end - start) * eased));

      if (progress < 1) {
        requestAnimationFrame(updateCounter);
      }
    };

    requestAnimationFrame(updateCounter);
  }, [activeMode]);

  const triggerBoost = () => {
    setIsBoosting(true);
    setTimeout(() => setIsBoosting(false), 1200);
  };

  return (
    <section id="speed" className="relative w-full border-b border-border/50 bg-background py-20 lg:py-28 overflow-hidden">
      <div className="mx-auto max-w-7xl px-6 sm:px-8">
        {/* Section Header */}
        <div className="flex flex-col items-start justify-between gap-4 md:flex-row md:items-end">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-border/80 bg-card px-3 py-1 text-[11px] font-mono font-semibold uppercase tracking-widest text-accent">
              <Flame className="h-3 w-3" />
              <span>Vehicle Action // Dynamic Speed</span>
            </div>
            <h2 className="mt-3 text-3xl font-black tracking-tight text-foreground sm:text-5xl font-serif">
              HYPER-VELOCITY{" "}
              <span className="italic text-transparent bg-clip-text bg-gradient-to-r from-accent via-primary to-accent">
                AT MIDNIGHT.
              </span>
            </h2>
            <p className="mt-2 max-w-xl text-sm text-muted-foreground sm:text-base">
              Sleek concept sports car tearing through a neon-lit futuristic city. Experience cinematic
              motion blur, long-exposure light trails, and instantaneous black box telemetry tracking.
            </p>
          </div>

          {/* Mode Selector Buttons */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/70 bg-card p-1.5 shadow-sm">
            {SPEED_MODES.map((mode) => {
              const isSelected = mode.id === activeMode.id;
              return (
                <button
                  key={mode.id}
                  onClick={() => setActiveMode(mode)}
                  className={`rounded-lg px-3.5 py-1.5 font-mono text-xs font-semibold transition-all cursor-pointer ${
                    isSelected
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {mode.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* Cinematic Visual Stage */}
        <div className="relative mt-8 overflow-hidden rounded-2xl border border-border/80 bg-black shadow-2xl">
          {/* Main Visual Image */}
          <div className="relative aspect-[16/9] w-full overflow-hidden">
            <img
              src="/assets/dynamic_speed_city.jpg"
              alt="Sleek concept sports car driving through futuristic neon-lit city at night with motion blur and light trails"
              className={`h-full w-full object-cover transition-all duration-700 ${
                activeMode.id === "warp" || isBoosting ? "scale-105 brightness-110 contrast-115" : "scale-100"
              }`}
              style={{
                filter: blurEffect
                  ? activeMode.id === "warp" || isBoosting
                    ? "blur(0.5px)"
                    : "none"
                  : "none",
              }}
            />

            {/* Dynamic CSS Neon Light Trail Overlay Streaks */}
            <div
              className={`pointer-events-none absolute inset-0 mix-blend-screen transition-opacity duration-500 ${
                activeMode.id === "warp" || isBoosting ? "opacity-100" : "opacity-40"
              }`}
            >
              <div className="absolute bottom-[35%] left-0 right-0 h-1 bg-gradient-to-r from-transparent via-cyan-400 to-transparent blur-sm animate-pulse" />
              <div className="absolute bottom-[32%] left-0 right-0 h-1.5 bg-gradient-to-r from-transparent via-fuchsia-500 to-transparent blur-md" />
            </div>

            {/* HUD Overlay - Top Left: Telemetry Feed */}
            <div className="absolute left-5 top-5 hidden sm:flex flex-col gap-1.5 rounded-xl border border-white/15 bg-black/65 p-3.5 backdrop-blur-md text-white font-mono shadow-2xl">
              <div className="flex items-center gap-2 text-[10px] tracking-widest text-cyan-400 uppercase font-bold">
                <Activity className="h-3 w-3 animate-pulse" />
                <span>CAN-BUS VECTOR LOG // RUNNING</span>
              </div>
              <div className="text-xs text-zinc-300">
                DRIVE PROFILE: <strong className="text-white">{activeMode.name.toUpperCase()}</strong>
              </div>
              <div className="text-[11px] text-zinc-400">
                Active Downforce: <span className="text-cyan-300">{activeMode.downforceKg} kg</span> · Aero Wing:{" "}
                <span className="text-fuchsia-300">{activeMode.aeroWingDeg}°</span>
              </div>
            </div>

            {/* HUD Overlay - Top Right: Dynamic Boost Button & Blur Toggle */}
            <div className="absolute right-5 top-5 flex items-center gap-2">
              <button
                onClick={() => setBlurEffect(!blurEffect)}
                className="rounded-lg border border-white/20 bg-black/60 px-3 py-1.5 font-mono text-[11px] text-white/80 backdrop-blur-md transition hover:bg-black/80 hover:text-white cursor-pointer"
              >
                Motion Blur: {blurEffect ? "ON" : "OFF"}
              </button>

              <button
                onClick={triggerBoost}
                disabled={isBoosting}
                className={`flex items-center gap-1.5 rounded-lg border px-3.5 py-1.5 font-mono text-xs font-bold uppercase tracking-wider backdrop-blur-md transition-all cursor-pointer ${
                  isBoosting
                    ? "border-cyan-400 bg-cyan-500/30 text-cyan-300 scale-105 animate-pulse"
                    : "border-fuchsia-500/80 bg-fuchsia-600/30 text-fuchsia-200 hover:bg-fuchsia-600/50"
                }`}
              >
                <Zap className="h-3.5 w-3.5" />
                <span>{isBoosting ? "NITRO BURST ACTIVE" : "TRIGGER NITRO BOOST"}</span>
              </button>
            </div>

            {/* HUD Overlay - Bottom Bar: Real-Time Virtual Instrument Cluster */}
            <div className="absolute inset-x-0 bottom-0 border-t border-white/10 bg-gradient-to-t from-black/90 via-black/70 to-transparent p-5 sm:p-6 backdrop-blur-sm">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 items-center">
                {/* Speedometer */}
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-cyan-500/40 bg-cyan-500/10 text-cyan-400">
                    <Gauge className="h-6 w-6" />
                  </div>
                  <div>
                    <div className="text-[10px] uppercase font-mono tracking-widest text-zinc-400">
                      Velocity
                    </div>
                    <div className="flex items-baseline gap-1 font-mono">
                      <span className="text-2xl sm:text-3xl font-black text-white">{currentSpeed}</span>
                      <span className="text-xs text-cyan-400 font-bold">km/h</span>
                    </div>
                  </div>
                </div>

                {/* Motor RPM */}
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-fuchsia-500/40 bg-fuchsia-500/10 text-fuchsia-400">
                    <Flame className="h-6 w-6" />
                  </div>
                  <div>
                    <div className="text-[10px] uppercase font-mono tracking-widest text-zinc-400">
                      Rotor RPM
                    </div>
                    <div className="flex items-baseline gap-1 font-mono">
                      <span className="text-2xl sm:text-3xl font-black text-white">
                        {activeMode.rpm.toLocaleString()}
                      </span>
                      <span className="text-xs text-fuchsia-400 font-bold">rpm</span>
                    </div>
                  </div>
                </div>

                {/* Longitudinal G-Force */}
                <div className="hidden sm:flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-400">
                    <Activity className="h-6 w-6" />
                  </div>
                  <div>
                    <div className="text-[10px] uppercase font-mono tracking-widest text-zinc-400">
                      Longitudinal G
                    </div>
                    <div className="flex items-baseline gap-1 font-mono">
                      <span className="text-2xl sm:text-3xl font-black text-white">
                        +{activeMode.gForce.toFixed(2)}
                      </span>
                      <span className="text-xs text-amber-400 font-bold">g</span>
                    </div>
                  </div>
                </div>

                {/* Downforce */}
                <div className="hidden sm:flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-400">
                    <Wind className="h-6 w-6" />
                  </div>
                  <div>
                    <div className="text-[10px] uppercase font-mono tracking-widest text-zinc-400">
                      Aero Ground Effect
                    </div>
                    <div className="flex items-baseline gap-1 font-mono">
                      <span className="text-2xl sm:text-3xl font-black text-white">
                        {activeMode.downforceKg}
                      </span>
                      <span className="text-xs text-emerald-400 font-bold">kg</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Action description note */}
        <p className="mt-4 text-center text-xs text-muted-foreground font-mono">
          * Modeled with 3D animation keyframe dynamics. All telemetry coordinates stream directly into the EDR-2600 event recorder.
        </p>
      </div>
    </section>
  );
}
