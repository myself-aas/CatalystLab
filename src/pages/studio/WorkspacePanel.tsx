import { useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import type {
  UsageMetersResponse, WorkspaceMemberResponse, WorkspaceMembersResponse,
  WorkspaceRoleSummary, WorkspaceSummaryResponse,
} from '../../agents/apiTypes';
import {
  supabaseAuthorizationHeader, workspaceFetcher, workspaceMutation,
} from '../workspaceApi';

function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Workspace request failed.';
}

/**
 * Workspace administration (D14): cross-agent aggregation computed from
 * the run ledgers, usage meters (token counts — never currency, since
 * no rate card is configured), and owner-only member administration.
 * Shown for one concrete workspace from the studio home selector.
 */
export function WorkspacePanel({
  workspaceId, owner, role,
}: { workspaceId: string; owner: string; role: WorkspaceRoleSummary }) {
  const { mutate } = useSWRConfig();
  const base = `/api/agents/workspaces/${encodeURIComponent(workspaceId)}`;
  const summaryKey = [`${base}/observability`, owner] as const;
  const metersKey = [`${base}/usage-meters`, owner] as const;
  const membersKey = [`${base}/members`, owner] as const;
  const { data: summaryData } = useSWR<WorkspaceSummaryResponse>(
    summaryKey, ([url]) => workspaceFetcher<WorkspaceSummaryResponse>(url),
  );
  const { data: metersData } = useSWR<UsageMetersResponse>(
    metersKey, ([url]) => workspaceFetcher<UsageMetersResponse>(url),
  );
  const { data: membersData } = useSWR<WorkspaceMembersResponse>(
    membersKey, ([url]) => workspaceFetcher<WorkspaceMembersResponse>(url),
  );
  const summary = summaryData?.summary ?? null;
  const meters = metersData?.meters ?? null;
  const members = membersData?.members ?? [];
  const isOwner = role === 'owner';
  const canExport = role === 'owner' || role === 'editor';

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newUserId, setNewUserId] = useState('');
  const [newRole, setNewRole] = useState<WorkspaceRoleSummary>('viewer');

  const refresh = async () => {
    await mutate(membersKey);
    await mutate(summaryKey);
    await mutate(metersKey);
  };

  const runBusy = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  };

  const addMember = () => runBusy(async () => {
    const targetUserId = newUserId.trim();
    if (!targetUserId) throw new Error('Enter the user id to add.');
    await workspaceMutation<WorkspaceMemberResponse>(`${base}/members`, 'POST', {
      userId: targetUserId,
      role: newRole,
    });
    setNewUserId('');
    setNotice('Member added to this workspace.');
    await refresh();
  });

  const changeRole = (userId: string, nextRole: WorkspaceRoleSummary) => runBusy(async () => {
    await workspaceMutation<WorkspaceMemberResponse>(
      `${base}/members/${encodeURIComponent(userId)}`, 'PATCH', { role: nextRole },
    );
    setNotice('Member role updated.');
    await refresh();
  });

  const removeMember = (userId: string) => runBusy(async () => {
    await workspaceMutation<{ ok: boolean }>(
      `${base}/members/${encodeURIComponent(userId)}`, 'DELETE', {},
    );
    setNotice('Member removed from this workspace.');
    await refresh();
  });

  const downloadCsv = () => runBusy(async () => {
    const response = await fetch(`${base}/usage-meters?format=csv`, {
      headers: await supabaseAuthorizationHeader(),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(typeof body.error === 'string' ? body.error : 'Meter export failed.');
    }
    const text = await response.text();
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'usage-meters.csv';
    anchor.click();
    URL.revokeObjectURL(url);
    setNotice('Usage meter CSV downloaded.');
  });

  return (
    <section className="studio-panel" aria-label="Workspace administration">
      <h2 className="type-heading-2">Workspace</h2>
      {notice && <p className="studio-panel-note" role="status">{notice}</p>}
      {error && <p className="studio-panel-error" role="alert">{error}</p>}
      <p className="studio-panel-note">
        Aggregates span every agent in this workspace and are computed from the run
        ledgers. Tokens are reported as counts, not currency — no rate card is configured.
      </p>

      {summary ? (
        <ul className="studio-obs-metrics">
          <li><span>Agents</span><strong>{summary.agents}</strong></li>
          <li><span>Members</span><strong>{summary.members}</strong></li>
          <li><span>Runs (24h)</span><strong>{summary.runs.started}</strong></li>
          <li><span>Error rate</span><strong>{formatPercent(summary.runs.errorRate)}</strong></li>
          <li><span>Tokens (24h)</span><strong>{summary.tokens.total}</strong></li>
          <li><span>Tool failures</span><strong>{formatPercent(summary.tools.failureRate)}</strong></li>
          <li><span>Deployments (24h)</span><strong>{summary.deployments.jobs}</strong></li>
        </ul>
      ) : (
        <p className="studio-panel-note">Loading workspace summary…</p>
      )}

      {meters && (
        <>
          <ul className="studio-obs-metrics">
            <li><span>Meter window</span><strong>{meters.windowDays} days</strong></li>
            <li><span>Finished runs</span><strong>{meters.totals.finishedRuns}</strong></li>
            <li><span>Tokens</span><strong>{meters.totals.tokens}</strong></li>
            <li><span>Tool calls</span><strong>{meters.totals.toolCalls}</strong></li>
            <li><span>Deployments</span><strong>{meters.totals.deployments}</strong></li>
            <li><span>Evaluation runs</span><strong>{meters.totals.evaluationRuns}</strong></li>
          </ul>
          {meters.perAgent.length > 0 && (
            <ul className="studio-obs-alerts">
              {meters.perAgent.map((entry) => (
                <li key={entry.agentId} className="studio-obs-alert">
                  <span>
                    <strong>{entry.agentName}</strong> · {entry.runs} runs · {entry.tokens} tokens ·{' '}
                    {entry.toolCalls} tool calls · {entry.deployments} deployments
                  </span>
                </li>
              ))}
            </ul>
          )}
          {canExport ? (
            <div className="studio-obs-actions">
              <button type="button" className="studio-publish-button" disabled={busy} onClick={() => void downloadCsv()}>
                Download meter CSV
              </button>
            </div>
          ) : (
            <p className="studio-panel-note">Meter CSV export requires an editor or owner role.</p>
          )}
        </>
      )}

      <h3 className="type-heading-3">Members</h3>
      {members.length > 0 ? (
        <ul className="studio-obs-alerts">
          {members.map((member) => (
            <li key={member.userId} className="studio-obs-alert">
              <span>
                <strong>{member.userId}</strong> · {member.role}
              </span>
              {isOwner && (
                <>
                  <label>
                    Role for {member.userId}
                    <select
                      aria-label={`Role for ${member.userId}`}
                      value={member.role}
                      disabled={busy}
                      onChange={(event) => void changeRole(member.userId, event.target.value as WorkspaceRoleSummary)}
                    >
                      <option value="owner">owner</option>
                      <option value="editor">editor</option>
                      <option value="viewer">viewer</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    className="studio-publish-button"
                    disabled={busy}
                    onClick={() => void removeMember(member.userId)}
                  >
                    Remove {member.userId}
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="studio-panel-note">Loading members…</p>
      )}

      {isOwner && (
        <form
          className="studio-obs-form"
          onSubmit={(event) => {
            event.preventDefault();
            void addMember();
          }}
        >
          <label>
            Member user id
            <input
              type="text"
              value={newUserId}
              onChange={(event) => setNewUserId(event.target.value)}
              placeholder="user id"
              autoComplete="off"
            />
          </label>
          <label>
            Role
            <select
              value={newRole}
              onChange={(event) => setNewRole(event.target.value as WorkspaceRoleSummary)}
            >
              <option value="viewer">viewer</option>
              <option value="editor">editor</option>
              <option value="owner">owner</option>
            </select>
          </label>
          <button type="submit" className="studio-publish-button" disabled={busy}>
            Add member
          </button>
        </form>
      )}
      {!isOwner && (
        <p className="studio-panel-note">Only workspace owners can change membership.</p>
      )}
    </section>
  );
}
