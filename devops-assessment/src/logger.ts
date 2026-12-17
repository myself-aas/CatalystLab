import pino, { type DestinationStream, type Logger } from 'pino';

const REDACT_PATHS = [
  'authorization', '*.authorization', 'cookie', '*.cookie', 'password', '*.password',
  'secret', '*.secret', 'token', '*.token', 'headers', '*.headers',
];

export function createLogger(level: string, destination?: DestinationStream): Logger {
  return pino({
    level,
    base: { service: 'devops-assessment' },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
  }, destination);
}
