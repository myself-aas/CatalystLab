/**
 * Model providers for simulation runs. Plan 01 ships only the deterministic
 * stub: no network calls, no provider secrets, identical output for identical
 * input. Live providers arrive in later plans behind the same interface.
 */
export interface ModelProvider {
  id: string;
  complete(input: {
    system: string;
    prompt: string;
    maxOutputTokens: number;
  }): Promise<{ text: string; tokensIn: number; tokensOut: number }>;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export const stubModel: ModelProvider = {
  id: 'stub-1',
  async complete({ system, prompt }) {
    const text = `[simulated] ${prompt}`;
    return {
      text,
      tokensIn: estimateTokens(system) + estimateTokens(prompt),
      tokensOut: estimateTokens(text),
    };
  },
};
