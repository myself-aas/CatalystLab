const landing = /make the first version/i;
const guides = 'Make the next version better.';
const about = 'A small workspace for ideas in progress.';
const privacy = 'Privacy policy';

async function go(page, base, route) {
  return page.goto(`${base}${route}`, { waitUntil: 'domcontentloaded' });
}

async function headingFocus(page, selector = 'h1') {
  const heading = page.locator(selector);
  await heading.waitFor();
  await page.waitForFunction((target) => document.activeElement === document.querySelector(target), selector, { timeout: 2000 }).catch(() => {});
  return heading.evaluate((element) => element === document.activeElement);
}

async function fragment(page, id) {
  await page.locator(`#${id}`).waitFor();
  await page.waitForFunction((target) => {
    const element = document.getElementById(target);
    const header = document.querySelector('.workspace-landing-header');
    return element === document.activeElement && element.getBoundingClientRect().top >= header.getBoundingClientRect().bottom - 2 && scrollY > 0;
  }, id, { timeout: 2000 }).catch(() => {});
  return page.locator(`#${id}`).evaluate((element) => ({
    focused: document.activeElement === element,
    top: element.getBoundingClientRect().top,
    header: document.querySelector('.workspace-landing-header').getBoundingClientRect().bottom,
    scroll: scrollY,
    hash: location.hash,
  }));
}

async function openHeaderMenu(page, selector) {
  const button = page.locator(`${selector} .workspace-mobile-menu-toggle`);
  if (await button.isVisible() && await button.getAttribute('aria-expanded') === 'false') await button.click();
}

async function publicNavigation(page, base) {
  await page.getByRole('heading', { name: landing }).waitFor();
  await openHeaderMenu(page, '.workspace-landing-header');
  await page.locator('.workspace-landing-nav').getByRole('link', { name: 'Guides' }).click();
  await page.getByRole('heading', { name: guides }).waitFor();
  const guidesFocus = await headingFocus(page);
  const guidesCurrent = await page.locator('.workspace-public-nav a[aria-current="page"], .beam-wordmark-footer a[aria-current="page"]').allTextContents();
  await page.evaluate(() => window.scrollTo({ top: 250, behavior: 'instant' }));
  await page.waitForFunction(() => scrollY === 250);
  const scrollBefore = await page.evaluate(() => scrollY);
  await openHeaderMenu(page, '.workspace-legal-header');
  await page.locator('.workspace-public-nav').getByRole('link', { name: 'About' }).click();
  await page.getByRole('heading', { name: about }).waitFor();
  const aboutFocus = await headingFocus(page);
  await page.locator('.beam-wordmark-footer').getByRole('link', { name: 'Privacy' }).click();
  await page.getByRole('heading', { name: privacy }).waitFor();
  const privacyFocus = await headingFocus(page);
  const privacyCurrent = await page.locator('.beam-wordmark-footer a[aria-current="page"]').allTextContents();
  await page.goBack();
  await page.getByRole('heading', { name: about }).waitFor();
  const backFocus = await headingFocus(page);
  await page.goBack();
  await page.getByRole('heading', { name: guides }).waitFor();
  await page.waitForFunction(() => scrollY === 250, null, { timeout: 2000 }).catch(() => {});
  const scrollBack = await page.evaluate(() => scrollY);
  await go(page, base, '/blog/first-react-project');
  await page.locator('.workspace-public-article h1').waitFor();
  const articleCurrent = await page.locator('.workspace-public-nav a[aria-current="page"], .beam-wordmark-footer a[aria-current="page"]').allTextContents();
  return { guidesFocus, aboutFocus, privacyFocus, backFocus, guidesCurrent, privacyCurrent, articleCurrent, scrollBefore, scrollBack };
}

async function landingNavigation(page, base) {
  const fragments = {};
  for (const id of ['workflow', 'starting-points']) {
    await go(page, 'about:blank', '');
    await go(page, base, `/#${id}`);
    fragments[id] = { fresh: await fragment(page, id) };
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.reload({ waitUntil: 'domcontentloaded' });
    fragments[id].reload = await fragment(page, id);
  }
  await go(page, 'about:blank', '');
  await go(page, base, '/');
  await page.getByRole('heading', { name: landing }).waitFor();
  await openHeaderMenu(page, '.workspace-landing-header');
  await page.locator('.workspace-landing-nav').getByRole('link', { name: 'How it works' }).click();
  fragments.clicked = await fragment(page, 'workflow');
  await page.goBack();
  await page.waitForURL((url) => url.pathname === '/' && !url.hash);
  await page.waitForFunction(() => scrollY === 0, null, { timeout: 2000 }).catch(() => {});
  const back = await page.evaluate(() => ({ hash: location.hash, scroll: scrollY }));
  await page.goForward();
  await page.waitForURL((url) => url.hash === '#workflow');
  fragments.forward = await fragment(page, 'workflow');
  await page.locator('.workspace-landing-header .workspace-brand').click();
  await page.waitForFunction(() => !location.hash && scrollY === 0, null, { timeout: 2000 }).catch(() => {});
  const brandFromFragment = await page.evaluate(() => ({ hash: location.hash, scroll: scrollY }));
  await page.locator('#project-brief').fill('Unsaved navigation draft');
  await page.evaluate(() => { window.__navigationAuditMarker = 'same document'; });
  await page.locator('.workspace-landing-header .workspace-brand').click();
  const brand = await page.evaluate(() => ({ brief: document.querySelector('#project-brief').value, marker: window.__navigationAuditMarker ?? null }));
  return { fragments, back, brandFromFragment, brand };
}

async function casing(page, base) {
  const response = await go(page, base, '/SIGNUP?source=navigation#main-content');
  await page.getByRole('dialog').waitFor();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const signup = await page.evaluate(() => ({ path: location.pathname, search: location.search, hash: location.hash, title: document.querySelector('.workspace-auth-dialog h2')?.textContent, chrome: Boolean(document.querySelector('.workspace-legal-header')), focus: document.activeElement === document.querySelector('.workspace-auth-close') }));
  const nested = await go(page, base, '/workspace/id/extra');
  await page.getByRole('heading', { name: 'This canvas is empty.' }).waitFor();
  const unknown = await page.evaluate(() => ({ header: Boolean(document.querySelector('.workspace-legal-header')), footer: Boolean(document.querySelector('.beam-wordmark-footer')) }));
  return { status: response?.status(), signup, nestedStatus: nested?.status(), unknown };
}

async function guestProject(page, base) {
  await go(page, base, '/workspace/audit-project');
  await page.getByRole('heading', { name: landing }).waitFor();
  const account = page.locator('.workspace-landing-header').getByRole('link', { name: 'Try now' });
  await account.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  const headerFocus = await account.evaluate((element) => { const style = getComputedStyle(element); return { focused: document.activeElement === element, visible: element.matches(':focus-visible'), outline: style.outlineStyle, width: Number.parseFloat(style.outlineWidth), color: style.outlineColor, background: getComputedStyle(element.closest('header')).backgroundColor }; });
  const accountState = () => page.evaluate(() => ({ path: location.pathname, returnTo: history.state?.usr?.returnTo ?? null }));
  await account.click();
  await page.getByRole('heading', { name: 'Welcome back.' }).waitFor();
  const headerLogin = await accountState();
  await page.getByRole('dialog').getByRole('link', { name: 'Create an account' }).click();
  await page.getByRole('heading', { name: 'Let’s make a first version.' }).waitFor();
  const headerSignup = await accountState();
  await page.getByRole('dialog').getByRole('link', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Welcome back.' }).waitFor();
  const headerSignin = await accountState();
  await page.getByRole('button', { name: 'Close sign in' }).click();
  await page.getByRole('heading', { name: landing }).waitFor();
  const headerClose = new URL(page.url()).pathname;

  await page.getByRole('button', { name: /start a project/i }).click();
  await page.getByRole('dialog').waitFor();
  const start = await accountState();
  await page.getByRole('button', { name: 'Close sign up' }).click();
  await page.getByRole('heading', { name: landing }).waitFor();
  const close = new URL(page.url()).pathname;
  await page.getByRole('button', { name: /start a project/i }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Welcome back.' }).waitFor();
  await page.locator('md-outlined-text-field[name=email]').evaluate((element) => { element.value = 'audit@example.test'; element.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.locator('.workspace-auth-form').evaluate((form) => form.requestSubmit());
  await page.locator('md-outlined-text-field[name=password]').waitFor();
  await page.locator('md-outlined-text-field[name=password]').evaluate((element) => { element.value = 'password123'; element.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.locator('.workspace-auth-form').evaluate((form) => form.requestSubmit());
  await page.locator('.workspace-workspace').waitFor({ timeout: 15000 });
  return { header: { focus: headerFocus, login: headerLogin, signup: headerSignup, signin: headerSignin, close: headerClose }, start, close, authenticated: new URL(page.url()).pathname };
}

async function googleAuth(state, base, newContext) {
  const results = {};
  for (const [mode, deepLink] of [['popup', false], ['mobile', true], ['popup-blocked', true]]) {
    results[mode] = {};
    for (const [name, route] of [['login', '/login'], ['signup', '/signup']]) {
      const context = await newContext({ ...state, mock: 'guest', googleMode: mode });
      try {
        const page = await context.newPage();
        if (deepLink) {
          await go(page, base, '/workspace/audit-project');
          await page.getByRole('heading', { name: landing }).waitFor();
          await page.locator('.workspace-landing-header').getByRole('link', { name: 'Try now' }).click();
          await page.getByRole('heading', { name: 'Welcome back.' }).waitFor();
          if (name === 'signup') await page.getByRole('dialog').getByRole('link', { name: 'Create an account' }).click();
          await page.getByRole('dialog').waitFor();
        } else {
          await go(page, base, route);
        }
        await page.getByRole('button', { name: 'Continue with Google' }).click();
        if (deepLink) await page.locator('.workspace-workspace').waitFor({ timeout: 15000 });
        else await page.locator('.workspace-template-gallery').waitFor({ timeout: 15000 });
        results[mode][name] = new URL(page.url()).pathname;
      } finally { await context.close(); }
    }
  }
  return results;
}

async function projectHistory(context, base) {
  const page = await context.newPage();
  await go(page, base, '/about');
  await page.getByRole('heading', { name: about }).waitFor();
  await go(page, base, '/workspace');
  await page.locator('.workspace-template-gallery').waitFor();
  await page.evaluate(() => { window.__navigationAuditMarker = 'same document'; });
  await page.locator('.workspace-home-header .workspace-brand').click();
  const brand = await page.evaluate(() => ({ marker: window.__navigationAuditMarker ?? null, href: document.querySelector('.workspace-home-header .workspace-brand')?.getAttribute('href') }));
  const card = await page.locator('.workspace-project-card').evaluate((element) => ({ tag: element.tagName, href: element.getAttribute('href') }));
  await page.locator('.workspace-project-card').click();
  await page.locator('.workspace-workspace').waitFor({ timeout: 15000 });
  const projectFocus = await headingFocus(page, '.workspace-workspace h1');
  await page.locator('md-outlined-button').filter({ hasText: 'Projects' }).click();
  await page.locator('.workspace-template-gallery').waitFor();
  const dashboardFocus = await headingFocus(page, '.workspace-home h1');
  const closed = new URL(page.url()).pathname;
  await page.goBack();
  await page.getByRole('heading', { name: about }).waitFor();
  const back = new URL(page.url()).pathname;
  await go(page, base, '/workspace/audit-project');
  await page.locator('.workspace-workspace').waitFor({ timeout: 15000 });
  await page.locator('md-outlined-button').filter({ hasText: 'Projects' }).click();
  await page.locator('.workspace-template-gallery').waitFor();
  const directClosed = new URL(page.url()).pathname;
  await page.goBack();
  await page.getByRole('heading', { name: about }).waitFor();
  return { brand, card, projectFocus, dashboardFocus, closed, back, directClosed, directBack: new URL(page.url()).pathname };
}

async function routeRecovery(context, base) {
  const page = await context.newPage();
  await go(page, base, '/');
  await page.getByRole('heading', { name: landing }).waitFor();
  await page.route(/\/src\/pages\/PublicPages\.tsx(?:\?.*)?$/, (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: 'throw new Error("navigation audit simulated route failure"); export const BlogPage=()=>null; export const BlogArticlePage=()=>null; export const AboutPage=()=>null; export const ContactPage=()=>null;' }));
  await openHeaderMenu(page, '.workspace-landing-header');
  await page.locator('.workspace-landing-nav').getByRole('link', { name: 'Guides' }).click();
  await page.getByRole('heading', { name: 'This page hit a snag' }).waitFor();
  await page.getByRole('link', { name: 'Back to Agent Platform' }).click();
  await page.getByRole('heading', { name: landing }).waitFor();
  return { home: await page.getByRole('heading', { name: landing }).isVisible(), error: await page.getByRole('heading', { name: 'This page hit a snag' }).isVisible(), path: new URL(page.url()).pathname };
}

/** Browser-only regressions for route recovery, fragments, focus and workspace history. */
export async function collectNavigation(page, state, base, newContext) {
  const result = {};
  result.public = await publicNavigation(page, base);
  result.landing = await landingNavigation(page, base);
  result.casing = await casing(page, base);
  result.guest = await guestProject(page, base);
  result.google = await googleAuth(state, base, newContext);
  const signed = await newContext({ ...state, mock: true });
  try { result.projects = await projectHistory(signed, base); } finally { await signed.close(); }
  const failure = await newContext({ ...state, mock: false });
  try { result.recovery = await routeRecovery(failure, base); } finally { await failure.close(); }
  return result;
}
