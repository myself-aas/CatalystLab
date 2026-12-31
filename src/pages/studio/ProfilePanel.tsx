import { useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import type {
  AgentProfileSummary, AgentVersionSummary, CreatePinRequest, PinResponse, PinsResponse,
  ProfileListResponse, ProfilePinPurpose, ProfilePinSummary, ProfileResponse,
  ProfileVersionResponse, ProfileVersionsResponse, ProfileVersionSummary,
} from '../../agents/apiTypes';
import { workspaceFetcher, workspaceMutation } from '../workspaceApi';
import type { AgentDraft } from './useAgentDraft';

interface VersionsResponse { ok: boolean; versions: AgentVersionSummary[] }

const PURPOSES: { value: ProfilePinPurpose; label: string }[] = [
  { value: 'development', label: 'Development' },
  { value: 'release', label: 'Release' },
  { value: 'rollback', label: 'Rollback' },
  { value: 'recovery', label: 'Recovery' },
];

function shortDigest(digest: string): string {
  return `${digest.slice(0, 12)}…`;
}

interface ProfileItemProps {
  profile: AgentProfileSummary;
  agentId: string;
  owner: string;
  canSnapshot: boolean;
  profilesKey: readonly [string, string];
}

/**
 * One profile identity: its immutable versions (snapshot from the latest
 * published agent version), pins, inline rename and confirmed soft-delete.
 * Deleting the identity never touches versions, so pinned runs stay auditable.
 */
function ProfileItem({ profile, agentId, owner, canSnapshot, profilesKey }: ProfileItemProps) {
  const { mutate } = useSWRConfig();
  const base = `/api/agents/${encodeURIComponent(agentId)}/profiles/${encodeURIComponent(profile.id)}`;
  const versionsKey = [`${base}/versions`, owner] as const;
  const pinsKey = [`${base}/pins`, owner] as const;
  const { data: versionsData } = useSWR<ProfileVersionsResponse>(versionsKey, ([url]) => workspaceFetcher<ProfileVersionsResponse>(url));
  const { data: pinsData } = useSWR<PinsResponse>(pinsKey, ([url]) => workspaceFetcher<PinsResponse>(url));
  const versions = versionsData?.versions ?? [];
  const pins = pinsData?.pins ?? [];

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(profile.name);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [pinVersionId, setPinVersionId] = useState('');
  const [pinPurpose, setPinPurpose] = useState<ProfilePinPurpose>('release');

  const selectedPinVersion = pinVersionId || versions[versions.length - 1]?.id || '';

  async function run(action: () => Promise<void>, fallback: string): Promise<boolean> {
    setBusy(true);
    setError('');
    try {
      await action();
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : fallback);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function snapshot() {
    if (await run(async () => {
      const response = await workspaceMutation<ProfileVersionResponse>(`${base}/versions`, 'POST', {});
      setNotice(`Snapshot v${response.profileVersion.version} created (agent v${response.profileVersion.agentVersion}).`);
      await mutate(versionsKey);
      await mutate(profilesKey);
    }, 'This profile version could not be created.')) {
      setPinVersionId('');
    }
  }

  async function pin() {
    if (!selectedPinVersion) return;
    const body: CreatePinRequest = { versionId: selectedPinVersion, purpose: pinPurpose };
    await run(async () => {
      await workspaceMutation<PinResponse>(`${base}/pins`, 'POST', body);
      setNotice(`Pinned as ${pinPurpose}.`);
      await mutate(pinsKey);
    }, 'This version could not be pinned.');
  }

  async function unpin(pin: ProfilePinSummary) {
    await run(async () => {
      await workspaceMutation(`${base}/pins/${encodeURIComponent(pin.id)}`, 'DELETE', {});
      await mutate(pinsKey);
    }, 'This pin could not be removed.');
  }

  async function saveName() {
    await run(async () => {
      await workspaceMutation<ProfileResponse>(base, 'PUT', { name: draftName.trim(), description: profile.description });
      setRenaming(false);
      await mutate(profilesKey);
    }, 'This profile could not be renamed.');
  }

  async function remove() {
    await run(async () => {
      await workspaceMutation(base, 'DELETE', {});
      await mutate(profilesKey);
    }, 'This profile could not be deleted.');
  }

  const versionNumberOf = (versionId: string) => versions.find((v) => v.id === versionId)?.version;

  return (
    <div className="studio-profile-item">
      {renaming ? (
        <div className="studio-profile-rename">
          <div className="studio-field">
            <label htmlFor={`studio-profile-rename-${profile.id}`}>Profile name</label>
            <input
              id={`studio-profile-rename-${profile.id}`}
              type="text"
              value={draftName}
              maxLength={80}
              onChange={(event) => setDraftName(event.target.value)}
            />
          </div>
          <div className="studio-confirm-actions">
            <button type="button" disabled={busy || !draftName.trim()} onClick={() => void saveName()}>Save name</button>
            <button type="button" disabled={busy} onClick={() => setRenaming(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <p className="studio-profile-name">
          <strong>{profile.name}</strong>
          {profile.description && <span> — {profile.description}</span>}
        </p>
      )}
      {notice && <p className="studio-panel-note" role="status">{notice}</p>}
      {error && <p className="studio-panel-error" role="alert">{error}</p>}

      {versions.length > 0 && (
        <ul className="studio-version-list">
          {[...versions].sort((a, b) => b.version - a.version).map((version: ProfileVersionSummary) => (
            <li key={version.id}>
              <span>
                v{version.version} · agent v{version.agentVersion} · {version.workerType} ·{' '}
                <code>digest {shortDigest(version.manifestDigest)}</code>
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="studio-profile-actions">
        <button
          type="button"
          aria-label={`Snapshot ${profile.name}`}
          disabled={busy || !canSnapshot}
          onClick={() => void snapshot()}
        >
          Snapshot published version
        </button>
        {!renaming && (
          <button type="button" aria-label={`Rename ${profile.name}`} disabled={busy} onClick={() => { setDraftName(profile.name); setRenaming(true); }}>
            Rename
          </button>
        )}
        {!confirmingDelete && (
          <button type="button" aria-label={`Delete ${profile.name}`} disabled={busy} onClick={() => setConfirmingDelete(true)}>
            Delete
          </button>
        )}
      </div>

      {confirmingDelete && (
        <div className="studio-confirm-box" role="group" aria-label={`Confirm deleting ${profile.name}`}>
          <p className="studio-panel-note">
            Delete this profile? Its versions stay readable for audit, but it leaves the list and can take no new versions or pins.
          </p>
          <div className="studio-confirm-actions">
            <button type="button" disabled={busy} onClick={() => void remove()}>Delete profile</button>
            <button type="button" disabled={busy} onClick={() => setConfirmingDelete(false)}>Cancel</button>
          </div>
        </div>
      )}

      {versions.length > 0 && (
        <div className="studio-pin-form">
          <div className="studio-field">
            <label htmlFor={`studio-pin-version-${profile.id}`}>Version to pin</label>
            <select
              id={`studio-pin-version-${profile.id}`}
              value={selectedPinVersion}
              onChange={(event) => setPinVersionId(event.target.value)}
            >
              {versions.map((version) => (
                <option key={version.id} value={version.id}>v{version.version}</option>
              ))}
            </select>
          </div>
          <div className="studio-field">
            <label htmlFor={`studio-pin-purpose-${profile.id}`}>Pin purpose</label>
            <select
              id={`studio-pin-purpose-${profile.id}`}
              value={pinPurpose}
              onChange={(event) => setPinPurpose(event.target.value as ProfilePinPurpose)}
            >
              {PURPOSES.map((purpose) => (
                <option key={purpose.value} value={purpose.value}>{purpose.label}</option>
              ))}
            </select>
          </div>
          <button type="button" disabled={busy} onClick={() => void pin()}>Pin version</button>
        </div>
      )}

      {pins.length > 0 && (
        <ul className="studio-pin-list">
          {pins.map((pin) => {
            const versionNumber = versionNumberOf(pin.versionId);
            return (
              <li key={pin.id}>
                <span>{pin.purpose} · v{versionNumber ?? '?'}</span>
                <button
                  type="button"
                  aria-label={`Unpin ${pin.purpose} v${versionNumber ?? '?'}`}
                  disabled={busy}
                  onClick={() => void unpin(pin)}
                >
                  Unpin
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * Execution profiles (master annex A3): mutable identities over immutable
 * snapshots of the latest published agent version. Snapshotting needs a
 * published version — drafts can never be pinned.
 */
export function ProfilePanel({ agentId, owner }: { draft: AgentDraft; agentId: string; owner: string }) {
  const { mutate } = useSWRConfig();
  const profilesKey = [`/api/agents/${encodeURIComponent(agentId)}/profiles`, owner] as const;
  const { data } = useSWR<ProfileListResponse>(profilesKey, ([url]) => workspaceFetcher<ProfileListResponse>(url));
  const versionsKey = [`/api/agents/${encodeURIComponent(agentId)}/versions`, owner] as const;
  const { data: agentVersionsData } = useSWR<VersionsResponse>(versionsKey, ([url]) => workspaceFetcher<VersionsResponse>(url));
  const canSnapshot = (agentVersionsData?.versions.length ?? 0) > 0;

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const profiles = data?.profiles ?? [];

  async function create() {
    setBusy(true);
    setError('');
    try {
      const response = await workspaceMutation<ProfileResponse>(
        `/api/agents/${encodeURIComponent(agentId)}/profiles`,
        'POST',
        { name: name.trim(), description: description.trim() },
      );
      setNotice(`Profile "${response.profile.name}" created.`);
      setName('');
      setDescription('');
      await mutate(profilesKey);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'This profile could not be created.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="studio-panel" aria-label="Profiles">
      <h2 className="type-heading-2">Profiles</h2>
      {notice && <p className="studio-panel-note" role="status">{notice}</p>}
      {error && <p className="studio-panel-error" role="alert">{error}</p>}
      <p className="studio-panel-note">
        A profile pins an immutable snapshot of a published version for reproducible runs. Renaming never changes a snapshot.
      </p>
      {agentVersionsData && !canSnapshot && (
        <p className="studio-panel-note">Publish a version before snapshotting profiles.</p>
      )}

      <form
        className="studio-profile-create"
        onSubmit={(event) => { event.preventDefault(); void create(); }}
      >
        <div className="studio-field">
          <label htmlFor="studio-profile-name">New profile name</label>
          <input
            id="studio-profile-name"
            type="text"
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="studio-field">
          <label htmlFor="studio-profile-description">Description</label>
          <input
            id="studio-profile-description"
            type="text"
            value={description}
            maxLength={500}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
        <button type="submit" disabled={busy || !name.trim()}>Create profile</button>
      </form>

      {profiles.length > 0 ? (
        <div className="studio-profile-list">
          {profiles.map((profile) => (
            <ProfileItem
              key={profile.id}
              profile={profile}
              agentId={agentId}
              owner={owner}
              canSnapshot={canSnapshot}
              profilesKey={profilesKey}
            />
          ))}
        </div>
      ) : (
        <p className="studio-panel-note">No profiles yet.</p>
      )}
    </section>
  );
}
