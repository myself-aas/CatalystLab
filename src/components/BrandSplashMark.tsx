/**
 * The clab kinetic tile mark with its one-shot 1.4s reveal: tiles fly in
 * from their corners with an overshoot, then lock in around the cross.
 * Keyframes live in `src/pages/workspace.css` (`.lab-splash-mark-*`), mirroring
 * `public/brand/clab-mark.svg`. Reduced motion shows the settled mark.
 * Used as the app splash/loading mark.
 */
export function BrandSplashMark({ size = 64 }: { size?: number }) {
  return (
    <svg
      className="lab-splash-mark"
      width={size}
      height={size}
      viewBox="0 0 1000 1000"
      aria-hidden="true"
      focusable="false"
    >
      <rect className="lab-splash-mark-tile lab-splash-mark-tl" x="8" y="8" width="342" height="342" rx="28" />
      <rect className="lab-splash-mark-tile lab-splash-mark-tr" x="650" y="8" width="342" height="342" rx="28" />
      <rect className="lab-splash-mark-tile lab-splash-mark-bl" x="8" y="650" width="342" height="342" rx="28" />
      <rect className="lab-splash-mark-tile lab-splash-mark-br" x="650" y="650" width="342" height="342" rx="28" />
      <path
        className="lab-splash-mark-cross"
        d="M378 160H622V316A62 62 0 0 0 684 378H840V622H684A62 62 0 0 0 622 684V840H378V684A62 62 0 0 0 316 622H160V378H316A62 62 0 0 0 378 316Z"
      />
    </svg>
  );
}
