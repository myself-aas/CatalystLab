/**
 * The adopted clab "Prompt" mark (concept 3) with its 1.4s reveal:
 * stroke draw-on of the `c`, amber cursor keystroke pop, then a
 * 1.04-to-1.00 micro-settle. Used as the app splash/loading mark.
 * Keyframes live in `src/pages/lab.css` (`.lab-splash-mark-*`).
 * Reduced motion shows the static final mark (base CSS state).
 */
export function BrandSplashMark({ size = 64 }: { size?: number }) {
  return (
    <svg
      className="lab-splash-mark"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
    >
      <g className="lab-splash-mark-settle">
        <rect className="lab-splash-mark-tile" width="64" height="64" rx="16" />
        <path
          className="lab-splash-mark-c"
          d="M36 18.28 A14 14 0 1 0 36 39.72"
          strokeWidth="10"
          strokeLinecap="round"
          pathLength={1}
        />
        <rect className="lab-splash-mark-cursor" x="42" y="43" width="16" height="7.5" rx="3.75" />
      </g>
    </svg>
  );
}
