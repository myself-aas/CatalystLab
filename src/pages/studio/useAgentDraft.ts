import { useCallback, useMemo, useRef, useState } from 'react';
import { useSWRConfig } from 'swr';
import type { AgentDetail } from '../../agents/apiTypes';
import { checkManifest, type ManifestIssue } from '../../agents/checkManifest';
import { parseManifest, type AgentManifest } from '../../agents/manifest';
import { applyOp, type ManifestOp } from '../../agents/ops';
import { workspaceFetcher, workspaceMutation } from '../workspaceApi';
import { useRevisionedAutosave } from '../useRevisionedAutosave';

export type AgentSave = ReturnType<typeof useRevisionedAutosave<AgentManifest>>;

export interface AgentDraft {
  manifest: AgentManifest;
  issues: ManifestIssue[];
  /** Transient UI selection; never saved into the manifest or storage. */
  selectedId: string | null;
  select(id: string | null): void;
  dispatch(op: ManifestOp): void;
  undo(): void;
  redo(): void;
  canUndo: boolean;
  canRedo: boolean;
  save: AgentSave;
  /** Latest removal notice ("" when nothing was just removed). */
  notice: string;
  /** Last op that could not be applied ("" when the last edit applied). */
  error: string;
  /** Reload the server copy, discarding local edits (conflict discard, restore). */
  reloadFromServer(): Promise<boolean>;
  /** Keep the local edits, adopting the server revision (conflict overwrite). */
  overwrite(): Promise<boolean>;
}

const HISTORY_LIMIT = 100;
const COALESCE_MS = 1000;
const CONFLICT_MESSAGE = 'This agent changed elsewhere. Your edits are still here; choose whether to save your version or discard it.';

function sameManifest(left: AgentManifest, right: AgentManifest): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function isStoredManifest(value: unknown): value is AgentManifest {
  return parseManifest(value).ok;
}

interface DetailResponse { ok: boolean; agent: AgentDetail }

function editKey(op: ManifestOp): string | null {
  if (op.type !== 'updateNode') return null;
  const parts = [op.nodeId];
  if (op.label !== undefined) parts.push('label');
  if (op.config) parts.push(...Object.keys(op.config).sort());
  return parts.join(':');
}

/**
 * Editor draft state for one agent: the manifest, its checkManifest issues,
 * an undo/redo history (100 entries, typing coalesced), and revision-checked
 * autosave under `clab.agentDraft:<owner>:<agentId>`. Selection stays in this
 * hook only — it never enters the manifest, storage, or API payloads.
 */
export function useAgentDraft(owner: string, agent: AgentDetail): AgentDraft {
  const { mutate } = useSWRConfig();
  const url = `/api/agents/${encodeURIComponent(agent.id)}`;

  const save = useRevisionedAutosave<AgentManifest>({
    storageKey: `clab.agentDraft:${owner}:${agent.id}`,
    initial: { value: agent.manifest, revision: agent.revision },
    isSame: sameManifest,
    isStoredValue: isStoredManifest,
    validate: (value) => (parseManifest(value).ok ? null : 'Fix the highlighted fields before saving.'),
    save: async (value, revision) => {
      const response = await workspaceMutation<DetailResponse>(url, 'PUT', { manifest: value, revision });
      return { revision: response.agent.revision };
    },
    load: async () => {
      const response = await workspaceFetcher<DetailResponse>(url);
      return { value: response.agent.manifest, revision: response.agent.revision };
    },
    // Best-effort list refresh: a save that lands after unmount (the autosave
    // flushes on cleanup) may find the SWR cache already torn down.
    onSaved: () => { void mutate(['/api/agents', owner]).catch(() => undefined); },
    conflictMessage: CONFLICT_MESSAGE,
  });
  const saveRef = useRef(save);
  saveRef.current = save;

  const [manifest, setManifest] = useState<AgentManifest>(() => save.initialDraft ?? agent.manifest);
  const manifestRef = useRef(manifest);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedRef = useRef<string | null>(null);
  const [past, setPast] = useState<AgentManifest[]>([]);
  const [future, setFuture] = useState<AgentManifest[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const lastEdit = useRef<{ key: string; at: number } | null>(null);

  const applyManifest = useCallback((next: AgentManifest) => {
    manifestRef.current = next;
    setManifest(next);
    saveRef.current.enqueue(next);
  }, []);

  const select = useCallback((id: string | null) => {
    selectedRef.current = id;
    setSelectedId(id);
  }, []);

  const dispatch = useCallback((op: ManifestOp) => {
    const current = manifestRef.current;
    let next: AgentManifest;
    try {
      next = applyOp(current, op);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'That edit could not be applied.');
      return;
    }
    setError('');

    const key = editKey(op);
    const now = Date.now();
    const coalesce = key !== null && lastEdit.current?.key === key && now - lastEdit.current.at < COALESCE_MS;
    lastEdit.current = key === null ? null : { key, at: now };
    if (!coalesce) {
      setPast((entries) => [...entries.slice(-(HISTORY_LIMIT - 1)), current]);
      setFuture([]);
    }

    if (op.type === 'removeNode') {
      const removed = current.workflow.nodes.find((node) => node.id === op.nodeId);
      setNotice(`Removed “${removed?.label ?? op.nodeId}”. Undo restores it.`);
      if (selectedRef.current === op.nodeId) select(null);
    }
    applyManifest(next);
  }, [applyManifest, select]);

  const undo = useCallback(() => {
    lastEdit.current = null;
    setPast((entries) => {
      if (entries.length === 0) return entries;
      const previous = entries[entries.length - 1];
      setFuture((later) => [...later.slice(-(HISTORY_LIMIT - 1)), manifestRef.current]);
      if (selectedRef.current && !previous.workflow.nodes.some((node) => node.id === selectedRef.current)) select(null);
      applyManifest(previous);
      return entries.slice(0, -1);
    });
    setNotice('');
  }, [applyManifest, select]);

  const redo = useCallback(() => {
    lastEdit.current = null;
    setFuture((entries) => {
      if (entries.length === 0) return entries;
      const following = entries[entries.length - 1];
      setPast((earlier) => [...earlier.slice(-(HISTORY_LIMIT - 1)), manifestRef.current]);
      if (selectedRef.current && !following.workflow.nodes.some((node) => node.id === selectedRef.current)) select(null);
      applyManifest(following);
      return entries.slice(0, -1);
    });
    setNotice('');
  }, [applyManifest, select]);

  const reloadFromServer = useCallback(async (): Promise<boolean> => {
    const loaded = await saveRef.current.discard();
    if (!loaded) return false;
    lastEdit.current = null;
    manifestRef.current = loaded.value;
    setManifest(loaded.value);
    setPast([]);
    setFuture([]);
    if (selectedRef.current && !loaded.value.workflow.nodes.some((node) => node.id === selectedRef.current)) select(null);
    setNotice('');
    setError('');
    return true;
  }, [select]);

  const overwrite = useCallback(async (): Promise<boolean> => {
    setError('');
    return saveRef.current.overwrite();
  }, []);

  const issues = useMemo(() => checkManifest(manifest), [manifest]);

  return {
    manifest,
    issues,
    selectedId,
    select,
    dispatch,
    undo,
    redo,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    save,
    notice,
    error,
    reloadFromServer,
    overwrite,
  };
}
