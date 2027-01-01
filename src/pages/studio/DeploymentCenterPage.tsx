import { lazy, Suspense } from 'react';
import { Link } from 'react-router-dom';
import useSWR from 'swr';
import { usePageSEO } from '../../components/common/SEOHead';
import { StatusFooter } from '../../components/StatusFooter';
import { WorkspaceApiError, workspaceFetcher } from '../workspaceApi';
import { useSupabaseUser } from '../useSupabaseUser';
import type { CapabilitiesResponse, DeploymentCenterResponse, DeploymentTargetKind } from '../../agents/apiTypes';
import { StudioHeader, StudioLoading } from './StudioPage';
import '../workspace.css';
import './studio.css';

const WorkspaceAuthPanel = lazy(() => import('../WorkspaceAuthPanel').then((module) => ({ default: module.WorkspaceAuthPanel })));

const TARGET_LABELS: Record<DeploymentTargetKind, string> = {
  website_widget: 'Website widget',
  rest_webhook: 'REST / webhook',
  docker: 'Docker',
};

/**
 * Deployment Center (/studio/deployments): recent deployment jobs
 * across the signed-in user's workspaces. Deep lifecycle actions
 * (approve/apply/rollback) stay in each agent editor's Deploy panel.
 */
export function DeploymentCenterPage() {
  const { user, ready } = useSupabaseUser();
  usePageSEO({
    title: 'Deployment Center',
    description: 'Recent agent deployments for CatalystLab.',
    canonicalPath: '/studio/deployments',
    robots: 'noindex, nofollow',
  });
  const { data: capabilities, error: capabilitiesError } = useSWR<CapabilitiesResponse>(
    user ? ['/api/agents/capabilities', user.id] as const : null,
    ([url]) => workspaceFetcher<CapabilitiesResponse>(url),
  );
  const { data: center, error: centerError, isLoading } = useSWR<DeploymentCenterResponse>(
    user ? ['/api/agents/deployments', user.id] as const : null,
    ([url]) => workspaceFetcher<DeploymentCenterResponse>(url),
  );

  if (!ready) return <StudioLoading />;
  if (!user) {
    return (
      <Suspense fallback={<StudioLoading />}>
        <WorkspaceAuthPanel returnTo="/studio/deployments" />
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
            <h1>Deployment Center</h1>
            <p>{unavailable
              ? 'Agent Studio is not available on this deployment.'
              : capabilitiesError instanceof Error ? capabilitiesError.message : 'Deployments could not be loaded.'}
            </p>
            <Link className="studio-back-link" to="/studio">Back to agents</Link>
          </div>
        </div>
      </div>
    );
  }
  if (!capabilities) return <StudioLoading />;

  const deployments = center?.deployments ?? [];
  return (
    <div className="workspace-home studio-page">
      <StudioHeader user={user} />
      <div className="workspace-home-content studio-content">
        <nav aria-label="Breadcrumb" className="studio-breadcrumb">
          <ol>
            <li><Link to="/studio">Studio</Link></li>
            <li aria-hidden="true">/</li>
            <li aria-current="page">Deployment Center</li>
          </ol>
        </nav>
        <h1 className="type-heading-2">Deployment Center</h1>
        <p className="studio-panel-note">
          Recent deployment jobs across your workspaces. Open an agent to approve, apply, or roll back.
        </p>
        {isLoading ? (
          <p className="studio-loading-copy" role="status">Loading deployments…</p>
        ) : centerError ? (
          <div className="workspace-empty-state">
            <h3>Deployments aren&apos;t available yet</h3>
            <p>{centerError instanceof Error ? centerError.message : 'Deployments could not be loaded.'}</p>
          </div>
        ) : deployments.length === 0 ? (
          <div className="workspace-empty-state">
            <h3>No deployments yet</h3>
            <p>Jobs you start from an agent editor will appear here.</p>
            <Link className="studio-back-link" to="/studio">Back to agents</Link>
          </div>
        ) : (
          <div className="studio-agent-list">
            {deployments.map((item) => (
              <article key={item.job.id} className="studio-agent-row">
                <Link className="studio-agent-name" to={`/studio/${encodeURIComponent(item.agentId)}`}>
                  {item.agentName}
                </Link>
                <span className="studio-chip">{TARGET_LABELS[item.job.targetKind]}</span>
                <span className="studio-chip">{item.job.state}</span>
                <span className="studio-agent-meta">
                  Version {item.job.version} · {new Date(item.job.createdAt).toLocaleDateString()}
                  {item.installation ? ` · ${item.installation.state}` : ''}
                </span>
              </article>
            ))}
          </div>
        )}
      </div>
      <StatusFooter status={capabilities.mode === 'simulation' ? 'Agent Studio · Simulation mode' : 'Agent Studio · Live mode'} />
    </div>
  );
}
