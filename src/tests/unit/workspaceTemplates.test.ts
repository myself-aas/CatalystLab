import { describe, expect, it } from 'vitest';
import { cssVariableValue, cssWithVariable, REACT_STARTER_FILES } from '../../pages/workspaceTemplates';
import { WORKSPACE_STARTER_TEMPLATES, starterFilesForTemplate } from '../../pages/workspaceStarterTemplates';
import { starterFilesFor } from '../../pages/workspaceFrameworks';

describe('CSS-backed visual edits', () => {
  it('updates an existing safe token declaration', () => {
    const updated = cssWithVariable(REACT_STARTER_FILES['/styles.css'], '--workspace-hero-surface', 'rgb(255 255 255)');
    expect(updated).toContain('--workspace-hero-surface: rgb(255 255 255);');
  });

  it('adds a known token when the starter declaration is missing', () => {
    const updated = cssWithVariable(':root {\n  color: black;\n}', '--workspace-hero-padding', '48px');
    expect(updated).toContain('--workspace-hero-padding: 48px;');
  });

  it('ignores unknown token names', () => {
    const source = ':root { color: black; }';
    expect(cssWithVariable(source, '--workspace-arbitrary-background', 'url(https://example.com)')).toBe(source);
  });

  it('reads and edits minified CSS declarations without losing adjacent tokens', () => {
    const source = ':root{color:black;--workspace-hero-padding:0px;--workspace-hero-radius:15px}';
    expect(cssVariableValue(source, '--workspace-hero-padding')).toBe('0px');
    expect(cssWithVariable(source, '--workspace-hero-padding', '48px')).toBe(':root{color:black;--workspace-hero-padding:48px;--workspace-hero-radius:15px}');
  });

  it('wires every inspector token into each starter and preserves its defaults', () => {
    for (const template of WORKSPACE_STARTER_TEMPLATES) {
      const css = starterFilesForTemplate(template.id)['/styles.css'];
      for (const node of ['hero', 'feature-card', 'call-to-action']) {
        for (const property of ['surface', 'padding', 'radius']) {
          const name = `--workspace-${node}-${property}`;
          expect(cssVariableValue(css, name), `${template.id}: ${name}`).toBeTruthy();
          expect(css, `${template.id}: ${name}`).toContain(`var(${name})`);
          expect(cssVariableValue(cssWithVariable(css, name, 'changed'), name)).toBe('changed');
        }
      }
    }
  });

  it('marks only one dashboard metric and one coffee CTA as independently selectable', () => {
    const dashboard = starterFilesForTemplate('team-dashboard')['/App.js'];
    expect(dashboard).toContain("data-workspace-node={index === 0 ? 'feature-card' : undefined}");
    const coffee = starterFilesForTemplate('coffee-launch')['/App.js'];
    expect(coffee.match(/data-workspace-node="call-to-action"/g)).toHaveLength(1);
  });
});

describe('framework adapter registry', () => {
  it('provides starter files only for the live React adapter', () => {
    expect(starterFilesFor('react-vite')?.['/App.js']).toContain('function App');
    expect(starterFilesFor('nextjs')).toBeNull();
    expect(starterFilesFor('angular')).toBeNull();
  });
});

