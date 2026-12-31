import { describe, expect, it } from 'vitest';
import type { AgentManifest, AgentNode } from '../../agents/manifest';
import { AGENT_TEMPLATES } from '../../agents/templates';
import { dependenciesFor, dependencyMap, mindMapBranches, treeRows } from '../../pages/studio/studioProjections';

function supportManifest(): AgentManifest {
  return structuredClone(AGENT_TEMPLATES[0].manifest);
}

function hotelManifest(): AgentManifest {
  return structuredClone(AGENT_TEMPLATES[1].manifest);
}

describe('treeRows', () => {
  it('walks the support template pre-order with depths and branch ports', () => {
    const rows = treeRows(supportManifest());
    expect(rows.map((row) => [row.node.id, row.depth, row.viaPort])) .toEqual([
      ['start', 0, null],
      ['search', 1, 'next'],
      ['draft', 2, 'next'],
      ['approve', 3, 'next'],
      ['ticket', 4, 'approved'],
      ['done', 5, 'next'],
      ['no-ticket', 4, 'rejected'],
    ]);
    expect(rows.find((row) => row.node.id === 'ticket')?.parentId).toBe('approve');
    expect(rows.every((row) => !row.repeated && !row.cyclic)).toBe(true);
  });

  it('flags a back-edge as one cyclic repeated row and terminates', () => {
    const manifest = supportManifest();
    manifest.workflow.edges.push({ id: 'e-done-search', from: 'done', fromPort: 'next', to: 'search' });
    const rows = treeRows(manifest);
    expect(rows).toHaveLength(8);
    const repeated = rows.find((row) => row.repeated);
    if (!repeated) throw new Error('expected a repeated row');
    expect(repeated.node.id).toBe('search');
    expect(repeated.parentId).toBe('done');
    expect(repeated.repeated).toBe(true);
    expect(repeated.cyclic).toBe(true);
  });

  it('expands a diamond node once and flags the second occurrence as repeated, not cyclic', () => {
    const manifest = hotelManifest();
    manifest.workflow.edges.push({ id: 'e-search-done', from: 'search', fromPort: 'next', to: 'done' });
    const doneRows = treeRows(manifest).filter((row) => row.node.id === 'done');
    expect(doneRows).toHaveLength(2);
    expect(doneRows[0]).toMatchObject({ parentId: 'book', repeated: false, cyclic: false });
    expect(doneRows[1]).toMatchObject({ parentId: 'search', repeated: true, cyclic: false });
  });

  it('appends unreachable nodes at depth 0', () => {
    const manifest = hotelManifest();
    manifest.workflow.nodes.push({ id: 'orphan', kind: 'output', label: 'Orphan', config: { text: '' } });
    const rows = treeRows(manifest);
    expect(rows[rows.length - 1]).toMatchObject({ node: { id: 'orphan' }, depth: 0, parentId: null });
  });

  it('handles a 500-node chain iteratively', () => {
    const manifest = hotelManifest();
    const nodes: AgentNode[] = [{ id: 'n0', kind: 'trigger', label: 'Start', config: { inputKeys: [] } }];
    for (let i = 1; i < 499; i += 1) {
      nodes.push({ id: `n${i}`, kind: 'llm', label: `Step ${i}`, config: { prompt: '', outputKey: `out${i}` } });
    }
    nodes.push({ id: 'n499', kind: 'output', label: 'End', config: { text: '' } });
    manifest.workflow.nodes = nodes;
    manifest.workflow.edges = nodes.slice(0, -1).map((node, index) => ({
      id: `e-${node.id}`,
      from: node.id,
      fromPort: 'next',
      to: nodes[index + 1].id,
    }));
    const rows = treeRows(manifest);
    expect(rows).toHaveLength(500);
    expect(rows[499].depth).toBe(499);
    expect(mindMapBranches(manifest).branches[0].nodeIds).toHaveLength(499);
  });
});

describe('dependencies', () => {
  it('lists upstream and downstream links with ports for the approval node', () => {
    const dependencies = dependenciesFor(supportManifest(), 'approve');
    expect(dependencies.upstream).toEqual([
      { nodeId: 'draft', label: 'Draft reply', viaPort: 'next', edgeId: 'e-draft-approve' },
    ]);
    expect(dependencies.downstream).toEqual([
      { nodeId: 'ticket', label: 'Create ticket', viaPort: 'approved', edgeId: 'e-approve-ticket' },
      { nodeId: 'no-ticket', label: 'No ticket', viaPort: 'rejected', edgeId: 'e-approve-rejected' },
    ]);
    expect(dependencyMap(supportManifest()).get('approve')).toEqual(dependencies);
  });

  it('returns empty dependency lists for an unknown node', () => {
    expect(dependenciesFor(supportManifest(), 'missing')).toEqual({
      nodeId: 'missing',
      upstream: [],
      downstream: [],
    });
  });
});

describe('mindMapBranches', () => {
  it('centers on the agent and branches from the trigger successor', () => {
    const manifest = supportManifest();
    const mindMap = mindMapBranches(manifest);
    expect(mindMap.center.title).toBe(manifest.name);
    expect(mindMap.center.subtitle).toBe('Support question');
    expect(mindMap.branches).toEqual([
      {
        id: 'e-start-search',
        title: 'Search knowledge base',
        viaPort: 'next',
        nodeIds: ['search', 'draft', 'approve', 'ticket', 'done', 'no-ticket'],
      },
    ]);
  });

  it('groups unreachable nodes in an Unconnected branch', () => {
    const manifest = hotelManifest();
    manifest.workflow.nodes.push({ id: 'orphan', kind: 'output', label: 'Orphan', config: { text: '' } });
    const branches = mindMapBranches(manifest).branches;
    expect(branches[branches.length - 1]).toEqual({
      id: 'unconnected',
      title: 'Unconnected',
      viaPort: null,
      nodeIds: ['orphan'],
    });
  });
});

describe('purity', () => {
  it('does not mutate the manifest', () => {
    const manifest = supportManifest();
    const before = JSON.stringify(manifest);
    treeRows(manifest);
    dependencyMap(manifest);
    mindMapBranches(manifest);
    expect(JSON.stringify(manifest)).toBe(before);
  });
});
