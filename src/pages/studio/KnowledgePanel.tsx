import { useState, type FormEvent } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import type {
  AgentSummary, KnowledgeSourceResponse, KnowledgeSourceSummary, KnowledgeSourcesResponse,
  MemoriesResponse, MemoryResponse, MemorySummary,
} from '../../agents/apiTypes';
import { workspaceFetcher, workspaceMutation } from '../workspaceApi';

interface AgentsResponse { ok: boolean; agents: AgentSummary[] }

const SOURCES_KEY = '/api/agents/knowledge-sources';
const AGENTS_KEY = '/api/agents';

const KIND_LABELS: Record<KnowledgeSourceSummary['kind'], string> = {
  text: 'Text',
  markdown: 'Markdown',
  html: 'HTML',
  pdf: 'PDF',
  docx: 'DOCX',
};

const BINARY_KINDS: ReadonlySet<KnowledgeSourceSummary['kind']> = new Set(['pdf', 'docx']);
/** Decoded-size ceiling mirrored from the server's per-source quota. */
const MAX_BINARY_BYTES = 1_000_000;

function fileToBase64(file: File): Promise<string> {
  return file.arrayBuffer().then((buffer) => {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const CHUNK = 0x8000;
    for (let index = 0; index < bytes.length; index += CHUNK) {
      binary += String.fromCharCode(...bytes.subarray(index, index + CHUNK));
    }
    return btoa(binary);
  });
}

const STATUS_LABELS: Record<KnowledgeSourceSummary['status'], string> = {
  pending: 'Pending',
  ready: 'Ready',
  failed: 'Failed',
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'This action could not be completed.';
}

/**
 * Knowledge sources (lexical retrieval, simulation) and scoped agent
 * memory. Chunk text is never rendered here — only names, statuses, and
 * counts. Memory values are the owner's own scoped entries.
 */
export function KnowledgePanel() {
  const { mutate } = useSWRConfig();
  const { data: sourcesData } = useSWR<KnowledgeSourcesResponse>(
    SOURCES_KEY, (url: string) => workspaceFetcher<KnowledgeSourcesResponse>(url),
  );
  const { data: agentsData } = useSWR<AgentsResponse>(
    AGENTS_KEY, (url: string) => workspaceFetcher<AgentsResponse>(url),
  );
  const sources = sourcesData?.sources ?? [];
  const agents = agentsData?.agents ?? [];

  const [name, setName] = useState('');
  const [kind, setKind] = useState<KnowledgeSourceSummary['kind']>('markdown');
  const [documentText, setDocumentText] = useState('');
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const binaryKind = BINARY_KINDS.has(kind);
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const agentId = selectedAgentId || agents[0]?.id || '';
  const memoriesKey = agentId ? `${AGENTS_KEY}/${encodeURIComponent(agentId)}/memories` : null;
  const { data: memoriesData } = useSWR<MemoriesResponse>(
    memoriesKey, (url: string) => workspaceFetcher<MemoriesResponse>(url),
  );
  const memories = memoriesData?.memories ?? [];
  const [memoryKey, setMemoryKey] = useState('');
  const [memoryValue, setMemoryValue] = useState('');

  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  async function addSource(event: FormEvent): Promise<void> {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) return;
    setBusyId('add-source');
    setError('');
    try {
      if (binaryKind) {
        if (!documentFile) {
          setError('Choose a PDF or DOCX file to ingest.');
          return;
        }
        if (documentFile.size > MAX_BINARY_BYTES) {
          setError('That file is larger than the 1 MB limit.');
          return;
        }
      }
      const created = await workspaceMutation<KnowledgeSourceResponse>(SOURCES_KEY, 'POST', {
        name: trimmedName,
        kind,
      });
      if (binaryKind && documentFile) {
        const contentBase64 = await fileToBase64(documentFile);
        await workspaceMutation<KnowledgeSourceResponse>(
          `${SOURCES_KEY}/${encodeURIComponent(created.source.id)}/ingest`, 'POST', { kind, contentBase64 },
        );
        setDocumentFile(null);
      } else {
        const text = documentText.trim();
        if (text) {
          await workspaceMutation<KnowledgeSourceResponse>(
            `${SOURCES_KEY}/${encodeURIComponent(created.source.id)}/ingest`, 'POST', { kind, text },
          );
        }
        setDocumentText('');
      }
      setName('');
      await mutate(SOURCES_KEY);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  async function deleteSource(source: KnowledgeSourceSummary): Promise<void> {
    setBusyId(`delete:${source.id}`);
    setError('');
    try {
      await workspaceMutation<KnowledgeSourceResponse>(
        `${SOURCES_KEY}/${encodeURIComponent(source.id)}`, 'DELETE', {},
      );
      await mutate(SOURCES_KEY);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  async function saveMemory(event: FormEvent): Promise<void> {
    event.preventDefault();
    const trimmedKey = memoryKey.trim();
    if (!agentId || !trimmedKey) return;
    setBusyId('save-memory');
    setError('');
    try {
      await workspaceMutation<MemoryResponse>(memoriesKey as string, 'PUT', {
        key: trimmedKey,
        value: memoryValue,
      });
      setMemoryKey('');
      setMemoryValue('');
      await mutate(memoriesKey);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  async function deleteMemory(memory: MemorySummary): Promise<void> {
    setBusyId(`memory:${memory.id}`);
    setError('');
    try {
      await workspaceMutation<MemoryResponse>(
        `${AGENTS_KEY}/${encodeURIComponent(agentId)}/memories/${encodeURIComponent(memory.key)}`, 'DELETE', {},
      );
      await mutate(memoriesKey);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section aria-label="Knowledge and memory" className="studio-connections">
      <div className="studio-section-heading">
        <h2>Knowledge and memory</h2>
        <p>
          <strong>Lexical retrieval — simulation only.</strong>
          {' '}
          Sources are chunked on the server and searched by keyword ranking; there is no embeddings
          or live document service behind this yet. Scoped memory preloads into runs of agents whose
          manifest memory mode is &ldquo;scoped&rdquo;.
        </p>
      </div>

      {error && <p className="studio-panel-error" role="alert">{error}</p>}

      <form className="studio-connections-form" onSubmit={(event) => { void addSource(event); }}>
        <div className="studio-field">
          <label htmlFor="studio-knowledge-name">Knowledge source name</label>
          <input
            id="studio-knowledge-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Help docs"
          />
        </div>
        <div className="studio-field">
          <label htmlFor="studio-knowledge-kind">Knowledge kind</label>
          <select
            id="studio-knowledge-kind"
            value={kind}
            onChange={(event) => setKind(event.target.value as KnowledgeSourceSummary['kind'])}
          >
            <option value="text">Text</option>
            <option value="markdown">Markdown</option>
            <option value="html">HTML</option>
            <option value="pdf">PDF</option>
            <option value="docx">DOCX</option>
          </select>
        </div>
        {binaryKind ? (
          <div className="studio-field">
            <label htmlFor="studio-knowledge-file">Document file</label>
            <input
              id="studio-knowledge-file"
              type="file"
              accept=".pdf,.docx"
              onChange={(event) => setDocumentFile(event.target.files?.[0] ?? null)}
            />
          </div>
        ) : (
          <div className="studio-field">
            <label htmlFor="studio-knowledge-text">Document text</label>
            <textarea
              id="studio-knowledge-text"
              value={documentText}
              onChange={(event) => setDocumentText(event.target.value)}
              placeholder="Paste document text to ingest (optional)"
              rows={4}
            />
          </div>
        )}
        <button type="submit" disabled={busyId === 'add-source' || !name.trim()}>
          Add knowledge source
        </button>
      </form>

      {sources.length === 0 ? (
        <p className="studio-panel-note">No knowledge sources yet. Add one above to ingest text.</p>
      ) : (
        <ul className="studio-connections-list">
          {sources.map((source) => (
            <li key={source.id} className="studio-connection-row">
              <div className="studio-connection-main">
                <p className="studio-connection-name">{source.name}</p>
                <p className="studio-connection-meta">
                  <span>{KIND_LABELS[source.kind]}</span>
                  {' · '}
                  <span className="studio-chip">{STATUS_LABELS[source.status]}</span>
                  {' · '}
                  <span>{source.chunkCount} chunks</span>
                </p>
              </div>
              <div className="studio-connection-actions">
                <button
                  type="button"
                  disabled={busyId === `delete:${source.id}`}
                  aria-label={`Delete ${source.name}`}
                  onClick={() => { void deleteSource(source); }}
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="studio-section-heading">
        <h3>Scoped agent memory</h3>
        <p>Per-agent key/value entries with optional expiry. Expired entries stop preloading into runs.</p>
      </div>

      {agents.length === 0 ? (
        <p className="studio-panel-note">No agents yet. Create an agent to store scoped memory for it.</p>
      ) : (
        <>
          <div className="studio-field">
            <label htmlFor="studio-memory-agent">Agent for memories</label>
            <select
              id="studio-memory-agent"
              value={agentId}
              onChange={(event) => setSelectedAgentId(event.target.value)}
            >
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>{agent.name}</option>
              ))}
            </select>
          </div>

          <form className="studio-connections-form" onSubmit={(event) => { void saveMemory(event); }}>
            <div className="studio-field">
              <label htmlFor="studio-memory-key">Memory key</label>
              <input
                id="studio-memory-key"
                value={memoryKey}
                onChange={(event) => setMemoryKey(event.target.value)}
                placeholder="e.g. tone"
              />
            </div>
            <div className="studio-field">
              <label htmlFor="studio-memory-value">Memory value</label>
              <input
                id="studio-memory-value"
                value={memoryValue}
                onChange={(event) => setMemoryValue(event.target.value)}
                placeholder="e.g. formal"
              />
            </div>
            <button type="submit" disabled={busyId === 'save-memory' || !memoryKey.trim()}>
              Save memory
            </button>
          </form>

          {memories.length === 0 ? (
            <p className="studio-panel-note">No memories stored for this agent yet.</p>
          ) : (
            <ul className="studio-connections-list">
              {memories.map((memory) => (
                <li key={memory.id} className="studio-connection-row">
                  <div className="studio-connection-main">
                    <p className="studio-connection-name">{`${memory.key} = ${memory.value}`}</p>
                    <p className="studio-connection-meta">
                      <span>{memory.expiresAt ? `Expires ${memory.expiresAt.slice(0, 10)}` : 'No expiry'}</span>
                    </p>
                  </div>
                  <div className="studio-connection-actions">
                    <button
                      type="button"
                      disabled={busyId === `memory:${memory.id}`}
                      aria-label={`Delete memory ${memory.key}`}
                      onClick={() => { void deleteMemory(memory); }}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
