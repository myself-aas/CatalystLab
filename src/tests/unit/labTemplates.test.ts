import { describe, expect, it } from 'vitest';
import { cssWithVariable, REACT_STARTER_FILES } from '../../pages/labTemplates';
import { starterFilesFor } from '../../pages/labFrameworks';

describe('CSS-backed visual edits', () => {
  it('updates an existing safe token declaration', () => {
    const updated = cssWithVariable(REACT_STARTER_FILES['/styles.css'], '--lab-hero-surface', 'rgb(255 255 255)');
    expect(updated).toContain('--lab-hero-surface: rgb(255 255 255);');
  });

  it('adds a known token when the starter declaration is missing', () => {
    const updated = cssWithVariable(':root {\n  color: black;\n}', '--lab-hero-padding', '48px');
    expect(updated).toContain('--lab-hero-padding: 48px;');
  });

  it('ignores unknown token names', () => {
    const source = ':root { color: black; }';
    expect(cssWithVariable(source, '--lab-arbitrary-background', 'url(https://example.com)')).toBe(source);
  });
});

describe('framework adapter registry', () => {
  it('provides starter files only for the live React adapter', () => {
    expect(starterFilesFor('react-vite')?.['/App.js']).toContain('function App');
    expect(starterFilesFor('nextjs')).toBeNull();
    expect(starterFilesFor('angular')).toBeNull();
  });
});

