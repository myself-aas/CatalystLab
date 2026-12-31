export type ProjectFiles = Record<string, string>;

export const REACT_STARTER_FILES: ProjectFiles = {
  '/App.js': `import { useEffect, useState } from 'react';

const INSPECTOR_CHANNEL = 'catalystlab-inspector';
const SELECTABLE_NODES = new Set(['hero', 'feature-card', 'call-to-action']);

export default function App() {
  const [selecting, setSelecting] = useState(false);

  useEffect(() => {
    const hostOrigin = document.referrer ? new URL(document.referrer).origin : '';
    if (!hostOrigin) return;

    const onMessage = (event) => {
      if (event.source !== window.parent || event.origin !== hostOrigin) return;
      if (event.data?.channel !== INSPECTOR_CHANNEL || event.data?.type !== 'select-mode') return;
      setSelecting(Boolean(event.data.enabled));
    };

    const onClick = (event) => {
      if (!selecting) return;
      const element = event.target.closest('[data-workspace-node]');
      const id = element?.dataset.workspaceNode;
      if (!id || !SELECTABLE_NODES.has(id)) return;
      event.preventDefault();
      event.stopPropagation();
      window.parent.postMessage({ channel: INSPECTOR_CHANNEL, type: 'selection', id }, hostOrigin);
    };

    const onPointerOver = (event) => {
      if (!selecting) return;
      const element = event.target.closest('[data-workspace-node]');
      document.querySelectorAll('[data-workspace-hover]').forEach((node) => node.removeAttribute('data-workspace-hover'));
      if (element && SELECTABLE_NODES.has(element.dataset.workspaceNode)) element.setAttribute('data-workspace-hover', 'true');
    };

    window.addEventListener('message', onMessage);
    document.addEventListener('click', onClick, true);
    document.addEventListener('pointerover', onPointerOver, true);
    document.body.dataset.workspaceSelecting = String(selecting);

    return () => {
      window.removeEventListener('message', onMessage);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('pointerover', onPointerOver, true);
      delete document.body.dataset.workspaceSelecting;
    };
  }, [selecting]);

  return (
    <main className="portfolio-shell">
      <header className="preview-nav">
        <span className="preview-mark">NORTHSTAR</span>
        <nav aria-label="Preview navigation"><a href="#work">Work</a><a href="#about">About</a><a href="#contact">Contact</a></nav>
      </header>
      <section className="hero" data-workspace-node="hero">
        <div className="hero-copy">
          <p className="eyebrow">Independent digital studio</p>
          <h1 data-workspace-text="hero-title">Build a little<br />more boldly.</h1>
          <p className="hero-description">A thoughtful online home for ideas that deserve to be seen.</p>
          <a className="preview-cta" data-workspace-node="call-to-action" href="#work">Explore the work <span aria-hidden="true">↗</span></a>
        </div>
        <div className="hero-art" aria-hidden="true"><div className="art-orbit"><span></span><span></span><span></span></div><div className="art-caption">FORM / FUNCTION<br />EST. 2024</div></div>
      </section>
      <section className="work-section" id="work">
        <div className="section-heading"><p className="eyebrow">Selected work</p><h2>Ideas, made tangible.</h2></div>
        <article className="feature-card" data-workspace-node="feature-card">
          <div className="feature-image"><span className="feature-shape"></span><span className="feature-stamp">01 — 03</span></div>
          <div className="feature-copy"><span className="eyebrow">Brand / Digital</span><h3 data-workspace-text="feature-title">Small details.<br />Big point of view.</h3><p>A flexible component-led canvas, ready for your first edit.</p></div>
        </article>
      </section>
      <footer className="preview-footer" id="contact"><span>Made for what&apos;s next.</span><span>© NORTHSTAR STUDIO</span></footer>
    </main>
  );
}
`,
  '/index.js': `import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

createRoot(document.getElementById('root')).render(<App />);
`,
  '/styles.css': `:root {
  font-family: Inter, ui-sans-serif, system-ui, sans-serif;
  color: rgb(24 29 32);
  background: rgb(246 244 238);
  --workspace-hero-surface: rgb(19 36 44);
  --workspace-hero-padding: 72px;
  --workspace-hero-radius: 24px;
  --workspace-feature-card-surface: rgb(255 255 255);
  --workspace-feature-card-padding: 18px;
  --workspace-feature-card-radius: 22px;
  --workspace-call-to-action-surface: rgb(245 179 1);
  --workspace-call-to-action-padding: 15px;
  --workspace-call-to-action-radius: 999px;
}

* { box-sizing: border-box; }
body { margin: 0; }
a { color: inherit; }
.portfolio-shell { max-width: 1100px; margin: 0 auto; padding: 0 30px; }
.preview-nav { height: 76px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid rgb(24 29 32 / 12%); }
.preview-mark { font-size: 13px; letter-spacing: .18em; font-weight: 800; }
.preview-nav nav { display: flex; gap: 28px; font-size: 13px; }
.preview-nav a { text-decoration: none; }
.hero { min-height: 480px; margin-top: 30px; padding: var(--workspace-hero-padding); border-radius: var(--workspace-hero-radius); color: white; background: var(--workspace-hero-surface); display: flex; align-items: center; justify-content: space-between; gap: 36px; overflow: hidden; }
.hero-copy { max-width: 470px; }
.eyebrow { color: rgb(212 165 72); font: 700 10px/1.4 ui-monospace, monospace; letter-spacing: .18em; text-transform: uppercase; }
.hero h1 { margin: 22px 0 18px; font-size: clamp(46px, 7vw, 82px); letter-spacing: -.07em; line-height: .93; }
.hero-description { max-width: 350px; color: rgb(255 255 255 / 72%); line-height: 1.7; }
.preview-cta { display: inline-flex; align-items: center; gap: 18px; margin-top: 20px; padding: var(--workspace-call-to-action-padding) 21px; border-radius: var(--workspace-call-to-action-radius); background: var(--workspace-call-to-action-surface); color: rgb(24 29 32); text-decoration: none; font-size: 12px; font-weight: 800; }
.hero-art { position: relative; width: 300px; aspect-ratio: 1; display: grid; place-items: center; }
.art-orbit { width: 80%; aspect-ratio: 1; border: 1px solid rgb(255 255 255 / 32%); border-radius: 50%; transform: rotate(-28deg); }
.art-orbit::before, .art-orbit::after { content: ''; position: absolute; inset: 13%; border: 1px solid rgb(255 255 255 / 22%); border-radius: 50%; }
.art-orbit::after { inset: 27%; }
.art-orbit span { position: absolute; width: 12px; height: 12px; border-radius: 50%; background: rgb(245 179 1); }
.art-orbit span:nth-child(1) { top: 8%; left: 54%; }
.art-orbit span:nth-child(2) { bottom: 16%; right: 11%; background: rgb(117 180 180); }
.art-orbit span:nth-child(3) { left: 11%; bottom: 26%; width: 8px; height: 8px; }
.art-caption { position: absolute; bottom: 8%; right: 0; color: rgb(255 255 255 / 60%); font: 9px/1.5 ui-monospace, monospace; letter-spacing: .12em; }
.work-section { padding: 100px 0 80px; }
.section-heading { display: flex; justify-content: space-between; align-items: end; margin-bottom: 28px; gap: 24px; }
.section-heading .eyebrow { margin: 0 0 10px; color: rgb(104 108 101); }
.section-heading h2 { margin: 0; font-size: clamp(28px, 4vw, 42px); letter-spacing: -.055em; }
.feature-card { display: grid; grid-template-columns: 1.2fr 1fr; background: var(--workspace-feature-card-surface); border-radius: var(--workspace-feature-card-radius); padding: var(--workspace-feature-card-padding); gap: 35px; }
.feature-image { min-height: 310px; border-radius: 12px; background: linear-gradient(135deg, rgb(219 228 218), rgb(185 202 194)); display: grid; place-items: center; position: relative; overflow: hidden; }
.feature-shape { width: 38%; aspect-ratio: 1; border-radius: 48% 52% 40% 60%; background: rgb(245 179 1); transform: rotate(-35deg); box-shadow: 45px 25px 0 -10px rgb(19 36 44 / 84%); }
.feature-stamp { position: absolute; bottom: 18px; left: 18px; color: rgb(24 29 32 / 65%); font: 10px ui-monospace, monospace; }
.feature-copy { display: flex; flex-direction: column; justify-content: center; padding: 28px; }
.feature-copy .eyebrow { color: rgb(104 108 101); }
.feature-copy h3 { font-size: clamp(28px, 4vw, 42px); line-height: 1.04; letter-spacing: -.06em; margin: 18px 0; }
.feature-copy p { color: rgb(80 86 84); line-height: 1.6; max-width: 34ch; }
.preview-footer { display: flex; justify-content: space-between; padding: 24px 0; border-top: 1px solid rgb(24 29 32 / 12%); font: 10px ui-monospace, monospace; letter-spacing: .1em; text-transform: uppercase; }
body[data-workspace-selecting='true'] [data-workspace-node] { cursor: crosshair; }
body[data-workspace-selecting='true'] [data-workspace-hover='true'] { outline: 2px solid rgb(245 179 1); outline-offset: 4px; }
@media (max-width: 680px) {
  .portfolio-shell { padding: 0 18px; }
  .preview-nav nav { gap: 13px; font-size: 11px; }
  .hero { padding: max(0px, calc(var(--workspace-hero-padding) - 34px)) 26px; min-height: 430px; }
  .hero-art { width: 120px; position: absolute; opacity: .35; right: 20px; top: 160px; }
  .hero { position: relative; }
  .feature-card { grid-template-columns: 1fr; gap: 10px; }
  .feature-image { min-height: 220px; }
  .feature-copy { padding: 20px 12px; }
  .section-heading { align-items: start; flex-direction: column; }
}
`,
};

const INSPECTOR_VARIABLE = /^--workspace-(?:hero|feature-card|call-to-action)-(?:surface|padding|radius)$/;

export function cssVariableValue(source: string, name: string): string | undefined {
  if (!INSPECTOR_VARIABLE.test(name)) return undefined;
  return source.match(new RegExp(`(?:^|[;{])\\s*${name}\\s*:\\s*([^;}]+)`))?.[1].trim();
}

export function cssWithVariable(source: string, name: string, value: string): string {
  if (!INSPECTOR_VARIABLE.test(name)) return source;
  const declaration = new RegExp(`(^|[;{])(\\s*${name}\\s*:\\s*)[^;}]+`);
  if (declaration.test(source)) return source.replace(declaration, (_match, prefix: string, property: string) => `${prefix}${property}${value}`);
  if (/:root\s*\{/.test(source)) return source.replace(/:root\s*\{/, (root) => `${root}\n  ${name}: ${value};`);
  return `${source}\n:root { ${name}: ${value}; }\n`;
}
