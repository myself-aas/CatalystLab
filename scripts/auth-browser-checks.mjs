#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const require = createRequire(import.meta.url);
const base = process.env.AUTH_AUDIT_URL || 'http://127.0.0.1:4173';
const output = path.resolve(process.env.AUTH_AUDIT_OUTPUT || 'coverage/auth-browser-audit');
const axeSource = await fs.readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
await fs.mkdir(output, { recursive: true });

const mock = `let user=null; const listeners=new Set(); const emit=(value)=>{user=value;for(const callback of listeners)callback(user)}; export function subscribeSupabaseAuth(callback){listeners.add(callback);callback(user);return ()=>listeners.delete(callback)}; export function signOutSupabase(){emit(null)}; export async function completeAuthRedirect(){const params=new URLSearchParams(location.search);if(params.get('code')==='recovery'){const result={id:'audit-user',email:'audit@example.test'};emit(result);return result}if(params.get('code')==='invalid')throw {code:'otp_expired'};return null}; export function notifyAuthPopup(){}; export async function signInWithEmail(email,password){if(email.startsWith('unconfirmed'))throw {code:'email_not_confirmed'};if(password==='wrong')throw {code:'invalid_credentials'};emit({id:'audit-user',email});return undefined}; export async function signUpWithEmail(email){if(email.startsWith('confirm'))return 'confirmation-required';if(email.startsWith('duplicate'))throw {code:'user_already_exists'};emit({id:'audit-user',email});return 'signed-in'}; export async function resendSignupConfirmation(email){if(email.startsWith('rate'))throw {code:'over_email_send_rate_limit'}}; export async function requestPasswordReset(){}; export async function updatePassword(){return undefined}; export async function signInWithGoogle(){emit({id:'audit-user'});return undefined}; export async function redirectToGoogle(){}; export function shouldRedirectGoogleSignIn(){return false}; export function describeSupabaseAuthError(error){const messages={invalid_credentials:'That email and password combination is not recognized. Check them and try again.',email_not_confirmed:'Confirm your email address using the link we sent before signing in.',user_already_exists:'An account already exists for that email. Sign in instead, or use a different address.',otp_expired:'This sign-in link expired or was opened in a different browser. Start again from the sign-in page.',over_email_send_rate_limit:'Too many attempts. Wait a moment and try again.'};return messages[error?.code]||'Sign-in failed. Please try again.'}; export async function getSupabaseAccessToken(){return null};`;

const browser = await chromium.launch({ ...(process.env.BROWSER_AUDIT_EXECUTABLE ? { executablePath: process.env.BROWSER_AUDIT_EXECUTABLE } : {}), headless: true, args: process.env.BROWSER_AUDIT_EXECUTABLE ? ['--no-sandbox', '--disable-dev-shm-usage'] : [] });
const results = [];

async function contextFor(width) {
  const context = await browser.newContext({ viewport: { width, height: width === 320 ? 568 : width === 390 ? 844 : 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce', isMobile: width < 600, hasTouch: width < 600 });
  await context.route(/\/src\/lib\/supabaseConfig\.ts(?:\?.*)?$/, (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: `export function isSupabaseConfigured(){return true;} export function prefersGoogleRedirect(){return ${width < 600};}` }));
  await context.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: mock }));
  await context.route('**/__audit/axe.js', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: axeSource }));
  await context.addInitScript(() => { window.__authEvents = []; window.addEventListener('catalystlab:auth-flow', (event) => window.__authEvents.push(event.detail)); });
  return context;
}

async function go(page, route) {
  await page.goto(`${base}${route}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.querySelector('.workspace-auth-dialog md-outlined-text-field')?.shadowRoot?.querySelector('input'), null, { timeout: 15000 });
}

async function field(page, name) { return page.locator(`md-outlined-text-field[name="${name}"]`).locator('input'); }
async function fieldValue(page, name) { return (await field(page, name)).inputValue(); }
async function materialText(page, name) { return page.locator(`md-outlined-text-field[name="${name}"]`).evaluate((host) => host.shadowRoot?.querySelector('md-outlined-field')?.shadowRoot?.querySelector('.supporting-text')?.textContent?.trim() ?? ''); }
async function submit(page, label) { await page.getByRole('button', { name: label, exact: true }).click(); }

async function geometry(page) {
  return page.evaluate(() => {
    const rect = (element) => { if (!element) return null; const r = element.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height), bottom: Math.round(r.bottom) }; };
    const card = document.querySelector('.workspace-auth-dialog');
    const controls = Object.fromEntries(Object.entries({ google: '.workspace-auth-google', github: '.workspace-auth-github', submit: '.workspace-auth-submit md-filled-button', reveal: '.workspace-auth-password-toggle', recovery: '.workspace-auth-recovery', switch: '.workspace-auth-switch a', trust: '.workspace-auth-trust', close: '.workspace-auth-close', legal: '.workspace-auth-legal a' }).map(([name, selector]) => [name, rect(document.querySelector(selector))]));
    return { viewport: innerWidth, scrollWidth: document.documentElement.scrollWidth, card: rect(card), cardScroll: card?.scrollHeight, cardClient: card?.clientHeight, controls, email: rect(document.querySelector('[name=email]')), password: rect(document.querySelector('[name=password]')) };
  });
}

async function accessibility(page) {
  await page.addScriptTag({ url: '/__audit/axe.js' });
  return page.evaluate(async () => {
    const result = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } });
    return result.violations.map((item) => ({ id: item.id, impact: item.impact, nodes: item.nodes.map((node) => ({ target: node.target, summary: node.failureSummary })) }));
  });
}

async function signupFlow(width) {
  const context = await contextFor(width);
  const page = await context.newPage();
  try {
    await go(page, '/signup');
    // Contact step: providers above the single email field; the password step follows validation.
    assert.equal(await page.locator('.workspace-auth-form md-outlined-text-field').count(), 1);
    assert.equal(await (await field(page, 'email')).getAttribute('autocomplete'), 'email');
    assert.equal(await (await field(page, 'email')).getAttribute('inputmode'), 'email');
    assert.equal(await page.locator('[name=password]').count(), 0);
    const initial = await geometry(page);
    assert.equal(initial.scrollWidth, width);
    assert.ok(initial.controls.google && initial.controls.github && initial.controls.google.y < initial.email.y && initial.controls.github.y < initial.email.y);
    for (const name of ['google', 'github', 'switch', 'close', 'legal']) assert.ok(initial.controls[name]?.height >= 44 && initial.controls[name]?.width >= 44, `${width}: ${name} below 44px: ${JSON.stringify(initial.controls[name])}`);
    await page.screenshot({ path: path.join(output, `signup-${width}.png`), animations: 'disabled' });
    const initialAxe = await accessibility(page);
    assert.deepEqual(initialAxe, []);

    await (await field(page, 'email')).fill('person@gmial.com');
    await (await field(page, 'email')).press('Tab');
    const suggestion = page.getByRole('button', { name: 'Use person@gmail.com' });
    await suggestion.waitFor();
    assert.equal(await fieldValue(page, 'email'), 'person@gmial.com');
    await suggestion.click();
    assert.equal(await fieldValue(page, 'email'), 'person@gmail.com');

    await submit(page, 'Continue');
    assert.equal(await (await field(page, 'password')).getAttribute('autocomplete'), 'new-password');
    assert.equal(await (await field(page, 'password')).getAttribute('minlength'), '8');
    assert.match(await materialText(page, 'password'), /At least 8 characters/);
    const passwordGeometry = await geometry(page);
    for (const name of ['submit', 'reveal', 'switch', 'close', 'legal']) assert.ok(passwordGeometry.controls[name]?.height >= 44 && passwordGeometry.controls[name]?.width >= 44, `${width}: ${name} below 44px: ${JSON.stringify(passwordGeometry.controls[name])}`);
    if (width <= 520) {
      assert.ok(passwordGeometry.controls.submit.bottom <= (width === 320 ? 568 : 844) - 8, `${width}: mobile CTA is outside the viewport: ${JSON.stringify(passwordGeometry.controls.submit)}`);
      assert.ok(passwordGeometry.controls.trust.bottom <= (width === 320 ? 568 : 844) - 8, `${width}: mobile trust copy is outside the viewport: ${JSON.stringify(passwordGeometry.controls.trust)}`);
      assert.ok(passwordGeometry.controls.switch.bottom <= (width === 320 ? 568 : 844) - 8, `${width}: mobile account switch is outside the viewport: ${JSON.stringify(passwordGeometry.controls.switch)}`);
    }

    await (await field(page, 'password')).fill('short');
    await page.getByRole('button', { name: 'Show password' }).click();
    assert.equal(await (await field(page, 'password')).getAttribute('type'), 'text');
    assert.equal(await fieldValue(page, 'password'), 'short');
    await page.getByRole('button', { name: 'Hide password' }).click();
    assert.equal(await (await field(page, 'password')).getAttribute('type'), 'password');
    await submit(page, 'Create account');
    await page.waitForFunction(() => document.querySelector('[name=password]')?.shadowRoot?.querySelector('input')?.getAttribute('aria-invalid') === 'true');
    assert.match(await materialText(page, 'password'), /Use at least 8 characters/);
    assert.equal(await fieldValue(page, 'password'), 'short');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('name')), 'password');

    await page.getByRole('button', { name: 'Change' }).click();
    await (await field(page, 'email')).fill('confirm@example.test');
    await submit(page, 'Continue');
    assert.equal(await fieldValue(page, 'password'), 'short');
    await (await field(page, 'password')).fill('password123');
    await submit(page, 'Create account');
    await page.getByRole('heading', { name: 'Check your email.' }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'workspace-auth-heading');
    assert.equal(await page.getByText('confirm@example.test', { exact: true }).count(), 1);
    assert.equal(await page.getByRole('button', { name: 'Resend confirmation email' }).isDisabled(), true);
    assert.equal(await page.getByText(/spam or junk folder/i).count(), 1);
    await page.screenshot({ path: path.join(output, `confirmation-${width}.png`), animations: 'disabled' });
    await page.getByRole('button', { name: 'Use a different email' }).click();
    await page.getByRole('heading', { name: 'Let’s make a first version.' }).waitFor();
    assert.equal(await fieldValue(page, 'email'), 'confirm@example.test');
    await submit(page, 'Continue');
    assert.equal(await fieldValue(page, 'password'), 'password123');
    await page.getByRole('button', { name: 'Change' }).click();
    await (await field(page, 'email')).fill('person@example.test');
    await submit(page, 'Continue');
    await submit(page, 'Create account');
    await page.waitForURL((url) => url.pathname === '/workspace');
    const events = await page.evaluate(() => window.__authEvents);
    assert.ok(events.some((item) => item.event === 'auth_form_start' && item.mode === 'sign-up'));
    assert.ok(events.some((item) => item.event === 'auth_field_error' && item.field === 'password'));
    assert.ok(events.some((item) => item.event === 'auth_confirmation_required' && item.mode === 'sign-up'));
    assert.ok(events.some((item) => item.event === 'auth_complete' && item.mode === 'sign-up'));
    assert.ok(!JSON.stringify(events).includes('confirm@example.test'));
    return { width, initial, initialAxe, signup: 'passed' };
  } finally { await context.close(); }
}

async function loginFlow(width) {
  const context = await contextFor(width);
  const page = await context.newPage();
  try {
    await go(page, '/login');
    assert.equal(await page.locator('[name=password]').count(), 0);
    const initial = await geometry(page);
    assert.ok(initial.controls.google && initial.controls.github && initial.controls.google.y < initial.email.y && initial.controls.github.y < initial.email.y);
    for (const name of ['google', 'github', 'switch', 'close', 'legal']) assert.ok(initial.controls[name]?.height >= 44 && initial.controls[name]?.width >= 44, `${width}: ${name} below 44px: ${JSON.stringify(initial.controls[name])}`);

    await (await field(page, 'email')).fill('person@example.test');
    await submit(page, 'Continue');
    assert.equal(await (await field(page, 'password')).getAttribute('autocomplete'), 'current-password');
    assert.equal(await (await field(page, 'password')).getAttribute('minlength'), null);
    const passwordGeometry = await geometry(page);
    for (const name of ['submit', 'reveal', 'recovery', 'switch', 'close', 'legal']) assert.ok(passwordGeometry.controls[name]?.height >= 44 && passwordGeometry.controls[name]?.width >= 44, `${width}: ${name} below 44px: ${JSON.stringify(passwordGeometry.controls[name])}`);
    if (width <= 520) {
      assert.ok(passwordGeometry.controls.submit.bottom <= (width === 320 ? 568 : 844) - 8, `${width}: mobile CTA is outside the viewport: ${JSON.stringify(passwordGeometry.controls.submit)}`);
      assert.ok(passwordGeometry.controls.trust.bottom <= (width === 320 ? 568 : 844) - 8, `${width}: mobile trust copy is outside the viewport: ${JSON.stringify(passwordGeometry.controls.trust)}`);
      assert.ok(passwordGeometry.controls.switch.bottom <= (width === 320 ? 568 : 844) - 8, `${width}: mobile account switch is outside the viewport: ${JSON.stringify(passwordGeometry.controls.switch)}`);
    }
    await page.screenshot({ path: path.join(output, `login-${width}.png`), animations: 'disabled' });
    const initialAxe = await accessibility(page);
    assert.deepEqual(initialAxe, []);

    await (await field(page, 'password')).fill('wrong');
    await submit(page, 'Sign in');
    await page.getByRole('alert').waitFor();
    assert.match(await page.getByRole('alert').textContent(), /not recognized/);
    assert.equal(await page.getByText('person@example.test').count(), 1);
    assert.equal(await fieldValue(page, 'password'), 'wrong');
    await page.getByRole('button', { name: 'Forgot password?' }).click();
    await page.getByRole('heading', { name: 'Reset your password.' }).waitFor();
    assert.equal(await fieldValue(page, 'email'), 'person@example.test');
    assert.equal(await page.locator('[name=password]').count(), 0);
    await submit(page, 'Send reset link');
    await page.getByRole('heading', { name: 'Check your email.' }).waitFor();
    assert.match(await page.getByText(/if an account exists/i).textContent(), /reset link has been sent/);
    assert.equal(await page.getByRole('button', { name: 'Resend reset email' }).isDisabled(), true);
    await page.getByRole('button', { name: 'Use a different email' }).click();
    assert.equal(await fieldValue(page, 'email'), 'person@example.test');
    return { width, initial, initialAxe, login: 'passed' };
  } finally { await context.close(); }
}

async function recoveryFlow() {
  const context = await contextFor(1440);
  const page = await context.newPage();
  try {
    await go(page, '/login?code=recovery&authAction=recovery&returnTo=%2Flab%2Faudit-project');
    await page.getByRole('heading', { name: 'Choose a new password.' }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/login');
    await (await field(page, 'password')).fill('password123');
    await submit(page, 'Update password');
    await page.waitForURL((url) => url.pathname === '/workspace/audit-project');
    return 'passed';
  } finally { await context.close(); }
}

async function unconfirmedFlow() {
  const context = await contextFor(1440);
  const page = await context.newPage();
  try {
    await go(page, '/login');
    await (await field(page, 'email')).fill('unconfirmed@example.test');
    await submit(page, 'Continue');
    await (await field(page, 'password')).fill('password123');
    await submit(page, 'Sign in');
    await page.getByRole('heading', { name: 'Check your email.' }).waitFor();
    const resend = page.getByRole('button', { name: 'Resend confirmation email' });
    assert.equal(await resend.isEnabled(), true);
    await resend.click();
    await page.getByRole('status').waitFor();
    assert.match(await page.getByRole('status').textContent(), /new confirmation email has been sent/i);
    return 'passed';
  } finally { await context.close(); }
}

try {
  for (const width of [1440, 390, 320]) {
    for (const [name, run] of [['signup', signupFlow], ['login', loginFlow]]) {
      try { results.push({ name, ...(await run(width)) }); }
      catch (error) { results.push({ name, width, error: String(error.stack || error) }); }
    }
  }
  for (const [name, run] of [['recovery', recoveryFlow], ['unconfirmed', unconfirmedFlow]]) {
    try { results.push({ name, result: await run() }); }
    catch (error) { results.push({ name, error: String(error.stack || error) }); }
  }
} finally { await browser.close(); }
await fs.writeFile(path.join(output, 'results.json'), `${JSON.stringify(results, null, 2)}\n`);
for (const result of results) if (result.error) console.error(`${result.name} ${result.width ?? ''}: ${result.error}`);
console.log(`Auth browser audit: ${results.length} flows; ${results.filter((result) => result.error).length} failures. ${path.relative(process.cwd(), path.join(output, 'results.json'))}`);
if (results.some((result) => result.error)) process.exitCode = 1;
