import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { AgentSummary, AlertOccurrenceSummary, AlertsResponse } from '../../agents/apiTypes';
import { workspaceFetcher } from '../workspaceApi';
import { AppIcon } from '../../components/AppIcon';

interface AgentsResponse { ok: boolean; agents: AgentSummary[] }

interface FiringAlert extends AlertOccurrenceSummary {
  agentId: string;
  agentName: string;
}

const MAX_AGENTS_SCANNED = 25;
const MAX_ALERTS_SHOWN = 20;

/**
 * Header notifications: firing observability alerts aggregated across
 * the signed-in user's agents. Loads lazily on first open (never on
 * page load), scanning at most MAX_AGENTS_SCANNED agents; per-agent
 * failures degrade to silence for that agent rather than failing the
 * whole panel.
 */
export function StudioNotifications() {
  const [open, setOpen] = useState(false);
  const [firing, setFiring] = useState<FiringAlert[] | null>(null);
  const [failed, setFailed] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const agents = await workspaceFetcher<AgentsResponse>('/api/agents');
      const perAgent = await Promise.all(
        agents.agents.slice(0, MAX_AGENTS_SCANNED).map(async (agent): Promise<FiringAlert[]> => {
          try {
            const response = await workspaceFetcher<AlertsResponse>(
              `/api/agents/${encodeURIComponent(agent.id)}/observability/alerts`,
            );
            return response.alerts
              .filter((alert) => alert.state === 'firing')
              .map((alert) => ({ ...alert, agentId: agent.id, agentName: agent.name }));
          } catch {
            return [];
          }
        }),
      );
      setFiring(perAgent.flat().slice(0, MAX_ALERTS_SHOWN));
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    if (firing === null && !failed) void load();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    function onPointerDown(event: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open, firing, failed, load]);

  const count = firing?.length ?? 0;
  return (
    <div className="studio-notifications" ref={rootRef}>
      <button
        type="button"
        className="studio-header-link studio-notifications-button"
        aria-label={`Notifications${count > 0 ? `, ${count} firing alerts` : ''}`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <AppIcon name="notifications" />
        {count > 0 && <span className="studio-notifications-count" aria-hidden="true">{count}</span>}
      </button>
      {open && (
        <div className="studio-notifications-panel" role="dialog" aria-label="Notifications">
          <h2 className="type-heading-3">Firing alerts</h2>
          {failed ? (
            <p>Alerts are unavailable right now.</p>
          ) : firing === null ? (
            <p role="status">Checking alerts…</p>
          ) : firing.length === 0 ? (
            <p>No firing alerts.</p>
          ) : (
            <ul className="studio-notifications-list">
              {firing.map((alert) => (
                <li key={`${alert.agentId}:${alert.id}`}>
                  <span className={`studio-chip studio-alert-severity studio-alert-severity--${alert.severity}`}>
                    {alert.severity}
                  </span>{' '}
                  <Link to={`/studio/${encodeURIComponent(alert.agentId)}`}>{alert.agentName}</Link>{' '}
                  {alert.ruleId}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
