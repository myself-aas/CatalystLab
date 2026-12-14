import { describe, expect, it } from 'vitest';
import { validateProjectFiles } from '../../../server/core/labRoutes';

describe('validateProjectFiles', () => {
  it('accepts bounded project source files', () => {
    expect(validateProjectFiles({ '/App.js': 'export default function App() { return null; }', '/styles.css': 'body { margin: 0; }' })).toBe(true);
  });

  it('rejects traversal, generated, and credential files', () => {
    expect(validateProjectFiles({ '/../outside.js': 'nope' })).toBe(false);
    expect(validateProjectFiles({ '/.env.local': 'secret=value' })).toBe(false);
    expect(validateProjectFiles({ '/node_modules/react/index.js': 'nope' })).toBe(false);
    expect(validateProjectFiles({ '/keys/deploy.pem': 'private key' })).toBe(false);
  });

  it('rejects empty, oversized, and excessive file sets', () => {
    expect(validateProjectFiles({})).toBe(false);
    expect(validateProjectFiles({ '/large.js': 'x'.repeat(40_001) })).toBe(false);
    expect(validateProjectFiles(Object.fromEntries(Array.from({ length: 41 }, (_, index) => [`/file-${index}.js`, 'x'])))).toBe(false);
  });
});
