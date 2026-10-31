import React, { useState } from "react";
import { useScrollProgress, useActiveSection, scrollToSection } from "@/hooks/use-scroll-animate";
import type { Frame, LogEvent } from "@/lib/telemetry";
import type { IncidentAnalysis } from "@/lib/incident";

interface ScrollEffectsHUDProps {
  running: boolean;
  onToggleRunning: () => void;
  onReset: () => void;
  currentFrame: Frame;
  report: IncidentAnalysis;
  sourceText: string;
}

const SECTIONS = [
  { id: "section-incident", label: "Incident", icon: "⚠️" },
  { id: "section-3d-lab", label: "3D Crash Lab", icon: "🚗" },
  { id: "section-gauges", label: "Gauges & GPS", icon: "⏱️" },
  { id: "section-charts", label: "Telemetry Charts", icon: "📈" },
  { id: "section-gforce-tires", label: "G-Forces & CAN", icon: "🏎️" },
];

export function ScrollEffectsHUD({
  running,
  onToggleRunning,
  onReset,
  currentFrame: f,
  report,
  sourceText,
}: ScrollEffectsHUDProps) {
  const { progress, isScrolled } = useScrollProgress();
  const sectionIds = SECTIONS.map((s) => s.id);
  const activeSection = useActiveSection(sectionIds, 220);
  const [showNavMenu, setShowNavMenu] = useState(false);

  // SVG circular dial geometry for Back-to-Top button
  const radius = 18;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (progress / 100) * circumference;

  return (
    <>
      {/* ── 1. Top Glowing Telemetry Scroll Progress Bar ────────────────── */}
      <div className="fixed top-0 left-0 right-0 h-[3.5px] z-[70] bg-black/40 pointer-events-none">
        <div
          className="h-full transition-all duration-75 ease-out"
          style={{
            width: `${progress}%`,
            background: "linear-gradient(90deg, var(--color-primary) 0%, var(--color-accent) 50%, #38bdf8 100%)",
            boxShadow: "0 0 12px var(--color-accent), 0 0 4px #ffffff",
          }}
        />
      </div>

      {/* ── 2. Sticky Glassmorphism Telemetry Mini-HUD (Revealed on Scroll) ─ */}
      <nav
        aria-label="Sticky Telemetry HUD"
        className={`fixed top-0 inset-x-0 z-[60] px-4 py-2 border-b border-border/80 backdrop-blur-xl bg-background/85 shadow-lg shadow-black/20 transition-all duration-300 ease-out ${
          isScrolled ? "translate-y-0 opacity-100 pointer-events-auto" : "-translate-y-full opacity-0 pointer-events-none"
        }`}
      >
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 text-xs">
          {/* Left: Branding & Status */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
              className="flex items-center gap-1.5 font-extrabold tracking-tight hover:opacity-85 transition-opacity"
              title="Scroll to Top"
            >
              <span
                style={{
                  background: "linear-gradient(90deg, var(--color-primary) 0%, var(--color-accent) 100%)",
                  WebkitBackgroundClip: "text",
                  WebkitTextFillColor: "transparent",
                }}
                className="font-black text-sm"
              >
                EDR-2600
              </span>
              <span className="hidden sm:inline font-mono font-semibold text-[10px] text-muted-foreground uppercase px-1.5 py-0.5 rounded bg-muted/60">
                T+{f.t.toFixed(1)}s
              </span>
            </button>

            {/* Severity status chip */}
            {report.status === "incident" ? (
              <span className="flex items-center gap-1 font-bold text-[10px] uppercase px-2 py-0.5 rounded-full bg-red-500/20 text-red-400 border border-red-500/40 animate-pulse">
                <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                {report.severity.toUpperCase()} IMPACT
              </span>
            ) : (
              <span className="hidden md:flex items-center gap-1 font-semibold text-[10px] text-ok px-2 py-0.5 rounded-full bg-ok/10 border border-ok/30">
                <span className="h-1.5 w-1.5 rounded-full bg-ok" />
                NOMINAL
              </span>
            )}
          </div>

          {/* Center: Quick Section Jump Tabs */}
          <div className="hidden lg:flex items-center gap-1 bg-card/60 p-1 rounded-lg border border-border/60">
            {SECTIONS.map((sec) => {
              const isActive = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  onClick={() => scrollToSection(sec.id, 90)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all duration-200 ${
                    isActive
                      ? "bg-accent/20 text-accent ring-1 ring-accent/40 shadow-sm"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/40"
                  }`}
                >
                  <span className="text-xs">{sec.icon}</span>
                  <span>{sec.label}</span>
                </button>
              );
            })}
          </div>

          {/* Right: Real-time Telemetry Metrics & Fast Action Controls */}
          <div className="flex items-center gap-3 ml-auto">
            {/* Live Metrics */}
            <div className="hidden sm:flex items-center gap-2.5 font-mono text-[11px] bg-card/50 px-2.5 py-1 rounded-md border border-border/50">
              <span className="text-foreground font-bold">
                {f.speed.toFixed(0)} <span className="text-[9px] text-muted-foreground font-sans">km/h</span>
              </span>
              <span className="text-border">|</span>
              <span className="text-primary font-bold">
                {f.rpm.toFixed(0)} <span className="text-[9px] text-muted-foreground font-sans">rpm</span>
              </span>
              <span className="text-border">|</span>
              <span className="text-accent font-bold">
                {f.gForce.toFixed(2)} <span className="text-[9px] text-muted-foreground font-sans">g</span>
              </span>
            </div>

            {/* Quick Play/Pause Control */}
            <button
              onClick={onToggleRunning}
              className="flex items-center gap-1 rounded-md bg-accent/15 px-2.5 py-1 text-[11px] font-bold text-accent border border-accent/40 hover:bg-accent/25 transition-colors"
              title={running ? "Pause Telemetry" : "Resume Telemetry"}
            >
              {running ? "⏸ Pause" : "▶ Play"}
            </button>

            {/* Reset */}
            <button
              onClick={onReset}
              className="hidden md:flex items-center gap-1 rounded-md bg-muted/60 px-2 py-1 text-[11px] text-foreground/80 hover:text-foreground border border-border/60 transition-colors"
              title="Reset to Initial Snapshot"
            >
              ↻
            </button>
          </div>
        </div>
      </nav>

      {/* ── 3. Floating Speed Dial & Circular Back-to-Top Button ───────── */}
      <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end gap-2">
        {/* Floating Quick Jump Menu Popover */}
        {showNavMenu && (
          <div className="mb-2 p-2 rounded-xl bg-background/95 backdrop-blur-xl border border-border/80 shadow-2xl shadow-black/40 flex flex-col gap-1 w-48 animate-modal-popup">
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground px-2 py-1 border-b border-border/40">
              Telemetry Jump
            </div>
            {SECTIONS.map((sec) => (
              <button
                key={sec.id}
                onClick={() => {
                  scrollToSection(sec.id, 90);
                  setShowNavMenu(false);
                }}
                className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-medium text-left transition-colors ${
                  activeSection === sec.id
                    ? "bg-accent/20 text-accent font-bold"
                    : "text-foreground hover:bg-muted"
                }`}
              >
                <span className="flex items-center gap-2">
                  <span>{sec.icon}</span>
                  <span>{sec.label}</span>
                </span>
                {activeSection === sec.id && <span className="text-[10px] text-accent">●</span>}
              </button>
            ))}
          </div>
        )}

        {/* Floating Dial Group */}
        <div className="flex items-center gap-2">
          {/* Toggle Jump Menu button */}
          <button
            onClick={() => setShowNavMenu((v) => !v)}
            className={`h-10 w-10 rounded-full flex items-center justify-center border shadow-lg backdrop-blur-md transition-all duration-200 ${
              showNavMenu
                ? "bg-accent text-background border-accent ring-2 ring-accent/40"
                : "bg-card/90 text-foreground border-border hover:border-accent hover:text-accent"
            }`}
            title="Open Telemetry Section Jump Menu"
          >
            <span className="text-sm">🧭</span>
          </button>

          {/* Circular Progress & Back-To-Top Button */}
          <button
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className={`relative h-11 w-11 rounded-full flex items-center justify-center bg-card/90 border border-border text-foreground hover:border-accent hover:text-accent shadow-xl backdrop-blur-md transition-all duration-300 ${
              isScrolled ? "opacity-100 scale-100 pointer-events-auto" : "opacity-0 scale-75 pointer-events-none"
            }`}
            title={`Scroll to top (${Math.round(progress)}%)`}
          >
            {/* SVG circular progress ring */}
            <svg className="absolute inset-0 h-11 w-11 -rotate-90 pointer-events-none">
              <circle
                cx="22"
                cy="22"
                r={radius}
                className="stroke-muted/40"
                strokeWidth="2.5"
                fill="none"
              />
              <circle
                cx="22"
                cy="22"
                r={radius}
                stroke="var(--color-accent)"
                strokeWidth="2.5"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                strokeLinecap="round"
                fill="none"
                style={{ transition: "stroke-dashoffset 100ms linear" }}
              />
            </svg>

            {/* Up Arrow Icon */}
            <svg
              className="h-4 w-4 relative z-10 transition-transform duration-200 hover:-translate-y-0.5"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.5}
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 10l7-7m0 0l7 7m-7-7v18" />
            </svg>
          </button>
        </div>
      </div>
    </>
  );
}
