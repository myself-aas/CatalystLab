import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { chromium } from '@playwright/test';
import { collectNavigation } from './navigation-browser-checks.mjs';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const output = path.resolve(root, process.env.BROWSER_AUDIT_OUTPUT || 'coverage/frontend-browser-audit');
const base = process.env.BROWSER_AUDIT_URL || 'http://127.0.0.1:4173';
const standalone = process.env.BROWSER_AUDIT_STANDALONE_URL || 'http://127.0.0.1:4174';
const ci = process.argv.includes('--ci');
const gate = ci || process.argv.includes('--gate');
const screenshots = !process.argv.includes('--no-screenshots');
const axeSource = await fs.readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
await fs.mkdir(output, { recursive: true });

const publicRoutes = [
  ['home', '/'], ['workspace-guest', '/workspace'], ['login', '/login'], ['signup', '/signup'],
  ['blog', '/blog'], ['article-first', '/blog/first-react-project'], ['article-inspector', '/blog/visual-inspector'],
  ['article-autosave', '/blog/autosave-and-project-privacy'], ['about', '/about'], ['contact', '/contact'],
  ['privacy', '/privacy'], ['terms', '/terms'], ['chat', '/chat'], ['not-found', '/design-audit-missing'],
];
const extraPublic = new Set(['home', 'login', 'blog', 'chat']);
const ciStates = new Set(['home', 'login', 'signup', 'blog', 'privacy', 'dashboard', 'workspace', 'history', 'chat', 'not-found', 'standalone-chat', 'navigation', 'studio-list', 'studio-editor']);
const project = {
  id: 'audit-project', name: 'Design audit project', framework: 'react-vite', revision: 2,
  updatedAt: '2026-12-24T08:00:00.000Z', createdAt: '2026-12-24T08:00:00.000Z',
  files: {
    '/App.js': 'export default function App() { return <main><h1>Audit preview</h1></main>; }',
    '/styles.css': 'body { margin: 0; color: black; background: white; }', '/README.md': '# Audit project',
  },
};
const revision = {
  id: 'audit-revision', projectId: project.id, name: 'Initial canvas', revision: 1, source: 'manual',
  createdAt: '2026-12-23T08:00:00.000Z', files: { '/App.js': 'export default function App() { return <h1>Before</h1>; }', '/styles.css': 'body {}' },
};
const studioManifest = {
  schemaVersion: 1, name: 'Support triage', description: 'Drafts a support reply.', instructions: 'Use the knowledge-base result.',
  model: { provider: 'stub', modelId: 'stub-1', maxOutputTokens: 1024 },
  tools: [{ toolId: 'kb.search', scopes: ['kb:read'] }, { toolId: 'ticket.create', scopes: ['ticket:write'] }],
  workflow: {
    nodes: [
      { id: 'start', kind: 'trigger', label: 'Support question', config: { inputKeys: ['question'] } },
      { id: 'search', kind: 'tool', label: 'Search knowledge base', config: { toolId: 'kb.search', input: { query: '{{question}}' }, outputKey: 'knowledge' } },
      { id: 'draft', kind: 'llm', label: 'Draft reply', config: { prompt: 'Draft a reply.', outputKey: 'draft' } },
      { id: 'approve', kind: 'approval', label: 'Approve ticket', config: { message: 'Approve creating a ticket?' } },
      { id: 'ticket', kind: 'tool', label: 'Create ticket', config: { toolId: 'ticket.create', input: { subject: '{{question}}', body: '{{draft}}' }, outputKey: 'ticket' } },
      { id: 'done', kind: 'output', label: 'Ticket created', config: { text: 'Ticket created: {{ticket}}' } },
      { id: 'no-ticket', kind: 'output', label: 'No ticket', config: { text: 'No ticket was created.' } },
    ],
    edges: [
      { id: 'e-start-search', from: 'start', fromPort: 'next', to: 'search' },
      { id: 'e-search-draft', from: 'search', fromPort: 'next', to: 'draft' },
      { id: 'e-draft-approve', from: 'draft', fromPort: 'next', to: 'approve' },
      { id: 'e-approve-ticket', from: 'approve', fromPort: 'approved', to: 'ticket' },
      { id: 'e-ticket-done', from: 'ticket', fromPort: 'next', to: 'done' },
      { id: 'e-approve-rejected', from: 'approve', fromPort: 'rejected', to: 'no-ticket' },
    ],
  },
  memory: { mode: 'none' }, knowledge: { sourceIds: [] }, channels: ['studio'], evaluation: { minPassRate: null },
  deploymentTargets: [], permissions: { approverRoles: ['owner', 'editor'] }, limits: { maxSteps: 20, maxTokens: 10000 },
};
const studioAgentSummary = { id: 'audit-agent', name: 'Support triage', workspaceId: 'ws-audit', revision: 3, latestVersion: 2, updatedAt: '2026-12-24T08:00:00.000Z' };
const studioAgentDetail = { ...studioAgentSummary, manifest: studioManifest, role: 'owner', issues: [] };
const studioVersions = [{ version: 2, manifest: studioManifest, publishedAt: '2026-12-23T08:00:00.000Z' }];
const supabaseMock = (guest = false, googleMode = 'popup') => `let user=${guest ? 'null' : "{id:'audit-user',user_metadata:{full_name:'Design Audit'},email:'audit@example.test'}"}; const listeners=new Set(); export function subscribeSupabaseAuth(callback){listeners.add(callback);callback(user);return ()=>{listeners.delete(callback)}}; export function signOutSupabase(){user=null;for(const callback of listeners) callback(user)}; export async function getSupabaseAccessToken(){return null}; function login(){user={id:'audit-user',user_metadata:{full_name:'Design Audit'},email:'audit@example.test'};for(const callback of listeners) callback(user);return user}; export async function signInWithEmail(){return login()}; export async function signUpWithEmail(){login();return 'signed-in'}; export async function resendSignupConfirmation(){}; export async function requestPasswordReset(){}; export async function updatePassword(){return login()}; export async function signInWithOAuthProvider(provider,destination,popup){if(!['google','github'].includes(provider)) throw {code:'invalid_provider'}; if('${googleMode}'==='popup-blocked'){popup?.close();throw {code:'popup_blocked'}};popup?.close();return login()}; export async function signInWithGoogle(destination,popup){return signInWithOAuthProvider('google',destination,popup)}; export async function redirectToOAuthProvider(provider){const target=new URL(location.href);target.searchParams.set('auditGoogleReturn','1');location.assign(target.href)}; export async function redirectToGoogle(){return redirectToOAuthProvider('google')}; export async function completeAuthRedirect(){return new URLSearchParams(location.search).get('auditGoogleReturn')==='1'?login():null}; export function notifyAuthPopup(){}; export function shouldRedirectOAuthSignIn(error){return ['popup_blocked','operation_not_supported','web_storage_unsupported'].includes(error?.code)}; export function shouldRedirectGoogleSignIn(error){return shouldRedirectOAuthSignIn(error)}; export function describeSupabaseAuthError(error){return String(error)};`;
const selectors = [
  '.workspace-landing-copy h1', '.workspace-landing-eyebrow', '.workspace-landing-lede', '.workspace-brief-disclosure', '.workspace-landing-nav a', '.workspace-landing-signin',
  '.ai-prompt-box__action', '.workspace-workflow-grid p', '.workspace-example-copy strong', '.workspace-example-copy .workspace-example-description', '.workspace-example-copy .workspace-example-action',
  '.beam-wordmark-footer__description', '.beam-wordmark-footer__links a', '.workspace-public-page', '.workspace-public-nav a', '.workspace-public-section p', '.workspace-public-card p',
  '.workspace-auth-card', '.workspace-auth-copy', '.workspace-auth-switch', '.workspace-auth-privacy', '.workspace-auth-divider', '.workspace-auth-close', '.workspace-auth-google', '.workspace-auth-github',
  '.workspace-home-intro h1', '.workspace-capability-card h3', '.workspace-capability-card > p', '.workspace-template-card h3', '.workspace-template-card p', '.workspace-template-card-kicker',
  '.workspace-reference-section h2', '.workspace-reference-section p', '.workspace-reference-controls label', '.workspace-project-card-actions button', '.workspace-project-delete',
  '.workspace-prompt-composer-heading strong', '.workspace-prompt-label', '.workspace-prompt-composer textarea', '.workspace-prompt-files label', '.workspace-prompt-note', '.workspace-prompt-error',
  '.workspace-tool-button', '.workspace-file-rail li button', '.workspace-inspector-empty p', '.workspace-history-disclaimer', '.workspace-history-entry-heading button', '.workspace-save-indicator',
];
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
const states = [];
for (const width of [1440, 390, 320, 768]) {
  for (const [name, route] of publicRoutes) {
    if ((width === 320 || width === 768) && !extraPublic.has(name)) continue;
    states.push({ name, route, width, origin: base });
  }
  if (width === 1440 || width === 390) {
    for (const name of ['dashboard', 'workspace', 'history']) states.push({ name, route: name === 'dashboard' ? '/workspace' : '/workspace/audit-project', width, origin: base, mock: true });
    states.push({ name: 'navigation', route: '/', width, origin: base, mock: 'guest' });
  } else if ((ci || process.env.BROWSER_AUDIT_EXTRA_WORKSPACE === '1') && (width === 320 || width === 768)) {
    states.push({ name: 'workspace', route: '/workspace/audit-project', width, origin: base, mock: true });
  }
  states.push({ name: 'standalone-chat', route: '/', width, origin: standalone });
  states.push({ name: 'studio-list', route: '/studio', width, origin: base, mock: true, studio: true });
  states.push({ name: 'studio-editor', route: '/studio/audit-agent', width, origin: base, mock: true, studio: true });
}

// 200% zoom pass (WCAG 1.4.4): desktop pages at half CSS width with 2x
// device scale — the layout a zoomed 1440px display actually gets.
states.push({ name: 'home', route: '/', width: 720, origin: base, zoom200: true });
states.push({ name: 'dashboard', route: '/workspace', width: 720, origin: base, mock: true, zoom200: true });
states.push({ name: 'studio-editor', route: '/studio/audit-agent', width: 720, origin: base, mock: true, studio: true, zoom200: true });
// RTL pass: layout integrity under dir=rtl (direction applied, no
// horizontal overflow, landmarks intact). LTR-ordering geometry asserts
// do not apply; these states run the generic gate asserts only.
states.push({ name: 'home', route: '/', width: 1440, origin: base, rtl: true });
states.push({ name: 'dashboard', route: '/workspace', width: 1440, origin: base, mock: true, rtl: true });
states.push({ name: 'studio-editor', route: '/studio/audit-agent', width: 1440, origin: base, mock: true, studio: true, rtl: true });

const requested = process.env.BROWSER_AUDIT_STATES?.split(',').map((name) => name.trim()).filter(Boolean);
const known = new Set(states.map((state) => state.name));
if (requested?.some((name) => !known.has(name))) {
  reportFailure(`Unknown browser audit state(s): ${requested.filter((name) => !known.has(name)).join(', ')}`, 'Frontend browser configuration');
  process.exit(1);
}
const selected = requested?.length ? states.filter((state) => requested.includes(state.name)) : ci ? states.filter((state) => ciStates.has(state.name)) : states;
if (!selected.length) { reportFailure('No browser audit states selected.', 'Frontend browser configuration'); process.exit(1); }

function annotateFailure(message, title = 'Frontend browser gate') {
  if (process.env.GITHUB_ACTIONS !== 'true') return;
  const escape = (value) => String(value).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  console.log(`::error title=${escape(title)}::${escape(message)}`);
}

function reportFailure(message, title) {
  console.error(message);
  annotateFailure(message, title);
}

let browser;
try {
  browser = await chromium.launch({
    ...(process.env.BROWSER_AUDIT_EXECUTABLE ? { executablePath: process.env.BROWSER_AUDIT_EXECUTABLE } : {}),
    headless: true,
    args: process.env.BROWSER_AUDIT_EXECUTABLE ? ['--no-sandbox', '--disable-dev-shm-usage'] : [],
  });
} catch (error) {
  reportFailure(`Chromium launch failed: ${String(error)}`, 'Frontend browser launch');
  process.exit(1);
}
const browserVersion = browser.version();
console.log(`Frontend browser audit Chromium: ${browserVersion}`);
const results = [];

async function newContext(state) {
  const context = await browser.newContext({ viewport: { width: state.width, height: state.width < 800 ? 844 : 900 }, deviceScaleFactor: state.zoom200 ? 2 : 1, reducedMotion: 'reduce' });
  if (state.rtl) await context.addInitScript("(() => { const apply = () => { const el = document.documentElement; if (el) { el.setAttribute('dir', 'rtl'); el.setAttribute('lang', 'ar'); } }; apply(); document.addEventListener('DOMContentLoaded', apply, { once: true }); })();");
  await context.route('**/__audit/axe.js', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: axeSource }));
  if (state.mock) {
    await context.route(/\/src\/lib\/supabaseConfig\.ts(?:\?.*)?$/, (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: `export function isSupabaseConfigured(){return true;} export function prefersGoogleRedirect(){return ${state.googleMode === 'mobile'};}` }));
    await context.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: supabaseMock(state.mock === 'guest', state.googleMode) }));
    await context.route('**/api/workspace/**', async (route) => {
      const url = new URL(route.request().url());
      const payload = url.pathname.endsWith('/revisions') ? { revisions: [revision] } : url.pathname.endsWith('/projects') ? { projects: [project] } : url.pathname.endsWith('/audit-project') ? { project } : { ok: true };
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
    });
  }
  if (state.studio) {
    await context.route('**/api/agents/**', async (route) => {
      const url = new URL(route.request().url());
      const method = route.request().method();
      let payload = { ok: true };
      if (method === 'GET') {
        if (url.pathname === '/api/agents/capabilities') payload = { ok: true, mode: 'simulation' };
        else if (url.pathname === '/api/agents') payload = { ok: true, agents: [studioAgentSummary] };
        else if (url.pathname === '/api/agents/audit-agent') payload = { ok: true, agent: studioAgentDetail };
        else if (url.pathname === '/api/agents/audit-agent/versions') payload = { ok: true, versions: studioVersions };
        else if (url.pathname === '/api/agents/audit-agent/runs') payload = { ok: true, runs: [] };
        else if (url.pathname === '/api/agents/workspaces') payload = { ok: true, workspaces: [{ id: 'ws-audit', name: 'Audit workspace', organizationId: 'org-audit', organizationName: 'Audit Org', role: 'owner' }] };
        else if (url.pathname === '/api/agents/deployments') payload = { ok: true, deployments: [] };
      } else if (method === 'PUT' && url.pathname === '/api/agents/audit-agent') payload = { ok: true, agent: studioAgentDetail };
      else if (method === 'POST' && url.pathname === '/api/agents/audit-agent/publish') payload = { ok: true, version: 3 };
      else if (url.pathname.startsWith('/api/agents/audit-agent/runs')) payload = { ok: true, run: null };
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
    });
  }
  return context;
}

async function simulateSandpackAutoHeight(page) {
  // Sandpack writes the bundled page's reported height inline, overriding normal CSS.
  await page.locator('.workspace-preview-stage iframe').evaluate((frame) => { frame.style.height = '80px'; });
}

async function mobileMenu(page, selector, navSelector) {
  const button = page.locator(`${selector} .workspace-mobile-menu-toggle`);
  const nav = page.locator(navSelector);
  if (!await button.isVisible()) return { desktop: true, navVisible: await nav.isVisible() };
  const state = () => nav.evaluate((element) => ({ visible: getComputedStyle(element).visibility === 'visible', inert: element.inert }));
  const closed = { expanded: await button.getAttribute('aria-expanded'), ...(await state()) };
  const controls = await button.getAttribute('aria-controls');
  const id = await nav.getAttribute('id');
  const geometry = await button.evaluate((element) => { const rect = element.getBoundingClientRect(); return { width: rect.width, height: rect.height }; });
  await button.click();
  await page.waitForFunction((target) => document.querySelector(target)?.getAttribute('data-open') === 'true' && getComputedStyle(document.querySelector(target)).visibility === 'visible' && document.activeElement === document.querySelector(target).querySelector('a'), navSelector);
  const opened = { expanded: await button.getAttribute('aria-expanded'), ...(await state()), firstFocused: await nav.locator('a').first().evaluate((element) => document.activeElement === element), links: await nav.locator('a').evaluateAll((elements) => elements.map((element) => { const rect = element.getBoundingClientRect(); return { top: rect.top, bottom: rect.bottom, height: rect.height, left: rect.left }; })) };
  await button.focus();
  await page.keyboard.press('Escape');
  await page.waitForFunction((target) => getComputedStyle(document.querySelector(target)).visibility === 'hidden', navSelector);
  const escaped = { expanded: await button.getAttribute('aria-expanded'), focused: await button.evaluate((element) => document.activeElement === element), ...(await state()) };
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  const focus = await button.evaluate((element) => { const style = getComputedStyle(element); return { visible: element.matches(':focus-visible'), outline: style.outlineStyle, width: Number.parseFloat(style.outlineWidth), color: style.outlineColor, background: getComputedStyle(element.closest('header')).backgroundColor }; });
  await button.click();
  await page.mouse.click(page.viewportSize().width - 4, 500);
  await page.waitForFunction((target) => getComputedStyle(document.querySelector(target)).visibility === 'hidden', navSelector);
  const outside = { expanded: await button.getAttribute('aria-expanded'), ...(await state()) };
  await button.click();
  await button.click();
  const toggled = await button.getAttribute('aria-expanded');
  return { desktop: false, closed, controls, id, geometry, opened, escaped, focus, outside, toggled };
}

async function collect(page, state) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const response = await page.goto(`${state.origin}${state.route}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  if (state.name === 'standalone-chat') await page.getByRole('heading', { name: 'What’s on your mind?' }).waitFor({ timeout: 15000 });
  else if (state.name === 'login' || state.name === 'signup') await page.waitForFunction(() => document.querySelector('.workspace-auth-dialog md-outlined-text-field')?.shadowRoot?.querySelector('input'), null, { timeout: 15000 });
  else if (state.name === 'workspace' || state.name === 'history') await page.locator('.workspace-workspace').waitFor({ timeout: 20000 });
  else if (state.name === 'dashboard') await page.locator('.workspace-template-gallery').waitFor({ timeout: 20000 });
  else if (state.name === 'studio-list') await page.locator('.studio-template-card').first().waitFor({ timeout: 20000 });
  else if (state.name === 'studio-editor') await page.locator('.studio-outline').waitFor({ timeout: 20000 });
  else await page.locator('h1:visible, h2:visible, [role="dialog"]:visible').first().waitFor({ timeout: 15000 });
  if (state.name === 'workspace' || state.name === 'history') {
    await page.waitForFunction(() => document.querySelector('.workspace-project-title')?.shadowRoot?.querySelector('md-outlined-field')?.shadowRoot?.querySelector('.counter'), null, { timeout: 15000 });
    await page.locator('.workspace-preview-stage iframe').waitFor({ state: 'attached', timeout: 15000 });
    await simulateSandpackAutoHeight(page);
  }
  let historyFocus;
  if (state.name === 'history') {
    await page.getByRole('button', { name: 'History' }).click();
    await page.getByRole('region', { name: 'Project history' }).waitFor();
    const history = page.getByRole('region', { name: 'Project history' });
    const heading = history.getByRole('heading', { name: 'Project history' });
    const headingFocused = await heading.evaluate((element) => element === document.activeElement);
    const headingPosition = await heading.evaluate((element) => ({ top: element.getBoundingClientRect().top, bottom: element.getBoundingClientRect().bottom, headerBottom: document.querySelector('.workspace-workspace-header').getBoundingClientRect().bottom, viewportHeight: innerHeight }));
    if (screenshots && (state.width === 1440 || state.width === 390)) await page.screenshot({ path: path.join(output, `history-focus-${state.width}.png`), animations: 'disabled', timeout: 15000 });
    const expanded = await page.getByRole('button', { name: 'History' }).getAttribute('aria-expanded');
    const controls = await page.getByRole('button', { name: 'History' }).getAttribute('aria-controls');
    await page.keyboard.press('Escape');
    const triggerFocused = await page.getByRole('button', { name: 'History' }).evaluate((element) => element === document.activeElement);
    const collapsed = await page.getByRole('button', { name: 'History' }).getAttribute('aria-expanded');
    const hidden = !(await history.isVisible());
    await page.getByRole('button', { name: 'History' }).click();
    await history.waitFor();
    historyFocus = { headingFocused, headingPosition, expanded, controls, triggerFocused, collapsed, hidden };
  }
  await page.waitForTimeout(300);
  if ((state.name === 'workspace' || state.name === 'history') && state.width > 900) {
    await page.waitForFunction(() => { const fit = document.querySelector('.workspace-preview-fit'); const frame = document.querySelector('.workspace-preview-stage iframe'); return fit?.getAttribute('data-mode') && frame && frame.getBoundingClientRect().height === 900 && Math.abs(frame.getBoundingClientRect().width - Number(fit.getAttribute('data-rendered-width'))) <= 1; }, null, { timeout: 3000 }).catch(() => {});
  }
  if (screenshots && (state.width === 1440 || state.width === 390 || state.name === 'standalone-chat')) {
    await page.screenshot({ path: path.join(output, `${state.name}-${state.width}.png`), fullPage: true, animations: 'disabled', timeout: 15000 });
  }
  const metrics = await page.evaluate((selectorList) => {
    const round = (value) => Number(value.toFixed(2));
    const css = (element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return { text: (element.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 85), font: style.fontFamily, fontSize: style.fontSize, lineHeight: style.lineHeight, color: style.color, background: style.backgroundColor, outline: style.outlineStyle, outlineColor: style.outlineColor, width: round(rect.width), height: round(rect.height), display: style.display };
    };
    const found = {};
    for (const selector of selectorList) { const element = document.querySelector(selector); if (element) found[selector] = css(element); }
    const visible = (element) => element.getBoundingClientRect().width && element.getBoundingClientRect().height && getComputedStyle(element).visibility !== 'hidden';
    const headings = [...document.querySelectorAll('h1,h2,h3')].filter(visible).map((element) => {
      const rect = element.getBoundingClientRect();
      const next = element.nextElementSibling;
      const nextRect = next?.getBoundingClientRect();
      return { tag: element.tagName, classes: [...element.classList], visuallyHidden: element.classList.contains('sr-only'), text: (element.textContent || '').trim().replace(/\s+/g, ' '), lineHeight: getComputedStyle(element).lineHeight, height: round(rect.height), next: next && visible(next) ? { tag: next.tagName, gap: round(nextRect.top - rect.bottom) } : null };
    });
    const overflowing = [...document.querySelectorAll('body *')].filter((element) => {
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.right > innerWidth + 2 && getComputedStyle(element).position !== 'fixed' && !element.closest('[aria-hidden="true"]');
    }).slice(0, 15).map((element) => ({ tag: element.tagName, class: typeof element.className === 'string' ? element.className : '', right: round(element.getBoundingClientRect().right) }));
    const wideText = [...document.querySelectorAll('body *')].filter((element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return rect.width > 0 && element.scrollWidth > element.clientWidth + 2 && style.overflowX === 'visible' && !element.closest('[aria-hidden="true"]');
    }).slice(0, 8).map((element) => ({ tag: element.tagName, class: typeof element.className === 'string' ? element.className : '', right: round(element.getBoundingClientRect().left + element.scrollWidth) }));
    const targets = [...document.querySelectorAll('a,button,input:not([type="hidden"]),select,textarea')].filter((element) => visible(element) && !element.closest('[aria-hidden="true"]')).map((element) => {
      const rect = element.getBoundingClientRect();
      return { tag: element.tagName, text: (element.getAttribute('aria-label') || element.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 65), width: round(rect.width), height: round(rect.height) };
    }).filter((element) => element.width < 24 || element.height < 24);
    const projectName = document.querySelector('.workspace-project-title');
    const field = projectName?.shadowRoot?.querySelector('md-outlined-field');
    const material = [
      [ 'input', projectName?.shadowRoot?.querySelector('input') ],
      [ '.counter', field?.shadowRoot?.querySelector('.counter') ],
      [ '.supporting-text', field?.shadowRoot?.querySelector('.supporting-text') ],
    ].filter(([, element]) => element).map(([selector, element]) => ({ selector, text: selector === 'input' ? element.value : element.textContent?.trim(), maxLength: selector === 'input' ? element.maxLength : undefined, color: getComputedStyle(element).color, background: projectName.closest('header') ? getComputedStyle(projectName.closest('header')).backgroundColor : '', fontSize: getComputedStyle(element).fontSize }));
    const landingReadability = document.querySelector('.workspace-landing') && !document.querySelector('.workspace-auth-dialog') ? {
      text: Object.fromEntries(Object.entries({ nav: '.workspace-landing-nav a', workflow: '.workspace-workflow-grid p', starter: '.workspace-example-description', starterMeta: '.workspace-example-copy > span:first-child', brief: '.workspace-brief-disclosure', footer: '.beam-wordmark-footer__description', footerLink: '.beam-wordmark-footer__links > a', input: '.workspace-brief-composer textarea' }).map(([name, selector]) => [name, document.querySelector(selector) ? Number.parseFloat(getComputedStyle(document.querySelector(selector)).fontSize) : null])),
      controls: [...document.querySelectorAll('.workspace-landing-nav a, .workspace-landing-signin, .ai-prompt-box__action, .beam-wordmark-footer__links > a, .beam-wordmark-footer__social')].filter(visible).map((element) => ({ text: element.textContent.trim(), width: round(element.getBoundingClientRect().width), height: round(element.getBoundingClientRect().height) })),
      authLabels: [...document.querySelectorAll('.workspace-auth-header-actions a')].map((element) => { const label = element.querySelector('span') || element.firstChild; const range = document.createRange(); range.selectNodeContents(label); const style = getComputedStyle(element); return { text: element.textContent.trim().replace(/\s+/g, ' '), lines: range.getClientRects().length, whiteSpace: style.whiteSpace, href: element.getAttribute('href'), color: style.color, background: style.backgroundColor }; }),
      header: (() => {
        const header = document.querySelector('.workspace-landing-header');
        if (!header) return null;
        const box = (element) => { if (!element) return null; const rect = element.getBoundingClientRect(); return { left: round(rect.left), right: round(rect.right), top: round(rect.top), bottom: round(rect.bottom), height: round(rect.height) }; };
        return { box: box(header), brand: box(header.querySelector('.workspace-brand')), action: box(header.querySelector('.workspace-auth-header-actions')), nav: box(header.querySelector('.workspace-landing-nav')), links: [...header.querySelectorAll('.workspace-landing-nav a')].map(box) };
      })(),
      briefInForm: Boolean(document.querySelector('.workspace-brief-composer .workspace-brief-disclosure')),
      briefGap: document.querySelector('.workspace-brief-disclosure') && document.querySelector('.ai-prompt-box__action') ? round(document.querySelector('.workspace-brief-disclosure').getBoundingClientRect().top - document.querySelector('.ai-prompt-box__action').getBoundingClientRect().bottom) : null,
    } : undefined;
    const surfaceReadability = {
      text: Object.fromEntries(Object.entries({ authCopy: '.workspace-auth-copy', authPrivacy: '.workspace-auth-privacy', authProvider: '.workspace-auth-provider-note', authLegal: '.workspace-auth-legal', save: '.workspace-save-indicator', file: '.workspace-file-rail li button', inspector: '.workspace-inspector-empty p', prompt: '.workspace-prompt-composer textarea', promptLabel: '.workspace-prompt-label' }).map(([name, selector]) => [name, document.querySelector(selector) ? Number.parseFloat(getComputedStyle(document.querySelector(selector)).fontSize) : null])),
      controls: Object.fromEntries(Object.entries({ close: '.workspace-auth-close', legal: '.workspace-auth-legal a', file: '.workspace-file-rail li button', mode: '.workspace-build-mode-switch button' }).map(([name, selector]) => { const element = document.querySelector(selector); return [name, element ? { width: round(element.getBoundingClientRect().width), height: round(element.getBoundingClientRect().height) } : null]; })),
      authInput: document.querySelector('.workspace-auth-form md-outlined-text-field')?.shadowRoot?.querySelector('input') ? Number.parseFloat(getComputedStyle(document.querySelector('.workspace-auth-form md-outlined-text-field').shadowRoot.querySelector('input')).fontSize) : null,
    };
    const composer = document.querySelector('.workspace-prompt-composer');
    const editor = document.querySelector('.workspace-editor-panel');
    const composerGeometry = composer && editor ? { height: round(composer.getBoundingClientRect().height), editorTop: round(editor.getBoundingClientRect().top), contextOpen: Boolean(document.querySelector('.workspace-prompt-context-toggle')?.getAttribute('aria-expanded') === 'true'), contextVisible: Boolean(document.querySelector('.workspace-prompt-context') && visible(document.querySelector('.workspace-prompt-context'))) } : undefined;
    const stage = document.querySelector('.workspace-preview-stage');
    const frame = stage?.querySelector('iframe');
    const wrapper = stage?.querySelector('.sp-preview');
    const fit = document.querySelector('.workspace-preview-fit');
    const previewGeometry = stage ? { stage: { width: round(stage.getBoundingClientRect().width), client: stage.clientWidth, offset: stage.offsetWidth, scroll: stage.scrollWidth, padding: Number.parseFloat(getComputedStyle(stage).paddingLeft) + Number.parseFloat(getComputedStyle(stage).paddingRight), content: stage.clientWidth - Number.parseFloat(getComputedStyle(stage).paddingLeft) - Number.parseFloat(getComputedStyle(stage).paddingRight) }, frame: frame ? { width: round(frame.getBoundingClientRect().width), height: round(frame.getBoundingClientRect().height), inlineHeight: frame.style.height } : null, wrapper: wrapper ? { width: round(wrapper.getBoundingClientRect().width), height: round(wrapper.getBoundingClientRect().height) } : null, fit: fit?.textContent?.trim() || null, mode: fit?.getAttribute('data-mode'), rendered: Number(fit?.getAttribute('data-rendered-width')), viewport: document.querySelector('.workspace-preview-panel')?.getAttribute('data-viewport') } : undefined;
    const tablist = document.querySelector('.workspace-workspace-tabs');
    const fileList = document.querySelector('.workspace-file-rail ul');
    const workspacePanels = tablist ? { active: tablist.querySelector('[aria-selected="true"]')?.textContent.trim(), tabs: [...tablist.querySelectorAll('[role="tab"]')].map((tab) => ({ text: tab.textContent.trim(), selected: tab.getAttribute('aria-selected'), tabIndex: tab.tabIndex, height: round(tab.getBoundingClientRect().height), transition: getComputedStyle(tab).transitionDuration })), visible: [...document.querySelectorAll('[id^="workspace-workspace-panel-"][role="tabpanel"]')].filter(visible).map((panel) => panel.id), fileOverflow: fileList ? getComputedStyle(fileList).overflowX : null, reduced: matchMedia('(prefers-reduced-motion: reduce)').matches } : undefined;
    const standalone = document.querySelector('.chat-panel');
    const standaloneReadability = standalone ? {
      hint: css(document.querySelector('.composer-hint')),
      composerBackground: getComputedStyle(document.querySelector('.composer')).backgroundColor,
      placeholder: getComputedStyle(document.querySelector('.composer textarea'), '::placeholder').color,
      input: Number.parseFloat(getComputedStyle(document.querySelector('.composer textarea')).fontSize),
      metadata: Object.fromEntries(Object.entries({ eyebrow: '.eyebrow', starter: '.starter-number', disclaimer: '.disclaimer' }).map(([name, selector]) => [name, Number.parseFloat(getComputedStyle(document.querySelector(selector)).fontSize)])),
      controls: Object.fromEntries(Object.entries({ send: '.send-button', brand: '.brand', model: '.model-select select', newChat: '.new-chat' }).map(([name, selector]) => { const element = document.querySelector(selector); return [name, { width: round(element.getBoundingClientRect().width), height: round(element.getBoundingClientRect().height) }]; })),
      brandText: document.querySelector('.brand > span:last-child')?.textContent,
      brandAria: document.querySelector('.brand')?.getAttribute('aria-label'),
    } : undefined;
    return { viewport: innerWidth, scrollWidth: document.documentElement.scrollWidth, documentHeight: document.documentElement.scrollHeight, headings, mainCount: document.querySelectorAll('main').length, mainTopLevel: [...document.querySelectorAll('main')].every((main) => !main.parentElement?.closest('main')), targets, overflowing, found, material, landingReadability, surfaceReadability, composerGeometry, previewGeometry, workspacePanels, standaloneReadability, wideText };
  }, selectors);
  await page.addScriptTag({ url: '/__audit/axe.js' });
  const accessibility = await page.evaluate(async (tags) => {
    const result = await window.axe.run(document, { runOnly: { type: 'tag', values: tags } });
    return {
      violations: result.violations.map((violation) => ({ id: violation.id, impact: violation.impact, description: violation.description, help: violation.help, nodes: violation.nodes.map((node) => ({ target: node.target, summary: node.failureSummary, html: node.html, data: node.any.map((check) => check.data) })) })),
      passes: result.passes.length, incomplete: result.incomplete.map((item) => ({ id: item.id, count: item.nodes.length })),
    };
  }, axeTags);
  const menu = state.name === 'home' ? await mobileMenu(page, '.workspace-landing-header', '.workspace-landing-nav') : state.name === 'blog' ? await mobileMenu(page, '.workspace-legal-header', '.workspace-public-nav') : undefined;
  let authFocus;
  if (state.name === 'login' || state.name === 'signup') {
    const active = () => page.evaluate(() => { const element = document.activeElement; return { tag: element?.tagName, name: element?.getAttribute('name'), href: element?.getAttribute('href'), close: element?.classList.contains('workspace-auth-close'), inside: Boolean(element?.closest('.workspace-auth-dialog')) }; });
    await page.locator('.workspace-auth-close').focus();
    const initial = await active();
    await page.keyboard.press('Shift+Tab');
    const backward = await active();
    await page.keyboard.press('Tab');
    const forward = await active();
    const cycle = [];
    for (let index = 0; index < 12; index++) { await page.keyboard.press('Tab'); cycle.push(await active()); }
    await page.keyboard.press('Escape');
    await page.waitForURL((url) => url.pathname === '/', { timeout: 10000 });
    await page.getByRole('heading', { name: /make the first version/i }).waitFor();
    const escapeDestination = new URL(page.url()).pathname;
    await page.goto(`${state.origin}${state.route}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('dialog').waitFor();
    await page.getByRole('button', { name: state.name === 'signup' ? 'Close sign up' : 'Close sign in' }).click();
    await page.waitForURL((url) => url.pathname === '/', { timeout: 10000 });
    await page.getByRole('heading', { name: /make the first version/i }).waitFor();
    const closeDestination = new URL(page.url()).pathname;
    authFocus = { initial, backward, forward, cycle, escapeDestination, closeDestination };
  }
  let skipLink;
  let dashboardProjects;
  if (state.name === 'dashboard') {
    await page.getByRole('link', { name: 'Skip to main content' }).focus();
    await page.keyboard.press('Enter');
    skipLink = await page.evaluate(() => ({ target: document.activeElement?.id, hash: location.hash }));
    const jump = page.getByRole('link', { name: 'Jump to your projects' });
    const heading = page.getByRole('heading', { name: 'Your projects' });
    await jump.focus();
    await page.keyboard.press('Enter');
    dashboardProjects = await heading.evaluate((element) => { const header = document.querySelector('.workspace-home-header'); const link = document.querySelector('.workspace-projects-jump'); return { target: document.activeElement?.id, hash: location.hash, top: element.getBoundingClientRect().top, headerBottom: header.getBoundingClientRect().bottom, linkHeight: link.getBoundingClientRect().height, linkText: link.textContent.trim(), actions: [...element.closest('.workspace-home-content').querySelectorAll('.workspace-project-card-actions button')].map((button) => button.textContent.trim()), capability: Boolean(document.querySelector('.workspace-capability-status--available')) }; });
    if (screenshots && (state.width === 1440 || state.width === 390)) await page.screenshot({ path: path.join(output, `dashboard-projects-${state.width}.png`), animations: 'disabled', timeout: 15000 });
  }
  const dashboardLink = state.name === 'dashboard' ? await page.getByRole('link', { name: 'Conversation demo' }).evaluate((element) => { element.focus(); const style = getComputedStyle(element); return { href: element.getAttribute('href'), tabIndex: element.tabIndex, outlineStyle: style.outlineStyle, outlineWidth: style.outlineWidth, focused: document.activeElement === element }; }) : undefined;
  const standaloneBrand = state.name === 'standalone-chat' ? await page.getByRole('link', { name: 'CatalystLab' }).count() : undefined;
  const chatBoundary = state.name === 'chat' ? { title: await page.getByRole('heading', { name: 'Conversation demo' }).count(), standalone: await page.getByText(/standalone Worker-backed chat is separate/i).count() } : undefined;
  let promptError;
  let previewFits;
  let panelNavigation;
  if (state.name === 'workspace') {
    await page.getByRole('textbox', { name: 'What should we work on?' }).fill('Review this change');
    const contextToggle = page.getByRole('button', { name: /context & attachments/i });
    await contextToggle.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('checkbox', { name: 'App.js' }).waitFor();
    await page.locator('#workspace-prompt-attachments').setInputFiles({ name: 'unsupported.png', mimeType: 'image/png', buffer: Buffer.from('not an image') });
    await page.locator('.ai-prompt-box__error').waitFor();
    promptError = await page.locator('.ai-prompt-box__error').evaluate((element) => ({ text: element.textContent, role: element.getAttribute('role'), color: getComputedStyle(element).color, background: getComputedStyle(element.closest('.workspace-prompt-composer')).backgroundColor }));
    if (state.width <= 900) {
      const editor = page.getByRole('tab', { name: 'Editor' });
      const preview = page.getByRole('tab', { name: 'Preview' });
      const inspector = page.getByRole('tab', { name: 'Inspector' });
      await editor.focus();
      await page.keyboard.press('ArrowRight');
      const right = await preview.evaluate((tab) => document.activeElement === tab && tab.getAttribute('aria-selected') === 'true');
      await page.keyboard.press('End');
      const end = await inspector.evaluate((tab) => document.activeElement === tab && tab.getAttribute('aria-selected') === 'true');
      const inspectorVisible = await page.getByRole('tabpanel', { name: 'Inspector' }).isVisible();
      if (screenshots && state.width === 390) await page.screenshot({ path: path.join(output, 'workspace-inspector-390.png'), fullPage: true, animations: 'disabled', timeout: 15000 });
      await page.getByRole('button', { name: 'Enable selection' }).click();
      const selectionOpenedPreview = await preview.evaluate((tab) => tab.getAttribute('aria-selected') === 'true' && document.activeElement === tab);
      await preview.focus();
      await page.keyboard.press('Home');
      const home = await editor.evaluate((tab) => document.activeElement === tab && tab.getAttribute('aria-selected') === 'true');
      await preview.click();
      if (screenshots && state.width === 390) await page.screenshot({ path: path.join(output, 'workspace-preview-390.png'), fullPage: true, animations: 'disabled', timeout: 15000 });
      panelNavigation = { right, end, inspectorVisible, selectionOpenedPreview, home };
    }
    previewFits = [];
    for (const [viewport, label] of [['phone', 'Phone 390×844'], ['tablet', 'Tablet 768×1024'], ['desktop', 'Desktop 1440×900']]) {
      await page.getByRole('button', { name: label }).click();
      await simulateSandpackAutoHeight(page);
      await page.waitForFunction(({ key, dimensions }) => { const fit = document.querySelector('.workspace-preview-fit'); return document.querySelector('.workspace-preview-panel')?.getAttribute('data-viewport') === key && fit?.getAttribute('data-mode') && fit.textContent.includes(dimensions); }, { key: viewport, dimensions: label.split(' ')[1] });
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      previewFits.push(await page.locator('.workspace-preview-panel').evaluate((panel) => { const stage = panel.querySelector('.workspace-preview-stage'); const frame = stage.querySelector('iframe'); const fit = panel.querySelector('.workspace-preview-fit'); const style = getComputedStyle(stage); return { viewport: panel.getAttribute('data-viewport'), content: stage.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight), client: stage.clientWidth, offset: stage.offsetWidth, scroll: stage.scrollWidth, padding: Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight), wrapper: stage.querySelector('.sp-preview')?.getBoundingClientRect().width, frame: frame.getBoundingClientRect().width, height: frame.getBoundingClientRect().height, inlineHeight: frame.style.height, mode: fit.getAttribute('data-mode'), rendered: Number(fit.getAttribute('data-rendered-width')), text: fit.textContent.trim() }; }));
    }
  }
  const navigation = state.name === 'navigation' ? await collectNavigation(page, state, base, newContext) : undefined;
  return { name: state.name, route: state.route, width: state.width, variant: state.zoom200 ? 'zoom200' : null, status: response?.status(), ...metrics, accessibility, menu, dashboardLink, skipLink, dashboardProjects, authFocus, historyFocus, promptError, previewFits, panelNavigation, standaloneBrand, chatBoundary, navigation, errors };
}

async function collectRtl(page, state) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const response = await page.goto(`${state.origin}${state.route}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  if (state.name === 'dashboard') await page.locator('.workspace-template-gallery').waitFor({ timeout: 20000 });
  else if (state.name === 'studio-editor') await page.locator('.studio-outline').waitFor({ timeout: 20000 });
  else await page.locator('h1:visible, h2:visible, [role="dialog"]:visible').first().waitFor({ timeout: 15000 });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  // Deterministic RTL application after load (init-script timing varies);
  // the app never sets dir itself, so this cannot fight application code.
  await page.evaluate(() => {
    document.documentElement.setAttribute('dir', 'rtl');
    document.documentElement.setAttribute('lang', 'ar');
  });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const probe = await page.evaluate(() => {
    const visible = (element) => {
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== 'hidden';
    };
    return {
      dir: document.documentElement.getAttribute('dir'),
      lang: document.documentElement.getAttribute('lang'),
      direction: getComputedStyle(document.body).direction,
      scrollWidth: document.documentElement.scrollWidth,
      viewport: innerWidth,
      mainCount: document.querySelectorAll('main').length,
      mainTopLevel: [...document.querySelectorAll('main')].every((main) => !main.parentElement?.closest('main')),
      headings: [...document.querySelectorAll('h1,h2,h3')].filter(visible).map((element) => ({ tag: element.tagName })),
      // In RTL, overflow spills to the left as well as the right.
      overflowing: [...document.querySelectorAll('body *')].filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && (rect.right > innerWidth + 2 || rect.left < -2) && getComputedStyle(element).position !== 'fixed' && !element.closest('[aria-hidden="true"]');
      }).slice(0, 15).map((element) => ({ tag: element.tagName, class: typeof element.className === 'string' ? element.className : '', right: Number(element.getBoundingClientRect().right.toFixed(2)) })),
    };
  });
  return { name: state.name, route: state.route, width: state.width, variant: 'rtl', status: response?.status(), ...probe, wideText: [], accessibility: { violations: [] }, errors };
}

async function run(state) {
  const context = await newContext(state);
  try {
    const page = await context.newPage();
    const result = state.rtl ? await collectRtl(page, state) : await collect(page, state);
    results.push(result);
    const issues = result.accessibility.violations.map((item) => `${item.id}(${item.nodes.length})`).join(', ') || 'none';
    console.log(`${result.name} ${result.width}: HTTP ${result.status}, overflow ${result.scrollWidth - result.width}, axe ${issues}, errors ${result.errors.length}`);
  } catch (error) {
    const result = { name: state.name, route: state.route, width: state.width, error: String(error) };
    results.push(result);
    reportFailure(`${state.name} ${state.width}: ${result.error}\nChromium: ${browserVersion}`, 'Frontend browser capture');
  } finally { await context.close(); }
}

try {
  for (let index = 0; index < selected.length; index += 3) await Promise.all(selected.slice(index, index + 3).map(run));
} finally { await browser.close(); }
results.sort((a, b) => states.findIndex((state) => state.name === a.name && state.width === a.width) - states.findIndex((state) => state.name === b.name && state.width === b.width));
await fs.writeFile(path.join(output, 'results.json'), `${JSON.stringify(results, null, 2)}\n`);
console.log(`Frontend browser audit: ${results.length} states; ${results.filter((item) => item.error).length} capture failures. ${path.relative(root, path.join(output, 'results.json'))}`);
for (const item of results) {
  const expected = item.name === 'not-found' ? 404 : 200;
  if (item.error) process.exitCode = 1;
  else if (item.status !== expected) {
    reportFailure(`${item.name} ${item.width}: expected HTTP ${expected}, got ${item.status}`, 'Frontend browser HTTP');
    process.exitCode = 1;
  }
}
function contrastRatio(foreground, background) {
  const luminance = (value) => {
    const channels = value?.match(/[\d.]+/g)?.slice(0, 3).map(Number).map((channel) => { const scaled = channel / 255; return scaled <= 0.04045 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4; });
    return channels?.length === 3 ? channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722 : null;
  };
  const front = luminance(foreground);
  const back = luminance(background);
  return front === null || back === null ? null : (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05);
}

if (gate) {
  const failures = [];
  for (const result of results) {
    if (result.error) continue; // The capture failure already fails the gate and carries the actionable error.
    if (result.mainCount !== 1 || !result.mainTopLevel) failures.push(`${result.name} ${result.width}: expected one top-level main`);
    const overflowDetail = [...(result.overflowing || []), ...(result.wideText || [])].slice(0, 4).map((item) => `${item.tag}.${item.class}@${item.right}`).join(' ');
    if (result.scrollWidth > result.width) failures.push(`${result.name} ${result.width}: page overflows horizontally (scrollWidth ${result.scrollWidth}; ${overflowDetail})`);
    if (result.errors?.length) failures.push(`${result.name} ${result.width}: page JavaScript errors`);
    if (result.name !== 'login' && result.name !== 'signup' && (result.headings || []).filter((heading) => heading.tag === 'H1').length !== 1) failures.push(`${result.name} ${result.width}: expected one H1`);
    if (result.variant === 'rtl') {
      if (result.dir !== 'rtl' || result.direction !== 'rtl') failures.push(`${result.name} ${result.width}: RTL pass did not apply dir=rtl`);
      continue;
    }
    if (result.name === 'standalone-chat') {
      const readability = result.standaloneReadability;
      if (result.scrollWidth > result.width || !readability || readability.brandText !== 'CatalystLab' || readability.brandAria !== null || result.standaloneBrand !== 1) failures.push(`${result.name} ${result.width}: standalone brand or layout regressed`);
      if (readability && ((Number.parseFloat(readability.hint.fontSize) < 12) || (contrastRatio(readability.hint.color, readability.composerBackground) ?? 0) < 4.5 || (contrastRatio(readability.placeholder, readability.composerBackground) ?? 0) < 4.5 || readability.input < 16 || Object.values(readability.metadata).some((size) => size < 12) || Object.values(readability.controls).some((control) => control.height < 44) || readability.controls.send.width < 44)) failures.push(`${result.name} ${result.width}: standalone text or controls below readable floors`);
      if (result.accessibility?.violations.some((violation) => violation.id === 'color-contrast' || violation.id === 'target-size')) failures.push(`${result.name} ${result.width}: standalone contrast or target violation`);
    }
    if (result.name === 'home') {
      if (result.scrollWidth > result.width) failures.push(`${result.name} ${result.width}: landing overflows horizontally (scrollWidth ${result.scrollWidth}; ${overflowDetail})`);
      const readability = result.landingReadability;
      if (!readability || Object.entries({ nav: 14, workflow: 14, starter: 14, starterMeta: 12, brief: 12, footer: 12, footerLink: 14, input: 16 }).some(([name, minimum]) => (readability.text[name] ?? 0) < minimum)) failures.push(`${result.name} ${result.width}: landing text below readable floors`);
      if (readability?.controls.some((control) => control.width < 44 || control.height < 44)) failures.push(`${result.name} ${result.width}: landing control below 44px`);
      if (readability?.authLabels.length !== 1 || readability.authLabels.some((label) => label.text !== 'Try now' || label.href !== '/login' || label.lines !== 1 || label.whiteSpace !== 'nowrap' || (contrastRatio(label.color, label.background) ?? 0) < 4.5)) failures.push(`${result.name} ${result.width}: landing needs one readable, unwrapped account action`);
      const header = readability?.header;
      if (!header?.box || !header.brand || !header.action || !header.nav || header.links.length !== 3 || header.brand.height < 44 || header.action.height < 44 || header.brand.left < 0 || header.action.right > result.width || header.brand.right + 8 > header.action.left || Math.abs(header.brand.top + header.brand.height / 2 - (header.action.top + header.action.height / 2)) > 2) failures.push(`${result.name} ${result.width}: landing brand and account action overlap, are misaligned or lack 44px targets`);
      if (result.width > 900 && header?.links.length === 3 && (header.links.some((link) => Math.abs(link.top - header.links[0].top) > 2) || header.links.some((link, index) => index > 0 && link.left < header.links[index - 1].right + 8))) failures.push(`${result.name} ${result.width}: landing navigation wraps or overlaps`);
      if (header?.box && header.action && header.nav) {
        if (result.width <= 900 && (header.nav.top < header.action.bottom - 1 || header.box.height > 85)) failures.push(`${result.name} ${result.width}: landing mobile header is not compact`);
        if (result.width > 900 && header.brand && (header.nav.left < header.brand.right || header.nav.right > header.action.left || Math.abs(header.nav.top + header.nav.height / 2 - (header.action.top + header.action.height / 2)) > 2)) failures.push(`${result.name} ${result.width}: landing desktop navigation is not centered between brand and account action`);
      }
      if (!readability?.briefInForm || readability.briefGap > 24) failures.push(`${result.name} ${result.width}: brief limitation is not next to the CTA`);
      if (result.accessibility?.violations.some((violation) => violation.id === 'target-size')) failures.push(`${result.name} ${result.width}: landing target size violation`);
    }
    if (result.name === 'home' || result.name === 'blog') {
      const menu = result.menu;
      if (result.width > 900 && (!menu?.desktop || !menu.navVisible)) failures.push(`${result.name} ${result.width}: desktop navigation is not visible`);
      if (result.width <= 900 && (!menu || menu.desktop || menu.closed?.expanded !== 'false' || menu.closed.visible || !menu.closed.inert || menu.controls !== menu.id || menu.geometry?.width < 44 || menu.geometry?.height < 44 || menu.opened?.expanded !== 'true' || !menu.opened.visible || menu.opened.inert || !menu.opened.firstFocused || menu.opened.links?.length !== 3 || menu.opened.links.some((link) => link.height < 44) || menu.opened.links.some((link, index) => index > 0 && (link.top < menu.opened.links[index - 1].bottom - 1 || Math.abs(link.left - menu.opened.links[0].left) > 1)) || menu.escaped?.expanded !== 'false' || !menu.escaped.focused || menu.escaped.visible || !menu.escaped.inert || !menu.focus?.visible || menu.focus.outline !== 'solid' || menu.focus.width < 2 || (contrastRatio(menu.focus.color, menu.focus.background) ?? 0) < 3 || menu.outside?.expanded !== 'false' || menu.outside.visible || menu.toggled !== 'false')) failures.push(`${result.name} ${result.width}: mobile menu disclosure, focus or touch targets regressed`);
    }
    if (result.name === 'chat' && (result.chatBoundary?.title !== 1 || result.chatBoundary?.standalone !== 1)) failures.push(`${result.name} ${result.width}: root chat does not identify the demo boundary`);
    if (result.name === 'navigation') {
      const navigation = result.navigation;
      if (!navigation) failures.push(`${result.name} ${result.width}: navigation checks were not captured`);
      else {
        const publicFocus = navigation.public;
        if (!publicFocus?.guidesFocus || !publicFocus.aboutFocus || !publicFocus.privacyFocus || !publicFocus.backFocus) failures.push(`${result.name} ${result.width}: route focus did not follow public navigation or Back`);
        if (publicFocus?.scrollBefore !== 250 || publicFocus?.scrollBack !== 250) failures.push(`${result.name} ${result.width}: Back did not restore the public route scroll position`);
        if (publicFocus?.guidesCurrent?.join(',') !== 'Guides,Guides' || publicFocus?.articleCurrent?.join(',') !== 'Guides,Guides' || publicFocus?.privacyCurrent?.join(',') !== 'Privacy') failures.push(`${result.name} ${result.width}: public current-page markers are incorrect`);
        const landing = navigation.landing;
        for (const [id, entry] of Object.entries({ workflow: landing?.fragments?.workflow?.fresh, workflowReload: landing?.fragments?.workflow?.reload, starting: landing?.fragments?.['starting-points']?.fresh, startingReload: landing?.fragments?.['starting-points']?.reload, clicked: landing?.fragments?.clicked, forward: landing?.fragments?.forward })) {
          const target = id.startsWith('starting') ? '#starting-points' : '#workflow';
          if (!entry?.focused || entry.hash !== target || entry.scroll <= 0 || entry.top < entry.header - 2 || entry.top > entry.header + 80) failures.push(`${result.name} ${result.width}: ${id} fragment was not focused and visible below the sticky header`);
        }
        if (landing?.back?.hash !== '' || landing?.back?.scroll !== 0 || landing?.brandFromFragment?.hash !== '' || landing?.brandFromFragment?.scroll !== 0) failures.push(`${result.name} ${result.width}: fragment Back or brand did not return to the top`);
        if (landing?.brand?.brief !== 'Unsaved navigation draft' || landing?.brand?.marker !== 'same document') failures.push(`${result.name} ${result.width}: landing brand reloaded or lost the unsent brief`);
        const casing = navigation.casing;
        if (casing?.status !== 200 || casing?.signup?.path !== '/signup' || casing?.signup?.search !== '?source=navigation' || casing?.signup?.hash !== '#main-content' || casing?.signup?.title !== 'Let’s make a first version.' || !casing?.signup?.focus || casing?.signup?.chrome || casing?.nestedStatus !== 404 || !casing?.unknown?.header || !casing?.unknown?.footer) failures.push(`${result.name} ${result.width}: canonical routes or unknown workspace chrome regressed`);
        const guest = navigation.guest;
        const header = guest?.header;
        if (header?.login?.path !== '/login' || header.login.returnTo !== '/workspace/audit-project' || header?.signup?.path !== '/signup' || header.signup.returnTo !== '/workspace/audit-project' || header?.signin?.path !== '/login' || header.signin.returnTo !== '/workspace/audit-project' || header?.close !== '/workspace/audit-project') failures.push(`${result.name} ${result.width}: landing account action lost either mode or its return destination`);
        if (!header?.focus?.focused || !header.focus.visible || header.focus.outline !== 'solid' || header.focus.width < 2 || (contrastRatio(header.focus.color, header.focus.background) ?? 0) < 3) failures.push(`${result.name} ${result.width}: landing account action is missing a visible keyboard focus ring`);
        if (guest?.start?.path !== '/signup' || guest?.start?.returnTo !== '/workspace/audit-project' || guest?.close !== '/workspace/audit-project' || guest?.authenticated !== '/workspace/audit-project') failures.push(`${result.name} ${result.width}: guest project CTA lost its return destination`);
        if (navigation.google?.popup?.login !== '/workspace' || navigation.google?.popup?.signup !== '/workspace') failures.push(`${result.name} ${result.width}: Google popup sign-in or sign-up did not reach the workspace`);
        for (const mode of ['mobile', 'popup-blocked']) {
          if (navigation.google?.[mode]?.login !== '/workspace/audit-project' || navigation.google?.[mode]?.signup !== '/workspace/audit-project') failures.push(`${result.name} ${result.width}: Google ${mode} sign-in or sign-up lost the project destination`);
        }
        const projects = navigation.projects;
        if (projects?.brand?.marker !== 'same document' || projects?.brand?.href !== '/workspace' || projects?.card?.tag !== 'A' || projects?.card?.href !== '/workspace/audit-project' || !projects?.projectFocus || !projects?.dashboardFocus || projects?.closed !== '/workspace' || projects?.back !== '/about' || projects?.directClosed !== '/workspace' || projects?.directBack !== '/about') failures.push(`${result.name} ${result.width}: workspace links, focus or parent history regressed`);
        if (!navigation.recovery?.home || navigation.recovery?.error || navigation.recovery?.path !== '/') failures.push(`${result.name} ${result.width}: route error recovery did not render home`);
      }
    }
    if (result.name === 'dashboard' && (result.skipLink?.target !== 'main-content' || result.skipLink?.hash !== '#main-content')) failures.push(`${result.name} ${result.width}: skip link did not focus main`);
    if (result.name === 'dashboard') {
      const projects = result.dashboardProjects;
      if (projects?.target !== 'workspace-projects' || projects.hash !== '#workspace-projects' || projects.top < projects.headerBottom || projects.linkHeight < 44 || projects.linkText !== 'Jump to your projects' || projects.actions.join(',') !== 'Remix,Export ZIP' || !projects.capability) failures.push(`${result.name} ${result.width}: dashboard project jump did not focus and expose projects`);
    }
    if (result.name === 'history' && (!result.historyFocus?.headingFocused || result.historyFocus.expanded !== 'true' || result.historyFocus.controls !== 'workspace-project-history' || !result.historyFocus.triggerFocused || result.historyFocus.collapsed !== 'false' || !result.historyFocus.hidden)) failures.push(`${result.name} ${result.width}: history disclosure did not move or restore focus`);
    if (result.name === 'history') {
      const position = result.historyFocus?.headingPosition;
      if (!position || position.top < Math.max(0, position.headerBottom) || position.bottom > position.viewportHeight) failures.push(`${result.name} ${result.width}: history heading is obscured by the sticky header or outside the viewport`);
    }
    if (result.name === 'login' || result.name === 'signup') {
      const focus = result.authFocus;
      if (!focus?.initial?.close || focus.backward?.href !== '/terms' || !focus.forward?.close || focus.cycle?.some((item) => !item.inside)) failures.push(`${result.name} ${result.width}: auth focus escaped or did not wrap`);
      if (focus?.escapeDestination !== '/' || focus?.closeDestination !== '/') failures.push(`${result.name} ${result.width}: direct auth close or Escape did not return home`);
      const readability = result.surfaceReadability;
      if (!readability || (readability.text.authCopy ?? 0) < 14 || (readability.text.authPrivacy ?? 0) < 12 || (readability.text.authLegal ?? 0) < 12 || (readability.authInput ?? 0) < 16 || (readability.controls.close?.width ?? 0) < 44 || (readability.controls.close?.height ?? 0) < 44 || (readability.controls.legal?.height ?? 0) < 44) failures.push(`${result.name} ${result.width}: auth text or close target below readable floors`);
    }
    if (result.name === 'workspace' || result.name === 'history') {
      const readability = result.surfaceReadability;
      if (!readability || (readability.text.save ?? 0) < 12 || (readability.text.file ?? 0) < 14 || (readability.text.inspector ?? 0) < 14 || (readability.text.prompt ?? 0) < 16 || (readability.text.promptLabel ?? 0) < 14 || (readability.controls.file?.height ?? 0) < 44 || (readability.controls.mode?.height ?? 0) < 44) failures.push(`${result.name} ${result.width}: workspace text or controls below readable floors`);
      if (result.scrollWidth > result.width) failures.push(`${result.name} ${result.width}: workspace overflows horizontally`);
      if (!result.composerGeometry || result.composerGeometry.contextOpen || result.composerGeometry.contextVisible || (result.name === 'workspace' && result.composerGeometry.editorTop > (result.width < 700 ? 750 : result.width <= 900 ? 650 : 450))) failures.push(`${result.name} ${result.width}: default composer is not collapsed or editor starts too low (top=${result.composerGeometry?.editorTop}, limit=${result.width < 700 ? 750 : result.width <= 900 ? 650 : 450}, height=${result.composerGeometry?.height}, open=${result.composerGeometry?.contextOpen}, visible=${result.composerGeometry?.contextVisible})`);
      const titles = (result.headings || []).filter((heading) => heading.tag === 'H1');
      if (titles.length !== 1 || titles[0]?.text !== 'Design audit project workspace') failures.push(`${result.name} ${result.width}: expected one project-named H1`);
      const preview = result.previewGeometry;
      if (result.width > 900 && (!preview?.frame || preview.mode !== 'fitted' || preview.rendered !== Math.min(1440, preview.stage.content) || Math.abs(preview.frame.width - preview.rendered) > 1 || preview.frame.height !== 900)) failures.push(`${result.name} ${result.width}: default preview fit does not match its frame; ${JSON.stringify(preview)}`);
      if (result.name === 'workspace' && result.width <= 900) {
        const panels = result.workspacePanels;
        if (panels?.active !== 'Editor' || panels.visible.join(',') !== 'workspace-workspace-panel-editor' || panels.tabs.length !== 3 || panels.tabs.some((tab) => tab.height < 44 || tab.transition !== '0s') || !panels.reduced || panels.fileOverflow !== 'auto') failures.push(`${result.name} ${result.width}: narrow workspace panels or file rail are not accessible`);
        if (!result.panelNavigation || Object.values(result.panelNavigation).some((value) => !value)) failures.push(`${result.name} ${result.width}: narrow panel keyboard navigation failed`);
      }
      if (result.name === 'workspace') {
        const presets = { phone: [390, 844], tablet: [768, 1024], desktop: [1440, 900] };
        if (result.previewFits?.length !== 3) failures.push(`${result.name} ${result.width}: preview presets could not be checked`);
        for (const fit of result.previewFits || []) {
          const [width, height] = presets[fit.viewport];
          const expected = Math.min(width, fit.content);
          const mode = fit.content >= width ? 'actual' : 'fitted';
          if (fit.mode !== mode || fit.rendered !== expected || Math.abs(fit.frame - expected) > 1 || fit.height !== height || !fit.text.includes(mode === 'actual' ? 'Actual size' : 'Fitted to panel')) failures.push(`${result.name} ${result.width}: ${fit.viewport} preview fit does not match its frame; expected=${JSON.stringify({ width: expected, height, mode })} actual=${JSON.stringify(fit)}`);
        }
      }
    }
    for (const heading of result.headings || []) {
      if (heading.classes.some((name) => /^h-[123]$/.test(name))) failures.push(`${result.name} ${result.width}: ${heading.text} uses a Tailwind height utility as typography`);
      if (heading.visuallyHidden) continue;
      const lineHeight = Number.parseFloat(heading.lineHeight);
      if (Number.isFinite(lineHeight) && heading.height + 0.5 < lineHeight) failures.push(`${result.name} ${result.width}: ${heading.text} height ${heading.height} < line ${lineHeight}`);
      if (heading.next?.tag === 'P' && heading.next.gap < -0.5) failures.push(`${result.name} ${result.width}: ${heading.text} overlaps following copy by ${-heading.next.gap}px`);
    }
  }
  for (const result of results) {
    if (result.error) continue;
    if (result.dashboardLink && (result.dashboardLink.href !== '/chat' || result.dashboardLink.tabIndex !== 0 || !result.dashboardLink.focused || result.dashboardLink.outlineStyle === 'none' || Number.parseFloat(result.dashboardLink.outlineWidth) < 2)) failures.push(`${result.name} ${result.width}: dashboard conversation link is not keyboard-focusable`);
    if (result.name === 'workspace' || result.name === 'history') {
      const input = result.material?.find((item) => item.selector === 'input');
      const counter = result.material?.find((item) => item.selector === '.counter');
      if (input?.maxLength !== 80 || !counter?.text?.endsWith('/ 80')) failures.push(`${result.name} ${result.width}: Material project name or counter missing`);
      for (const item of [input, counter]) if (item && (contrastRatio(item.color, item.background) ?? 0) < 4.5) failures.push(`${result.name} ${result.width}: Material ${item.selector} contrast below 4.5`);
    }
    if (result.name === 'workspace' && (!result.promptError?.text?.includes('is not an accepted file type') || result.promptError.role !== 'alert' || (contrastRatio(result.promptError.color, result.promptError.background) ?? 0) < 4.5)) failures.push(`${result.name} ${result.width}: prompt failure is missing or below 4.5 contrast`);
    for (const violation of result.accessibility?.violations || []) {
      if (violation.impact === 'critical' || violation.impact === 'serious' || ['color-contrast', 'label-content-name-mismatch', 'target-size', 'landmark-one-main', 'landmark-main-is-top-level', 'landmark-no-duplicate-main', 'landmark-unique', 'page-has-heading-one', 'heading-order'].includes(violation.id)) {
        failures.push(`${result.name} ${result.width}: axe ${violation.id} (${violation.nodes.map((node) => node.target.join(', ')).join('; ')})`);
      }
    }
  }
  for (const failure of failures) console.error(failure);
  console.log(`Browser gates: ${failures.length} failure(s).`);
  if (failures.length) {
    annotateFailure(`Chromium: ${browserVersion}\n${failures.join('\n')}`, 'Frontend browser gates');
    process.exitCode = 1;
  }
}
