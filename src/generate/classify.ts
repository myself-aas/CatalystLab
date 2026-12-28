/**
 * Stage 1 — classify (no LLM). Tier 1 only: keyword rules from the plan. Tier 2 (embedding kNN over template
 * descriptions) is not built. Any prompt the rules cannot place with one agreed (category, subcategory) is answered
 * with one clarifying question, because guessing costs more than asking.
 */
export type Category = 'static' | 'static_form' | 'spa' | 'data_app' | 'gated' | 'integration' | 'ai';

export type Classification =
  | { kind: 'classified'; category: Category; subcategory: string; matched: string[] }
  | { kind: 'clarify'; question: string; reason: 'no-match' | 'ambiguous'; candidates: string[] };

export const RULES: ReadonlyArray<readonly [RegExp, Category, string]> = [
  [/\b(portfolio|resume|cv|about me)\b/i, 'static', 'portfolio'],
  [/\b(landing|waitlist|coming soon|launch)\b/i, 'static_form', 'landing'],
  [/\b(blog|articles|posts|docs|documentation)\b/i, 'static', 'blog'],
  [/\b(dashboard|admin|analytics|charts)\b/i, 'spa', 'dashboard'],
  [/\b(crm|contacts|leads|clients)\b/i, 'data_app', 'crm'],
  [/\b(booking|appointment|schedule|slots)\b/i, 'data_app', 'booking'],
  [/\b(login|members|gated|subscription)\b/i, 'gated', 'membership'],
  [/\b(notion|sheets|airtable|sync)\b/i, 'integration', 'connector_app'],
  [/\b(chatbot|rag|summarize|ai)\b/i, 'ai', 'assistant'],
];

const QUESTION = 'What kind of app is this: a portfolio, a landing page, a blog, or something else? Tell me which one fits best.';

export function classify(prompt: string): Classification {
  const hits = RULES.filter(([pattern]) => pattern.test(prompt));
  if (hits.length === 0) return { kind: 'clarify', question: QUESTION, reason: 'no-match', candidates: [] };
  const agreed = new Set(hits.map(([, category, subcategory]) => `${category}/${subcategory}`));
  if (agreed.size > 1) {
    return { kind: 'clarify', question: QUESTION, reason: 'ambiguous', candidates: [...agreed] };
  }
  const [, category, subcategory] = hits[0];
  return { kind: 'classified', category, subcategory, matched: hits.map(([pattern]) => pattern.source) };
}
