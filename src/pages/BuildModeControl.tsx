import type { BuildMode } from './workspaceBuildModes';

interface BuildModeControlProps {
  mode: BuildMode;
  onModeChange: (mode: BuildMode) => void;
}

export function BuildModeControl({ mode, onModeChange }: BuildModeControlProps) {
  return (
    <div className="workspace-build-mode-control">
      <div className="workspace-build-mode-switch" role="group" aria-label="Builder mode">
        <button type="button" aria-pressed={mode === 'plan'} onClick={() => onModeChange('plan')}>Plan</button>
        <button type="button" aria-pressed={mode === 'build'} onClick={() => onModeChange('build')}>Build</button>
      </div>
      <span className="workspace-build-mode-description" role="status">
        {mode === 'plan' ? 'Plan mode · think through changes without editing files.' : 'Build mode · generated changes must be reviewed before applying.'}
      </span>
    </div>
  );
}
