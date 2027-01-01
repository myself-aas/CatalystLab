import { useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import type {
  AgentProfileSummary, AgentVersionSummary, DeploymentCredentialKind, DeploymentCredentialResponse,
  DeploymentCredentialsResponse, DeploymentDetailResponse, DeploymentJobState,
  DeploymentListResponse, DeploymentReconcileResponse, DeploymentResponse,
  DeploymentTargetKind, ProfileListResponse, ProfileVersionsResponse,
} from '../../agents/apiTypes';
import { workspaceFetcher, workspaceMutation } from '../workspaceApi';

interface VersionsResponse { ok: boolean; versions: AgentVersionSummary[] }

const KIND_LABELS: Record<DeploymentTargetKind, string> = {
  website_widget: 'Website widget',
  rest_webhook: 'REST webhook',
  docker: 'Docker',
};

const STATE_LABELS: Record<DeploymentJobState, string> = {
  planned: 'Planned',
  applying: 'Applying',
  verifying: 'Verifying',
  active: 'Active',
  failed: 'Failed',
  rolled_back: 'Rolled back',
  uninstalled: 'Uninstalled',
  superseded: 'Superseded',
};

function newIdempotencyKey(): string {
  const cryptoObject = globalThis.crypto;
  if (cryptoObject && typeof cryptoObject.randomUUID === 'function') {
    return cryptoObject.randomUUID();
  }
  return `deploy-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Deployment control-plane panel (Plan 08, WS-09 mock core): create a
 * plan bound to a published version, approve it, apply it (the server
 * marks it Active only after its own checks pass), then roll back,
 * uninstall, or reconcile. Everything here is simulation: artifacts are
 * descriptors and snippets, never live installs.
 */
export function DeployPanel({ agentId, owner }: { agentId: string; owner: string }) {
  const { mutate } = useSWRConfig();
  const encodedAgentId = encodeURIComponent(agentId);
  const deploymentsKey = [`/api/agents/${encodedAgentId}/deployments`, owner] as const;
  const versionsKey = [`/api/agents/${encodedAgentId}/versions`, owner] as const;
  const { data: deploymentsData } = useSWR<DeploymentListResponse>(
    deploymentsKey, ([url]) => workspaceFetcher<DeploymentListResponse>(url),
  );
  const { data: versionsData } = useSWR<VersionsResponse>(
    versionsKey, ([url]) => workspaceFetcher<VersionsResponse>(url),
  );
  const deployments = deploymentsData?.deployments ?? [];
  const versions = versionsData?.versions ?? [];

  const [targetKind, setTargetKind] = useState<DeploymentTargetKind>('website_widget');
  const [version, setVersion] = useState<number | ''>('');
  const [profileId, setProfileId] = useState('');
  const [profileVersionId, setProfileVersionId] = useState('');
  const [origin, setOrigin] = useState('');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [image, setImage] = useState('');
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // D9: sealed deployment credentials. Values are sealed server-side on
  // create and never returned; plans carry only credentialRefs (ids),
  // which the plan hash binds and the apply step resolves.
  const credentialsKey = ['/api/agents/deployment-credentials', owner] as const;
  const { data: credentialsData } = useSWR<DeploymentCredentialsResponse>(
    credentialsKey, ([url]) => workspaceFetcher<DeploymentCredentialsResponse>(url),
  );
  const credentials = credentialsData?.credentials ?? [];
  const [credentialLabel, setCredentialLabel] = useState('');
  const [credentialKind, setCredentialKind] = useState<DeploymentCredentialKind>('api_key');
  const [credentialSecret, setCredentialSecret] = useState('');
  const [attachedCredentialIds, setAttachedCredentialIds] = useState<string[]>([]);
  const [credentialBusy, setCredentialBusy] = useState(false);

  const detailKey = selectedJobId
    ? [`/api/agents/${encodedAgentId}/deployments/${encodeURIComponent(selectedJobId)}`, owner] as const
    : null;
  const { data: detailData } = useSWR<DeploymentDetailResponse>(
    detailKey, ([url]) => workspaceFetcher<DeploymentDetailResponse>(url),
  );
  const detail = detailData?.deployment ?? null;

  // Execution profile pin (D3): optional profile + one of its immutable
  // versions; the server re-validates ownership before planning.
  const profilesKey = [`/api/agents/${encodedAgentId}/profiles`, owner] as const;
  const { data: profilesData } = useSWR<ProfileListResponse>(
    profilesKey, ([url]) => workspaceFetcher<ProfileListResponse>(url),
  );
  const profiles: AgentProfileSummary[] = profilesData?.profiles ?? [];
  const selectedProfile = profiles.find((entry) => entry.id === profileId) ?? null;
  const profileVersionsKey = selectedProfile
    ? [`/api/agents/${encodedAgentId}/profiles/${encodeURIComponent(selectedProfile.id)}/versions`, owner] as const
    : null;
  const { data: profileVersionsData } = useSWR<ProfileVersionsResponse>(
    profileVersionsKey, ([url]) => workspaceFetcher<ProfileVersionsResponse>(url),
  );
  const profileVersions = profileVersionsData?.versions ?? [];
  const effectiveProfileVersionId = profileVersionId
    || selectedProfile?.latestVersionId
    || profileVersions[profileVersions.length - 1]?.id
    || '';

  const createDisabled = busy || !versionsData || versions.length === 0
    || (!!selectedProfile && !effectiveProfileVersionId);

  async function refreshDetailAndList() {
    await mutate(deploymentsKey);
    if (detailKey) await mutate(detailKey);
  }

  async function createPlan() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const targetConfig: Record<string, unknown> = {};
      if (targetKind === 'website_widget' && origin.trim()) targetConfig['origin'] = origin.trim();
      if (targetKind === 'rest_webhook') targetConfig['endpointUrl'] = endpointUrl.trim();
      if (targetKind === 'docker') targetConfig['image'] = image.trim();
      if (attachedCredentialIds.length > 0) {
        targetConfig['credentialRefs'] = Object.fromEntries(
          attachedCredentialIds.map((id, index) => [`credential${index + 1}`, id]),
        );
      }
      const body: Record<string, unknown> = {
        targetKind,
        targetConfig,
        idempotencyKey: newIdempotencyKey(),
      };
      if (version !== '') body['version'] = version;
      if (selectedProfile && effectiveProfileVersionId) body['profileVersionId'] = effectiveProfileVersionId;
      const response = await workspaceMutation<DeploymentResponse>(
        `/api/agents/${encodedAgentId}/deployments`, 'POST', body,
      );
      setSelectedJobId(response.deployment.id);
      setNotice('Deployment plan created (simulated).');
      await mutate(deploymentsKey);
      await mutate([`/api/agents/${encodedAgentId}/deployments/${encodeURIComponent(response.deployment.id)}`, owner]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'This deployment plan could not be created.');
    } finally {
      setBusy(false);
    }
  }

  function toggleAttachedCredential(credentialId: string): void {
    setAttachedCredentialIds((current) => current.includes(credentialId)
      ? current.filter((id) => id !== credentialId)
      : [...current, credentialId]);
  }

  async function createCredential(): Promise<void> {
    const label = credentialLabel.trim();
    if (!label || !credentialSecret) return;
    setCredentialBusy(true);
    setError('');
    setNotice('');
    try {
      await workspaceMutation<DeploymentCredentialResponse>(
        '/api/agents/deployment-credentials', 'POST',
        { label, kind: credentialKind, secret: credentialSecret },
      );
      setCredentialLabel('');
      setCredentialSecret('');
      setNotice('Credential stored (sealed). Attach it to a plan to reference it at apply time.');
      await mutate(credentialsKey);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'This credential could not be stored.');
    } finally {
      setCredentialBusy(false);
    }
  }

  async function deleteCredential(credentialId: string): Promise<void> {
    setCredentialBusy(true);
    setError('');
    try {
      await workspaceMutation<{ ok: boolean }>(
        `/api/agents/deployment-credentials/${encodeURIComponent(credentialId)}`, 'DELETE', {},
      );
      setAttachedCredentialIds((current) => current.filter((id) => id !== credentialId));
      await mutate(credentialsKey);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'This credential could not be deleted.');
    } finally {
      setCredentialBusy(false);
    }
  }

  async function runAction(
    action: 'approve' | 'apply' | 'rollback' | 'uninstall' | 'reconcile',
    body: Record<string, unknown> = {},
  ) {
    if (!selectedJobId) return;
    setBusy(true);
    setError('');
    try {
      const url = `/api/agents/${encodedAgentId}/deployments/${encodeURIComponent(selectedJobId)}/${action}`;
      if (action === 'reconcile') {
        const response = await workspaceMutation<DeploymentReconcileResponse>(url, 'POST', body);
        const report = response.reconcile;
        setNotice(report.inSync
          ? 'Reconcile: the installation matches the plan.'
          : `Reconcile drift: ${report.drift.join('; ')}`);
      } else {
        await workspaceMutation<DeploymentDetailResponse>(url, 'POST', body);
        setNotice(action === 'approve'
          ? 'Approval recorded for this plan.'
          : action === 'apply'
            ? 'Deployment applied (simulated).'
            : action === 'rollback'
              ? 'Release rolled back (simulated).'
              : 'Release uninstalled (simulated).');
      }
      await refreshDetailAndList();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'This deployment action could not be completed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="studio-panel" aria-label="Deployments">
      <h2 className="type-heading-2">Deployments</h2>
      {notice && <p className="studio-panel-note" role="status">{notice}</p>}
      {error && <p className="studio-panel-error" role="alert">{error}</p>}
      <p className="studio-panel-note">
        Deployments here are simulated: plans produce descriptors and snippets, and nothing is
        installed on any external system. A release becomes Active only after its own checks pass.
      </p>
      {versionsData && versions.length === 0 && (
        <p className="studio-panel-note">
          Publish an agent version before creating a deployment plan.
        </p>
      )}

      <div className="studio-deploy-form" aria-label="Deployment credentials">
        <p className="studio-panel-note">
          <strong>Deployment credentials.</strong>
          {' '}
          Values are sealed server-side and never shown again. Plans reference credentials by
          id; the values are resolved only when the plan is applied.
        </p>
        {credentials.length > 0 && (
          <ul className="studio-version-list">
            {credentials.map((credential) => (
              <li key={credential.id}>
                <span>{`${credential.label} · ${credential.kind}`}</span>
                <button
                  type="button"
                  disabled={credentialBusy}
                  onClick={() => { void deleteCredential(credential.id); }}
                >
                  Delete credential
                </button>
              </li>
            ))}
          </ul>
        )}
        <label>
          Credential label
          <input
            aria-label="Credential label"
            value={credentialLabel}
            onChange={(event) => setCredentialLabel(event.target.value)}
            placeholder="e.g. Docker Hub token"
          />
        </label>
        <label>
          Credential kind
          <select
            aria-label="Credential kind"
            value={credentialKind}
            onChange={(event) => setCredentialKind(event.target.value as DeploymentCredentialKind)}
          >
            <option value="api_key">API key</option>
            <option value="registry_token">Registry token</option>
            <option value="webhook_signing_key">Webhook signing key</option>
            <option value="basic_auth">Basic auth</option>
            <option value="custom">Custom</option>
          </select>
        </label>
        <label>
          Credential secret
          <input
            aria-label="Credential secret"
            type="password"
            autoComplete="off"
            value={credentialSecret}
            onChange={(event) => setCredentialSecret(event.target.value)}
          />
        </label>
        <button
          type="button"
          disabled={credentialBusy || !credentialLabel.trim() || !credentialSecret}
          onClick={() => { void createCredential(); }}
        >
          Store credential
        </button>
      </div>

      <div className="studio-deploy-form">
        <label>
          Deployment target
          <select
            aria-label="Deployment target"
            value={targetKind}
            onChange={(event) => setTargetKind(event.target.value as DeploymentTargetKind)}
          >
            <option value="website_widget">Website widget</option>
            <option value="rest_webhook">REST webhook</option>
            <option value="docker">Docker</option>
          </select>
        </label>
        <label>
          Agent version
          <select
            aria-label="Agent version"
            value={version}
            onChange={(event) => setVersion(event.target.value === '' ? '' : Number(event.target.value))}
          >
            <option value="">Latest published</option>
            {[...versions].sort((a, b) => b.version - a.version).map((entry) => (
              <option key={entry.version} value={entry.version}>
                Version {entry.version}
              </option>
            ))}
          </select>
        </label>
        <label>
          Execution profile (optional)
          <select
            aria-label="Execution profile"
            value={profileId}
            onChange={(event) => { setProfileId(event.target.value); setProfileVersionId(''); }}
          >
            <option value="">No profile pin</option>
            {profiles.map((entry) => (
              <option key={entry.id} value={entry.id}>{entry.name}</option>
            ))}
          </select>
        </label>
        {selectedProfile && (
          <label>
            Profile version
            <select
              aria-label="Profile version"
              value={effectiveProfileVersionId}
              onChange={(event) => setProfileVersionId(event.target.value)}
            >
              {[...profileVersions].sort((a, b) => b.version - a.version).map((entry) => (
                <option key={entry.id} value={entry.id}>
                  v{entry.version} · agent v{entry.agentVersion} · {entry.workerType}
                </option>
              ))}
            </select>
          </label>
        )}
        {targetKind === 'website_widget' && (
          <label>
            Website origin (optional)
            <input
              aria-label="Website origin (optional)"
              value={origin}
              placeholder="https://shop.example.com"
              onChange={(event) => setOrigin(event.target.value)}
            />
          </label>
        )}
        {targetKind === 'rest_webhook' && (
          <label>
            Endpoint URL
            <input
              aria-label="Endpoint URL"
              value={endpointUrl}
              placeholder="https://hooks.example.com/agent"
              onChange={(event) => setEndpointUrl(event.target.value)}
            />
          </label>
        )}
        {targetKind === 'docker' && (
          <label>
            Docker image
            <input
              aria-label="Docker image"
              value={image}
              placeholder="ghcr.io/acme/agent:1"
              onChange={(event) => setImage(event.target.value)}
            />
          </label>
        )}
        {credentials.length > 0 && (
          <fieldset>
            <legend>Attach credentials at apply (optional)</legend>
            {credentials.map((credential) => (
              <label key={credential.id} className="studio-compare-toggle">
                <input
                  type="checkbox"
                  aria-label={`Attach ${credential.label}`}
                  checked={attachedCredentialIds.includes(credential.id)}
                  onChange={() => toggleAttachedCredential(credential.id)}
                />
                {`${credential.label} (${credential.kind})`}
              </label>
            ))}
          </fieldset>
        )}
        <button
          type="button"
          className="studio-publish-button"
          disabled={createDisabled}
          onClick={() => void createPlan()}
        >
          Create deployment plan
        </button>
      </div>

      {deployments.length > 0 && (
        <ul className="studio-version-list">
          {deployments.map((item) => (
            <li key={item.job.id}>
              <span>
                {KIND_LABELS[item.job.targetKind]} · v{item.job.version} · {STATE_LABELS[item.job.state]}
              </span>
              <button
                type="button"
                aria-label={`View ${KIND_LABELS[item.job.targetKind]} version ${item.job.version} deployment`}
                disabled={busy}
                onClick={() => setSelectedJobId(item.job.id)}
              >
                Details
              </button>
            </li>
          ))}
        </ul>
      )}

      {detail && (
        <div className="studio-deploy-detail" aria-label="Deployment detail">
          <p className="studio-deploy-state">
            State: <strong>{STATE_LABELS[detail.job.state]}</strong>
          </p>
          <p className="studio-panel-note">
            {KIND_LABELS[detail.job.targetKind]} · version {detail.job.version} · plan hash{' '}
            <code className="studio-deploy-hash">{detail.job.planHash}</code>
          </p>
          {detail.job.profileVersionId && (
            <p className="studio-panel-note" role="status">
              Pinned profile version{' '}
              <code>{detail.job.profileVersionId.slice(0, 12)}…</code>
              {detail.job.manifestDigest ? <> · manifest digest <code>{detail.job.manifestDigest.slice(0, 12)}…</code></> : null}
              {' '}— this release executes exactly that snapshot.
            </p>
          )}
          <ul className="studio-deploy-steps">
            {detail.steps.map((step) => (
              <li key={step.id}>
                {step.kind} · {step.state}{step.detail ? ` — ${step.detail}` : ''}
              </li>
            ))}
          </ul>
          {detail.approvals.length > 0 && (
            <ul className="studio-deploy-steps">
              {detail.approvals.map((approval) => (
                <li key={approval.id}>
                  {approval.decision} · bound to this plan · expires {new Date(approval.expiresAt).toLocaleString()}
                </li>
              ))}
            </ul>
          )}
          {detail.installation && (
            <p className="studio-panel-note">
              Release <code className="studio-deploy-hash">{detail.installation.destinationExternalId}</code>
              {' '}· {detail.installation.state} · health {detail.installation.healthState}
            </p>
          )}
          <div className="studio-deploy-actions">
            {detail.job.state === 'planned' && (
              <>
                <button type="button" className="studio-publish-button" disabled={busy} onClick={() => void runAction('approve', { decision: 'approved' })}>
                  Approve plan
                </button>
                <button type="button" className="studio-publish-button" disabled={busy} onClick={() => void runAction('approve', { decision: 'rejected' })}>
                  Reject plan
                </button>
                <button type="button" className="studio-publish-button" disabled={busy} onClick={() => void runAction('apply')}>
                  Apply deployment
                </button>
              </>
            )}
            {detail.job.state === 'active' && (
              <>
                <button type="button" className="studio-publish-button" disabled={busy} onClick={() => void runAction('rollback')}>
                  Roll back release
                </button>
                <button type="button" className="studio-publish-button" disabled={busy} onClick={() => void runAction('uninstall')}>
                  Uninstall release
                </button>
              </>
            )}
            {detail.installation && (
              <button type="button" className="studio-publish-button" disabled={busy} onClick={() => void runAction('reconcile')}>
                Reconcile
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
