import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import useSWR from 'swr';
import type { User } from '@supabase/auth-js';
import { AppIcon } from '../../components/AppIcon';
import { AGENT_TEMPLATES, type AgentTemplate } from '../../agents/templates';
import { toolMeta } from '../../agents/toolCatalog';
import type { AgentSummary } from '../../agents/apiTypes';
import { workspaceFetcher, workspaceMutation } from '../workspaceApi';
import { PromptCreatePanel } from './PromptCreate';

interface AgentsResponse { ok: boolean; agents: AgentSummary[] }
interface CreatedResponse { ok: boolean; agent: { id: string } }

function templateScopes(template: AgentTemplate): string {
  return [...new Set(template.manifest.tools.flatMap((tool) => tool.scopes))].join(', ');
}

function templateNeedsApproval(template: AgentTemplate): boolean {
  return template.manifest.tools.some((tool) => toolMeta(tool.toolId)?.consequential);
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

  const agents = data?.agents ?? [];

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
        <div className="studio-template-grid">
          {AGENT_TEMPLATES.map((template) => (
            <article key={template.id} className="workspace-template-card studio-template-card">
              <span className="workspace-template-card-kicker">{template.category.toUpperCase()}</span>
              <h3>{template.title}</h3>
              <p>{template.summary}</p>
              <p className="studio-template-scopes">Scopes: {templateScopes(template)}</p>
              <div className="studio-chip-row">
                <span className="studio-chip">Mock tools</span>
                {templateNeedsApproval(template) && <span className="studio-chip studio-chip--warn">Needs approval</span>}
              </div>
              <button
                type="button"
                aria-label={`Create agent from template ${template.title}`}
                disabled={creatingId !== null}
                onClick={() => void createFromTemplate(template)}
              >
                {creatingId === template.id ? 'Creating…' : 'Create agent'}
              </button>
            </article>
          ))}
        </div>
      </section>

      <div className="studio-section-heading studio-agents-heading">
        <div><h2 className="type-heading-2">Your agents</h2></div>
        <span>{agents.length} saved</span>
      </div>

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
          {agents.map((agent) => (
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
