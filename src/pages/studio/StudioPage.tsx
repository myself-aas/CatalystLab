import { lazy, Suspense } from 'react';
import { Link, useParams } from 'react-router-dom';
import useSWR from 'swr';
import type { User } from '@supabase/auth-js';
import { BrandSplashMark } from '../../components/BrandSplashMark';
import { usePageSEO } from '../../components/common/SEOHead';
import { WorkspaceApiError, workspaceFetcher } from '../workspaceApi';
import { useSupabaseUser } from '../useSupabaseUser';
import type { AgentDetail, CapabilitiesResponse } from '../../agents/apiTypes';
import { StatusFooter } from '../../components/StatusFooter';
import { AgentEditor } from './AgentEditor';
import { AgentList } from './AgentList';
import { StudioNotifications } from './StudioNotifications';
import { ConnectionsPanel } from './ConnectionsPanel';
import { EvaluationPanel } from './EvaluationPanel';
import { MarketplacePanel } from './MarketplacePanel';
import { GenUiPanel } from './GenUiPanel';
import { KnowledgePanel } from './KnowledgePanel';
import '../workspace.css';
import './studio.css';

const WorkspaceAuthPanel = lazy(() => import('../WorkspaceAuthPanel').then((module) => ({ default: module.WorkspaceAuthPanel })));

interface DetailResponse { ok: boolean; agent: AgentDetail }

function displayNameFor(user: User): string {
  return [user.user_metadata?.full_name, user.user_metadata?.name, user.user_metadata?.display_name, user.email]
    .find((value): value is string => typeof value === 'string' && value.trim().length > 0) ?? 'Signed in';
}

export function StudioHeader({ user }: { user: User }) {
  function handleSignOut() {
    void import('../../lib/supabase')
      .then(({ signOutSupabase }) => signOutSupabase())
      .catch(() => undefined);
  }
  return (
    <header className="workspace-home-header studio-header">
      <Link className="workspace-brand" to="/studio">
        <span className="workspace-brand-mark"><img src="/brand/clab-mark.svg" alt="" width={20} height={20} /></span>
        <span><strong>clab</strong>{' '}<small>AGENT STUDIO</small></span>
      </Link>
      <div className="workspace-home-user studio-header-user">
        <Link className="studio-header-link" to="/workspace">Projects</Link>
        <Link className="studio-header-link studio-header-link--hub" to="/studio/integrations">Integrations</Link>
        <Link className="studio-header-link studio-header-link--hub" to="/studio/deployments">Deployments</Link>
        <StudioNotifications />
        <span>{displayNameFor(user)}</span>
        <md-outlined-button onclick={handleSignOut}>Sign out</md-outlined-button>
      </div>
    </header>
  );
}

export function StudioLoading() {
  return (
    <div className="workspace-loading" role="status">
      <BrandSplashMark />
      <p>Opening the agent studio…</p>
    </div>
  );
}

/**
 * Agent Studio shell for /studio and /studio/:agentId. Signed-out visitors
 * get the workspace sign-in panel; when the deployment has the studio flag
 * off, capabilities 404s and the unavailable panel shows instead of a list.
 * An agent route loads the agent detail (404 for other workspaces' agents)
 * and renders the outline editor under the "Agent editor" heading.
 */
export function StudioPage() {
  const { agentId } = useParams();
  const { user, ready } = useSupabaseUser();
  usePageSEO({
    title: 'Agent Studio',
    description: 'Private agent studio for CatalystLab simulations.',
    canonicalPath: '/studio',
    robots: 'noindex, nofollow',
  });
  const { data: capabilities, error: capabilitiesError } = useSWR<CapabilitiesResponse>(
    user ? ['/api/agents/capabilities', user.id] as const : null,
    ([url]) => workspaceFetcher<CapabilitiesResponse>(url),
  );
  const { data: detailData, error: detailError } = useSWR<DetailResponse>(
    user && agentId ? [`/api/agents/${encodeURIComponent(agentId)}`, user.id] as const : null,
    ([url]) => workspaceFetcher<DetailResponse>(url),
  );

  if (!ready) return <StudioLoading />;

  if (!user) {
    return (
      <Suspense fallback={<StudioLoading />}>
        <WorkspaceAuthPanel returnTo={agentId ? `/studio/${encodeURIComponent(agentId)}` : '/studio'} />
      </Suspense>
    );
  }

  if (capabilitiesError) {
    const unavailable = capabilitiesError instanceof WorkspaceApiError && capabilitiesError.status === 404;
    return (
      <div className="workspace-home studio-page">
        <StudioHeader user={user} />
        <div className="workspace-home-content studio-content">
          <div className="studio-unavailable">
            <h1>Agent Studio</h1>
            <p>{unavailable
              ? 'Agent Studio is not available on this deployment.'
              : capabilitiesError instanceof Error ? capabilitiesError.message : 'Agent Studio could not be loaded.'}
            </p>
            <Link className="studio-back-link" to="/workspace">Back to your projects</Link>
          </div>
        </div>
      </div>
    );
  }

  if (!capabilities) return <StudioLoading />;

  return (
    <div className="workspace-home studio-page">
      <StudioHeader user={user} />
      {agentId ? (
        <div className="workspace-home-content studio-content">
          <h1 className="type-heading-2">Agent editor</h1>
          {detailError ? (
            <div className="studio-unavailable">
              <p>{detailError instanceof WorkspaceApiError && detailError.status === 404
                ? 'Agent not found. It may have been archived, or it belongs to another workspace.'
                : detailError instanceof Error ? detailError.message : 'This agent could not be loaded.'}
              </p>
              <Link className="studio-back-link" to="/studio">Back to agents</Link>
            </div>
          ) : detailData ? (
            <>
              <nav aria-label="Breadcrumb" className="studio-breadcrumb">
                <ol>
                  <li><Link to="/studio">Studio</Link></li>
                  <li aria-hidden="true">/</li>
                  <li aria-current="page">{detailData.agent.name}</li>
                </ol>
              </nav>
              <AgentEditor
                owner={user.id}
                agent={detailData.agent}
                compilerEnabled={capabilities.compiler === 'deterministic'}
              />
            </>
          ) : (
            <StudioLoading />
          )}
        </div>
      ) : (
        <div className="workspace-home-content studio-content">
          <AgentList user={user} compilerEnabled={capabilities.compiler === 'deterministic'} />
          <MarketplacePanel />
          <ConnectionsPanel />
          <KnowledgePanel />
          <EvaluationPanel />
          <GenUiPanel />
        </div>
      )}
      <StatusFooter status={capabilities.mode === 'simulation' ? 'Agent Studio · Simulation mode' : 'Agent Studio · Live mode'} />
    </div>
  );
}
