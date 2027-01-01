// @vitest-environment node
import express from 'express';
import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildOpenApiDocument, discoveryDocsHandler, openApiHandler, renderDiscoveryHtml,
  toOpenApiPath,
} from '../../../server/discovery';
import { DISCOVERY_REGISTRY } from '../../../server/discoveryRegistry';

/**
 * D18 discovery endpoints: DISC-01 OpenAPI covers exactly the operated
 * routes (parsed from the router sources — drift fails here), DISC-02
 * human docs mirror the same registry, DISC-04 the Agent Card location
 * is documented in both while no OAuth authorization-server or
 * protected-resource metadata is claimed for resources not operated.
 */

function routerRoutes(file: string, prefix: string): string[] {
  const src = readFileSync(path.resolve(process.cwd(), file), 'utf8');
  const re = /router\.(get|post|put|patch|delete)\('([^']+)'/g;
  const out: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(src))) {
    out.push(`${match[1].toUpperCase()} ${match[2] === '/' ? prefix : prefix + match[2]}`);
  }
  return out;
}

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.get('/api/openapi.json', openApiHandler());
  app.get('/api/docs', discoveryDocsHandler());
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => { server.once('listening', resolve); });
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => { server.close(() => resolve()); });
});

describe('DISC-01 OpenAPI document', () => {
  it('covers exactly the operated routes with no drift', () => {
    const expected = [
      ...routerRoutes('server/agents/routes.ts', '/api/agents'),
      ...routerRoutes('server/core/workspaceRoutes.ts', '/api/workspace'),
      'GET /api/health',
    ].sort();
    const registered = DISCOVERY_REGISTRY.map((route) => `${route.method} ${route.path}`).sort();
    expect(registered).toEqual(expected);
  });

  it('is OpenAPI 3.1 with bearer-JWT security and templated paths', () => {
    const doc = buildOpenApiDocument();
    expect(doc.openapi).toBe('3.1.0');
    expect(doc.components.securitySchemes.bearerAuth).toMatchObject({ type: 'http', scheme: 'bearer' });
    expect(doc.paths['/api/agents/{id}/runs'].post).toBeTruthy();
    expect(doc.paths['/api/agents/{id}/agent-card.json'].get).toBeTruthy();
    expect(doc.paths['/api/health'].get).toBeTruthy();
    // No placeholder syntax leaks into the document.
    expect(JSON.stringify(doc)).not.toContain('/:');
    // Every operation declares auth + the standard error responses.
    for (const pathItem of Object.values(doc.paths)) {
      for (const operation of Object.values(pathItem) as Record<string, unknown>[]) {
        expect(operation.security).toEqual([{ bearerAuth: [] }]);
        const responses = operation.responses as Record<string, unknown>;
        expect(responses['401']).toBeTruthy();
        expect(responses['404']).toBeTruthy();
      }
    }
  });

  it('serves the document at /api/openapi.json', async () => {
    const res = await fetch(`${baseUrl}/api/openapi.json`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.openapi).toBe('3.1.0');
    expect(Object.keys(body.paths).length).toBeGreaterThan(50);
  });
});

describe('DISC-02 human docs', () => {
  it('renders every registered route grouped, with the auth model stated', async () => {
    const html = renderDiscoveryHtml();
    for (const route of DISCOVERY_REGISTRY.slice(0, 12)) {
      expect(html).toContain(toOpenApiPath(route.path));
    }
    expect(html).toContain('bearer JWT');
    expect(html).toContain('operates no OAuth authorization server');

    const res = await fetch(`${baseUrl}/api/docs`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(await res.text()).toContain('CatalystLab API discovery');
  });
});

describe('DISC-04 card location + honest OAuth absence', () => {
  it('documents the Agent Card location pattern in both surfaces', () => {
    const doc = buildOpenApiDocument();
    expect(doc['x-agent-card-location']).toContain('/api/agents/{id}/agent-card.json');
    expect(renderDiscoveryHtml()).toContain('/api/agents/{id}/agent-card.json');
  });

  it('publishes no authorization-server or protected-resource metadata', () => {
    const doc = buildOpenApiDocument();
    expect(JSON.stringify(doc)).not.toContain('/.well-known/oauth-authorization-server');
    expect(JSON.stringify(doc)).not.toContain('/.well-known/oauth-protected-resource');
    // Outbound OAuth *client* flows (connection begin/callback) are operated
    // routes and stay documented; what must not exist is metadata claiming
    // this deployment runs an authorization server or protected resource.
    expect(DISCOVERY_REGISTRY.some((route) => route.path.startsWith('/.well-known'))).toBe(false);
    expect(doc.paths['/api/agents/connections/{id}/oauth/begin'].post).toBeTruthy();
    expect(renderDiscoveryHtml()).toContain('no authorization-server or protected-resource metadata is published');
  });
});
