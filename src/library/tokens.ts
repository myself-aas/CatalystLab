/**
 * Token estimate for budget enforcement. This is a deliberate heuristic (about 4 characters per token),
 * not a model tokenizer. Budgets are enforced against this estimate, so measured numbers in docs must
 * say they come from this estimator.
 */
export const CHARS_PER_TOKEN = 4;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}
