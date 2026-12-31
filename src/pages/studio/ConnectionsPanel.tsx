import { useState, type FormEvent } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import type {
  AgentSummary, ConnectionResponse, ConnectionSummary, ConnectionsResponse, GrantResponse,
  GrantsResponse, McpDiscoveryResponse, McpServerResponse, McpServerUrlSummary, McpServersResponse,
  McpToolResponse, McpToolsResponse, McpToolUrlSummary, OAuthBeginResponse,
} from '../../agents/apiTypes';
import { workspaceFetcher, workspaceMutation } from '../workspaceApi';

interface AgentsResponse { ok: boolean; agents: AgentSummary[] }
interface MockRedirectResponse { ok: boolean; code: string; state: string }

const CONNECTIONS_KEY = '/api/agents/connections';
const SERVERS_KEY = '/api/agents/mcp-servers';
const AGENTS_KEY = '/api/agents';

const KIND_LABELS: Record<ConnectionSummary['kind'], string> = {
  oauth: 'OAuth',
  api_key: 'API key',
  mcp: 'MCP',
};

const CONNECTION_STATUS_LABELS: Record<ConnectionSummary['status'], string> = {
  pending: 'Pending',
  connected: 'Connected',
  disconnected: 'Disconnected',
  error: 'Error',
};

const SERVER_STATUS_LABELS: Record<McpServerUrlSummary['status'], string> = {
  pending: 'Pending',
  trusted: 'Trusted',
  disabled: 'Disabled',
};

const TOOL_STATUS_LABELS: Record<McpToolUrlSummary['status'], string> = {
  active: 'Active',
  quarantined: 'Quarantined',
  disabled: 'Disabled',
};

function shortHash(hash: string): string {
  return `${hash.slice(0, 8)}…`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'This action could not be completed.';
}

/** One registered MCP server: discovered tools, drift quarantine, re-accept. */
function McpServerRow({ server }: { server: McpServerUrlSummary }) {
  const { mutate } = useSWRConfig();
  const toolsKey = `${SERVERS_KEY}/${encodeURIComponent(server.id)}/tools`;
  const { data } = useSWR<McpToolsResponse>(toolsKey, (url: string) => workspaceFetcher<McpToolsResponse>(url));
  const tools = data?.tools ?? [];
  const quarantinedCount = tools.filter((tool) => tool.status === 'quarantined').length;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function discover(): Promise<void> {
    setBusy(true);
    setError('');
    try {
      await workspaceMutation<McpDiscoveryResponse>(
        `${SERVERS_KEY}/${encodeURIComponent(server.id)}/discover`, 'POST', {},
      );
      await mutate(toolsKey);
      await mutate(SERVERS_KEY);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function reaccept(tool: McpToolUrlSummary): Promise<void> {
    setBusy(true);
    setError('');
    try {
      await workspaceMutation<McpToolResponse>(
        `${SERVERS_KEY}/${encodeURIComponent(server.id)}/tools/${encodeURIComponent(tool.id)}/reaccept`, 'POST', {},
      );
      await mutate(toolsKey);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="studio-connection-row">
      <div className="studio-connection-main">
        <p className="studio-connection-name">{server.name}</p>
        <p className="studio-connection-meta">
          <code>{server.endpoint}</code>
          {' · '}
          <span className="studio-chip">{SERVER_STATUS_LABELS[server.status]}</span>
          {tools.length > 0 && (
            <>
              {' · '}<span>{tools.length === 1 ? '1 tool' : `${tools.length} tools`}</span>
            </>
          )}
          {quarantinedCount > 0 && (
            <>
              {' · '}<span className="studio-chip studio-chip--warn">{quarantinedCount} quarantined</span>
            </>
          )}
        </p>
        {tools.length > 0 && (
          <ul className="studio-mcp-tools">
            {tools.map((tool) => (
              <li key={tool.id}>
                <span>{tool.name}</span>
                {' · '}
                <code title={tool.schemaHash}>{shortHash(tool.schemaHash)}</code>
                {' · '}
                <span className={tool.status === 'quarantined' ? 'studio-chip studio-chip--warn' : 'studio-chip'}>
                  {TOOL_STATUS_LABELS[tool.status]}
                </span>
                {tool.status === 'quarantined' && (
                  <>
                    {' '}
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Re-accept ${tool.name}`}
                      onClick={() => { void reaccept(tool); }}
                    >
                      Re-accept
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        {error && <p className="studio-panel-error" role="alert">{error}</p>}
      </div>
      <div className="studio-connection-actions">
        <button
          type="button"
          disabled={busy}
          aria-label={`Discover tools for ${server.name}`}
          onClick={() => { void discover(); }}
        >
          Discover tools
        </button>
      </div>
    </li>
  );
}

/**
 * Studio-home connections panel (Plan 04). Everything here runs against the
 * deterministic mock provider: connections are labelled as such, secrets are
 * write-only (the API only ever reports whether one is stored), and MCP tool
 * drift shows up as a quarantine badge until a human re-accepts it.
 */
export function ConnectionsPanel() {
  const { mutate } = useSWRConfig();
  const { data: connectionsData } = useSWR<ConnectionsResponse>(
    CONNECTIONS_KEY, (url: string) => workspaceFetcher<ConnectionsResponse>(url),
  );
  const { data: serversData } = useSWR<McpServersResponse>(
    SERVERS_KEY, (url: string) => workspaceFetcher<McpServersResponse>(url),
  );
  const { data: agentsData } = useSWR<AgentsResponse>(
    AGENTS_KEY, (url: string) => workspaceFetcher<AgentsResponse>(url),
  );
  const connections = connectionsData?.connections ?? [];
  const servers = serversData?.servers ?? [];
  const agents = agentsData?.agents ?? [];

  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<ConnectionSummary['kind']>('oauth');
  const [secret, setSecret] = useState('');
  const [serverName, setServerName] = useState('');
  const [serverEndpoint, setServerEndpoint] = useState('');
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const agentId = selectedAgentId || agents[0]?.id || '';
  const grantsKey = agentId ? `${AGENTS_KEY}/${encodeURIComponent(agentId)}/connection-grants` : null;
  const { data: grantsData } = useSWR<GrantsResponse>(
    grantsKey, (url: string) => workspaceFetcher<GrantsResponse>(url),
  );
  const grants = grantsData?.grants ?? [];

  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  async function addConnection(event: FormEvent): Promise<void> {
    event.preventDefault();
    const trimmed = label.trim();
    if (!trimmed) return;
    setBusyId('add-connection');
    setError('');
    try {
      const body: Record<string, unknown> = { kind, provider: 'mock', label: trimmed };
      if (kind === 'api_key' && secret) body.secret = secret;
      await workspaceMutation<ConnectionResponse>(CONNECTIONS_KEY, 'POST', body);
      setLabel('');
      setSecret('');
      await mutate(CONNECTIONS_KEY);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  async function connect(connection: ConnectionSummary): Promise<void> {
    setBusyId(connection.id);
    setError('');
    try {
      const redirectUri = `${window.location.origin}/studio`;
      const base = `${CONNECTIONS_KEY}/${encodeURIComponent(connection.id)}`;
      const begun = await workspaceMutation<OAuthBeginResponse>(`${base}/oauth/begin`, 'POST', { redirectUri });
      // Mock bridge: resolves the mock authorize URL to code+state exactly
      // as the mock provider's redirect would. Mock provider only.
      const bridged = await workspaceMutation<MockRedirectResponse>(
        `${base}/oauth/mock-redirect`, 'POST', { authorizeUrl: begun.authorizeUrl },
      );
      await workspaceMutation<ConnectionResponse>(`${base}/oauth/callback`, 'POST', {
        code: bridged.code, state: bridged.state, redirectUri,
      });
      await mutate(CONNECTIONS_KEY);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  async function disconnect(connection: ConnectionSummary): Promise<void> {
    setBusyId(connection.id);
    setError('');
    try {
      await workspaceMutation(
        `${CONNECTIONS_KEY}/${encodeURIComponent(connection.id)}/disconnect`, 'POST', {},
      );
      await mutate(CONNECTIONS_KEY);
      if (grantsKey) await mutate(grantsKey);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  async function registerServer(event: FormEvent): Promise<void> {
    event.preventDefault();
    const name = serverName.trim();
    const endpoint = serverEndpoint.trim();
    if (!name || !endpoint) return;
    setBusyId('add-server');
    setError('');
    try {
      await workspaceMutation<McpServerResponse>(SERVERS_KEY, 'POST', { name, endpoint });
      setServerName('');
      setServerEndpoint('');
      await mutate(SERVERS_KEY);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  async function toggleGrant(connection: ConnectionSummary, checked: boolean): Promise<void> {
    if (!agentId || !grantsKey) return;
    setBusyId(`grant:${connection.id}`);
    setError('');
    try {
      if (checked) {
        await workspaceMutation<GrantResponse>(grantsKey, 'POST', { connectionId: connection.id });
      } else {
        // Refetch first so a fast on→off toggle still finds the grant row
        // instead of relying on possibly-stale render state.
        const fresh = await mutate<GrantsResponse>(grantsKey);
        const list = fresh?.grants ?? grants;
        const existing = list.find((grant) => grant.connectionId === connection.id);
        if (existing) {
          await workspaceMutation<GrantResponse>(
            `${grantsKey}/${encodeURIComponent(existing.id)}`, 'DELETE', {},
          );
        }
      }
      await mutate(grantsKey);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section aria-label="Connections" className="studio-connections">
      <div className="studio-section-heading">
        <h2>Connections</h2>
        <p>
          <strong>Mock provider — no live connection.</strong>
          {' '}
          Credentials are sealed on the server; this panel only shows whether one is stored.
          Agents can use a connection only when you grant it below.
        </p>
      </div>

      {error && <p className="studio-panel-error" role="alert">{error}</p>}

      <form className="studio-connections-form" onSubmit={(event) => { void addConnection(event); }}>
        <div className="studio-field">
          <label htmlFor="studio-connection-label">Connection label</label>
          <input
            id="studio-connection-label"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="e.g. Mock CRM"
          />
        </div>
        <div className="studio-field">
          <label htmlFor="studio-connection-kind">Connection kind</label>
          <select
            id="studio-connection-kind"
            value={kind}
            onChange={(event) => setKind(event.target.value as ConnectionSummary['kind'])}
          >
            <option value="oauth">OAuth</option>
            <option value="api_key">API key</option>
            <option value="mcp">MCP</option>
          </select>
        </div>
        {kind === 'api_key' && (
          <div className="studio-field">
            <label htmlFor="studio-connection-secret">API secret (stored sealed)</label>
            <input
              id="studio-connection-secret"
              type="password"
              autoComplete="off"
              value={secret}
              onChange={(event) => setSecret(event.target.value)}
            />
          </div>
        )}
        <button type="submit" disabled={busyId === 'add-connection' || !label.trim()}>
          Add connection
        </button>
      </form>

      {connections.length === 0 ? (
        <p className="studio-panel-note">No connections yet. Add a mock connection to get started.</p>
      ) : (
        <ul className="studio-connections-list">
          {connections.map((connection) => (
            <li key={connection.id} className="studio-connection-row">
              <div className="studio-connection-main">
                <p className="studio-connection-name">{connection.label}</p>
                <p className="studio-connection-meta">
                  <span>{KIND_LABELS[connection.kind]}</span>
                  {' · '}
                  <span>Mock provider</span>
                  {' · '}
                  <span className="studio-chip">{CONNECTION_STATUS_LABELS[connection.status]}</span>
                  {' · '}
                  <span>{connection.hasSecret ? 'Secret stored' : 'No secret stored'}</span>
                  {connection.externalAccount && (
                    <>
                      {' · '}
                      <span>{connection.externalAccount}</span>
                    </>
                  )}
                </p>
              </div>
              <div className="studio-connection-actions">
                {connection.kind === 'oauth' && connection.status !== 'connected' && (
                  <button
                    type="button"
                    disabled={busyId === connection.id}
                    aria-label={`Connect ${connection.label}`}
                    onClick={() => { void connect(connection); }}
                  >
                    Connect
                  </button>
                )}
                {connection.status !== 'disconnected' && (
                  <button
                    type="button"
                    disabled={busyId === connection.id}
                    aria-label={`Disconnect ${connection.label}`}
                    onClick={() => { void disconnect(connection); }}
                  >
                    Disconnect
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="studio-section-heading">
        <h3>MCP servers</h3>
        <p>Discovered tools are pinned by schema hash. A changed hash quarantines the tool until you re-accept it.</p>
      </div>

      <form className="studio-connections-form" onSubmit={(event) => { void registerServer(event); }}>
        <div className="studio-field">
          <label htmlFor="studio-mcp-name">MCP server name</label>
          <input
            id="studio-mcp-name"
            value={serverName}
            onChange={(event) => setServerName(event.target.value)}
            placeholder="e.g. Docs MCP"
          />
        </div>
        <div className="studio-field">
          <label htmlFor="studio-mcp-endpoint">MCP endpoint</label>
          <input
            id="studio-mcp-endpoint"
            value={serverEndpoint}
            onChange={(event) => setServerEndpoint(event.target.value)}
            placeholder="https://example.com/mcp"
          />
        </div>
        <button type="submit" disabled={busyId === 'add-server' || !serverName.trim() || !serverEndpoint.trim()}>
          Register MCP server
        </button>
      </form>

      {servers.length === 0 ? (
        <p className="studio-panel-note">No MCP servers yet.</p>
      ) : (
        <ul className="studio-connections-list">
          {servers.map((server) => (
            <McpServerRow key={server.id} server={server} />
          ))}
        </ul>
      )}

      <div className="studio-section-heading">
        <h3>Agent grants</h3>
        <p>Deny by default: an agent can use only the connections granted here. Disconnecting a connection suspends its grants.</p>
      </div>

      {agents.length === 0 ? (
        <p className="studio-panel-note">No agents yet. Create an agent to grant connections to.</p>
      ) : (
        <>
          <div className="studio-field">
            <label htmlFor="studio-grant-agent">Agent for grants</label>
            <select
              id="studio-grant-agent"
              value={agentId}
              onChange={(event) => setSelectedAgentId(event.target.value)}
            >
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>{agent.name}</option>
              ))}
            </select>
          </div>
          {connections.length === 0 ? (
            <p className="studio-panel-note">Add a connection first, then grant it to an agent.</p>
          ) : (
            <ul className="studio-connections-list">
              {connections.map((connection) => {
                const granted = grants.some((grant) => grant.connectionId === connection.id);
                return (
                  <li key={connection.id} className="studio-connection-row">
                    <label className="studio-grant-toggle">
                      <input
                        type="checkbox"
                        checked={granted}
                        disabled={busyId === `grant:${connection.id}`}
                        onChange={(event) => { void toggleGrant(connection, event.target.checked); }}
                      />
                      {` Grant ${connection.label}`}
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
