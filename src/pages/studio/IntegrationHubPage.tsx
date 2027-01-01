import { lazy, Suspense } from 'react';
import { Link } from 'react-router-dom';
import useSWR from 'swr';
import { usePageSEO } from '../../components/common/SEOHead';
import { StatusFooter } from '../../components/StatusFooter';
import { WorkspaceApiError, workspaceFetcher } from '../workspaceApi';
import { useSupabaseUser } from '../useSupabaseUser';
import type { CapabilitiesResponse } from '../../agents/apiTypes';
import { ConnectionsPanel } from './ConnectionsPanel';
import { StudioHeader, StudioLoading } from './StudioPage';
import '../workspace.css';
import './studio.css';

const WorkspaceAuthPanel = lazy(() => import('../WorkspaceAuthPanel').then((module) => ({ default: module.WorkspaceAuthPanel })));

/**
 * Integration Hub (/studio/integrations): workspace-level view of
 * connections and MCP servers. Per-agent capability grants stay in the
 * agent editor's Connections panel.
 */
export function IntegrationHubPage() {
  const { user, ready } = useSupabaseUser();
  usePageSEO({
    title: 'Integration Hub',
    description: 'Workspace integrations for CatalystLab agents.',
    canonicalPath: '/studio/integrations',
    robots: 'noindex, nofollow',
  });
  const { data: capabilities, error: capabilitiesError } = useSWR<CapabilitiesResponse>(
    user ? ['/api/agents/capabilities', user.id] as const : null,
    ([url]) => workspaceFetcher<CapabilitiesResponse>(url),
  );

  if (!ready) return <StudioLoading />;
  if (!user) {
    return (
      <Suspense fallback={<StudioLoading />}>
        <WorkspaceAuthPanel returnTo="/studio/integrations" />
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
            <h1>Integration Hub</h1>
            <p>{unavailable
              ? 'Agent Studio is not available on this deployment.'
              : capabilitiesError instanceof Error ? capabilitiesError.message : 'Integrations could not be loaded.'}
            </p>
            <Link className="studio-back-link" to="/studio">Back to agents</Link>
          </div>
        </div>
      </div>
    );
  }
  if (!capabilities) return <StudioLoading />;

  return (
    <div className="workspace-home studio-page">
      <StudioHeader user={user} />
      <div className="workspace-home-content studio-content">
        <nav aria-label="Breadcrumb" className="studio-breadcrumb">
          <ol>
            <li><Link to="/studio">Studio</Link></li>
            <li aria-hidden="true">/</li>
            <li aria-current="page">Integration Hub</li>
          </ol>
        </nav>
        <h1 className="type-heading-2">Integration Hub</h1>
        <p className="studio-panel-note">
          Workspace connections and MCP servers. Per-agent grants live in each agent&apos;s editor.
        </p>
        <ConnectionsPanel />
      </div>
      <StatusFooter status={capabilities.mode === 'simulation' ? 'Agent Studio · Simulation mode' : 'Agent Studio · Live mode'} />
    </div>
  );
}
