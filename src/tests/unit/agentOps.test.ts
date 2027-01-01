import { describe, expect, it } from 'vitest';
import { parseManifest, type AgentManifest } from '../../agents/manifest';
import { applyOp, copyIdsFor, ManifestOpError, newNodeId, type ManifestOp } from '../../agents/ops';
import { diffManifests } from '../../agents/diff';

function validManifest(): AgentManifest {
  return {
    schemaVersion: 1,
    name: 'Support agent',
    description: 'Answers support questions.',
    instructions: 'Be helpful.',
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

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

const midNode = { id: 'mid', kind: 'llm', label: 'Middle', config: { prompt: 'Middle', outputKey: 'mid_out' } } as const;

function conditionManifest(): AgentManifest {
  const manifest = validManifest();
  manifest.workflow.nodes = [
    { id: 'start', kind: 'trigger', label: 'Start', config: { inputKeys: ['status'] } },
    { id: 'check', kind: 'condition', label: 'Check', config: { left: 'status', op: 'equals', right: 'alert' } },
    { id: 'yes', kind: 'output', label: 'Yes', config: { text: 'Alert' } },
    { id: 'no', kind: 'output', label: 'No', config: { text: 'OK' } },
  ];
  manifest.workflow.edges = [
    { id: 'e1', from: 'start', fromPort: 'next', to: 'check' },
    { id: 'e2', from: 'check', fromPort: 'true', to: 'yes' },
    { id: 'e3', from: 'check', fromPort: 'false', to: 'no' },
  ];
  return manifest;
}

describe('applyOp', () => {
  it('splices a node into the existing edge of the given port on add', () => {
    const result = applyOp(validManifest(), { type: 'addNode', node: structuredClone(midNode), after: { nodeId: 'reply', port: 'next' } });
    expect(result.workflow.edges).toEqual([
      { id: 'e-start-reply', from: 'start', fromPort: 'next', to: 'reply' },
      { id: 'e-reply-done', from: 'reply', fromPort: 'next', to: 'mid' },
      expect.objectContaining({ from: 'mid', fromPort: 'next', to: 'done' }),
    ]);
    expect(result.workflow.nodes.map((n) => n.id)).toContain('mid');
  });

  it('reconnects predecessor to successor when a linear node is removed', () => {
    const result = applyOp(validManifest(), { type: 'removeNode', nodeId: 'reply' });
    expect(result.workflow.nodes.map((n) => n.id)).toEqual(['start', 'done']);
    expect(result.workflow.edges).toEqual([{ id: 'e-start-reply', from: 'start', fromPort: 'next', to: 'done' }]);
  });

  it('does not reconnect when a condition node (two outgoing edges) is removed', () => {
    const result = applyOp(conditionManifest(), { type: 'removeNode', nodeId: 'check' });
    expect(result.workflow.edges).toEqual([]);
    expect(result.workflow.nodes.map((n) => n.id)).toEqual(['start', 'yes', 'no']);
  });

  it('refuses to remove the trigger', () => {
    expect(() => applyOp(validManifest(), { type: 'removeNode', nodeId: 'start' })).toThrow(ManifestOpError);
  });

  it('refuses to revoke a tool that a node still uses, and allows revoking an unused grant', () => {
    const manifest = validManifest();
    manifest.workflow.nodes[1] = { id: 'reply', kind: 'tool', label: 'Reply', config: { toolId: 'ticket.create', input: { subject: 'Hi', body: 'Body' }, outputKey: 'answer' } };
    manifest.tools = [{ toolId: 'ticket.create', scopes: ['ticket:write'] }, { toolId: 'kb.search', scopes: ['kb:read'] }];
    expect(() => applyOp(manifest, { type: 'revokeTool', toolId: 'ticket.create' })).toThrow(ManifestOpError);
    const result = applyOp(manifest, { type: 'revokeTool', toolId: 'kb.search' });
    expect(result.tools).toEqual([{ toolId: 'ticket.create', scopes: ['ticket:write'] }]);
  });

  it('connect replaces the port current edge', () => {
    const result = applyOp(validManifest(), { type: 'connect', edge: { id: 'e-new', from: 'start', fromPort: 'next', to: 'done' } });
    expect(result.workflow.edges.filter((e) => e.from === 'start')).toEqual([
      { id: 'e-new', from: 'start', fromPort: 'next', to: 'done' },
    ]);
  });

  it('updates details and nodes, grants tools, disconnects and moves', () => {
    const base = validManifest();
    expect(applyOp(base, { type: 'setDetails', patch: { name: 'Renamed' } }).name).toBe('Renamed');
    const updated = applyOp(base, { type: 'updateNode', nodeId: 'reply', label: 'New label', config: { prompt: 'New prompt' } });
    expect(updated.workflow.nodes[1]).toMatchObject({ label: 'New label', config: { prompt: 'New prompt', outputKey: 'answer' } });
    expect(applyOp(base, { type: 'grantTool', toolId: 'kb.search', scopes: ['kb:read'] }).tools)
      .toEqual([{ toolId: 'kb.search', scopes: ['kb:read'] }]);
    expect(applyOp(base, { type: 'disconnect', edgeId: 'e-reply-done' }).workflow.edges.map((e) => e.id)).toEqual(['e-start-reply']);
    expect(applyOp(base, { type: 'moveNode', nodeId: 'reply', position: { x: 10, y: 20 } }).workflow.nodes[1].position).toEqual({ x: 10, y: 20 });
  });

  it('throws ManifestOpError for ops that do not apply', () => {
    const base = validManifest();
    const badOps: ManifestOp[] = [
      { type: 'updateNode', nodeId: 'ghost', label: 'X' },
      { type: 'removeNode', nodeId: 'ghost' },
      { type: 'disconnect', edgeId: 'ghost' },
      { type: 'addNode', node: { id: 'reply', kind: 'llm', label: 'Dup', config: { prompt: 'P', outputKey: 'dup' } } },
      { type: 'connect', edge: { id: 'e-x', from: 'ghost', fromPort: 'next', to: 'done' } },
      { type: 'connect', edge: { id: 'e-x', from: 'reply', fromPort: 'bogus', to: 'done' } },
      { type: 'revokeTool', toolId: 'kb.search' },
    ];
    for (const op of badOps) expect(() => applyOp(base, op), JSON.stringify(op)).toThrow(ManifestOpError);
  });

  it('never mutates its input (deep-frozen) and always returns a parseable manifest', () => {
    const base = validManifest();
    const snapshot = structuredClone(base);
    const frozen = deepFreeze(structuredClone(base));
    const ops: ManifestOp[] = [
      { type: 'setDetails', patch: { description: 'New description' } },
      { type: 'addNode', node: structuredClone(midNode), after: { nodeId: 'reply', port: 'next' } },
      { type: 'addNode', node: { id: 'tail', kind: 'output', label: 'Tail', config: { text: 'Tail' } } },
      { type: 'updateNode', nodeId: 'reply', config: { prompt: 'Changed' } },
      { type: 'removeNode', nodeId: 'reply' },
      { type: 'connect', edge: { id: 'e-new', from: 'start', fromPort: 'next', to: 'done' } },
      { type: 'disconnect', edgeId: 'e-start-reply' },
      { type: 'moveNode', nodeId: 'done', position: { x: 1, y: 2 } },
      { type: 'grantTool', toolId: 'kb.search', scopes: ['kb:read'] },
    ];
    for (const op of ops) {
      const result = applyOp(frozen, structuredClone(op));
      expect(result).not.toBe(frozen);
      expect(parseManifest(result).ok, JSON.stringify(op)).toBe(true);
      expect(frozen, JSON.stringify(op)).toEqual(snapshot);
    }
    expect(base).toEqual(snapshot);
  });

  it('generates the first free kind-numbered node id', () => {
    expect(newNodeId(validManifest(), 'llm')).toBe('llm-1');
    const manifest = validManifest();
    manifest.workflow.nodes.push({ id: 'llm-1', kind: 'llm', label: 'One', config: { prompt: 'P', outputKey: 'one' } });
    manifest.workflow.nodes.push({ id: 'llm-3', kind: 'llm', label: 'Three', config: { prompt: 'P', outputKey: 'three' } });
    expect(newNodeId(manifest, 'llm')).toBe('llm-2');
  });
});

describe('diffManifests', () => {
  it('reports a prompt edit as exactly one changed entry at the node config path', () => {
    const before = validManifest();
    const after = applyOp(before, { type: 'updateNode', nodeId: 'reply', config: { prompt: 'Different prompt' } });
    expect(diffManifests(before, after)).toEqual([
      { path: 'workflow.nodes.reply.config.prompt', kind: 'changed', before: 'Answer: {{question}}', after: 'Different prompt' },
    ]);
  });

  it('reports an added node and ignores position entirely', () => {
    const before = validManifest();
    const moved = applyOp(before, { type: 'moveNode', nodeId: 'reply', position: { x: 99, y: 99 } });
    expect(diffManifests(before, moved)).toEqual([]);
    const added = applyOp(before, { type: 'addNode', node: { id: 'tail', kind: 'output', label: 'Tail', config: { text: 'Tail' } } });
    const changes = diffManifests(before, added);
    expect(changes).toContainEqual(expect.objectContaining({ path: 'workflow.nodes.tail', kind: 'added' }));
  });
});

describe('selection-aware ops (item 174)', () => {
  function positionedManifest(): AgentManifest {
    const manifest = validManifest();
    manifest.workflow.nodes = [
      { id: 'start', kind: 'trigger', label: 'Start', position: { x: 0, y: 0 }, config: { inputKeys: ['question'] } },
      { id: 'reply', kind: 'llm', label: 'Reply', position: { x: 10, y: 20 }, groupId: 'g-1', config: { prompt: 'Answer: {{question}}', outputKey: 'answer' } },
      { id: 'done', kind: 'output', label: 'Done', position: { x: 30, y: 40 }, groupId: 'g-1', config: { text: 'Done' } },
    ];
    return manifest;
  }

  it('duplicateNodes copies nodes with fresh ids, offset positions, group, and internal edges only', () => {
    const before = deepFreeze(positionedManifest());
    const after = applyOp(before, { type: 'duplicateNodes', nodeIds: ['reply', 'done'] });
    const ids = after.workflow.nodes.map((n) => n.id);
    expect(ids).toEqual(['start', 'reply', 'done', 'reply-copy', 'done-copy']);
    const replyCopy = after.workflow.nodes.find((n) => n.id === 'reply-copy');
    expect(replyCopy?.position).toEqual({ x: 38, y: 48 });
    expect(replyCopy?.groupId).toBe('g-1');
    // Internal edge reply->done is remapped; incoming edge from start is not copied.
    expect(after.workflow.edges).toContainEqual(expect.objectContaining({ from: 'reply-copy', to: 'done-copy' }));
    expect(after.workflow.edges.filter((e) => e.from === 'start').length).toBe(1);
    expect(parseManifest(after).ok).toBe(true);
  });

  it('copyIdsFor predicts the ids duplicateNodes will create', () => {
    const manifest = positionedManifest();
    const mapping = copyIdsFor(manifest, ['reply', 'done']);
    const after = applyOp(manifest, { type: 'duplicateNodes', nodeIds: ['reply', 'done'] });
    expect(after.workflow.nodes.map((n) => n.id)).toContain(mapping.reply);
    expect(after.workflow.nodes.map((n) => n.id)).toContain(mapping.done);
    // A second duplication escalates rather than colliding.
    const again = applyOp(after, { type: 'duplicateNodes', nodeIds: ['reply'] });
    expect(again.workflow.nodes.map((n) => n.id)).toContain('reply-copy-1');
  });

  it('duplicateNodes refuses the trigger and duplicate selections', () => {
    const manifest = positionedManifest();
    expect(() => applyOp(manifest, { type: 'duplicateNodes', nodeIds: ['start'] })).toThrowError(ManifestOpError);
    expect(() => applyOp(manifest, { type: 'duplicateNodes', nodeIds: ['reply', 'reply'] })).toThrowError(/twice/);
    expect(() => applyOp(manifest, { type: 'duplicateNodes', nodeIds: ['ghost'] })).toThrowError(/No node/);
  });

  it('removeNodes splices a linear chain and refuses the trigger atomically', () => {
    const manifest = positionedManifest();
    const after = applyOp(manifest, { type: 'removeNodes', nodeIds: ['reply'] });
    expect(after.workflow.nodes.map((n) => n.id)).toEqual(['start', 'done']);
    expect(after.workflow.edges).toEqual([
      expect.objectContaining({ from: 'start', to: 'done' }),
    ]);
    expect(() => applyOp(manifest, { type: 'removeNodes', nodeIds: ['reply', 'start'] })).toThrowError(/trigger/);
    expect(manifest.workflow.nodes.map((n) => n.id)).toEqual(['start', 'reply', 'done']);
  });

  it('moveNodes sets absolute positions for exactly the provided nodes', () => {
    const manifest = positionedManifest();
    const after = applyOp(manifest, {
      type: 'moveNodes',
      positions: { reply: { x: 100, y: 100 }, done: { x: 200, y: 200 } },
    });
    expect(after.workflow.nodes.find((n) => n.id === 'reply')?.position).toEqual({ x: 100, y: 100 });
    expect(after.workflow.nodes.find((n) => n.id === 'start')?.position).toEqual({ x: 0, y: 0 });
    expect(() => applyOp(manifest, { type: 'moveNodes', positions: {} })).toThrowError(/No node positions/);
    expect(() => applyOp(manifest, { type: 'moveNodes', positions: { ghost: { x: 1, y: 1 } } })).toThrowError(/No node/);
  });

  it('groupNodes records data membership that round-trips the schema; ungroupNodes clears it', () => {
    const manifest = validManifest();
    const grouped = applyOp(manifest, { type: 'groupNodes', nodeIds: ['reply', 'done'], groupId: 'g-9' });
    expect(grouped.workflow.nodes.find((n) => n.id === 'reply')?.groupId).toBe('g-9');
    expect(parseManifest(grouped).ok).toBe(true);
    const cleared = applyOp(grouped, { type: 'ungroupNodes', nodeIds: ['reply', 'done'] });
    expect(cleared.workflow.nodes.every((n) => n.groupId === undefined)).toBe(true);
  });

  it('groupNodes validates the group id, size, and conflicts outside the selection', () => {
    const manifest = positionedManifest(); // reply+done already in g-1
    expect(() => applyOp(manifest, { type: 'groupNodes', nodeIds: ['reply'], groupId: 'g-2' })).toThrowError(/at least two/);
    expect(() => applyOp(manifest, { type: 'groupNodes', nodeIds: ['reply', 'done'], groupId: 'Bad Group!' })).toThrowError(/Invalid group id/);
    expect(() => applyOp(manifest, { type: 'groupNodes', nodeIds: ['start', 'reply'], groupId: 'g-1' })).toThrowError(/already includes/);
  });
});
