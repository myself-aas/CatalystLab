export function labDestination(value: unknown): string {
  return typeof value === 'string' && /^\/lab(?:\/[A-Za-z0-9_-]+)?$/.test(value) ? value : '/lab';
}
