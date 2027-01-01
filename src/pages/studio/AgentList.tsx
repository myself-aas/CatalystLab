import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import useSWR from 'swr';
import type { User } from '@supabase/auth-js';
import { AppIcon } from '../../components/AppIcon';
import { AGENT_TEMPLATES, type AgentTemplate } from '../../agents/templates';
import { toolMeta } from '../../agents/toolCatalog';
import type { AgentSummary, WorkspacesResponse } from '../../agents/apiTypes';
import { workspaceFetcher, workspaceMutation } from '../workspaceApi';
import { PromptCreatePanel } from './PromptCreate';
import { WorkspacePanel } from './WorkspacePanel';

interface AgentsResponse { ok: boolean; agents: AgentSummary[] }
interface CreatedResponse { ok: boolean; agent: { id: string } }

function templateScopes(template: AgentTemplate): string {
  return [...new Set(template.manifest.tools.flatMap((tool) => tool.scopes))].join(', ');
}

function templateNeedsApproval(template: AgentTemplate): boolean {
  return template.manifest.tools.some((tool) => toolMeta(tool.toolId)?.consequential);
}

const TEMPLATE_CATEGORIES = [...new Set(AGENT_TEMPLATES.map((template) => template.category))];
const SUGGESTED_CATEGORIES = TEMPLATE_CATEGORIES.slice(0, 4);
const SEARCH_DEBOUNCE_MS = 300;

function templateMatches(template: AgentTemplate, needle: string): boolean {
  if (!needle) return true;
  const haystack = [
    template.title,
    template.category,
    template.summary,
    template.manifest.description,
    template.manifest.instructions,
    ...template.manifest.tools.flatMap((tool) => {
      const meta = toolMeta(tool.toolId);
      return meta ? [meta.title, meta.description] : [];
    }),
  ]
    .join(' ')
    .toLowerCase();
  return haystack.includes(needle);
}

/** The studio home: agents you've created plus template cards that start new ones. */
export function AgentList({ user, compilerEnabled = false }: { user: User; compilerEnabled?: boolean }) {
  const navigate = useNavigate();
  const { data, error, isLoading, mutate } = useSWR<AgentsResponse>(
    ['/api/agents', user.id] as const,
    ([url]) => workspaceFetcher<AgentsResponse>(url),
  );
  const [pageError, setPageError] = useState('');
  const [creatingId, setCreatingId] = useState<string | null>(null);
  const [confirmArchiveId, setConfirmArchiveId] = useState<string | null>(null);
  const [archivingId, setArchivingId] = useState<string | null>(null);
  const [templateQuery, setTemplateQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [templateCategory, setTemplateCategory] = useState<string | null>(null);
  const { data: workspacesData } = useSWR<WorkspacesResponse>(
    ['/api/agents/workspaces', user.id] as const,
    ([url]) => workspaceFetcher<WorkspacesResponse>(url),
  );
  const [selectedWorkspace, setSelectedWorkspace] = useState('all');
  const [agentQuery, setAgentQuery] = useState('');

  // Debounce the search query (300ms, spec range 250–350ms) so typing never
  // remounts the input or steals focus while filtering (TMP-01).
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(templateQuery), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [templateQuery]);

  const agents = data?.agents ?? [];
  const agentNeedle = agentQuery.trim().toLowerCase();
  const visibleAgents = agents.filter((agent) =>
    (selectedWorkspace === 'all' || agent.workspaceId === selectedWorkspace)
    && (agentNeedle === '' || agent.name.toLowerCase().includes(agentNeedle)),
  );

  const needle = debouncedQuery.trim().toLowerCase();
  const visibleTemplates = AGENT_TEMPLATES.filter(
    (template) =>
      (templateCategory === null || template.category === templateCategory) &&
      templateMatches(template, needle),
  );
  const filtersActive = templateCategory !== null || needle !== '';

  function clearTemplateFilters() {
    setTemplateQuery('');
    setDebouncedQuery('');
    setTemplateCategory(null);
  }

  function showCategory(category: string) {
    setTemplateCategory(category);
    setTemplateQuery('');
    setDebouncedQuery('');
  }

  const [previewTemplate, setPreviewTemplate] = useState<AgentTemplate | null>(null);
  const previewInvokerRef = useRef<HTMLButtonElement | null>(null);
  const previewCloseRef = useRef<HTMLButtonElement | null>(null);
  const previewDialogRef = useRef<HTMLDivElement | null>(null);

  function openPreview(template: AgentTemplate, invoker: HTMLButtonElement) {
    previewInvokerRef.current = invoker;
    setPreviewTemplate(template);
  }

  function closePreview() {
    setPreviewTemplate(null);
    previewInvokerRef.current?.focus();
  }

  // While the sheet is open: initial focus on Close, Esc to close, Tab trapped
  // inside the dialog; closing restores focus to the invoking Preview button.
  useEffect(() => {
    if (!previewTemplate) return;
    previewCloseRef.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setPreviewTemplate(null);
        previewInvokerRef.current?.focus();
        return;
      }
      if (event.key !== 'Tab' || !previewDialogRef.current) return;
      const focusables = [
        ...previewDialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
        ),
      ];
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [previewTemplate]);

  function useTemplateFromPreview() {
    if (!previewTemplate) return;
    const template = previewTemplate;
    closePreview();
    void createFromTemplate(template);
  }

  async function createFromTemplate(template: AgentTemplate) {
    setCreatingId(template.id);
    setPageError('');
    try {
      const response = await workspaceMutation<CreatedResponse>('/api/agents', 'POST', { templateId: template.id });
      navigate(`/studio/${encodeURIComponent(response.agent.id)}`);
    } catch (caught) {
      setPageError(caught instanceof Error ? caught.message : 'Agent could not be created.');
      setCreatingId(null);
    }
  }

  async function archiveAgent(id: string) {
    setArchivingId(id);
    setPageError('');
    try {
      await workspaceMutation<void>(`/api/agents/${encodeURIComponent(id)}/archive`, 'POST', {});
      setConfirmArchiveId(null);
      await mutate();
    } catch (caught) {
      setPageError(caught instanceof Error ? caught.message : 'Agent could not be archived.');
    } finally {
      setArchivingId(null);
    }
  }

  return (
    <>
      <section className="workspace-home-intro studio-intro">
        <div>
          <p className="kicker kicker--amber">Agent studio · Simulation</p>
          <h1 className="type-heading-1">Agents you can<br />run safely.</h1>
          <p className="lede">Every tool here is a mock. Anything consequential pauses for your approval before it happens.</p>
        </div>
      </section>

      {pageError && <p className="workspace-home-error" role="alert">{pageError}</p>}

      {compilerEnabled && <PromptCreatePanel />}

      <section aria-label="Agent templates">
        <div className="studio-section-heading">
          <h2 className="type-heading-2">Start from a template</h2>
          <p>Each choice creates a private draft you can edit and run.</p>
        </div>
        <div className="studio-template-controls">
          <div className="studio-template-search">
            <label htmlFor="studio-template-search">Search templates</label>
            <input
              id="studio-template-search"
              type="search"
              value={templateQuery}
              placeholder="Search by name, category or keyword"
              onChange={(event) => setTemplateQuery(event.target.value)}
            />
          </div>
          <div className="studio-category-chips" role="group" aria-label="Filter by category">
            <button
              type="button"
              className="studio-chip studio-chip-button"
              aria-pressed={templateCategory === null}
              onClick={() => setTemplateCategory(null)}
            >
              All templates
            </button>
            {TEMPLATE_CATEGORIES.map((category) => (
              <button
                key={category}
                type="button"
                className="studio-chip studio-chip-button"
                aria-pressed={templateCategory === category}
                onClick={() => setTemplateCategory(category)}
              >
                {category}
              </button>
            ))}
          </div>
          <p className="studio-template-count" role="status" aria-live="polite">
            {visibleTemplates.length} {visibleTemplates.length === 1 ? 'template' : 'templates'}
            {filtersActive ? ' found' : ''}
          </p>
        </div>
        {visibleTemplates.length === 0 ? (
          <div className="workspace-empty-state studio-template-empty">
            <h3>No templates match your search</h3>
            <p>Try a different keyword, or browse one of these categories instead.</p>
            <div className="studio-chip-row">
              {SUGGESTED_CATEGORIES.map((category) => (
                <button
                  key={category}
                  type="button"
                  className="studio-chip studio-chip-button"
                  aria-label={`${category} templates`}
                  onClick={() => showCategory(category)}
                >
                  {category}
                </button>
              ))}
            </div>
            <button type="button" className="studio-clear-filters" onClick={clearTemplateFilters}>
              Clear filters
            </button>
          </div>
        ) : (
        <div className="studio-template-grid">
          {visibleTemplates.map((template) => (
            <article key={template.id} className="workspace-template-card studio-template-card">
              <span className="workspace-template-card-kicker">{template.category.toUpperCase()}</span>
              <h3>{template.title}</h3>
              <p>{template.summary}</p>
              <p className="studio-template-scopes">Scopes: {templateScopes(template)}</p>
              <div className="studio-chip-row">
                <span className="studio-chip">Mock tools</span>
                {templateNeedsApproval(template) && <span className="studio-chip studio-chip--warn">Needs approval</span>}
              </div>
              <div className="studio-template-actions">
                <button
                  type="button"
                  aria-label={`Preview ${template.title} template`}
                  onClick={(event) => openPreview(template, event.currentTarget)}
                >
                  Preview
                </button>
                <button
                  type="button"
                  aria-label={`Create agent from template ${template.title}`}
                  disabled={creatingId !== null}
                  onClick={() => void createFromTemplate(template)}
                >
                  {creatingId === template.id ? 'Creating…' : 'Create agent'}
                </button>
              </div>
            </article>
          ))}
        </div>
        )}
      </section>

      {previewTemplate && (
        <div
          className="studio-preview-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) closePreview();
          }}
        >
          <div
            ref={previewDialogRef}
            className="studio-preview-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="studio-preview-title"
          >
            <div className="studio-preview-header">
              <div>
                <span className="workspace-template-card-kicker">
                  {previewTemplate.category.toUpperCase()}
                </span>
                <h2 id="studio-preview-title" className="type-heading-2">
                  {previewTemplate.title}
                </h2>
              </div>
              <button
                ref={previewCloseRef}
                type="button"
                className="studio-preview-close"
                onClick={closePreview}
              >
                Close
              </button>
            </div>
            <p>{previewTemplate.summary}</p>

            <section aria-label="Workflow">
              <h3>Workflow</h3>
              <ol className="studio-preview-steps" aria-label="Workflow steps">
                {previewTemplate.manifest.workflow.nodes.map((node) => (
                  <li key={node.id}>
                    <span>{node.label}</span>
                    <span className="studio-preview-kind">{node.kind}</span>
                  </li>
                ))}
              </ol>
            </section>

            <section aria-label="Permissions">
              <h3>Permissions</h3>
              <ul className="studio-preview-list">
                {previewTemplate.manifest.tools.map((grant) => {
                  const meta = toolMeta(grant.toolId);
                  return (
                    <li key={grant.toolId}>
                      {meta?.title ?? grant.toolId} — scopes: {grant.scopes.join(', ')}
                      {meta?.consequential ? ' (consequential)' : ''}
                    </li>
                  );
                })}
              </ul>
              {templateNeedsApproval(previewTemplate) && (
                <p className="studio-preview-approval" role="note">
                  Consequential tool: runs pause for your approval before this step
                  executes. Nothing happens until you approve.
                </p>
              )}
            </section>

            <section aria-label="Prerequisites">
              <h3>Prerequisites</h3>
              <ul className="studio-preview-list">
                {previewTemplate.integrationNeeds.map((need) => (
                  <li key={need.toolId}>
                    <strong>{need.label}</strong> —{' '}
                    {need.available
                      ? 'Mock tool — simulation only'
                      : `Setup required${need.reason ? ` (${need.reason})` : ''}`}
                  </li>
                ))}
              </ul>
            </section>

            <section aria-label="Sample input">
              <h3>Sample input</h3>
              <dl className="studio-preview-sample">
                {Object.entries(previewTemplate.sampleInput).map(([key, value]) => (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <div className="studio-preview-actions">
              <button
                type="button"
                aria-label={`Create agent from template ${previewTemplate.title}`}
                disabled={creatingId !== null}
                onClick={useTemplateFromPreview}
              >
                {creatingId === previewTemplate.id ? 'Creating…' : 'Use this template'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="studio-section-heading studio-agents-heading">
        <div><h2 className="type-heading-2">Your agents</h2></div>
        <span>{agents.length} saved</span>
      </div>

      {(workspacesData?.workspaces?.length ?? 0) > 0 && (
        <div className="studio-list-controls">
          <label>
            Workspace{' '}
            <select
              aria-label="Workspace"
              value={selectedWorkspace}
              onChange={(event) => setSelectedWorkspace(event.target.value)}
            >
              <option value="all">All workspaces</option>
              {(workspacesData?.workspaces ?? []).map((workspace) => (
                <option key={workspace.id} value={workspace.id}>{workspace.name}</option>
              ))}
            </select>
          </label>
          <label>
            Search agents{' '}
            <input
              type="search"
              value={agentQuery}
              placeholder="Filter by name"
              onChange={(event) => setAgentQuery(event.target.value)}
            />
          </label>
        </div>
      )}

      {selectedWorkspace !== 'all' && (
        <WorkspacePanel
          workspaceId={selectedWorkspace}
          owner={user.id}
          role={(workspacesData?.workspaces ?? []).find((w) => w.id === selectedWorkspace)?.role ?? 'viewer'}
        />
      )}

      {isLoading ? (
        <p className="studio-loading-copy" role="status">Loading agents…</p>
      ) : error ? (
        <div className="workspace-empty-state">
          <AppIcon name="cloud_off" />
          <h3>Agents aren&apos;t available yet</h3>
          <p>{error instanceof Error ? error.message : 'Agents could not be loaded.'}</p>
        </div>
      ) : agents.length ? (
        <div className="studio-agent-list">
          {visibleAgents.length === 0 && (
            <p className="studio-panel-note" role="status">No agents match the current workspace or search filters.</p>
          )}
          {visibleAgents.map((agent) => (
            <div key={agent.id}>
              <article className="studio-agent-row">
                <Link className="studio-agent-name" to={`/studio/${encodeURIComponent(agent.id)}`}>{agent.name}</Link>
                <span className="studio-chip">{agent.latestVersion ? `Version ${agent.latestVersion}` : 'Draft'}</span>
                <span className="studio-agent-meta">Edited {new Date(agent.updatedAt).toLocaleDateString()}</span>
                <button
                  type="button"
                  className="studio-agent-archive"
                  aria-label={`Archive ${agent.name}`}
                  aria-expanded={confirmArchiveId === agent.id}
                  onClick={() => setConfirmArchiveId(agent.id)}
                >
                  Archive
                </button>
              </article>
              {confirmArchiveId === agent.id && (
                <div className="studio-archive-confirm" role="group" aria-label={`Confirm archiving of ${agent.name}`}>
                  <span>Archive this agent? Its runs stay for reference.</span>
                  <button type="button" onClick={() => setConfirmArchiveId(null)}>Cancel</button>
                  <button type="button" disabled={archivingId === agent.id} onClick={() => void archiveAgent(agent.id)}>
                    {archivingId === agent.id ? 'Archiving…' : 'Archive agent'}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="workspace-empty-state">
          <AppIcon name="hub" />
          <h3>No agents yet.</h3>
          <p>Start from a template above, then shape the workflow and run a simulation.</p>
        </div>
      )}
    </>
  );
}
