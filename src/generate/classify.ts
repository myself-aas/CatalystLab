/**
 * Stage 1 — classify (no LLM). Tier 1 only: keyword rules from the plan, scored by specificity. A distinctive term
 * (weight 2) outranks a generic one (weight 1), so "a chatbot that answers from my docs" is an assistant, not a blog.
 * The best-scoring rule wins. Only a tie between different subcategories asks a clarifying question. Tier 2
 * (embedding kNN) is not built.
 */
export type Category = 'static' | 'static_form' | 'spa' | 'data_app' | 'gated' | 'integration' | 'ai';

export type Classification =
  | { kind: 'classified'; category: Category; subcategory: string; score: number; matched: string[] }
  | { kind: 'clarify'; question: string; reason: 'no-match' | 'ambiguous'; candidates: string[] };

const DISTINCTIVE = 2;
const GENERIC = 1;

interface Rule { category: Category; subcategory: string; terms: [string, number][] }

export const RULES: readonly Rule[] = [
  { category: 'static_form', subcategory: 'portfolio', terms: [['portfolio', DISTINCTIVE], ['resume', DISTINCTIVE], ['cv', DISTINCTIVE], ['about me', DISTINCTIVE]] },
  { category: 'static_form', subcategory: 'landing', terms: [['landing', DISTINCTIVE], ['waitlist', DISTINCTIVE], ['coming soon', DISTINCTIVE], ['launch', GENERIC]] },
  { category: 'static', subcategory: 'blog', terms: [['blog', DISTINCTIVE], ['articles', GENERIC], ['posts', GENERIC], ['docs', GENERIC], ['documentation', GENERIC]] },
  { category: 'spa', subcategory: 'dashboard', terms: [['dashboard', DISTINCTIVE], ['admin', GENERIC], ['analytics', GENERIC], ['charts', GENERIC]] },
  { category: 'data_app', subcategory: 'crm', terms: [['crm', DISTINCTIVE], ['contacts', GENERIC], ['leads', GENERIC], ['clients', GENERIC]] },
  { category: 'data_app', subcategory: 'booking', terms: [['booking', DISTINCTIVE], ['appointment', DISTINCTIVE], ['schedule', GENERIC], ['slots', GENERIC]] },
  { category: 'gated', subcategory: 'membership', terms: [['login', GENERIC], ['members', GENERIC], ['gated', DISTINCTIVE], ['subscription', DISTINCTIVE]] },
  { category: 'integration', subcategory: 'connector_app', terms: [['notion', DISTINCTIVE], ['airtable', DISTINCTIVE], ['sheets', GENERIC], ['sync', GENERIC]] },
  { category: 'ai', subcategory: 'assistant', terms: [['chatbot', DISTINCTIVE], ['rag', DISTINCTIVE], ['summarize', GENERIC], ['ai', GENERIC]] },
];

const QUESTION = 'What kind of app is this: a portfolio, a landing page, a blog, or something else? Tell me which one fits best.';

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function scoreRule(rule: Rule, prompt: string): { score: number; matched: string[] } {
  let score = 0;
  const matched: string[] = [];
  for (const [term, weight] of rule.terms) {
    if (new RegExp(`\\b${escapeRegExp(term)}\\b`, 'i').test(prompt)) {
      score += weight;
      matched.push(term);
    }
  }
  return { score, matched };
}

export function classify(prompt: string): Classification {
  const scored = RULES.map((rule) => ({ rule, ...scoreRule(rule, prompt) })).filter((entry) => entry.score > 0);
  if (scored.length === 0) return { kind: 'clarify', question: QUESTION, reason: 'no-match', candidates: [] };
  const best = Math.max(...scored.map((entry) => entry.score));
  const leaders = scored.filter((entry) => entry.score === best);
  if (leaders.length > 1) {
    return { kind: 'clarify', question: QUESTION, reason: 'ambiguous', candidates: leaders.map((entry) => `${entry.rule.category}/${entry.rule.subcategory}`) };
  }
  const [winner] = leaders;
  return { kind: 'classified', category: winner.rule.category, subcategory: winner.rule.subcategory, score: best, matched: winner.matched };
}
