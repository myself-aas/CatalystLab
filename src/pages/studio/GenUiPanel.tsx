import { lazy, Suspense, useState } from 'react';
import {
  GENUI_REFERENCE_SCENARIOS,
  GENUI_SCENARIO_LABELS,
  generateReferenceUi,
  type GenUiAction,
  type GenUiReferenceScenario,
} from '../../agents/genui';
import { GenUiRenderer } from './genui/GenUiRenderer';
import { OPENUI_BROKEN_PROGRAM, OPENUI_HOTEL_PROGRAM } from './genui/openuiPrograms';

/**
 * Opt-in OpenUI renderer (WS-07 amendment, 2027-01-01), lazy-loaded so the
 * OpenUI runtime is a dynamic chunk outside the studio static bundle.
 * Schema v1 above remains the authoritative default.
 */
const OpenUiRenderer = lazy(() =>
  import('./genui/OpenUiRenderer').then((module) => ({ default: module.OpenUiRenderer })),
);

type GenUiRendererMode = 'studio' | 'openui';

/** Deliberately invalid document used by the malformed-schema simulation. */
const BROKEN_DOCUMENT: unknown = {
  schemaVersion: 1,
  id: 'broken-simulation',
  components: [
    { type: 'script', key: 'evil', props: { source: 'alert(1)' } },
    { type: 'text', key: 't', props: { text: 'never rendered' } },
  ],
};

function formatAction(action: GenUiAction): string {
  const target = action.formId ?? action.approvalId ?? action.actionId;
  const values = action.values
    ? `: ${Object.entries(action.values).map(([name, value]) => `${name}=${value}`).join(', ')}`
    : '';
  return `${action.kind} — ${action.label} (${target})${values}`;
}

/**
 * Studio-home host for the generative-UI PoC (Plan 07, WS-07): deterministic
 * reference interfaces (spec §23) rendered through the allowlisted schema,
 * a malformed-schema simulation proving the fallback, and an action log.
 * Simulation only — emitted actions are recorded here and sent nowhere;
 * generated content cannot trigger side effects from this surface.
 */
export function GenUiPanel() {
  const [scenario, setScenario] = useState<GenUiReferenceScenario>('hotel-availability');
  const [mode, setMode] = useState<GenUiRendererMode>('studio');
  const [malformed, setMalformed] = useState(false);
  const [actions, setActions] = useState<GenUiAction[]>([]);

  return (
    <section className="studio-panel studio-genui" aria-label="Generated interface preview">
      <h2 className="type-heading-2">Generated interface</h2>
      <p className="studio-panel-note">
        Simulation: deterministic reference interfaces rendered through the allowlisted
        generative UI schema. Actions are logged below and sent nowhere.
      </p>

      <div className="studio-field">
        <label htmlFor="studio-genui-renderer">Renderer</label>
        <select
          id="studio-genui-renderer"
          value={mode}
          onChange={(event) => setMode(event.target.value as GenUiRendererMode)}
        >
          <option value="studio">Studio schema v1 (authoritative)</option>
          <option value="openui">OpenUI (opt-in PoC)</option>
        </select>
      </div>

      {mode === 'studio' ? (
        <div className="studio-field">
          <label htmlFor="studio-genui-scenario">Scenario</label>
          <select
            id="studio-genui-scenario"
            value={scenario}
            onChange={(event) => setScenario(event.target.value as GenUiReferenceScenario)}
          >
            {GENUI_REFERENCE_SCENARIOS.map((id) => (
              <option key={id} value={id}>{GENUI_SCENARIO_LABELS[id]}</option>
            ))}
          </select>
        </div>
      ) : (
        <p className="studio-panel-note">
          OpenUI PoC: a lazy-loaded alternate renderer over the same approval gate.
          Studio schema v1 remains authoritative; actions are still only logged.
        </p>
      )}

      <div className="studio-field studio-genui-malformed">
        <label>
          <input
            type="checkbox"
            checked={malformed}
            onChange={(event) => setMalformed(event.target.checked)}
          />{' '}
          Simulate malformed schema
        </label>
      </div>

      {mode === 'studio' ? (
        <GenUiRenderer
          document={malformed ? BROKEN_DOCUMENT : generateReferenceUi(scenario)}
          onAction={(action) => setActions((current) => [...current, action])}
        />
      ) : (
        <Suspense fallback={<p role="status">Loading OpenUI renderer…</p>}>
          <OpenUiRenderer
            program={malformed ? OPENUI_BROKEN_PROGRAM : OPENUI_HOTEL_PROGRAM}
            onAction={(action) => setActions((current) => [...current, action])}
          />
        </Suspense>
      )}

      {actions.length > 0 && (
        <div className="studio-genui-log" role="region" aria-label="Action log">
          <h3 className="type-heading-3">Action log</h3>
          <ul>
            {actions.map((action, index) => (
              <li key={index}>{formatAction(action)}</li>
            ))}
          </ul>
          <button type="button" onClick={() => setActions([])}>Clear action log</button>
        </div>
      )}
    </section>
  );
}
