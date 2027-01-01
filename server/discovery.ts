import type { Request, Response } from 'express';
import { DISCOVERY_REGISTRY, type DiscoveryRoute } from './discoveryRegistry';

/**
 * D18: public discovery endpoints for the APIs this deployment
 * actually operates — an OpenAPI 3.1 document (`/api/openapi.json`)
 * and a human-readable index (`/api/docs`), both generated from the
 * operated-route registry so they cannot drift from the routers.
 *
 * OAuth metadata is intentionally absent: this deployment operates no
 * OAuth authorization server. API access uses bearer JWTs issued by
 * the deployment's identity provider (Supabase); the OpenAPI
 * security scheme says exactly that and nothing more. Publishing
 * authorization-server or protected-resource metadata for resources
 * not operated here would be false advertising (DISC-01/02/04).
 */

export interface DiscoveryGroup {
  name: string;
  description: string;
  prefix: string;
}

export const DISCOVERY_GROUPS: DiscoveryGroup[] = [
  { name: 'Capabilities', description: 'Control-plane capability advertisement.', prefix: '/api/agents/capabilities' },
  { name: 'Agents', description: 'Agent definitions, versions, runs, and profiles.', prefix: '/api/agents' },
  { name: 'Runs', description: 'Run creation, traces, events, and approvals.', prefix: '/api/agents/:id/runs' },
  { name: 'Observability', description: 'Metrics, alerts, audit, export, retention, erasure.', prefix: '/api/agents/:id/observability' },
  { name: 'Deployments', description: 'Deployment jobs, installs, credentials, marketplace.', prefix: '/api/agents/:id/deployments' },
  { name: 'Evaluations', description: 'Datasets, suites, runs, comparisons, and reviews.', prefix: '/api/agents/:agentId/evaluation' },
  { name: 'Knowledge', description: 'Knowledge sources and scoped memories.', prefix: '/api/agents/knowledge-sources' },
  { name: 'Connections', description: 'Workspace connections, MCP servers, and grants.', prefix: '/api/agents/connections' },
  { name: 'Workspaces', description: 'Workspace aggregation, usage meters, and members.', prefix: '/api/agents/workspaces' },
  { name: 'A2A pilot', description: 'Agent Cards and message/send (enabled only with A2A_PILOT=1).', prefix: '/api/agents/:id/a2a' },
  { name: 'Projects', description: 'Workspace project documents and revisions.', prefix: '/api/workspace/projects' },
];

export function groupForPath(path: string): DiscoveryGroup {
  // Longest matching prefix wins so sub-surfaces group correctly.
  let best = DISCOVERY_GROUPS[1];
  let bestLength = -1;
  for (const group of DISCOVERY_GROUPS) {
    if ((path === group.prefix || path.startsWith(`${group.prefix}/`)) && group.prefix.length > bestLength) {
      best = group;
      bestLength = group.prefix.length;
    }
  }
  return best;
}

export function toOpenApiPath(path: string): string {
  return path.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
}

function operationId(route: DiscoveryRoute): string {
  const name = route.path
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((word) => word && !word.startsWith(':'))
    .map((word, index) => (index === 0
      ? word.toLowerCase()
      : word.charAt(0).toUpperCase() + word.slice(1)))
    .join('');
  return `${route.method.toLowerCase()}${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

const ERROR_RESPONSES = {
  '401': { description: 'Authentication required.' },
  '403': { description: 'The caller role cannot perform this operation.' },
  '404': { description: 'Not found (including cross-tenant resources).' },
  '422': { description: 'The request body is invalid.' },
};

export interface OpenApiDocument {
  openapi: string;
  info: { title: string; version: string; description: string };
  paths: Record<string, Record<string, unknown>>;
  components: { securitySchemes: Record<string, unknown> };
  security: Record<string, string[]>[];
  'x-agent-card-location': string;
  'x-skills-index-location': string;
}

export function buildOpenApiDocument(registry: DiscoveryRoute[] = DISCOVERY_REGISTRY): OpenApiDocument {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const route of registry) {
    const openApiPath = toOpenApiPath(route.path);
    const method = route.method.toLowerCase();
    paths[openApiPath] ??= {};
    paths[openApiPath][method] = {
      operationId: operationId(route),
      summary: `${route.method} ${openApiPath}`,
      tags: [groupForPath(route.path).name],
      security: [{ bearerAuth: [] }],
      responses: { '200': { description: 'Success.' }, ...ERROR_RESPONSES },
    };
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'CatalystLab Control Plane API',
      version: '1.0.0',
      description: 'Operated API surfaces of this deployment. All endpoints require a bearer JWT issued by the deployment identity provider; cross-tenant resources answer 404.',
    },
    paths,
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      },
    },
    security: [{ bearerAuth: [] }],
    'x-agent-card-location': '/api/agents/{id}/agent-card.json (authenticated; A2A pilot, A2A_PILOT=1)',
    'x-skills-index-location': '/.well-known/agent-skills/index.json (SKILLS_INDEX=1)',
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Human-readable index rendered from the same registry (DISC-02). */
export function renderDiscoveryHtml(registry: DiscoveryRoute[] = DISCOVERY_REGISTRY): string {
  const byGroup = new Map<string, DiscoveryRoute[]>();
  for (const route of registry) {
    const group = groupForPath(route.path).name;
    byGroup.set(group, [...(byGroup.get(group) ?? []), route]);
  }
  const sections = DISCOVERY_GROUPS
    .filter((group) => byGroup.has(group.name))
    .map((group) => {
      const rows = (byGroup.get(group.name) ?? [])
        .map((route) => `        <tr><td><code>${escapeHtml(route.method)}</code></td><td><code>${escapeHtml(toOpenApiPath(route.path))}</code></td></tr>`)
        .join('\n');
      return [
        `      <h2>${escapeHtml(group.name)}</h2>`,
        `      <p>${escapeHtml(group.description)}</p>`,
        '      <table>',
        rows,
        '      </table>',
      ].join('\n');
    })
    .join('\n');
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>CatalystLab API — discovery</title>
    <meta name="robots" content="noindex">
    <style>
      body { font-family: system-ui, sans-serif; margin: 2rem auto; max-width: 880px; padding: 0 1rem; line-height: 1.5; }
      table { border-collapse: collapse; width: 100%; margin-bottom: 1.5rem; }
      td, th { border-bottom: 1px solid #ddd; padding: 0.35rem 0.5rem; text-align: left; vertical-align: top; }
      code { font-size: 0.9em; }
    </style>
  </head>
  <body>
    <h1>CatalystLab API discovery</h1>
    <p>Machine-readable version: <a href="/api/openapi.json">/api/openapi.json</a> (OpenAPI 3.1).</p>
    <p>All endpoints require a bearer JWT issued by this deployment&rsquo;s identity provider.
    Cross-tenant resources answer 404. This deployment operates no OAuth authorization server,
    so no authorization-server or protected-resource metadata is published.</p>
    <p>Agent Cards (A2A pilot): <code>GET /api/agents/{id}/agent-card.json</code>, authenticated,
    enabled only when the pilot flag is on. Skills index:
    <code>GET /.well-known/agent-skills/index.json</code> when its flag is on.</p>
${sections}
  </body>
</html>
`;
}

export function openApiHandler() {
  return (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.json(buildOpenApiDocument());
  };
}

export function discoveryDocsHandler() {
  return (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(renderDiscoveryHtml());
  };
}
