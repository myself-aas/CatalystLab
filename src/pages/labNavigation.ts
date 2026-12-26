export function labDestination(value: unknown): string {
  return typeof value === 'string' && /^\/lab(?:\/[A-Za-z0-9_-]+)?$/.test(value) ? value : '/lab';
}

export function labCloseDestination(value: unknown): string {
  return typeof value === 'string' && /^\/lab(?:\/[A-Za-z0-9_-]+)?$/.test(value) ? value : '/';
}

export const PROJECTS_ORIGIN_STATE = { fromProjects: true } as const;

export function openedFromProjects(state: unknown): boolean {
  return typeof state === 'object' && state !== null && 'fromProjects' in state && state.fromProjects === true;
}
