import { useRef, useState, useEffect } from "react";
import { ArrowUpRight, Gauge, Cpu, Zap, Compass, ShieldCheck } from "lucide-react";

export function AutomotiveHero({ onLaunchTelemetry }: { onLaunchTelemetry?: () => void }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [scrolled, setScrolled] = useState(0);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      const { innerWidth, innerHeight } = window;
      const x = (e.clientX / innerWidth - 0.5) * 20;
      const y = (e.clientY / innerHeight - 0.5) * 20;
      setMousePos({ x, y });
    };

    const handleScroll = () => {
      setScrolled(window.scrollY);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("scroll", handleScroll);
    };
  }, []);

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth" });
    }
  };

  return (
    <section
      id="hero"
      ref={containerRef}
      className="relative min-h-[92vh] w-full overflow-hidden border-b border-border/40 bg-gradient-to-b from-background via-background/95 to-background"
    >
      {/* Subtle luxury ambient background grid & light glow */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_80%_60%_at_50%_-20%,rgba(196,161,255,0.12),transparent_70%)]" />
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(255,255,255,0.02)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.02)_1px,transparent_1px)] bg-[size:4rem_4rem] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_40%,#000_70%,transparent_100%)]" />

      {/* Top Floating Badge Bar */}
      <div className="mx-auto flex max-w-7xl items-center justify-between px-6 pt-6 sm:px-8">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-border/70 bg-card shadow-sm">
            <span className="font-bold tracking-wider text-accent text-sm">AE</span>
          </div>
          <div className="flex flex-col">
            <span className="font-mono text-xs font-bold tracking-widest text-foreground uppercase">
              Aether Motors // GT-01
            </span>
            <span className="text-[10px] text-muted-foreground tracking-wider uppercase">
              Automotive Neural Architecture
            </span>
          </div>
        </div>

        <div className="hidden items-center gap-6 md:flex">
          <button
            onClick={() => scrollToSection("tech")}
            className="text-xs font-medium uppercase tracking-widest text-muted-foreground transition hover:text-foreground"
          >
            01 / Architecture
          </button>
          <button
            onClick={() => scrollToSection("speed")}
            className="text-xs font-medium uppercase tracking-widest text-muted-foreground transition hover:text-foreground"
          >
            02 / Dynamic Speed
          </button>
          <button
            onClick={() => scrollToSection("chassis")}
            className="text-xs font-medium uppercase tracking-widest text-muted-foreground transition hover:text-foreground"
          >
            03 / Chassis Reveal
          </button>
          <button
            onClick={() => scrollToSection("cockpit")}
            className="text-xs font-medium uppercase tracking-widest text-muted-foreground transition hover:text-foreground"
          >
            04 / Black Box Live
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 rounded-full border border-ok/40 bg-ok/10 px-3 py-1 text-[11px] font-semibold text-ok">
            <span className="h-1.5 w-1.5 rounded-full bg-ok shadow-[0_0_8px_var(--color-ok)] animate-pulse" />
            <span>EDR Active</span>
          </div>
        </div>
      </div>

      {/* Split-Screen Main Content */}
      <div className="mx-auto grid max-w-7xl items-center gap-8 px-6 py-12 lg:min-h-[80vh] lg:grid-cols-12 lg:gap-12 sm:px-8">
        {/* Left Side: Bold Typography & Specs */}
        <div className="flex flex-col justify-center lg:col-span-6 z-10">
          <div className="mb-4 inline-flex items-center gap-2 self-start rounded-full border border-border/80 bg-card/70 px-3.5 py-1 text-[11px] font-medium tracking-wider uppercase text-muted-foreground shadow-sm backdrop-blur-md">
            <Zap className="h-3 w-3 text-accent" />
            <span>800V Ultra-Fast Dual-Motor EV</span>
          </div>

          <h1 className="text-4xl font-black tracking-tight text-foreground sm:text-6xl lg:text-6xl font-serif">
            KINETIC
            <span className="block italic text-transparent bg-clip-text bg-gradient-to-r from-accent via-primary to-accent">
              INTELLIGENCE.
            </span>
          </h1>

          <p className="mt-5 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base font-sans">
            A radical fusion of aerodynamic sculpture and real-time black box machine telemetry.
            Built with dual axial-flux motors, instant IMU vectoring, and milliseconds-accurate
            predictive incident logging.
          </p>

          {/* Key Metric Counters */}
          <div className="mt-8 grid grid-cols-3 gap-4 border-y border-border/60 py-5">
            <div>
              <div className="flex items-baseline gap-1">
                <span className="text-2xl font-black tracking-tight text-foreground sm:text-3xl font-mono">
                  2.1
                </span>
                <span className="text-xs font-semibold text-accent">s</span>
              </div>
              <p className="mt-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                0-100 km/h
              </p>
            </div>

            <div>
              <div className="flex items-baseline gap-1">
                <span className="text-2xl font-black tracking-tight text-foreground sm:text-3xl font-mono">
                  1,020
                </span>
                <span className="text-xs font-semibold text-accent">hp</span>
              </div>
              <p className="mt-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                Peak Output
              </p>
            </div>

            <div>
              <div className="flex items-baseline gap-1">
                <span className="text-2xl font-black tracking-tight text-foreground sm:text-3xl font-mono">
                  0.208
                </span>
                <span className="text-xs font-semibold text-accent">Cd</span>
              </div>
              <p className="mt-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                Drag Coeff.
              </p>
            </div>
          </div>

          {/* Action Button Row */}
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button
              onClick={() => {
                if (onLaunchTelemetry) {
                  onLaunchTelemetry();
                } else {
                  scrollToSection("cockpit");
                }
              }}
              className="group inline-flex items-center gap-2 rounded-xl bg-accent px-6 py-3.5 text-xs font-bold uppercase tracking-widest text-accent-foreground shadow-lg shadow-accent/25 transition-all hover:scale-[1.02] hover:bg-accent/90 cursor-pointer"
            >
              <Gauge className="h-4 w-4 transition-transform group-hover:rotate-45" />
              <span>Launch Telemetry Cockpit</span>
              <ArrowUpRight className="h-4 w-4 opacity-70 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </button>

            <button
              onClick={() => scrollToSection("chassis")}
              className="inline-flex items-center gap-2 rounded-xl border border-border/80 bg-card/80 px-5 py-3.5 text-xs font-bold uppercase tracking-widest text-foreground shadow-sm transition hover:border-accent hover:bg-card cursor-pointer"
            >
              <Cpu className="h-4 w-4 text-muted-foreground" />
              <span>Chassis Blueprint</span>
            </button>
          </div>

          <div className="mt-6 flex items-center gap-4 text-[11px] text-muted-foreground">
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-ok" />
              <span>FIA / EDR-2600 Compliant</span>
            </div>
            <span className="opacity-30">•</span>
            <div className="flex items-center gap-1.5">
              <Compass className="h-3.5 w-3.5 text-primary" />
              <span>Sub-millisecond IMU Trace</span>
            </div>
          </div>
        </div>

        {/* Right Side: Sleek EV Image with Parallax & Floating Badges */}
        <div className="relative flex items-center justify-center lg:col-span-6">
          <div
            className="relative w-full transition-transform duration-300 ease-out"
            style={{
              transform: `perspective(1000px) rotateY(${mousePos.x * 0.4}deg) rotateX(${-mousePos.y * 0.4}deg) translateY(${scrolled * 0.04}px)`,
            }}
          >
            {/* Background Studio Glow Ring */}
            <div className="absolute -inset-4 rounded-3xl bg-gradient-to-r from-accent/20 via-primary/15 to-accent/20 opacity-70 blur-2xl -z-10" />

            {/* Vehicle Image Container */}
            <div className="relative overflow-hidden rounded-2xl border border-border/80 bg-card shadow-2xl">
              <img
                src="/assets/sleek_ev_hero.jpg"
                alt="Aether GT Ultra-Premium Electric Concept Vehicle"
                className="h-full w-full object-cover transition-transform duration-700 hover:scale-105"
                loading="eager"
              />

              {/* Shimmer Light Sweep Overlay */}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-transparent via-white/5 to-transparent" />

              {/* In-Image Floating Telemetry Tag (Top Left) */}
              <div className="absolute left-4 top-4 flex items-center gap-2 rounded-lg border border-border/80 bg-background/80 px-3 py-1.5 shadow-md backdrop-blur-md">
                <span className="h-2 w-2 rounded-full bg-accent animate-ping" />
                <span className="font-mono text-[10px] font-semibold tracking-wider text-foreground uppercase">
                  AERO ACTIVE // 840 N
                </span>
              </div>

              {/* In-Image Floating Spec Tag (Bottom Right) */}
              <div className="absolute bottom-4 right-4 rounded-lg border border-border/80 bg-background/85 px-3 py-2 shadow-md backdrop-blur-md text-right">
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Front Axle Motor
                </div>
                <div className="font-mono text-xs font-bold text-accent">410 kW Axial Flux</div>
              </div>
            </div>

            {/* Floating Satellite Stat Card - Left Bottom */}
            <div
              className="absolute -bottom-6 -left-6 hidden rounded-xl border border-border/80 bg-card/95 p-3.5 shadow-xl backdrop-blur-md sm:flex items-center gap-3"
              style={{
                transform: `translate(${mousePos.x * 0.8}px, ${mousePos.y * 0.8}px)`,
              }}
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent/15 text-accent">
                <Zap className="h-5 w-5" />
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Solid-State Pack
                </div>
                <div className="font-mono text-xs font-bold text-foreground">
                  105 kWh // 800V DC
                </div>
              </div>
            </div>

            {/* Floating Satellite Stat Card - Top Right */}
            <div
              className="absolute -top-6 -right-6 hidden rounded-xl border border-border/80 bg-card/95 p-3.5 shadow-xl backdrop-blur-md sm:flex items-center gap-3"
              style={{
                transform: `translate(${-mousePos.x * 0.6}px, ${-mousePos.y * 0.6}px)`,
              }}
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/15 text-primary">
                <Gauge className="h-5 w-5" />
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Lateral Grip
                </div>
                <div className="font-mono text-xs font-bold text-foreground">
                  1.85 G Max Vector
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
