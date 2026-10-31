import { useState } from "react";
import type { LogEvent } from "@/lib/telemetry";
import { Radio, Eye, Disc, Cpu, ShieldAlert, AlertTriangle, Info } from "lucide-react";

export function CompactDiagnostics({ events }: { events: LogEvent[] }) {
  const [filter, setFilter] = useState<"all" | "critical" | "warn">("all");

  const sampleEvents: LogEvent[] = events.length > 0 ? events : [
    { id: 1, t: -4.2, level: "info", code: "SYS_INIT", message: "Telemetry hardware online. ECC memory OK." },
    { id: 2, t: -2.1, level: "warn", code: "TRACTION_SLIP", message: "Rear axle slip vector 14% compensated." },
    { id: 3, t: -0.4, level: "critical", code: "IMU_PEAK", message: "Lateral G peak 1.82g. EDR snapshot saved." },
  ];

  const filtered = sampleEvents.filter((ev) => {
    if (filter === "all") return true;
    return ev.level === filter;
  });

  return (
    <section className="mt-8 border-t border-border/60 pt-8 pb-4">
      {/* Compact Sensor Status Ribbon */}
      <div className="mb-6">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-ok animate-pulse" />
            <span className="font-mono text-xs font-bold uppercase tracking-wider text-foreground">
              Hardware Sensor Health Matrix
            </span>
          </div>
          <span className="font-mono text-[10px] text-muted-foreground uppercase">
            All 4 Nodes Nominal
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-border/60 bg-card p-3 shadow-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-accent font-mono text-xs font-bold">
                <Radio className="h-3.5 w-3.5" />
                <span>LiDAR Array</span>
              </div>
              <span className="h-1.5 w-1.5 rounded-full bg-ok" />
            </div>
            <div className="mt-2 flex items-baseline justify-between font-mono text-[11px]">
              <span className="text-muted-foreground">360° Mesh</span>
              <strong className="text-foreground">250m Range</strong>
            </div>
          </div>

          <div className="rounded-xl border border-border/60 bg-card p-3 shadow-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-primary font-mono text-xs font-bold">
                <Disc className="h-3.5 w-3.5" />
                <span>77GHz Radar</span>
              </div>
              <span className="h-1.5 w-1.5 rounded-full bg-ok" />
            </div>
            <div className="mt-2 flex items-baseline justify-between font-mono text-[11px]">
              <span className="text-muted-foreground">Doppler</span>
              <strong className="text-foreground">Sub-cm Acc.</strong>
            </div>
          </div>

          <div className="rounded-xl border border-border/60 bg-card p-3 shadow-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-foreground font-mono text-xs font-bold">
                <Eye className="h-3.5 w-3.5" />
                <span>Stereo Vision</span>
              </div>
              <span className="h-1.5 w-1.5 rounded-full bg-ok" />
            </div>
            <div className="mt-2 flex items-baseline justify-between font-mono text-[11px]">
              <span className="text-muted-foreground">12 Cams</span>
              <strong className="text-foreground">60 FPS HDR</strong>
            </div>
          </div>

          <div className="rounded-xl border border-border/60 bg-card p-3 shadow-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-accent font-mono text-xs font-bold">
                <Cpu className="h-3.5 w-3.5" />
                <span>6-Axis IMU</span>
              </div>
              <span className="h-1.5 w-1.5 rounded-full bg-ok" />
            </div>
            <div className="mt-2 flex items-baseline justify-between font-mono text-[11px]">
              <span className="text-muted-foreground">Sampling</span>
              <strong className="text-foreground">1,000 Hz</strong>
            </div>
          </div>
        </div>
      </div>

      {/* Streamlined Compact Incident Event Log */}
      <div className="rounded-xl border border-border/70 bg-card p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-accent" />
            <span className="font-mono text-xs font-bold uppercase tracking-wider text-foreground">
              Incident Chronology ({filtered.length})
            </span>
          </div>

          <div className="flex items-center gap-1 font-mono text-[11px]">
            <button
              onClick={() => setFilter("all")}
              className={`rounded px-2.5 py-1 transition cursor-pointer ${
                filter === "all" ? "bg-accent/20 text-accent font-bold" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              All
            </button>
            <button
              onClick={() => setFilter("warn")}
              className={`rounded px-2.5 py-1 transition cursor-pointer ${
                filter === "warn" ? "bg-warn/20 text-warn font-bold" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Warnings
            </button>
            <button
              onClick={() => setFilter("critical")}
              className={`rounded px-2.5 py-1 transition cursor-pointer ${
                filter === "critical" ? "bg-destructive/20 text-destructive font-bold" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Critical
            </button>
          </div>
        </div>

        <div className="mt-3 max-h-48 divide-y divide-border/40 overflow-y-auto pr-1">
          {filtered.length === 0 ? (
            <div className="py-4 text-center text-xs text-muted-foreground font-mono">
              No matching telemetry events.
            </div>
          ) : (
            filtered.map((ev) => {
              const isCrit = ev.level === "critical";
              const isWarn = ev.level === "warn";
              return (
                <div key={ev.id} className="flex items-center justify-between py-2 text-xs font-mono">
                  <div className="flex items-center gap-2.5">
                    {isCrit ? (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-destructive/15 text-destructive">
                        <ShieldAlert className="h-3 w-3" />
                      </span>
                    ) : isWarn ? (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-warn/15 text-warn">
                        <AlertTriangle className="h-3 w-3" />
                      </span>
                    ) : (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                        <Info className="h-3 w-3" />
                      </span>
                    )}
                    <span className="font-bold text-foreground">{ev.code}</span>
                    <span className="text-muted-foreground hidden sm:inline">— {ev.message}</span>
                  </div>
                  <span
                    className={`shrink-0 font-bold tabular-nums ${
                      isCrit ? "text-destructive" : isWarn ? "text-warn" : "text-muted-foreground"
                    }`}
                  >
                    T{ev.t >= 0 ? "+" : ""}{Number(ev.t).toFixed(1)}s
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
}
