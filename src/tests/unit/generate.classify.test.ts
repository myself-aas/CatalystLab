// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { classify } from '../../generate/classify';

describe('stage 1: classify', () => {
  it.each([
    ['portfolio for a photographer', 'static_form', 'portfolio'],
    ['a landing page for a waitlist', 'static_form', 'landing'],
    ['a blog about bread', 'static', 'blog'],
    ['an admin dashboard with charts', 'spa', 'dashboard'],
    ['a CRM for my leads', 'data_app', 'crm'],
    ['online booking with appointment slots', 'data_app', 'booking'],
    ['members only area with a subscription', 'gated', 'membership'],
    ['sync my Airtable rows', 'integration', 'connector_app'],
    ['a chatbot that answers questions', 'ai', 'assistant'],
    ['a chatbot that answers from my pdfs', 'ai', 'assistant'],
  ])('%s -> %s/%s', (prompt, category, subcategory) => {
    const result = classify(prompt);
    expect(result).toMatchObject({ kind: 'classified', category, subcategory });
  });

  it('is case-insensitive', () => {
    expect(classify('PORTFOLIO')).toMatchObject({ kind: 'classified', subcategory: 'portfolio' });
  });

  it('respects word boundaries: "blogger" is not a blog and "ai" inside a word is not the ai rule', () => {
    expect(classify('a blogger profile')).toMatchObject({ kind: 'clarify', reason: 'no-match' });
    expect(classify('maintain my shelves')).toMatchObject({ kind: 'clarify', reason: 'no-match' });
  });

  it('asks one question when no rule matches, and does not guess', () => {
    const result = classify('something for my cat');
    expect(result.kind).toBe('clarify');
    if (result.kind === 'clarify') expect(result.question.endsWith('?') || result.question.includes('Tell me')).toBe(true);
  });

  it('asks rather than guesses when two rules place the prompt in different subcategories', () => {
    const result = classify('a portfolio and a blog');
    expect(result).toMatchObject({ kind: 'clarify', reason: 'ambiguous' });
    if (result.kind === 'clarify') expect(result.candidates).toEqual(['static_form/portfolio', 'static/blog']);
  });

  it('a distinctive term outranks a generic one: a chatbot that mentions docs is an assistant', () => {
    expect(classify('a chatbot that answers from my docs')).toMatchObject({ kind: 'classified', subcategory: 'assistant', score: 2 });
  });

  it('a generic term alone still places the prompt', () => {
    expect(classify('help docs for my tool')).toMatchObject({ kind: 'classified', subcategory: 'blog' });
  });

  it('asks only when two rules tie on specificity', () => {
    const result = classify('a blog and a dashboard');
    expect(result).toMatchObject({ kind: 'clarify', reason: 'ambiguous' });
    if (result.kind === 'clarify') expect(result.candidates).toEqual(['static/blog', 'spa/dashboard']);
  });

  it('treats two rules that agree on the same category and subcategory as one answer', () => {
    expect(classify('portfolio, cv and about me')).toMatchObject({ kind: 'classified', subcategory: 'portfolio' });
  });
});
