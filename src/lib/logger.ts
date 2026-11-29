// Structured client logging facade. In development every call is a console
// passthrough; in production the console output stays but payloads are
// redacted to non-sensitive fields only — this site has no error-reporting
// backend, and inventing one would produce a silent failure sink.

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const isDev = typeof import.meta !== 'undefined' && (import.meta as { env?: { DEV?: boolean } }).env?.DEV;

function emit(level: LogLevel, args: unknown[]): void {
  const sink = level === 'debug' ? console.debug : level === 'info' ? console.info : level === 'warn' ? console.warn : console.error;
  if (isDev) {
    sink(...args);
    return;
  }
  sink(...args.map((arg) => (typeof arg === 'string' ? arg : arg instanceof Error ? arg.message : typeof arg)));
}

export const logger = {
  debug: (...args: unknown[]) => emit('debug', args),
  info: (...args: unknown[]) => emit('info', args),
  warn: (...args: unknown[]) => emit('warn', args),
  error: (...args: unknown[]) => emit('error', args),
};

export function installGlobalErrorReporting(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('error', (event) => {
    logger.error('window.error', event.error?.message ?? event.message);
  });
  window.addEventListener('unhandledrejection', (event) => {
    logger.error('unhandledrejection', String(event.reason));
  });
}
