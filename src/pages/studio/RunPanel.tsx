import { useEffect, useRef, useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { ConfirmationCard } from '../../components/ui/chatcn/confirmation-card';
import { RunStatus, type RunStatusValue } from '../../components/ui/chatcn/run-status';
import { Trace, TraceStep, type TraceStatus } from '../../components/ui/chatcn/trace';
import type {
  AgentProfileSummary, ProfileListResponse, ProfileVersionsResponse, ProfileVersionSummary,
  RunDetail, RunErrorCode, RunStatus as AgentRunStatus, RunSummary,
} from '../../agents/apiTypes';
import { AGENT_TEMPLATES } from '../../agents/templates';
import { toolMeta } from '../../agents/toolCatalog';
import { workspaceFetcher, workspaceMutation } from '../workspaceApi';
import { KIND_LABELS } from './OutlineEditor';
import { streamRunEvents } from './streamClient';
import type { AgentDraft } from './useAgentDraft';

interface RunsResponse { ok: boolean; runs: RunSummary[] }
interface RunResponse { ok: boolean; run: RunDetail }

const TERMINAL_RUN_STATUSES: ReadonlySet<AgentRunStatus> = new Set(['succeeded', 'failed', 'cancelled']);

const RUN_STATUS_UI: Record<AgentRunStatus, { value: RunStatusValue; label: string }> = {
  queued: { value: 'idle', label: 'Queued' },
  running: { value: 'running', label: 'Running' },
  waiting_approval: { value: 'waiting', label: 'Waiting for approval' },
  succeeded: { value: 'done', label: 'Succeeded' },
  failed: { value: 'failed', label: 'Failed' },
  cancelled: { value: 'stopped', label: 'Cancelled' },
};

const RUN_ERROR_COPY: Record<RunErrorCode, string> = {
  missing_value: 'A value the workflow needed was missing. Check the run inputs and try again.',
  tool_failed: 'A tool call failed. Check the step details, fix the problem, and run again.',
  model_failed: 'The model step failed. Check the step details, then run again.',
  outcome_unknown: 'This action may have happened; because the result is unknown, it must be checked by hand before you run it again.',
  step_limit: 'The run reached its step limit before finishing.',
  token_limit: 'The run reached its token limit before finishing.',
  approval_expired: 'The approval expired before anyone decided. Start the run again.',
  approval_mismatch: 'The approved details no longer matched the action, so nothing was changed. Review the steps and run again.',
};

function humanizeKey(key: string): string {
  const spaced = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function traceForEvent(
  event: RunDetail['events'][number],
  run: RunDetail,
  draft: AgentDraft,
): { status: TraceStatus; label: string; detail?: string } {
  const node = event.nodeId
    ? draft.manifest.workflow.nodes.find((entry) => entry.id === event.nodeId)
    : undefined;
  const label = node?.label ?? event.nodeId ?? 'Run';
  const kindDetail = node ? KIND_LABELS[node.kind] : undefined;
  switch (event.type) {
    case 'step_started':
      return { status: 'running', label, detail: kindDetail };
    case 'step_finished':
      return { status: 'done', label, detail: kindDetail };
    case 'tool_retry':
      return { status: 'retrying', label, detail: 'Retrying tool call' };
    case 'approval_requested':
      return { status: 'approval-requested', label, detail: 'Waiting for approval' };
    case 'approval_decided': {
      const rejected = event.detail.decision === 'rejected';
      return {
        status: rejected ? 'denied' : 'approval-responded',
        label,
        detail: rejected ? 'Rejected' : 'Approved',
      };
    }
    case 'run_finished':
      return {
        status: run.status === 'failed' ? 'error' : run.status === 'cancelled' ? 'cancelled' : 'done',
        label: 'Run finished',
        detail: RUN_STATUS_UI[run.status].label,
      };
  }
}

interface RunPanelProps {
  draft: AgentDraft;
  agentId: string;
  owner: string;
  run: RunDetail | null;
  runId: string | null;
  onRunIdChange(id: string | null): void;
}

/**
 * Simulation controls and results. Starting a run flushes the autosave first
 * (a failed save means no run starts against a stale draft). The detail poll
 * lives in AgentEditor; while the selected run is active, a live event tail
 * (Plan 06) appends streamed events to the cached detail between polls.
 * This panel owns the input form, approvals, results, and the recent-runs
 * list. Run output renders as plain text, always.
 */
export function RunPanel({ draft, agentId, owner, run, runId, onRunIdChange }: RunPanelProps) {
  const { mutate } = useSWRConfig();
  const runsKey = [`/api/agents/${encodeURIComponent(agentId)}/runs`, owner] as const;
  const runKey = (id: string) => [`/api/agents/${encodeURIComponent(agentId)}/runs/${encodeURIComponent(id)}`, owner] as const;

  const trigger = draft.manifest.workflow.nodes.find((node) => node.kind === 'trigger');
  const inputKeys = trigger?.kind === 'trigger' ? trigger.config.inputKeys : [];
  const template = AGENT_TEMPLATES.find((entry) => entry.manifest.name === draft.manifest.name);

  const [values, setValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    if (template) {
      for (const [key, value] of Object.entries(template.sampleInput)) initial[key] = value;
    }
    return initial;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const { data: runsData } = useSWR<RunsResponse>(runsKey, ([url]) => workspaceFetcher<RunsResponse>(url));
  const runs = runsData?.runs ?? [];

  // Optional profile-version pin (master annex A3): every published profile
  // version across the agent's profiles, flattened into one select.
  const profilesKey = [`/api/agents/${encodeURIComponent(agentId)}/profiles`, owner] as const;
  const { data: profilesData } = useSWR<ProfileListResponse>(profilesKey, ([url]) => workspaceFetcher<ProfileListResponse>(url));
  const [pinOptions, setPinOptions] = useState<{ profile: AgentProfileSummary; version: ProfileVersionSummary }[]>([]);
  const [pinnedVersionId, setPinnedVersionId] = useState('');
  useEffect(() => {
    const profiles = profilesData?.profiles ?? [];
    if (profiles.length === 0) {
      setPinOptions([]);
      return;
    }
    let live = true;
    void Promise.all(profiles.map(async (profile) => {
      const response = await workspaceFetcher<ProfileVersionsResponse>(
        `/api/agents/${encodeURIComponent(agentId)}/profiles/${encodeURIComponent(profile.id)}/versions`,
      );
      return response.versions.map((version) => ({ profile, version }));
    }))
      .then((perProfile) => { if (live) setPinOptions(perProfile.flat()); })
      .catch(() => { if (live) setPinOptions([]); });
    return () => { live = false; };
  }, [profilesData, agentId]);

  // Land on the most recent run once the list loads.
  useEffect(() => {
    if (runId || runs.length === 0) return;
    const latest = runs.reduce((best, entry) => (entry.startedAt > best.startedAt ? entry : best));
    onRunIdChange(latest.id);
  }, [runId, runs, onRunIdChange]);

  // Live event tail (Plan 06): while the selected run is active, streamed
  // events append to the cached detail (seq-deduped, append-only) so the
  // trace updates between the parent's polls; `complete` revalidates the
  // detail (final status/output) and the runs list. The boolean dep keeps
  // status flips queued→running→waiting from restarting the tail; run/agent
  // switches and terminal runs abort it.
  const hasActiveRun = run !== null && !TERMINAL_RUN_STATUSES.has(run.status);
  const tailStartedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!runId || !hasActiveRun) return;
    if (tailStartedForRef.current === runId) return;
    tailStartedForRef.current = runId;
    const controller = new AbortController();
    let live = true;
    const detailKey = [`/api/agents/${encodeURIComponent(agentId)}/runs/${encodeURIComponent(runId)}`, owner] as const;
    streamRunEvents(agentId, runId, {
      onEvent: (event) => {
        if (!live || event.type !== 'event') return;
        const row = event.event as unknown as RunDetail['events'][number];
        void mutate(detailKey, (current: RunResponse | undefined) => {
          if (!current) return current;
          if (current.run.events.some((existing) => existing.seq === row.seq)) return current;
          return { ...current, run: { ...current.run, events: [...current.run.events, row] } };
        }, { revalidate: false });
      },
    }, controller.signal)
      .then((status) => {
        if (!live || !status) return;
        void mutate(detailKey);
        void mutate(runsKey);
      })
      .catch(() => undefined); // Tail failure: the poll remains the fallback.
    return () => {
      live = false;
      controller.abort();
      if (tailStartedForRef.current === runId) tailStartedForRef.current = null;
    };
    // runsKey is rebuilt per render; its inputs (agentId, owner) are deps.
  }, [agentId, hasActiveRun, mutate, owner, runId]);

  async function startRun() {
    setBusy(true);
    setError('');
    try {
      const flushed = await draft.save.flush();
      if (!flushed) {
        setError('Your changes could not be saved, so the run was not started.');
        return;
      }
      const input: Record<string, string> = {};
      for (const key of inputKeys) input[key] = values[key] ?? '';
      const response = await workspaceMutation<RunResponse>(`/api/agents/${encodeURIComponent(agentId)}/runs`, 'POST', {
        input,
        ...(pinnedVersionId ? { profileVersionId: pinnedVersionId } : {}),
        // Fresh key per click: a double-submit or retried request replays
        // the original run server-side instead of starting a second one.
        idempotencyKey: crypto.randomUUID(),
      });
      onRunIdChange(response.run.id);
      await mutate(runKey(response.run.id), { ok: true, run: response.run }, { revalidate: false });
      void mutate(runsKey);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The run could not be started.');
    } finally {
      setBusy(false);
    }
  }

  async function postDecision(decision: 'approved' | 'rejected') {
    if (!run?.approval) return;
    const response = await workspaceMutation<RunResponse>(
      `/api/agents/${encodeURIComponent(agentId)}/runs/${encodeURIComponent(run.id)}/approvals/${encodeURIComponent(run.approval.id)}`,
      'POST',
      { decision },
    );
    await mutate(runKey(run.id), { ok: true, run: response.run }, { revalidate: false });
    void mutate(runsKey);
  }

  async function cancelRun() {
    if (!run) return;
    setError('');
    try {
      const response = await workspaceMutation<RunResponse>(
        `/api/agents/${encodeURIComponent(agentId)}/runs/${encodeURIComponent(run.id)}/cancel`,
        'POST',
        {},
      );
      await mutate(runKey(run.id), { ok: true, run: response.run }, { revalidate: false });
      void mutate(runsKey);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The run could not be cancelled.');
    }
  }

  const approvalNode = run?.approval
    ? draft.manifest.workflow.nodes.find((node) => node.id === run.approval?.nodeId)
    : undefined;
  const approvalTitle = approvalNode?.kind === 'tool'
    ? toolMeta(approvalNode.config.toolId)?.title ?? approvalNode.label
    : approvalNode?.label ?? 'Approval';
  const runActive = run && (run.status === 'queued' || run.status === 'running' || run.status === 'waiting_approval');

  return (
    <section className="studio-panel" aria-label="Run">
      <h2 className="type-heading-2">Run</h2>
      <p className="studio-simulation-notice">Simulation: no model or live service is connected.</p>

      <div className="studio-run-form">
        {inputKeys.map((key) => (
          <div key={key} className="studio-field">
            <label htmlFor={`studio-run-input-${key}`}>{humanizeKey(key)}</label>
            <input
              id={`studio-run-input-${key}`}
              type="text"
              value={values[key] ?? ''}
              onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))}
            />
          </div>
        ))}
        {pinOptions.length > 0 && (
          <div className="studio-field">
            <label htmlFor="studio-run-profile-version">Profile version</label>
            <select
              id="studio-run-profile-version"
              value={pinnedVersionId}
              onChange={(event) => setPinnedVersionId(event.target.value)}
            >
              <option value="">No profile pin</option>
              {pinOptions.map(({ profile, version }) => (
                <option key={version.id} value={version.id}>
                  {profile.name} v{version.version}
                </option>
              ))}
            </select>
          </div>
        )}
        <button type="button" id="studio-start-run-button" className="studio-run-start" disabled={busy} onClick={() => void startRun()}>
          {busy ? 'Starting…' : 'Start run'}
        </button>
      </div>

      {error && <p className="studio-op-error" role="alert">{error}</p>}

      <div className="studio-run-status" role="status" aria-label="Run status">
        {run ? (
          <RunStatus
            status={RUN_STATUS_UI[run.status].value}
            label={RUN_STATUS_UI[run.status].label}
            startedAt={Date.parse(run.startedAt)}
          />
        ) : (
          <span>No run selected</span>
        )}
      </div>

      {run?.profileVersionId && (
        <p className="studio-run-pin" role="status">
          Pinned to an immutable profile version
          {run.manifestDigest ? <> · manifest digest <code>{run.manifestDigest.slice(0, 12)}…</code></> : null}
          {' '}— this run executes exactly that snapshot.
        </p>
      )}

      {run?.approval && run.status === 'waiting_approval' && (
        <ConfirmationCard
          key={run.approval.id}
          title={approvalTitle}
          description={run.approval.summary}
          note={`Expires at ${new Date(run.approval.expiresAt).toLocaleString()}. Approving runs the step as described.`}
          confirmLabel="Approve"
          cancelLabel="Reject"
          expiresAt={Date.parse(run.approval.expiresAt)}
          armDelayMs={0}
          onConfirm={async () => { await postDecision('approved'); return {}; }}
          onCancel={() => {
            void postDecision('rejected').catch((caught) => {
              setError(caught instanceof Error ? caught.message : 'The decision could not be saved.');
            });
          }}
        />
      )}

      {runActive && (
        <button type="button" className="studio-run-cancel" onClick={() => void cancelRun()}>
          Cancel run
        </button>
      )}

      {run?.errorCode && (
        <p className="studio-run-error">
          <strong>{RUN_ERROR_COPY[run.errorCode]}</strong>
          {run.errorMessage ? <span> {run.errorMessage}</span> : null}
        </p>
      )}

      {run?.output && (
        <div className="studio-run-output-block">
          <h3 className="type-heading-3">Output</h3>
          <p className="studio-run-output">{run.output}</p>
        </div>
      )}

      {run && run.events.length > 0 && (
        <Trace aria-label="Run events">
          {[...run.events].sort((a, b) => a.seq - b.seq).map((event) => {
            const traced = traceForEvent(event, run, draft);
            return (
              <TraceStep
                key={event.seq}
                status={traced.status}
                label={traced.label}
                detail={traced.detail}
              />
            );
          })}
        </Trace>
      )}

      {runs.length > 0 && (
        <div className="studio-run-history">
          <h3 className="type-heading-3">Recent runs</h3>
          <ul className="studio-run-list">
            {runs.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  aria-label={`Show run from ${new Date(entry.startedAt).toLocaleString()}`}
                  aria-pressed={entry.id === runId}
                  onClick={() => onRunIdChange(entry.id)}
                >
                  {new Date(entry.startedAt).toLocaleString()} · {RUN_STATUS_UI[entry.status].label}
                  {entry.profileVersionId ? <span className="studio-run-pin-badge"> · pinned</span> : null}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
