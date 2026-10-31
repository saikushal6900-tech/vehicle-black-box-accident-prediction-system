import { useId } from "react";

type Props = {
  value: number;
  max: number;
  label: string;
  unit: string;
  size?: number;
  redline?: number;
};

function arcColor(pct: number, redline?: number, max?: number): string {
  if (redline !== undefined && max !== undefined && pct > redline / max) return "#F4786D";
  if (pct >= 0.8) return "#F4786D";
  if (pct >= 0.6) return "#E1C56F";
  return "#D9FB72";
}

export function Gauge({ value, max, label, unit, size = 180, redline }: Props) {
  const gradientId = `gauge-gradient-${useId().replace(/:/g, "")}`;
  const filterId = `gauge-glow-${useId().replace(/:/g, "")}`;
  const pct = Math.max(0, Math.min(1, value / max));
  const r = size / 2 - 17;
  const c = size / 2;
  const start = 135;
  const sweep = 270;
  const angle = start + sweep * pct;
  const arc = (from: number, to: number) => {
    const p = (a: number) => [c + r * Math.cos((a * Math.PI) / 180), c + r * Math.sin((a * Math.PI) / 180)];
    const [x1, y1] = p(from);
    const [x2, y2] = p(to);
    return `M ${x1} ${y1} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2}`;
  };
  const fill = arcColor(pct, redline, max);
  const isHigh = pct >= 0.8 || (redline !== undefined && value >= redline);
  const tickCount = 32;
  const majorEvery = 4;
  const formatValue = (n: number) => Math.round(n).toLocaleString("en-US");

  return (
    <div className={`instrument-gauge ${isHigh ? "is-high" : ""}`} role="img" aria-label={`${label}: ${formatValue(value)} ${unit}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="instrument-gauge-face">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" stopColor="#A9D94F" />
            <stop offset="58%" stopColor="#D9FB72" />
            <stop offset="100%" stopColor={isHigh ? "#F4786D" : "#F1E898"} />
          </linearGradient>
          <filter id={filterId} x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>

        {/* Layered instrument bezel and inset face */}
        <circle cx={c} cy={c} r={r + 10} className="gauge-bezel-outer" />
        <circle cx={c} cy={c} r={r + 5} className="gauge-bezel-inner" />
        <circle cx={c} cy={c} r={r - 21} className="gauge-face-inset" />

        {/* Calibrated sweep, redline, and value-following signal arc */}
        <path d={arc(start, start + sweep)} className="gauge-track" />
        {redline !== undefined && <path d={arc(start + sweep * (redline / max), start + sweep)} className="gauge-redline" />}
        <path
          d={arc(start, start + sweep)}
          pathLength="1000"
          stroke={`url(#${gradientId})`}
          strokeDasharray={`${Math.max(0.1, pct * 1000)} 1000`}
          className="gauge-active-arc"
          filter={isHigh ? `url(#${filterId})` : undefined}
        />

        {/* Fine scale ticks with numeric reference points */}
        {Array.from({ length: tickCount + 1 }, (_, i) => {
          const a = start + sweep * i / tickCount;
          const rad = a * Math.PI / 180;
          const major = i % majorEvery === 0;
          const inner = r - (major ? 14 : 9);
          const outer = r - 3;
          const labelRadius = r - 27;
          const labelValue = i / tickCount * max;
          return (
            <g key={i}>
              <line
                x1={c + inner * Math.cos(rad)} y1={c + inner * Math.sin(rad)}
                x2={c + outer * Math.cos(rad)} y2={c + outer * Math.sin(rad)}
                className={major ? "gauge-tick-major" : "gauge-tick-minor"}
              />
              {major && (
                <text x={c + labelRadius * Math.cos(rad)} y={c + labelRadius * Math.sin(rad)} className="gauge-scale-label">
                  {formatValue(labelValue)}
                </text>
              )}
            </g>
          );
        })}

        {/* Needle travels on the same calibrated arc as the live signal */}
        <g className="gauge-needle-group" style={{ transform: `rotate(${angle + 90}deg)`, transformOrigin: `${c}px ${c}px` }}>
          <line x1={c} y1={c + 5} x2={c} y2={c - r + 31} className="gauge-needle-shadow" />
          <line x1={c} y1={c + 5} x2={c} y2={c - r + 31} className="gauge-needle" />
        </g>
        <circle cx={c} cy={c} r={size * 0.043} className="gauge-hub-ring" />
        <circle cx={c} cy={c} r={size * 0.022} className="gauge-hub-core" />

        {/* Dark glass readout floats over the needle pivot */}
        <rect x={c - size * .23} y={c - size * .12} width={size * .46} height={size * .3} rx={size * .075} className="gauge-readout-plate" />
        <text x={c} y={c + size * .015} textAnchor="middle" className="gauge-value-text">
          {formatValue(value)}
        </text>
        <text x={c} y={c + size * .125} textAnchor="middle" className="gauge-unit-text">
          {unit.toUpperCase()}
        </text>
        <circle cx={c - size * .17} cy={c + size * .115} r={size * .012} className={`gauge-live-dot ${isHigh ? "is-alert" : ""}`} />
      </svg>
      <div className="instrument-gauge-caption">
        <span className={`instrument-gauge-status ${isHigh ? "is-alert" : ""}`} />
        <span>{label}</span>
        <small>{isHigh ? "LIMIT" : "LIVE"}</small>
      </div>
    </div>
  );
}
