import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

const validPort = (value: string) => loadConfig({ PORT: value }).port;

describe('loadConfig', () => {
  it('uses documented defaults and the package version', () => {
    expect(loadConfig({})).toEqual({
      port: 3000,
      logLevel: 'info',
      environment: 'development',
      version: '1.0.0',
    });
  });

  it('accepts a valid configured port', () => {
    expect(validPort('8080')).toBe(8080);
  });

  it.each(['0', '65536', '-1', '3000.5', 'not-a-port'])('rejects invalid PORT %s', (port) => {
    expect(() => validPort(port)).toThrow(/PORT must be an integer/);
  });

  it('rejects unsupported log levels and malformed environment names', () => {
    expect(() => loadConfig({ LOG_LEVEL: 'verbose' })).toThrow(/Unsupported LOG_LEVEL/);
    expect(() => loadConfig({ NODE_ENV: '../prod' })).toThrow(/NODE_ENV must contain/);
  });
});
