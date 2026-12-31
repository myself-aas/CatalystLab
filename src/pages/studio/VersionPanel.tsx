import { useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import type { AgentVersionSummary } from '../../agents/apiTypes';
import { diffManifests } from '../../agents/diff';
import { workspaceFetcher, workspaceMutation } from '../workspaceApi';
import type { AgentDraft } from './useAgentDraft';

interface VersionsResponse { ok: boolean; versions: AgentVersionSummary[] }
interface PublishResponse { ok: boolean; version: number }

const CHANGE_VERBS: Record<string, string> = { added: 'added', removed: 'removed', changed: 'changed' };

/**
 * Published versions: diff-then-confirm publish, and restore through the
 * Task 8 route. Publish is disabled while the draft carries issues (the
 * issue list beside this panel says why) and always posts the revision the
 * autosave has actually saved.
 */
export function VersionPanel({ draft, agentId, owner }: { draft: AgentDraft; agentId: string; owner: string }) {
  const { mutate } = useSWRConfig();
  const versionsKey = [`/api/agents/${encodeURIComponent(agentId)}/versions`, owner] as const;
  const { data } = useSWR<VersionsResponse>(versionsKey, ([url]) => workspaceFetcher<VersionsResponse>(url));
  const versions = data?.versions ?? [];
  const latest = versions.reduce<AgentVersionSummary | null>(
    (best, entry) => (!best || entry.version > best.version ? entry : best),
    null,
  );
  const changes = latest ? diffManifests(latest.manifest, draft.manifest) : [];

  const [confirmingPublish, setConfirmingPublish] = useState(false);
  const [restoringVersion, setRestoringVersion] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const publishDisabled = busy || !data || draft.issues.length > 0 || draft.save.conflict;

  async function flushOrReport(): Promise<boolean> {
    const flushed = await draft.save.flush();
    if (!flushed) setError('Save your changes before publishing.');
    return flushed;
  }

  async function publish() {
    setBusy(true);
    setError('');
    try {
      if (!(await flushOrReport())) return;
      const response = await workspaceMutation<PublishResponse>(
        `/api/agents/${encodeURIComponent(agentId)}/publish`,
        'POST',
        { revision: draft.save.getRevision() },
      );
      setConfirmingPublish(false);
      setNotice(`Version ${response.version} published.`);
      await mutate(versionsKey);
      void mutate(['/api/agents', owner]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'This version could not be published.');
    } finally {
      setBusy(false);
    }
  }

  async function restore(version: number) {
    setBusy(true);
    setError('');
    try {
      if (!(await flushOrReport())) return;
      await workspaceMutation(
        `/api/agents/${encodeURIComponent(agentId)}/versions/${version}/restore`,
        'POST',
        { expectedRevision: draft.save.getRevision() },
      );
      await draft.reloadFromServer();
      setRestoringVersion(null);
      setNotice(`Version ${version} restored as the current draft.`);
      void mutate(['/api/agents', owner]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'That version could not be restored.');
    } finally {
      setBusy(false);
    }
  }

  const ordered = [...versions].sort((a, b) => b.version - a.version);

  return (
    <section className="studio-panel" aria-label="Versions">
      <h2 className="type-heading-2">Versions</h2>
      {notice && <p className="studio-panel-note" role="status">{notice}</p>}
      {error && <p className="studio-panel-error" role="alert">{error}</p>}
      <p className="studio-panel-note">
        {latest ? `Version ${latest.version} is published.` : 'Nothing published yet.'}
      </p>

      <button type="button" id="studio-publish-button" className="studio-publish-button" disabled={publishDisabled} onClick={() => setConfirmingPublish(true)}>
        Publish version
      </button>

      {confirmingPublish && (
        <div className="studio-confirm-box" role="group" aria-label="Confirm publishing">
          {latest ? (
            changes.length > 0 ? (
              <ul className="studio-change-list">
                {changes.map((change) => (
                  <li key={`${change.path}-${change.kind}`}>
                    <code>{change.path}</code> {CHANGE_VERBS[change.kind] ?? change.kind}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="studio-panel-note">No changes since version {latest.version}.</p>
            )
          ) : (
            <p className="studio-panel-note">Publishing creates version 1.</p>
          )}
          <div className="studio-confirm-actions">
            <button type="button" disabled={busy} onClick={() => void publish()}>Publish</button>
            <button type="button" disabled={busy} onClick={() => setConfirmingPublish(false)}>Cancel</button>
          </div>
        </div>
      )}

      {ordered.length > 0 && (
        <ul className="studio-version-list">
          {ordered.map((entry) => (
            <li key={entry.version}>
              <span>Version {entry.version} · {new Date(entry.publishedAt).toLocaleDateString()}</span>
              {restoringVersion === entry.version ? (
                <span className="studio-restore-confirm" role="group" aria-label={`Confirm restoring version ${entry.version}`}>
                  <button type="button" disabled={busy} onClick={() => void restore(entry.version)}>Restore version</button>
                  <button type="button" disabled={busy} onClick={() => setRestoringVersion(null)}>Cancel</button>
                </span>
              ) : (
                <button type="button" aria-label={`Restore version ${entry.version}`} disabled={busy} onClick={() => setRestoringVersion(entry.version)}>
                  Restore
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
