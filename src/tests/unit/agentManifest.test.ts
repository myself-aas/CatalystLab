import { describe, expect, it } from 'vitest';
import { parseManifest, type AgentManifest } from '../../agents/manifest';
import { checkManifest, type ManifestIssue } from '../../agents/checkManifest';
import { TOOL_CATALOG, toolMeta } from '../../agents/toolCatalog';

function validManifest(): AgentManifest {
  return {
    schemaVersion: 1,
    name: 'Support agent',
    description: 'Answers support questions.',
    instructions: 'Be helpful and concise.',
    model: { provider: 'stub', modelId: 'stub-1', maxOutputTokens: 1024 },
    tools: [],
    workflow: {
      nodes: [
        { id: 'start', kind: 'trigger', label: 'Start', config: { inputKeys: ['question'] } },
        { id: 'reply', kind: 'llm', label: 'Reply', config: { prompt: 'Answer: {{question}}', outputKey: 'answer' } },
        { id: 'done', kind: 'output', label: 'Done', config: { text: 'Done' } },
      ],
      edges: [
        { id: 'e-start-reply', from: 'start', fromPort: 'next', to: 'reply' },
        { id: 'e-reply-done', from: 'reply', fromPort: 'next', to: 'done' },
      ],
    },
    memory: { mode: 'none' },
    knowledge: { sourceIds: [] },
    channels: ['studio'],
    evaluation: { minPassRate: null },
    deploymentTargets: [],
    permissions: { approverRoles: ['owner'] },
    limits: { maxSteps: 10, maxTokens: 10000 },
  };
}

function clone(mutate: (m: AgentManifest) => void): AgentManifest {
  const manifest = structuredClone(validManifest());
  mutate(manifest);
  return manifest;
}

function expectIssue(manifest: AgentManifest, expected: Partial<ManifestIssue>) {
  const parsed = parseManifest(manifest);
  expect(parsed.ok).toBe(true);
  if (!parsed.ok) throw new Error('unreachable');
  expect(checkManifest(parsed.manifest)).toContainEqual(expect.objectContaining(expected));
}

describe('parseManifest', () => {
  it('accepts a valid manifest with no issues', () => {
    const parsed = parseManifest(validManifest());
    expect(parsed.ok && checkManifest(parsed.manifest)).toEqual([]);
  });

  it.each([
    ['an unknown top-level key', (m: any) => { m.apiKey = 'x'; }],
    ['another schema version', (m: any) => { m.schemaVersion = 2; }],
    ['501 nodes', (m: any) => { m.workflow.nodes = Array.from({ length: 501 }, (_, i) => ({ ...m.workflow.nodes[0], id: `n${i}` })); }],
    ['a prototype key as an id', (m: any) => { m.workflow.nodes[0].id = '__proto__'; }],
  ])('refuses %s', (_name, mutate) => {
    const manifest = validManifest(); mutate(manifest);
    expect(parseManifest(manifest).ok).toBe(false);
  });
});

describe('checkManifest', () => {
  it('reports duplicate_id with the duplicated node id', () => {
    expectIssue(clone((m) => { m.workflow.nodes.push({ ...m.workflow.nodes[1], label: 'Copy' }); }),
      { code: 'duplicate_id', nodeId: 'reply' });
  });

  it('reports trigger_count when there is no trigger', () => {
    expectIssue(clone((m) => {
      m.workflow.nodes = m.workflow.nodes.filter((n) => n.kind !== 'trigger');
      m.workflow.edges = m.workflow.edges.filter((e) => e.from !== 'start');
    }), { code: 'trigger_count' });
  });

  it('reports missing_output when there is no output node', () => {
    expectIssue(clone((m) => {
      m.workflow.nodes = m.workflow.nodes.filter((n) => n.kind !== 'output');
      m.workflow.edges = m.workflow.edges.filter((e) => e.to !== 'done');
    }), { code: 'missing_output' });
  });

  it('reports dangling_edge with the edge id', () => {
    expectIssue(clone((m) => { m.workflow.edges.push({ id: 'e-ghost', from: 'ghost', fromPort: 'next', to: 'done' }); }),
      { code: 'dangling_edge', edgeId: 'e-ghost' });
  });

  it('reports unknown_port with the edge and source node', () => {
    expectIssue(clone((m) => { m.workflow.edges[0].fromPort = 'bogus'; }),
      { code: 'unknown_port', edgeId: 'e-start-reply', nodeId: 'start' });
  });

  it('reports edge_into_trigger with the edge and trigger id', () => {
    expectIssue(clone((m) => { m.workflow.edges[1].to = 'start'; }),
      { code: 'edge_into_trigger', edgeId: 'e-reply-done', nodeId: 'start' });
  });

  it('reports port_reused for a second edge on one output port (except parallel.next)', () => {
    expectIssue(clone((m) => { m.workflow.edges.push({ id: 'e-reply-again', from: 'reply', fromPort: 'next', to: 'done' }); }),
      { code: 'port_reused', edgeId: 'e-reply-again', nodeId: 'reply' });
    // parallel.next may carry several edges: only kind_not_runnable is reported for the parallel node.
    const parallel = clone((m) => {
      m.workflow.nodes[1] = { id: 'reply', kind: 'parallel', label: 'Both', config: {} };
      m.workflow.edges.push({ id: 'e-reply-again', from: 'reply', fromPort: 'next', to: 'done' });
    });
    const parsed = parseManifest(parallel);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(checkManifest(parsed.manifest).filter((i) => i.code === 'port_reused')).toEqual([]);
  });

  it('reports cycle with the back edge', () => {
    expectIssue(clone((m) => { m.workflow.edges[1].to = 'reply'; }),
      { code: 'cycle', edgeId: 'e-reply-done', nodeId: 'reply' });
  });

  it('reports unreachable for a disconnected node', () => {
    expectIssue(clone((m) => {
      m.workflow.nodes.push({ id: 'orphan', kind: 'llm', label: 'Orphan', config: { prompt: 'Hi', outputKey: 'orphan_out' } });
    }), { code: 'unreachable', nodeId: 'orphan' });
  });

  it('reports unknown_tool for a tool node outside the catalog', () => {
    expectIssue(clone((m) => {
      m.workflow.nodes[1] = { id: 'reply', kind: 'tool', label: 'Reply', config: { toolId: 'nope.tool', input: {}, outputKey: 'answer' } };
    }), { code: 'unknown_tool', nodeId: 'reply' });
  });

  it('reports tool_not_granted for a catalog tool with no grant', () => {
    expectIssue(clone((m) => {
      m.workflow.nodes[1] = { id: 'reply', kind: 'tool', label: 'Reply', config: { toolId: 'ticket.create', input: { subject: 'Hi', body: 'Body' }, outputKey: 'answer' } };
    }), { code: 'tool_not_granted', nodeId: 'reply' });
  });

  it('reports missing_scope when the grant lacks a catalog scope', () => {
    expectIssue(clone((m) => {
      m.workflow.nodes[1] = { id: 'reply', kind: 'tool', label: 'Reply', config: { toolId: 'ticket.create', input: { subject: 'Hi', body: 'Body' }, outputKey: 'answer' } };
      m.tools = [{ toolId: 'ticket.create', scopes: [] }];
    }), { code: 'missing_scope', nodeId: 'reply' });
  });

  it('reports kind_not_runnable for a kind this plan cannot run', () => {
    expectIssue(clone((m) => {
      m.workflow.nodes[1] = { id: 'reply', kind: 'wait', label: 'Reply', config: { seconds: 60 } };
    }), { code: 'kind_not_runnable', nodeId: 'reply' });
  });

  it('accepts a 500-node chain (traversal is not recursive)', () => {
    const manifest = clone((m) => {
      const nodes: AgentManifest['workflow']['nodes'] = [
        { id: 'n0', kind: 'trigger', label: 'Start', config: { inputKeys: ['question'] } },
      ];
      for (let i = 1; i < 499; i++) {
        nodes.push({ id: `n${i}`, kind: 'llm', label: `Step ${i}`, config: { prompt: 'Next', outputKey: `out_${i}` } });
      }
      nodes.push({ id: 'n499', kind: 'output', label: 'Done', config: { text: 'Done' } });
      const edges = nodes.slice(0, -1).map((node, i) => ({ id: `e${i}`, from: node.id, fromPort: 'next', to: nodes[i + 1].id }));
      m.workflow = { nodes, edges };
    });
    const parsed = parseManifest(manifest);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(checkManifest(parsed.manifest)).toEqual([]);
  });
});

describe('tool catalog', () => {
  it('lists the eleven mock tools with scopes, consequential flags and input keys', () => {
    expect(TOOL_CATALOG.map((t) => t.id)).toEqual([
      'kb.search', 'ticket.create', 'hotel.search', 'hotel.book', 'device.telemetry',
      'calendar.list', 'crm.lookup', 'inventory.check', 'weather.lookup', 'translate.text', 'docs.create',
    ]);
    expect(toolMeta('hotel.book')).toMatchObject({ consequential: true, mode: 'mock', scopes: ['hotel:book'], inputKeys: ['hotelId', 'guest'] });
    expect(toolMeta('ticket.create')?.inputKeys).toEqual(['subject', 'body']);
    expect(TOOL_CATALOG.filter((t) => t.consequential).map((t) => t.id)).toEqual(['hotel.book']);
    expect(toolMeta('nope.tool')).toBeUndefined();
  });
});

describe('memory widening (Plan 05)', () => {
  it('accepts scoped mode with and without ttlSeconds', () => {
    const scoped = clone((m) => { m.memory = { mode: 'scoped' }; });
    const parsedScoped = parseManifest(scoped);
    expect(parsedScoped.ok).toBe(true);
    if (parsedScoped.ok) expect(checkManifest(parsedScoped.manifest)).toEqual([]);

    const withTtl = clone((m) => { m.memory = { mode: 'scoped', ttlSeconds: 3600 }; });
    const parsedTtl = parseManifest(withTtl);
    expect(parsedTtl.ok).toBe(true);
    if (parsedTtl.ok) expect(checkManifest(parsedTtl.manifest)).toEqual([]);
  });

  it('still accepts pre-existing manifests unchanged (none/run, no ttl)', () => {
    for (const mode of ['none', 'run'] as const) {
      const parsed = parseManifest(clone((m) => { m.memory = { mode }; }));
      expect(parsed.ok).toBe(true);
    }
  });

  it('refuses out-of-bounds ttlSeconds and unknown modes at parse', () => {
    const bad: unknown[] = [
      { mode: 'scoped', ttlSeconds: 0 },
      { mode: 'scoped', ttlSeconds: -5 },
      { mode: 'scoped', ttlSeconds: 1.5 },
      { mode: 'scoped', ttlSeconds: 2592001 },
      { mode: 'forever' },
    ];
    for (const memory of bad) {
      const manifest = validManifest() as unknown as Record<string, unknown>;
      manifest.memory = memory;
      expect(parseManifest(manifest).ok).toBe(false);
    }
    const atMax = clone((m) => { m.memory = { mode: 'scoped', ttlSeconds: 2592000 }; });
    expect(parseManifest(atMax).ok).toBe(true);
  });

  it('checkManifest flags ttlSeconds outside scoped mode', () => {
    expectIssue(clone((m) => { m.memory = { mode: 'none', ttlSeconds: 60 }; }), {
      code: 'memory_ttl_conflict',
    });
    expectIssue(clone((m) => { m.memory = { mode: 'run', ttlSeconds: 60 }; }), {
      code: 'memory_ttl_conflict',
    });
  });
});
