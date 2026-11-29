import React, { useId } from 'react';

interface ScoreRingProps {
  score: number;
  size?: number;
  stroke?: number;
  label?: string;
}

/** Circular Catalyst Score gauge. Pure SVG, no dependencies. */
export const ScoreRing: React.FC<ScoreRingProps> = ({ score, size = 84, stroke = 8, label }) => {
  const id = useId();
  const clamped = Math.max(0, Math.min(10, score));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clamped / 10);
  const tone = clamped >= 8.5 ? 'var(--color-pass)' : clamped >= 7 ? 'var(--color-amber)' : clamped >= 5.5 ? 'var(--color-warn)' : 'var(--color-fail)';

  return (
    <div className="score-ring" role="img" aria-label={`Catalyst Score ${clamped.toFixed(1)} out of 10${label ? `, ${label}` : ''}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" focusable="false">
        <circle className="score-ring__track" cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} fill="none" />
        <circle
          className="score-ring__value"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={stroke}
          fill="none"
          stroke={tone}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="score-ring__num" style={{ fontSize: size * 0.24 }}>
        {clamped.toFixed(1)}
      </span>
    </div>
  );
};

interface ScoreBreakdownBarsProps {
  breakdown: ReadonlyArray<{ label: string; value: number; weight: number }>;
}

export const ScoreBreakdownBars: React.FC<ScoreBreakdownBarsProps> = ({ breakdown }) => (
  <div className="space-y-2.5">
    {breakdown.map((row) => (
      <div key={row.label} className="score-bar">
        <span className="small mute truncate" title={row.label}>
          {row.label}
          <span className="font-mono-data text-[0.65rem] opacity-70"> ×{Math.round(row.weight * 100)}%</span>
        </span>
        <div className="score-bar__track" role="presentation">
          <div
            className={`score-bar__fill ${row.value >= 9 ? 'score-bar__fill--hot' : ''}`}
            style={{ width: `${row.value * 10}%` }}
          />
        </div>
        <span className="num small font-mono-data text-right">{row.value.toFixed(0)}</span>
      </div>
    ))}
  </div>
);
