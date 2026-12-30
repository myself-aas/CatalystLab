/**
 * `{{key}}` rendering for simulation runs. Substitution is single-pass:
 * `String.replace` with a callback scans only the original text, so inserted
 * values are never rescanned — data containing `{{...}}` stays literal.
 * Lookups use `Object.hasOwn`, so `__proto__`, `constructor` and friends are
 * missing keys unless the run state genuinely carries them as own values.
 */
export class MissingValueError extends Error {
  readonly key: string;

  constructor(key: string) {
    super(`Missing value for "{{${key}}}".`);
    this.name = 'MissingValueError';
    this.key = key;
  }
}

const PLACEHOLDER = /\{\{([^{}]+)\}\}/g;

export function renderTemplate(text: string, state: Record<string, string>): string {
  return text.replace(PLACEHOLDER, (_match, rawKey: string) => {
    const key = rawKey.trim();
    if (!Object.hasOwn(state, key)) throw new MissingValueError(key);
    return state[key];
  });
}
