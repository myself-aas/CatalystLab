import { useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import type {
  AgentMetricsSummary, AlertEvaluationResponse, AlertNotificationRouteResponse,
  AlertNotificationRoutesResponse, AlertResponse, AlertsResponse, AuditResponse,
  CreateAlertNotificationRouteRequest, ErasureResponse, ExportResponse, MetricsResponse,
  RetentionResponse, RunTracePayload, TraceResponse,
} from '../../agents/apiTypes';
import { workspaceFetcher, workspaceMutation } from '../workspaceApi';

function formatPercent(value: number | null): string {
  if (value === null) return '—';
  return `${Math.round(value * 100)}%`;
}

function formatDuration(ms: number | null): string {
  if (ms === null) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Observability request failed.';
}

/**
 * Observability & governance panel (Plan 09, WS-10 mock core): ledger-
 * computed metrics, threshold alerts with evaluate/acknowledge, per-run
 * trace derivation, the audit tail, retention purge, JSON export, and
 * owner-only erasure with typed confirmation. Everything describes
 * simulation runs; nothing is sent to an external collector.
 */
export function ObservabilityPanel({ agentId, owner }: { agentId: string; owner: string }) {
  const { mutate } = useSWRConfig();
  const encodedAgentId = encodeURIComponent(agentId);
  const base = `/api/agents/${encodedAgentId}/observability`;
  const metricsKey = [`${base}/metrics`, owner] as const;
  const alertsKey = [`${base}/alerts`, owner] as const;
  const auditKey = [`${base}/audit`, owner] as const;
  const routesKey = [`${base}/alert-routes`, owner] as const;
  const { data: metricsData } = useSWR<MetricsResponse>(
    metricsKey, ([url]) => workspaceFetcher<MetricsResponse>(url),
  );
  const { data: alertsData } = useSWR<AlertsResponse>(
    alertsKey, ([url]) => workspaceFetcher<AlertsResponse>(url),
  );
  const { data: auditData } = useSWR<AuditResponse>(
    auditKey, ([url]) => workspaceFetcher<AuditResponse>(url),
  );
  const { data: routesData } = useSWR<AlertNotificationRoutesResponse>(
    routesKey, ([url]) => workspaceFetcher<AlertNotificationRoutesResponse>(url),
  );
  const metrics: AgentMetricsSummary | null = metricsData?.metrics ?? null;
  const alerts = alertsData?.alerts ?? [];
  const audit = auditData?.audit ?? [];
  const alertRoutes = routesData?.routes ?? [];

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [runIdInput, setRunIdInput] = useState('');
  const [trace, setTrace] = useState<RunTracePayload | null>(null);
  const [exportJson, setExportJson] = useState<string | null>(null);
  const [eraseConfirm, setEraseConfirm] = useState('');
  const [routeLabel, setRouteLabel] = useState('');
  const [routeChannel, setRouteChannel] = useState<'audit' | 'webhook'>('audit');
  const [routeDestination, setRouteDestination] = useState('');
  const [routeSeverity, setRouteSeverity] = useState<'warning' | 'critical'>('warning');

  const refresh = async () => {
    await mutate(metricsKey);
    await mutate(alertsKey);
    await mutate(auditKey);
    await mutate(routesKey);
  };

  const runBusy = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  };

  const evaluateAlerts = () => runBusy(async () => {
    const response = await workspaceMutation<AlertEvaluationResponse>(`${base}/alerts/evaluate`, 'POST', {});
    const createdCount = response.evaluation.created.length;
    setNotice(createdCount > 0
      ? `Alert evaluation fired ${createdCount} new occurrence${createdCount === 1 ? '' : 's'}.`
      : 'Alert evaluation complete: no new occurrences.');
    await refresh();
  });

  const acknowledge = (alertId: string) => runBusy(async () => {
    await workspaceMutation<AlertResponse>(`${base}/alerts/${encodeURIComponent(alertId)}/ack`, 'POST', {});
    setNotice('Alert acknowledged.');
    await refresh();
  });

  const loadTrace = () => runBusy(async () => {
    const runId = runIdInput.trim();
    if (!runId) throw new Error('Enter a run id to load its trace.');
    const response = await workspaceFetcher<TraceResponse>(`${base}/traces/${encodeURIComponent(runId)}`);
    setTrace(response.trace);
  });

  const purge = () => runBusy(async () => {
    const response = await workspaceMutation<RetentionResponse>(`${base}/retention/purge`, 'POST', {});
    const { runEvents, runToolCalls, approvals } = response.retention;
    setNotice(`Retention purge deleted ${runEvents} run events, ${runToolCalls} tool calls, and ${approvals} approvals. Run summaries were kept.`);
    await refresh();
  });

  const exportBundle = () => runBusy(async () => {
    const response = await workspaceFetcher<ExportResponse>(`${base}/export`);
    setExportJson(JSON.stringify(response.bundle, null, 2));
    setNotice('Export bundle loaded below. Connections and secrets are never included.');
  });

  const erase = () => runBusy(async () => {
    const response = await workspaceMutation<ErasureResponse>(`${base}/erase`, 'POST', { confirm: eraseConfirm });
    setNotice(`Operational data erased and agent archived (${response.erasure.counts['executionRuns'] ?? 0} runs removed). Immutable published versions are retained by design.`);
    await refresh();
  });

  const createAlertRoute = () => runBusy(async () => {
    const label = routeLabel.trim();
    if (!label) throw new Error('Enter a label for the alert route.');
    const body: CreateAlertNotificationRouteRequest = {
      label,
      channel: routeChannel,
      minSeverity: routeSeverity,
      ...(routeChannel === 'webhook' ? { destination: routeDestination.trim() } : {}),
    };
    await workspaceMutation<AlertNotificationRouteResponse>(`${base}/alert-routes`, 'POST', body);
    setRouteLabel('');
    setRouteDestination('');
    setNotice('Alert notification route created.');
    await refresh();
  });

  const deleteAlertRoute = (routeId: string) => runBusy(async () => {
    await workspaceMutation<{ ok: boolean }>(
      `${base}/alert-routes/${encodeURIComponent(routeId)}`, 'DELETE', {},
    );
    setNotice('Alert notification route deleted.');
    await refresh();
  });

  const spans = trace?.resourceSpans[0]?.scopeSpans[0]?.spans ?? [];

  return (
    <section className="studio-panel" aria-label="Observability">
      <h2 className="type-heading-2">Observability</h2>
      {notice && <p className="studio-panel-note" role="status">{notice}</p>}
      {error && <p className="studio-panel-error" role="alert">{error}</p>}
      <p className="studio-panel-note">
        Simulation runs are measured from the run ledger — no fabricated numbers, and nothing
        leaves this control plane for a collector.
      </p>

      {metrics ? (
        <ul className="studio-obs-metrics">
          <li><span>Runs sampled</span><strong>{metrics.runs.sampled}</strong></li>
          <li><span>Error rate</span><strong>{formatPercent(metrics.runs.errorRate)}</strong></li>
          <li><span>p50 duration</span><strong>{formatDuration(metrics.durationMs.p50)}</strong></li>
          <li><span>p95 duration</span><strong>{formatDuration(metrics.durationMs.p95)}</strong></li>
          <li><span>Tokens</span><strong>{metrics.tokens.total}</strong></li>
          <li><span>Tool failures</span><strong>{formatPercent(metrics.tools.failureRate)}</strong></li>
          <li><span>Stuck runs</span><strong>{metrics.saturation.stuck}</strong></li>
          <li><span>Waiting approval</span><strong>{metrics.saturation.waitingApproval}</strong></li>
          <li><span>Deployment success</span><strong>{formatPercent(metrics.deployments.successRate)}</strong></li>
          <li><span>Latest eval pass rate</span><strong>{formatPercent(metrics.evaluations.latestPassRate)}</strong></li>
        </ul>
      ) : (
        <p className="studio-panel-note">Loading observability metrics…</p>
      )}

      <div className="studio-obs-actions">
        <button type="button" className="studio-publish-button" disabled={busy} onClick={() => void evaluateAlerts()}>
          Evaluate alerts
        </button>
        <button type="button" className="studio-publish-button" disabled={busy} onClick={() => void purge()}>
          Purge old detail
        </button>
        <button type="button" className="studio-publish-button" disabled={busy} onClick={() => void exportBundle()}>
          Export bundle
        </button>
      </div>

      <form
        className="studio-obs-form"
        onSubmit={(event) => {
          event.preventDefault();
          void createAlertRoute();
        }}
      >
        <label>
          Alert route label
          <input
            type="text"
            value={routeLabel}
            onChange={(event) => setRouteLabel(event.target.value)}
            placeholder="route label"
          />
        </label>
        <label>
          Channel
          <select
            value={routeChannel}
            onChange={(event) => setRouteChannel(event.target.value as 'audit' | 'webhook')}
          >
            <option value="audit">Audit ledger</option>
            <option value="webhook">Webhook</option>
          </select>
        </label>
        {routeChannel === 'webhook' && (
          <label>
            Webhook URL
            <input
              type="url"
              value={routeDestination}
              onChange={(event) => setRouteDestination(event.target.value)}
              placeholder="https://…"
            />
          </label>
        )}
        <label>
          Minimum severity
          <select
            value={routeSeverity}
            onChange={(event) => setRouteSeverity(event.target.value as 'warning' | 'critical')}
          >
            <option value="warning">Warning and above</option>
            <option value="critical">Critical only</option>
          </select>
        </label>
        <button type="submit" className="studio-publish-button" disabled={busy}>
          Add alert route
        </button>
      </form>
      {alertRoutes.length > 0 && (
        <ul className="studio-obs-alerts">
          {alertRoutes.map((route) => (
            <li key={route.id} className="studio-obs-alert">
              <span>
                <strong>{route.label}</strong> · {route.channel} · min {route.minSeverity}
                {route.channel === 'webhook' ? ` · ${route.destination}` : ''}
              </span>
              <button
                type="button"
                className="studio-publish-button"
                disabled={busy}
                onClick={() => void deleteAlertRoute(route.id)}
              >
                Delete route
              </button>
            </li>
          ))}
        </ul>
      )}

      {alerts.length > 0 && (
        <ul className="studio-obs-alerts">
          {alerts.map((alert) => (
            <li key={alert.id} className="studio-obs-alert">
              <span>
                <strong>{alert.ruleId}</strong> · {alert.severity} · {alert.state} · value {alert.value} vs threshold {alert.threshold}
              </span>
              {alert.state !== 'resolved' && (
                <button
                  type="button"
                  className="studio-publish-button"
                  disabled={busy}
                  onClick={() => void acknowledge(alert.id)}
                >
                  Acknowledge
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <form
        className="studio-obs-form"
        onSubmit={(event) => {
          event.preventDefault();
          void loadTrace();
        }}
      >
        <label>
          Run id for trace
          <input
            type="text"
            value={runIdInput}
            onChange={(event) => setRunIdInput(event.target.value)}
            placeholder="run id"
          />
        </label>
        <button type="submit" className="studio-publish-button" disabled={busy}>
          Load trace
        </button>
      </form>
      {trace && (
        <div className="studio-obs-trace">
          <p className="studio-panel-note">
            Trace for run {trace.run.id} ({trace.run.status}) — {spans.length} spans, derived from the ledger.
          </p>
          <ul className="studio-obs-spans">
            {spans.map((span) => (
              <li key={span.spanId}>
                <code className="studio-obs-span-name">{span.name}</code>
                <span> status {span.status.code}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {exportJson && (
        <pre
          className="studio-obs-export"
          role="region"
          aria-label="Export bundle JSON"
          tabIndex={0}
        >
          {exportJson}
        </pre>
      )}

      {audit.length > 0 && (
        <div className="studio-obs-audit">
          <h3 className="type-heading-3">Audit tail</h3>
          <ul className="studio-obs-audit-list">
            {audit.slice(0, 10).map((entry) => (
              <li key={entry.id}>
                <code className="studio-obs-span-name">{entry.action}</code>
                <span> · {entry.createdAt}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <form
        className="studio-obs-form"
        onSubmit={(event) => {
          event.preventDefault();
          void erase();
        }}
      >
        <label>
          Type ERASE to confirm erasure
          <input
            type="text"
            value={eraseConfirm}
            onChange={(event) => setEraseConfirm(event.target.value)}
            placeholder="ERASE"
            autoComplete="off"
          />
        </label>
        <button
          type="submit"
          className="studio-publish-button"
          disabled={busy || eraseConfirm !== 'ERASE'}
        >
          Erase operational data
        </button>
      </form>
      <p className="studio-panel-note">
        Erasure is owner-only: it purges operational ledgers and archives the agent. Immutable
        published versions and profile snapshots are retained by design.
      </p>
    </section>
  );
}
