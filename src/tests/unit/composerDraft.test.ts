import { describe, expect, it } from 'vitest';
import {
  ALLOWED_ATTACHMENT_EXTENSIONS, CAPABILITY_OPTIONS, COMPOSER_DRAFT_KEY, COMPOSER_MODELS,
  MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS, PROMPT_SUGGESTIONS, clearComposerDraft,
  composerDraftMatchesForm, loadComposerDraft, parseComposerDraft, saveComposerDraft,
  validateAttachments, validateComposerPrompt,
  type ComposerDraftStorage,
} from '../../pages/studio/composerDraft';

function fakeStorage(initial: Record<string, string> = {}): ComposerDraftStorage & { map: Map<string, string> } {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
    removeItem: (key) => { map.delete(key); },
  };
}

describe('composer draft store', () => {
  it('round-trips a draft with preferences and savedAt', () => {
    const storage = fakeStorage();
    const saved = saveComposerDraft({
      prompt: 'Build a support agent',
      modelPreference: 'deterministic-simulator',
      capabilities: ['knowledge'],
      attachments: [{ name: 'faq.md', size: 1200, type: 'text/markdown' }],
    }, storage, 1_700_000_000_000);
    expect(saved).toMatchObject({ version: 1, savedAt: 1_700_000_000_000, prompt: 'Build a support agent' });
    expect(loadComposerDraft(storage)).toEqual(saved);
    expect(storage.map.has(COMPOSER_DRAFT_KEY)).toBe(true);
  });

  it('round-trips server scan verdicts on attachments (D5) and legacy entries', () => {
    const storage = fakeStorage();
    const saved = saveComposerDraft({
      prompt: 'Build a support agent',
      modelPreference: 'deterministic-simulator',
      capabilities: [],
      attachments: [
        { name: 'faq.md', size: 1200, type: 'text/markdown', scanStatus: 'clean', sha256: 'a'.repeat(64), scanIssues: [] },
        { name: 'legacy.txt', size: 10, type: 'text/plain' },
      ],
    }, storage, 1_700_000_000_000);
    expect(loadComposerDraft(storage)).toEqual(saved);
    // A corrupted scan verdict invalidates the record rather than loading
    // an attachment as if it had been checked.
    const corrupt = fakeStorage();
    corrupt.setItem(COMPOSER_DRAFT_KEY, JSON.stringify({
      ...saved,
      attachments: [{ name: 'faq.md', size: 1, type: 'text/markdown', scanStatus: 'spotless' }],
    }));
    expect(loadComposerDraft(corrupt)).toBeNull();
  });

  it('loads nothing for missing, malformed, or wrong-version records', () => {
    expect(loadComposerDraft(fakeStorage())).toBeNull();
    expect(loadComposerDraft(fakeStorage({ [COMPOSER_DRAFT_KEY]: 'not json' }))).toBeNull();
    expect(loadComposerDraft(fakeStorage({
      [COMPOSER_DRAFT_KEY]: JSON.stringify({ version: 99, prompt: 'x' }),
    }))).toBeNull();
    expect(loadComposerDraft(fakeStorage({
      [COMPOSER_DRAFT_KEY]: JSON.stringify({ version: 1, prompt: 42 }),
    }))).toBeNull();
  });

  it('parseComposerDraft accepts raw storage values and rejects junk (D6)', () => {
    const saved = saveComposerDraft({
      prompt: 'Build a support agent',
      modelPreference: 'deterministic-simulator',
      capabilities: [],
      attachments: [],
    }, fakeStorage(), 1_700_000_000_000);
    expect(parseComposerDraft(JSON.stringify(saved))).toEqual(saved);
    expect(parseComposerDraft(null)).toBeNull();
    expect(parseComposerDraft('')).toBeNull();
    expect(parseComposerDraft('not json')).toBeNull();
    expect(parseComposerDraft(JSON.stringify({ ...saved, version: 99 }))).toBeNull();
  });

  it('composerDraftMatchesForm implements silent cross-tab convergence (D6)', () => {
    const draft = {
      version: 1 as const,
      prompt: 'Build a support agent',
      modelPreference: 'deterministic-simulator',
      capabilities: ['knowledge-search'],
      attachments: [{ name: 'faq.md', size: 5, type: 'text/markdown', scanStatus: 'clean' as const, sha256: 'a'.repeat(64) }],
      savedAt: 1_700_000_000_000,
    };
    const sameForm = {
      prompt: draft.prompt,
      modelPreference: draft.modelPreference,
      capabilities: [...draft.capabilities],
      attachments: [{ ...draft.attachments[0], scanIssues: ['display only'] }],
    };
    expect(composerDraftMatchesForm(draft, sameForm)).toBe(true);
    expect(composerDraftMatchesForm(draft, { ...sameForm, prompt: 'Other' })).toBe(false);
    expect(composerDraftMatchesForm(draft, { ...sameForm, capabilities: [] })).toBe(false);
    expect(composerDraftMatchesForm(draft, {
      ...sameForm,
      attachments: [{ ...draft.attachments[0], scanStatus: 'checking' as const }],
    })).toBe(false);
  });

  it('clear removes the record', () => {
    const storage = fakeStorage();
    saveComposerDraft({ prompt: 'x agent', modelPreference: 'deterministic-simulator', capabilities: [], attachments: [] }, storage);
    clearComposerDraft(storage);
    expect(storage.map.has(COMPOSER_DRAFT_KEY)).toBe(false);
    expect(loadComposerDraft(storage)).toBeNull();
  });
});

describe('composer prompt validation', () => {
  it('rejects empty and punctuation-only prompts as not meaningful', () => {
    expect(validateComposerPrompt('')).toMatchObject({ meaningful: false });
    expect(validateComposerPrompt('   ')).toMatchObject({ meaningful: false });
    expect(validateComposerPrompt('!!!').meaningful).toBe(false);
  });

  it('accepts a real description and never rewrites user text', () => {
    const prompt = '  Create a support agent that searches docs  ';
    const result = validateComposerPrompt(prompt);
    expect(result.meaningful).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it('flags prompts over the 2000-character server cap', () => {
    const result = validateComposerPrompt('agent '.repeat(400));
    expect(result.meaningful).toBe(false);
    expect(result.issues.join(' ')).toMatch(/2000/);
  });
});

describe('composer attachments validation', () => {
  const ok = { name: 'notes.md', size: 1024, type: 'text/markdown' };

  it('allows the documented types within limits', () => {
    expect(validateAttachments([ok])).toEqual([]);
    for (const ext of ALLOWED_ATTACHMENT_EXTENSIONS) {
      expect(validateAttachments([{ name: `f${ext}`, size: 1, type: '' }])).toEqual([]);
    }
    expect(MAX_ATTACHMENTS).toBe(5);
    expect(MAX_ATTACHMENT_BYTES).toBe(2 * 1024 * 1024);
  });

  it('rejects too many files, oversized files, and disallowed types with specific messages', () => {
    expect(validateAttachments(Array.from({ length: 6 }, () => ok)).join(' ')).toMatch(/5/);
    expect(validateAttachments([{ name: 'big.pdf', size: MAX_ATTACHMENT_BYTES + 1, type: 'application/pdf' }]).join(' '))
      .toMatch(/big\.pdf/);
    expect(validateAttachments([{ name: 'photo.png', size: 10, type: 'image/png' }]).join(' ')).toMatch(/photo\.png/);
    expect(validateAttachments([{ name: 'archive.zip', size: 10, type: 'application/zip' }]).join(' ')).toMatch(/not supported/i);
  });
});

describe('composer suggestions and controls', () => {
  it('ships exactly the ten spec suggestions with unique ids and editable prompt text', () => {
    expect(PROMPT_SUGGESTIONS).toHaveLength(10);
    expect(PROMPT_SUGGESTIONS.map((s) => s.label)).toEqual([
      'Customer Support', 'AI Call Center', 'Flight Booking', 'Hotel Reservations',
      'Medical Appointments', 'E-commerce', 'Fraud Monitoring', 'Smart Home',
      'IoT Monitoring', 'GitHub Assistant',
    ]);
    expect(new Set(PROMPT_SUGGESTIONS.map((s) => s.id)).size).toBe(10);
    for (const suggestion of PROMPT_SUGGESTIONS) expect(suggestion.prompt.trim().length).toBeGreaterThan(20);
  });

  it('offers one available built-in model and one unavailable live model with a reason', () => {
    const available = COMPOSER_MODELS.filter((m) => m.available);
    expect(available.map((m) => m.id)).toEqual(['deterministic-simulator']);
    const live = COMPOSER_MODELS.find((m) => m.id === 'live-model');
    expect(live?.available).toBe(false);
    expect(live?.unavailableReason).toBeTruthy();
  });

  it('capability options explain their permission implications', () => {
    expect(CAPABILITY_OPTIONS.length).toBeGreaterThanOrEqual(3);
    for (const option of CAPABILITY_OPTIONS) {
      expect(option.id).toBeTruthy();
      expect(option.description.length).toBeGreaterThan(15);
    }
  });
});
