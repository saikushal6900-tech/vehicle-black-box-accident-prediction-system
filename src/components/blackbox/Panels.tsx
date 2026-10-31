import type { Frame, LogEvent } from "@/lib/telemetry";

export function Stat({
  label,
  value,
  unit,
  status = "ok",
}: {
  label: string;
  value: string;
  unit?: string;
  status?: "ok" | "warn" | "bad";
}) {
  const color =
    status === "bad" ? "text-destructive" : status === "warn" ? "text-warn" : "text-foreground";
  const numericValue = Number.parseFloat(value) || 0;
  return (
    <div className="panel telemetry-stat-card px-3.5 py-3">
      <div className="telemetry-stat-copy">
        <div className="label-xs font-bold text-foreground/80">{label}</div>
        <div className={`mt-1 text-2xl font-black ${color}`}>
          {value}
          {unit && <span className="ml-1 text-xs font-bold text-foreground/70">{unit}</span>}
        </div>
      </div>
      <StatVisual label={label} value={numericValue} status={status} />
    </div>
  );
}

function StatVisual({ label, value, status }: { label: string; value: number; status: "ok" | "warn" | "bad" }) {
  const key = label.toLowerCase();
  const accent = status === "bad" ? "#ef786e" : status === "warn" ? "#eab36b" : "var(--primary)";
  const muted = "rgba(214,224,211,.2)";
  const gaugeNeedle = (percent: number) => ({
    transform: `rotate(${-125 + Math.max(0, Math.min(100, percent)) * 2.5}deg)`,
    transformOrigin: "32px 38px",
    transition: "transform 500ms cubic-bezier(.2,.75,.25,1)",
  });

  if (key === "gear") {
    const roundedGear = Math.round(value);
    const gear = roundedGear < 0 ? "R" : roundedGear === 0 ? "N" : String(Math.min(6, roundedGear));
    const positions: Record<string, [number, number]> = {
      "1": [19, 12], "2": [19, 40], "3": [32, 12], "4": [32, 40],
      "5": [45, 12], "6": [45, 40], N: [32, 26], R: [10, 12],
    };
    const [x, y] = positions[gear] ?? positions["N"]!;
    return (
      <div className="telemetry-stat-visual" aria-hidden="true">
        <svg viewBox="0 0 64 52" className="stat-gear-svg">
          <path d="M19 10v32M32 10v32M45 10v32M19 26h26M10 10h5" fill="none" stroke={muted} strokeWidth="2.5" strokeLinecap="round" />
          <line x1="32" y1="26" x2={x} y2={y} className="stat-gear-rod" />
          <circle cx={x} cy={y} r="4.5" className={`stat-gear-knob ${gear === "R" ? "is-reverse" : ""}`} />
          <circle cx="32" cy="26" r="2" fill={muted} />
        </svg>
        <span className="stat-visual-caption">{gear === "N" ? "NEUTRAL" : gear === "R" ? "REVERSE" : `GEAR ${gear}`}</span>
      </div>
    );
  }

  if (key === "throttle" || key === "brake") {
    const pct = Math.max(0, Math.min(100, value));
    const arcLength = 69;
    const dashOffset = arcLength * (1 - pct / 100);
    return (
      <div className={`telemetry-stat-visual ${key === "brake" ? "is-brake" : ""}`} aria-hidden="true">
        <svg viewBox="0 0 64 52" className="stat-dial-svg">
          <path d="M10 40a22 22 0 0 1 44 0" fill="none" stroke={muted} strokeWidth="4" strokeLinecap="round" />
          <path d="M10 40a22 22 0 0 1 44 0" fill="none" stroke={key === "brake" ? "#ef786e" : accent} strokeWidth="4" strokeLinecap="round" strokeDasharray={arcLength} strokeDashoffset={dashOffset} className="stat-dial-progress" />
          <line x1="32" y1="38" x2="32" y2="16" className="stat-dial-needle" style={gaugeNeedle(pct)} />
          <circle cx="32" cy="38" r="3" fill={accent} />
          <circle cx="10" cy="42" r="1.5" fill={muted} /><circle cx="54" cy="42" r="1.5" fill={muted} />
        </svg>
        <span className="stat-visual-caption">{key === "brake" ? (pct > 65 ? "HARD BRAKE" : pct > 3 ? "BRAKING" : "RELEASED") : pct < 2 ? "IDLE" : pct > 75 ? "HIGH LOAD" : "ACCEL"}</span>
      </div>
    );
  }

  if (key === "yaw rate") {
    const angle = Math.max(-150, Math.min(150, value * 9));
    return (
      <div className="telemetry-stat-visual" aria-hidden="true">
        <svg viewBox="0 0 64 52" className="stat-yaw-svg">
          <circle cx="32" cy="26" r="17" fill="none" stroke={muted} strokeWidth="2" strokeDasharray="3 4" />
          <circle cx="32" cy="26" r="14" fill="none" stroke={accent} strokeWidth="1" strokeDasharray="2 13" className="stat-yaw-orbit" style={{ animationDuration: `${Math.max(1.1, 4 - Math.min(Math.abs(value), 12) * 0.22)}s`, animationDirection: value < 0 ? "reverse" : "normal" }} />
          <path d="M19 18a17 17 0 0 1 26 1" fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" />
          <path d="m42 14 4 5-6 1" fill={accent} />
          <path d="M32 15v11l9 7" fill="none" stroke={accent} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="stat-yaw-pointer" style={{ transform: `rotate(${angle}deg)`, transformOrigin: "32px 26px" }} />
          <circle cx="32" cy="26" r="3" fill={accent} />
        </svg>
        <span className="stat-visual-caption">{value < -0.2 ? "LEFT" : value > 0.2 ? "RIGHT" : "CENTER"}</span>
      </div>
    );
  }

  if (key === "coolant") {
    const pct = Math.max(0, Math.min(100, ((value - 40) / 90) * 100));
    const height = 25 * pct / 100;
    return (
      <div className="telemetry-stat-visual" aria-hidden="true">
        <svg viewBox="0 0 64 52" className="stat-fluid-svg">
          <rect x="27" y="9" width="10" height="30" rx="5" fill="none" stroke={muted} strokeWidth="2" />
          <rect x="30" y={38 - height} width="4" height={height} rx="2" fill={value > 105 ? "#ef786e" : accent} className="stat-fluid-fill" />
          {pct > 20 && <>
            <circle cx="32" cy="31" r="1.2" className="stat-fluid-bubble bubble-one" />
            <circle cx="32" cy="31" r="1" className="stat-fluid-bubble bubble-two" />
          </>}
          <circle cx="32" cy="40" r="7" fill="#202621" stroke={muted} strokeWidth="2" />
          <circle cx="32" cy="40" r="4" fill={value > 105 ? "#ef786e" : accent} />
          <path d="M43 15h5M43 23h4M43 31h5" stroke={muted} strokeWidth="1.5" />
        </svg>
        <span className="stat-visual-caption">{value > 105 ? "OVERHEAT" : value > 95 ? "WARM" : "NORMAL"}</span>
      </div>
    );
  }

  if (key === "oil press.") {
    const pct = Math.max(0, Math.min(100, value / 8 * 100));
    return (
      <div className="telemetry-stat-visual" aria-hidden="true">
        <svg viewBox="0 0 64 52" className="stat-dial-svg">
          <path d="M10 40a22 22 0 0 1 44 0" fill="none" stroke={muted} strokeWidth="4" strokeLinecap="round" />
          <path d="M10 40a22 22 0 0 1 44 0" fill="none" stroke={accent} strokeWidth="3" strokeLinecap="round" strokeDasharray={69 * pct / 100} className="stat-dial-progress" />
          <line x1="32" y1="38" x2="32" y2="16" className="stat-dial-needle" style={gaugeNeedle(pct)} />
          <circle cx="32" cy="38" r="3" fill={accent} />
          <text x="32" y="50" textAnchor="middle" fill="rgba(214,224,211,.5)" fontSize="6">OIL</text>
        </svg>
        <span className="stat-visual-caption">{value < 1 ? "LOW OIL" : "PRESSURE"}</span>
      </div>
    );
  }

  if (key === "fuel") {
    const pct = Math.max(0, Math.min(100, value));
    const height = 27 * pct / 100;
    return (
      <div className="telemetry-stat-visual" aria-hidden="true">
        <svg viewBox="0 0 64 52" className="stat-fluid-svg">
          <path d="M23 10h17v31H23zM40 15h5l3 5v12h-5" fill="none" stroke={muted} strokeWidth="2" strokeLinejoin="round" />
          <rect x="26" y={39 - height} width="11" height={height} rx="2" fill={pct < 12 ? "#eab36b" : accent} className="stat-fluid-fill" />
          {pct > 3 && <path d={`M26 ${39 - height}q2 -2 5 0t6 0v3H26z`} className="stat-fuel-wave" style={{ transform: `translateX(${pct > 2 ? "1px" : "0px"})` }} />}
          <path d="M28 15h7v8h-7z" fill="none" stroke={muted} strokeWidth="1.5" />
        </svg>
        <span className="stat-visual-caption">{pct < 12 ? "LOW FUEL" : `${Math.round(pct)}% RANGE`}</span>
      </div>
    );
  }

  if (key === "battery") {
    const pct = Math.max(0, Math.min(100, ((value - 10) / 5) * 100));
    return (
      <div className="telemetry-stat-visual" aria-hidden="true">
        <svg viewBox="0 0 64 52" className="stat-battery-svg">
          <rect x="12" y="15" width="38" height="23" rx="4" fill="none" stroke={muted} strokeWidth="2" />
          <path d="M50 22h4v9h-4" fill="none" stroke={muted} strokeWidth="2" />
          <rect x="16" y="19" width={30 * pct / 100} height="15" rx="2" fill={pct < 25 ? "#eab36b" : accent} className="stat-battery-fill" />
          <path d="M30 21l-4 6h4l-2 5 7-8h-4l2-3z" fill="#1a201a" />
          <circle cx="17" cy="26" r="1.3" className="stat-current-particle particle-a" />
          <circle cx="17" cy="26" r="1.3" className="stat-current-particle particle-b" />
          <circle cx="17" cy="26" r="1.3" className="stat-current-particle particle-c" />
        </svg>
        <span className="stat-visual-caption stat-live-caption">{status === "bad" ? "LOW VOLTAGE" : "VOLTAGE"}</span>
      </div>
    );
  }

  return null;
}

export function GMeter({ x, y }: { x: number; y: number }) {
  const lon = Number.isFinite(x) ? x : 0;
  const lat = Number.isFinite(y) ? y : 0;
  const dx = Math.max(-1.5, Math.min(1.5, lat)) * 48;
  const dy = -Math.max(-1.5, Math.min(1.5, lon)) * 48;
  const resultant = Math.hypot(lon, lat);
  const pointColor = resultant >= 1 ? "#ef786e" : resultant >= .65 ? "#eab36b" : "#d9fb72";
  return (
    <div className="panel telemetry-gmeter">
      <div className="gmeter-heading">
        <div><span className="gmeter-kicker">IMU · G-FORCE</span><strong>Load vector</strong></div>
        <span className={`gmeter-state ${resultant >= 1 ? "is-alert" : ""}`}><i />{resultant.toFixed(2)} G</span>
      </div>
      <div className="gmeter-display">
        <svg viewBox="0 0 180 180" className="gmeter-radar" role="img" aria-label={`Longitudinal ${lon.toFixed(2)} g, lateral ${lat.toFixed(2)} g`}>
          <defs>
            <radialGradient id="gmeter-wash"><stop offset="0" stopColor="#d9fb72" stopOpacity=".09" /><stop offset="1" stopColor="#d9fb72" stopOpacity="0" /></radialGradient>
            <filter id="gmeter-glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="3" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
          </defs>
          <circle cx="90" cy="90" r="84" fill="url(#gmeter-wash)" />
          {[26, 52, 78].map((r, index) => <circle key={r} cx="90" cy="90" r={r} className={`gmeter-ring ring-${index}`} />)}
          {Array.from({ length: 32 }, (_, i) => {
            const a = (i * 11.25 - 90) * Math.PI / 180;
            const major = i % 4 === 0;
            return <line key={i} x1={90 + (major ? 78 : 81) * Math.cos(a)} y1={90 + (major ? 78 : 81) * Math.sin(a)} x2={90 + 84 * Math.cos(a)} y2={90 + 84 * Math.sin(a)} className={major ? "gmeter-tick-major" : "gmeter-tick-minor"} />;
          })}
          <line x1="12" y1="90" x2="168" y2="90" className="gmeter-axis" />
          <line x1="90" y1="12" x2="90" y2="168" className="gmeter-axis" />
          <text x="17" y="85" className="gmeter-direction">−LAT</text><text x="147" y="85" className="gmeter-direction">+LAT</text>
          <text x="94" y="22" className="gmeter-direction">−LONG</text><text x="94" y="165" className="gmeter-direction">+LONG</text>
          <line x1="90" y1="90" x2={90 + dx} y2={90 + dy} className="gmeter-vector-line" style={{ stroke: pointColor }} />
          <circle cx="90" cy="90" r="4" className="gmeter-origin" />
          <g className="gmeter-marker" style={{ transform: `translate(${dx}px, ${dy}px)` }}>
            <circle cx="90" cy="90" r="13" className="gmeter-marker-halo" style={{ fill: pointColor }} />
            <circle cx="90" cy="90" r="8" className="gmeter-marker-core" style={{ fill: pointColor }} />
            <circle cx="90" cy="90" r="3" fill="#172017" />
          </g>
        </svg>
      </div>
      <div className="gmeter-readouts">
        <span><i className="gmeter-axis-dot longitudinal" />LONGITUDINAL <strong>{lon.toFixed(2)}<small>g</small></strong></span>
        <span><i className="gmeter-axis-dot lateral" />LATERAL <strong>{lat.toFixed(2)}<small>g</small></strong></span>
      </div>
    </div>
  );
}

export function TyrePanel({ tyre }: { tyre: Frame["tyre"] }) {
  const names = ["FL", "FR", "RL", "RR"];
  return (
    <div className="panel tyre-panel p-4">
      <div className="tyre-panel-heading"><div><span className="telemetry-chart-kicker">CONTACT · CHANNEL 03</span><div className="label-xs">TPMS <span>· tyre pressure</span></div></div><span className="tyre-panel-state"><i />MONITOR</span></div>
      <div className="grid grid-cols-2 gap-3">
        {tyre.map((p, i) => (
          <div
            key={i}
            className={`tyre-reading ${p < 28 ? "is-low" : "is-nominal"}`}
          >
            <div className="tyre-reading-copy"><div className="tyre-reading-label">{names[i]}</div><div className="tyre-reading-value">{p.toFixed(1)}<span>psi</span></div></div>
            <svg className="tyre-pressure-wheel" viewBox="0 0 64 64" role="img" aria-label={`${names[i]} tyre pressure ${p.toFixed(1)} psi`}>
              <circle className="tyre-wheel-shadow" cx="32" cy="32" r="25" />
              <circle className="tyre-wheel-tread" cx="32" cy="32" r="22" />
              <circle className="tyre-wheel-core" cx="32" cy="32" r="16" />
              <circle className="tyre-wheel-pressure" cx="32" cy="32" r="25" pathLength="100" strokeDasharray={`${Math.max(0, Math.min(100, p / 40 * 100))} 100`} />
              <circle className="tyre-wheel-hub" cx="32" cy="32" r="5" />
              <path className="tyre-wheel-spoke" d="M32 17v10m0 10v10M17 32h10m10 0h10M21.4 21.4l7.1 7.1m7.1 7.1 7.1 7.1m0-21.3-7.1 7.1m-7.1 7.1-7.1 7.1" />
              <circle className="tyre-wheel-particle" cx="32" cy="7" r="1.6" />
            </svg>
          </div>
        ))}
      </div>
    </div>
  );
}

export function EventLog({ events }: { events: LogEvent[] }) {
  return (
    <div className="panel event-log-panel flex flex-col p-4">
      <div className="label-xs mb-3 font-bold text-foreground/80">Event Data Recorder · DTC Log</div>
      <div className="event-log-list space-y-2 overflow-y-auto pr-1 text-xs font-medium" style={{ maxHeight: 300 }}>
        {events.length === 0 && (
          <p className="event-log-empty"><i />No events recorded<span>RECORDER READY</span></p>
        )}
        {events.map((e) => (
          <div key={e.id} className="flex gap-2 border-b border-border/80 pb-2">
            <span className="w-14 shrink-0 font-bold text-foreground/80">{e.t.toFixed(1)}s</span>
            <span
              className={`w-20 shrink-0 font-bold ${
              e.level === "critical" ? "text-destructive" : e.level === "warn" ? "text-warn" : "text-primary"
            }`}
            >
              {e.code}
            </span>
            <span className="text-foreground font-semibold">{e.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
