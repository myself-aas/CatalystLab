import { describe, expect, it } from 'vitest';
import { checkManifest } from '../../agents/checkManifest';
import { deterministicCompiler } from '../../agents/compiler';
import { parseManifest } from '../../agents/manifest';
import { AGENT_TEMPLATES } from '../../agents/templates';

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
