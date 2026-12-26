import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { ChatPage } from './ChatPage';

function markup() {
  return renderToStaticMarkup(<MemoryRouter><ChatPage /></MemoryRouter>);
}

describe('standalone chat accessibility markup', () => {
  it('uses the visible CatalystLab lockup as the native brand name', () => {
    const html = markup();
    const brand = html.match(/<a[^>]*class="brand"[^>]*>.*?<\/a>/s)?.[0];
    expect(brand).toContain('Catalyst<span class="brand-light">Lab</span>');
    expect(brand).not.toContain('aria-label=');
  });

  it('names the icon-only send action and keeps the composer hint visible', () => {
    const html = markup();
    expect(html).toContain('aria-label="Send message"');
    expect(html).toContain('Enter to send · Shift + Enter for a new line');
    expect(html).toContain('aria-label="Your message"');
  });
});
