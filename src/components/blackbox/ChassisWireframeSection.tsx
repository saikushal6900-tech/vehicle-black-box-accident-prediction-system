import { useState, useRef } from "react";
import { Cpu, Eye, Shield, Zap, Wrench, CheckCircle2 } from "lucide-react";

interface ComponentHotspot {
  id: string;
  name: string;
  category: string;
  xPercent: number;
  yPercent: number;
  description: string;
  specs: { label: string; value: string }[];
}

const HOTSPOTS: ComponentHotspot[] = [
  {
    id: "battery",
    name: "105 kWh Solid-State Pack",
    category: "ENERGY STORAGE",
    xPercent: 38,
    yPercent: 62,
    description: "Structural cell-to-chassis module immersed in dielectric cooling fluid. 800V DC architecture capable of 10% to 80% charge in 14 minutes.",
    specs: [
      { label: "Nominal Voltage", value: "800V DC" },
      { label: "Energy Density", value: "310 Wh/kg" },
      { label: "Thermal Safeguard", value: "Multi-tier Aerogel" },
    ],
  },
  {
    id: "motor",
    name: "Front Inverter & E-Axle",
    category: "PROPULSION",
    xPercent: 22,
    yPercent: 64,
    description: "High-density silicon-carbide (SiC) dual inverter driving an axial-flux permanent magnet motor with continuous torque vectoring.",
    specs: [
      { label: "Peak Output", value: "410 kW" },
      { label: "Max RPM", value: "18,500" },
      { label: "Vector Precision", value: "< 1.5 ms" },
    ],
  },
  {
    id: "suspension",
    name: "Active Magnetorheological Struts",
    category: "CHASSIS DYNAMICS",
    xPercent: 20,
    yPercent: 52,
    description: "Microsecond damping adjustments reacting to road topography and high-g lateral transitions to maintain flat chassis composure.",
    specs: [
      { label: "Response Time", value: "1,000 Hz" },
      { label: "Roll Gradient", value: "0.8°/g" },
      { label: "Height Travel", value: "+50mm / -30mm" },
    ],
  },
  {
    id: "edr",
    name: "EDR-2600 Telemetry Core",
    category: "FORENSIC HARDWARE",
    xPercent: 44,
    yPercent: 46,
    description: "Hardened crash-proof black box recorder capturing 120 CAN-bus sensors with circular NVRAM buffer and automated MATLAB crash export.",
    specs: [
      { label: "Sampling Rate", value: "100 Hz" },
      { label: "Impact Rating", value: "50G / 11ms" },
      { label: "Data Integrity", value: "ECC Flash Memory" },
    ],
  },
];

export function ChassisWireframeSection() {
  const [sliderPos, setSliderPos] = useState(50);
  const [selectedHotspot, setSelectedHotspot] = useState<ComponentHotspot>(HOTSPOTS[0]!);
  const [isDragging, setIsDragging] = useState(false);
  const imageContainerRef = useRef<HTMLDivElement>(null);

  const handlePointerMove = (clientX: number) => {
    if (!imageContainerRef.current) return;
    const rect = imageContainerRef.current.getBoundingClientRect();
    const x = clientX - rect.left;
    const percent = Math.max(10, Math.min(90, (x / rect.width) * 100));
    setSliderPos(percent);
  };

  return (
    <section id="chassis" className="relative w-full border-b border-border/50 bg-background py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-6 sm:px-8">
        {/* Section Header */}
        <div className="max-w-2xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-border/80 bg-card px-3 py-1 text-[11px] font-mono font-semibold uppercase tracking-widest text-accent">
            <Cpu className="h-3 w-3" />
            <span>Engineering Showcase // 3D Chassis Reveal</span>
          </div>
          <h2 className="mt-4 text-3xl font-black tracking-tight text-foreground sm:text-5xl font-serif">
            DIGITAL BLUEPRINT TO{" "}
            <span className="italic text-transparent bg-clip-text bg-gradient-to-r from-accent via-primary to-accent">
              METALLIC REALITY.
            </span>
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
            Transition seamlessly between the glowing CAD wireframe blueprint and the finished luxury electric SUV.
            Click the interactive component hotspots to inspect the underlying mechanical and telemetry architecture.
          </p>
        </div>

        {/* Interactive Reveal Container */}
        <div className="mt-10 grid gap-8 lg:grid-cols-12 lg:gap-10 items-start">
          {/* Main Visual Stage (8 Cols) */}
          <div className="lg:col-span-8 flex flex-col gap-4">
            {/* Interactive Image Frame */}
            <div
              ref={imageContainerRef}
              className="group relative select-none overflow-hidden rounded-2xl border border-border/80 bg-black shadow-2xl cursor-ew-resize"
              onPointerDown={() => setIsDragging(true)}
              onPointerUp={() => setIsDragging(false)}
              onPointerLeave={() => setIsDragging(false)}
              onPointerMove={(e) => {
                if (isDragging || e.buttons === 1) {
                  handlePointerMove(e.clientX);
                }
              }}
            >
              {/* Full Image */}
              <div className="relative aspect-[16/9] w-full">
                <img
                  src="/assets/wireframe_reveal.jpg"
                  alt="3D animation frame of luxury electric SUV transitioning from digital glowing wireframe blueprint to metallic silver vehicle"
                  className="h-full w-full object-cover"
                  draggable={false}
                />

                {/* Vertical Divider Line with Draggable Handle */}
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-accent z-20 shadow-[0_0_12px_var(--color-accent)]"
                  style={{ left: `${sliderPos}%` }}
                >
                  <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-accent text-accent-foreground shadow-xl">
                    <span className="font-mono text-[10px] font-black">↔</span>
                  </div>
                </div>

                {/* Labels for Left / Right Sides */}
                <div className="absolute top-4 left-4 z-10 rounded-lg border border-cyan-500/40 bg-black/60 px-3 py-1 font-mono text-[10px] font-bold text-cyan-400 uppercase tracking-widest backdrop-blur-md">
                  Wireframe CAD Blueprint
                </div>
                <div className="absolute top-4 right-4 z-10 rounded-lg border border-white/30 bg-black/60 px-3 py-1 font-mono text-[10px] font-bold text-white uppercase tracking-widest backdrop-blur-md">
                  Metallic Studio Render
                </div>

                {/* Hotspot Interactive Pins */}
                {HOTSPOTS.map((spot) => {
                  const isSelected = spot.id === selectedHotspot.id;
                  return (
                    <button
                      key={spot.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedHotspot(spot);
                      }}
                      className="absolute z-30 -translate-x-1/2 -translate-y-1/2 group/pin cursor-pointer"
                      style={{
                        left: `${spot.xPercent}%`,
                        top: `${spot.yPercent}%`,
                      }}
                    >
                      <div className="relative flex h-8 w-8 items-center justify-center">
                        <span
                          className={`absolute h-full w-full rounded-full animate-ping opacity-75 ${
                            isSelected ? "bg-accent" : "bg-cyan-400"
                          }`}
                        />
                        <span
                          className={`relative flex h-5 w-5 items-center justify-center rounded-full border-2 border-white text-[10px] font-black shadow-lg transition-transform ${
                            isSelected
                              ? "bg-accent text-accent-foreground scale-125"
                              : "bg-black text-cyan-300 hover:scale-110"
                          }`}
                        >
                          +
                        </span>
                      </div>

                      {/* Tooltip on hover */}
                      <span className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden whitespace-nowrap rounded-md bg-black/90 px-2.5 py-1 text-[10px] font-mono font-bold text-white shadow-lg group-hover/pin:block">
                        {spot.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quick Preset Buttons & Scrubber helper */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-card p-3 text-xs">
              <span className="text-muted-foreground font-mono text-[11px]">
                Drag slider or choose view preset:
              </span>
              <div className="flex items-center gap-2 font-mono">
                <button
                  onClick={() => setSliderPos(80)}
                  className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                    sliderPos > 70
                      ? "bg-accent/20 text-accent font-bold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Wireframe 80%
                </button>
                <button
                  onClick={() => setSliderPos(50)}
                  className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                    sliderPos >= 40 && sliderPos <= 60
                      ? "bg-accent/20 text-accent font-bold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Balanced 50/50
                </button>
                <button
                  onClick={() => setSliderPos(20)}
                  className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                    sliderPos < 30
                      ? "bg-accent/20 text-accent font-bold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Metallic 80%
                </button>
              </div>
            </div>
          </div>

          {/* Component Deep-Dive Inspection Card (4 Cols) */}
          <div className="lg:col-span-4 flex flex-col gap-4">
            <div className="rounded-2xl border border-border/80 bg-card p-6 shadow-xl">
              <div className="flex items-center justify-between border-b border-border/60 pb-3">
                <span className="font-mono text-[10px] font-bold text-accent uppercase tracking-widest">
                  {selectedHotspot.category}
                </span>
                <span className="flex items-center gap-1 text-[11px] text-ok font-mono">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>CAD VERIFIED</span>
                </span>
              </div>

              <h3 className="mt-3 text-xl font-bold tracking-tight text-foreground font-serif">
                {selectedHotspot.name}
              </h3>

              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                {selectedHotspot.description}
              </p>

              {/* Technical Specifications List */}
              <div className="mt-6 space-y-2.5">
                <div className="font-mono text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                  Telemetry Engineering Specs:
                </div>
                {selectedHotspot.specs.map((spec, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between rounded-lg border border-border/60 bg-background/60 px-3 py-2 text-xs font-mono"
                  >
                    <span className="text-muted-foreground">{spec.label}</span>
                    <span className="font-bold text-foreground">{spec.value}</span>
                  </div>
                ))}
              </div>

              {/* All Hotspots Quick Select List */}
              <div className="mt-6 pt-4 border-t border-border/60">
                <div className="font-mono text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                  Select Component Hotspot:
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {HOTSPOTS.map((h) => (
                    <button
                      key={h.id}
                      onClick={() => setSelectedHotspot(h)}
                      className={`rounded-lg p-2 text-left text-xs font-mono transition cursor-pointer ${
                        h.id === selectedHotspot.id
                          ? "border border-accent bg-accent/15 text-accent font-bold"
                          : "border border-border/60 bg-card hover:bg-card/90 text-muted-foreground"
                      }`}
                    >
                      {h.name.split(" ")[0]} {h.name.split(" ")[1]}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Quick Chassis Metrics Badge */}
            <div className="rounded-xl border border-border/70 bg-card/60 p-4 shadow-sm text-xs font-mono text-muted-foreground">
              <div className="flex items-center justify-between mb-1">
                <span>CHASSIS RIGIDITY:</span>
                <strong className="text-foreground">48,500 Nm/deg</strong>
              </div>
              <div className="flex items-center justify-between mb-1">
                <span>WEIGHT DISTRIBUTION:</span>
                <strong className="text-foreground">49 : 51 (F:R)</strong>
              </div>
              <div className="flex items-center justify-between">
                <span>AERODYNAMIC DRAG:</span>
                <strong className="text-foreground">0.210 Cd</strong>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
