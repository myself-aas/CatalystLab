import { describe, expect, it } from 'vitest';
import { checkManifest } from '../../agents/checkManifest';
import { deterministicCompiler } from '../../agents/compiler';
import { parseManifest, type AgentManifest } from '../../agents/manifest';
import { applyOp, type ManifestOp } from '../../agents/ops';
import { AGENT_TEMPLATES } from '../../agents/templates';

function templateManifest(id: string): AgentManifest {
  const template = AGENT_TEMPLATES.find((entry) => entry.id === id);
  if (!template) throw new Error(`no template ${id}`);
  return structuredClone(template.manifest);
}

function applyAll(manifest: AgentManifest, ops: ManifestOp[]): AgentManifest {
  return ops.reduce(applyOp, structuredClone(manifest));
}

describe('agent compiler create mode', () => {
  it('matches a hotel booking prompt to the hotel-booking template', () => {
    const result = deterministicCompiler.compile({
      prompt: 'Create an agent that searches hotels for a city and books one for a guest',
    });
    expect(result.mode).toBe('create');
    if (result.mode !== 'create') return;
    expect(result.provider).toBe('deterministic');
    expect(result.templateId).toBe('hotel-booking');
    expect(result.manifest.name).toBe('Hotel booking');
    expect(result.issues).toEqual([]);
    expect(parseManifest(result.manifest).ok).toBe(true);
    expect(checkManifest(result.manifest)).toEqual([]);
    expect(result.questions).toEqual([]);
  });

  it('matches a support prompt to the support-triage template', () => {
    const result = deterministicCompiler.compile({
      prompt: 'An agent that drafts a support reply from the knowledge base and creates a ticket after approval',
    });
    expect(result.mode).toBe('create');
    if (result.mode !== 'create') return;
    expect(result.templateId).toBe('support-triage');
  });

  it('matches a telemetry prompt to the device-telemetry template', () => {
    const result = deterministicCompiler.compile({
      prompt: 'It reads device telemetry and drafts advice when the status is an alert',
    });
    expect(result.mode).toBe('create');
    if (result.mode !== 'create') return;
    expect(result.templateId).toBe('device-telemetry');
  });

  it('is deterministic: identical input compiles identically', () => {
    const input = { prompt: 'searches hotels and books a hotel for a city guest' };
    expect(deterministicCompiler.compile(input)).toEqual(deterministicCompiler.compile(input));
  });

  it('asks which template when the prompt carries no signal', () => {
    const result = deterministicCompiler.compile({ prompt: 'make an agent please' });
    expect(result.mode).toBe('clarify');
    if (result.mode !== 'clarify') return;
    const question = result.questions.find((q) => q.id === 'template');
    expect(question).toBeDefined();
    expect(question?.options.map((option) => option.value)).toEqual(
      AGENT_TEMPLATES.map((template) => template.id),
    );
  });

  it('asks when the top templates tie instead of guessing', () => {
    const result = deterministicCompiler.compile({ prompt: 'an agent with approval' });
    expect(result.mode).toBe('clarify');
  });

  it('creates nothing for a blank prompt', () => {
    const result = deterministicCompiler.compile({ prompt: '   ' });
    expect(result.mode).toBe('clarify');
  });

  it('uses the template answer when resolving a clarification', () => {
    const result = deterministicCompiler.compile({
      prompt: 'make an agent please',
      answers: { template: 'device-telemetry' },
    });
    expect(result.mode).toBe('create');
    if (result.mode !== 'create') return;
    expect(result.templateId).toBe('device-telemetry');
  });

  it('ignores an unknown template answer and asks again', () => {
    const result = deterministicCompiler.compile({
      prompt: 'make an agent please',
      answers: { template: 'no-such-template' },
    });
    expect(result.mode).toBe('clarify');
  });

  it('extracts a name from "called …" phrasing', () => {
    const result = deterministicCompiler.compile({
      prompt: 'Searches hotels and books one for a guest, called Kyoto concierge',
    });
    expect(result.mode).toBe('create');
    if (result.mode !== 'create') return;
    expect(result.manifest.name).toBe('Kyoto concierge');
  });

  it('extracts instructions from an "instructions:" tail', () => {
    const result = deterministicCompiler.compile({
      prompt: 'Searches hotels and books one for a guest. instructions: Only book hotels under the budget cap.',
    });
    expect(result.mode).toBe('create');
    if (result.mode !== 'create') return;
    expect(result.manifest.instructions).toBe('Only book hotels under the budget cap.');
  });

  it('keeps template instructions when the prompt has no instructions tail', () => {
    const result = deterministicCompiler.compile({
      prompt: 'searches hotels and books a hotel for a city guest',
    });
    expect(result.mode).toBe('create');
    if (result.mode !== 'create') return;
    const template = AGENT_TEMPLATES.find((entry) => entry.id === 'hotel-booking');
    expect(result.manifest.instructions).toBe(template?.manifest.instructions);
  });
});

describe('agent compiler edit mode', () => {
  it('splices an approval step before a named node', () => {
    const base = templateManifest('hotel-booking');
    const result = deterministicCompiler.compile({
      prompt: 'add an approval step before Book hotel',
      base,
    });
    expect(result.mode).toBe('edit');
    if (result.mode !== 'edit') return;
    expect(result.provider).toBe('deterministic');
    expect(result.ops).toHaveLength(1);
    expect(result.ops[0]).toMatchObject({ type: 'addNode' });
    const next = applyAll(base, result.ops);
    expect(checkManifest(next)).toEqual([]);
    const approval = next.workflow.nodes.find((node) => node.kind === 'approval');
    expect(approval?.id).toBe('approval-1');
    expect(approval?.label).toBe('Approval');
    const intoBook = next.workflow.edges.find((edge) => edge.to === 'book');
    expect(intoBook?.from).toBe('approval-1');
    const intoApproval = next.workflow.edges.find((edge) => edge.to === 'approval-1');
    expect(intoApproval?.from).toBe('search');
  });

  it('adds an approval before the final step when no target is named', () => {
    const base = templateManifest('hotel-booking');
    const result = deterministicCompiler.compile({ prompt: 'add an approval step', base });
    expect(result.mode).toBe('edit');
    if (result.mode !== 'edit') return;
    const next = applyAll(base, result.ops);
    expect(next.workflow.edges.find((edge) => edge.to === 'book')?.from).toBe('approval-1');
    expect(checkManifest(next)).toEqual([]);
  });

  it('clarifies when a named target does not exist, and resolves via the answer', () => {
    const base = templateManifest('hotel-booking');
    const asked = deterministicCompiler.compile({
      prompt: 'add an approval step before the weather step',
      base,
    });
    expect(asked.mode).toBe('clarify');
    if (asked.mode !== 'clarify') return;
    const question = asked.questions.find((entry) => entry.id === 'target');
    expect(question?.options.map((option) => option.value)).toContain('book');

    const answered = deterministicCompiler.compile({
      prompt: 'add an approval step before the weather step',
      base,
      answers: { target: 'book' },
    });
    expect(answered.mode).toBe('edit');
    if (answered.mode !== 'edit') return;
    const next = applyAll(base, answered.ops);
    expect(next.workflow.edges.find((edge) => edge.to === 'book')?.from).toBe('approval-1');
  });

  it('refuses to splice after an output node (no outgoing port)', () => {
    const base = templateManifest('hotel-booking');
    const result = deterministicCompiler.compile({
      prompt: 'add an approval step after Booking confirmed',
      base,
    });
    expect(result.mode).toBe('refused');
  });

  it('adds a tool step, granting catalog scopes first when needed', () => {
    const base = templateManifest('support-triage');
    const result = deterministicCompiler.compile({
      prompt: 'add a device telemetry step after Search knowledge base',
      base,
    });
    expect(result.mode).toBe('edit');
    if (result.mode !== 'edit') return;
    expect(result.ops[0]).toEqual({ type: 'grantTool', toolId: 'device.telemetry', scopes: ['device:read'] });
    expect(result.ops[1]).toMatchObject({ type: 'addNode' });
    const next = applyAll(base, result.ops);
    expect(checkManifest(next)).toEqual([]);
    const toolNode = next.workflow.nodes.find((node) => node.kind === 'tool' && node.config.toolId === 'device.telemetry');
    expect(toolNode).toBeDefined();
    if (toolNode?.kind === 'tool') {
      expect(toolNode.config.input).toEqual({ deviceId: '{{deviceId}}' });
      expect(toolNode.config.outputKey).toBe('telemetry');
    }
  });

  it('does not re-grant a tool the manifest already grants', () => {
    const base = templateManifest('hotel-booking');
    const result = deterministicCompiler.compile({
      prompt: 'add a search hotels step before Book hotel',
      base,
    });
    expect(result.mode).toBe('edit');
    if (result.mode !== 'edit') return;
    expect(result.ops.some((op) => op.type === 'grantTool')).toBe(false);
    expect(result.ops).toHaveLength(1);
  });

  it('clarifies with catalog options for an unknown tool', () => {
    const base = templateManifest('hotel-booking');
    const result = deterministicCompiler.compile({ prompt: 'add a send email step', base });
    expect(result.mode).toBe('clarify');
    if (result.mode !== 'clarify') return;
    const question = result.questions.find((entry) => entry.id === 'tool');
    expect(question?.options.map((option) => option.value)).toContain('hotel.book');
  });

  it('renames a node by label', () => {
    const base = templateManifest('hotel-booking');
    const result = deterministicCompiler.compile({
      prompt: 'rename the Book hotel step to Reserve Kyoto stay',
      base,
    });
    expect(result.mode).toBe('edit');
    if (result.mode !== 'edit') return;
    expect(result.ops).toEqual([{ type: 'updateNode', nodeId: 'book', label: 'Reserve Kyoto stay' }]);
  });

  it('renames the selection for "rename this" phrasing', () => {
    const base = templateManifest('hotel-booking');
    const result = deterministicCompiler.compile({
      prompt: 'rename this to Reserve Kyoto stay',
      base,
      selectionNodeId: 'book',
    });
    expect(result.mode).toBe('edit');
    if (result.mode !== 'edit') return;
    expect(result.ops).toEqual([{ type: 'updateNode', nodeId: 'book', label: 'Reserve Kyoto stay' }]);
  });

  it('renames the agent with setDetails', () => {
    const base = templateManifest('hotel-booking');
    const result = deterministicCompiler.compile({
      prompt: 'rename the agent to Kyoto booking helper',
      base,
    });
    expect(result.mode).toBe('edit');
    if (result.mode !== 'edit') return;
    expect(result.ops).toEqual([{ type: 'setDetails', patch: { name: 'Kyoto booking helper' } }]);
  });

  it('sets instructions from imperative phrasing', () => {
    const base = templateManifest('hotel-booking');
    const result = deterministicCompiler.compile({
      prompt: 'set instructions to Always confirm the guest name first.',
      base,
    });
    expect(result.mode).toBe('edit');
    if (result.mode !== 'edit') return;
    expect(result.ops).toEqual([
      { type: 'setDetails', patch: { instructions: 'Always confirm the guest name first.' } },
    ]);
  });

  it('refuses to remove approval while consequential tools are used', () => {
    const base = templateManifest('hotel-booking');
    const result = deterministicCompiler.compile({ prompt: 'remove the approval step', base });
    expect(result.mode).toBe('refused');
    if (result.mode !== 'refused') return;
    expect(result.reason).toMatch(/runtime/i);
  });

  it('proposes removing approval when no consequential tool is used, flagging issues', () => {
    const base = templateManifest('support-triage');
    const result = deterministicCompiler.compile({ prompt: 'remove the approval step', base });
    expect(result.mode).toBe('edit');
    if (result.mode !== 'edit') return;
    expect(result.ops).toEqual([{ type: 'removeNode', nodeId: 'approve' }]);
    // ticket/no-ticket become unreachable: issues ride along so the UI blocks Apply.
    expect(result.issues.some((issue) => issue.code === 'unreachable')).toBe(true);
  });

  it('refuses phrasing outside the supported intent set', () => {
    const base = templateManifest('hotel-booking');
    const result = deterministicCompiler.compile({ prompt: 'make the workflow much faster', base });
    expect(result.mode).toBe('refused');
    if (result.mode !== 'refused') return;
    expect(result.reason).toMatch(/approval/i);
  });

  it('refuses a rename whose label would break schema validation', () => {
    const base = templateManifest('hotel-booking');
    const result = deterministicCompiler.compile({
      prompt: `rename the Book hotel step to ${'x'.repeat(70)}`,
      base,
    });
    expect(result.mode).toBe('refused');
  });

  it('never mutates the base manifest while compiling', () => {
    const base = templateManifest('hotel-booking');
    const snapshot = structuredClone(base);
    deterministicCompiler.compile({ prompt: 'add an approval step before Book hotel', base });
    expect(base).toEqual(snapshot);
  });
});
