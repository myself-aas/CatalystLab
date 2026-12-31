import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PublicHeader } from '@/components/PublicChrome';
import { WorkspaceAuthPanel } from '@/pages/WorkspaceAuthPanel';

vi.mock('@/lib/supabaseConfig', () => ({ isSupabaseConfigured: () => false, prefersGoogleRedirect: () => false }));

let mobile = true;
const listeners = new Set<() => void>();

function viewport(value: boolean) {
  mobile = value;
  act(() => { for (const listener of listeners) listener(); });
}

beforeEach(() => {
  mobile = true;
  listeners.clear();
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    get matches() { return mobile; },
    media: query,
    onchange: null,
    addListener: (listener: () => void) => { listeners.add(listener); },
    removeListener: (listener: () => void) => { listeners.delete(listener); },
    addEventListener: (_event: string, listener: () => void) => { listeners.add(listener); },
    removeEventListener: (_event: string, listener: () => void) => { listeners.delete(listener); },
    dispatchEvent: () => true,
  }) as unknown as MediaQueryList);
});

afterEach(() => { vi.restoreAllMocks(); });

function landing() {
  return render(<MemoryRouter><WorkspaceAuthPanel /></MemoryRouter>);
}

function publicHeader() {
  return render(<MemoryRouter initialEntries={['/about']}><PublicHeader /></MemoryRouter>);
}

describe('mobile header navigation', () => {
  it('opens from the trigger, focuses the first link and restores focus on Escape', () => {
    const { container } = landing();
    const button = screen.getByRole('button', { name: 'Open menu' });
    const nav = container.querySelector('nav')!;
    expect(button).toHaveAttribute('aria-controls', nav.id);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(nav).toHaveAttribute('inert');
    fireEvent.click(button);
    expect(button).toHaveAccessibleName('Close menu');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(nav).not.toHaveAttribute('inert');
    expect(within(nav).getByRole('link', { name: 'How it works' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(button).toHaveAccessibleName('Open menu');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(nav).toHaveAttribute('inert');
    expect(button).toHaveFocus();
  });

  it('closes when the trigger is clicked again, an outside control is used, or a link is chosen', () => {
    const { container } = landing();
    const button = screen.getByRole('button', { name: 'Open menu' });
    const nav = container.querySelector('nav')!;
    fireEvent.click(button);
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(button);
    fireEvent.pointerDown(screen.getByRole('textbox', { name: 'What are you building?' }));
    expect(button).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(button);
    fireEvent.click(within(nav).getByRole('link', { name: 'Guides' }));
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(nav).toHaveAttribute('inert');
  });

  it('keeps desktop navigation available and resets an open menu when the viewport changes', () => {
    const { container } = landing();
    const nav = container.querySelector('nav')!;
    const button = screen.getByRole('button', { name: 'Open menu' });
    fireEvent.click(button);
    button.focus();
    viewport(false);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(within(nav).getByRole('link', { name: 'How it works' })).toHaveFocus();
    expect(nav).not.toHaveAttribute('inert');
    expect(within(nav).getByRole('link', { name: 'Guides' })).toBeInTheDocument();
    viewport(true);
    expect(nav).toHaveAttribute('inert');
  });

  it('uses the same disclosure on public pages and preserves the current link', () => {
    const { container } = publicHeader();
    const button = screen.getByRole('button', { name: 'Open menu' });
    const nav = container.querySelector('nav')!;
    expect(button).toHaveAttribute('aria-controls', nav.id);
    expect(nav).toHaveAttribute('inert');
    fireEvent.click(button);
    expect(within(nav).getByRole('link', { name: 'Guides' })).toHaveFocus();
    expect(within(nav).getByRole('link', { name: 'About' })).toHaveAttribute('aria-current', 'page');
    fireEvent.click(within(nav).getByRole('link', { name: 'Contact' }));
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(nav).toHaveAttribute('inert');
    expect(within(nav).getByText('Contact')).toHaveAttribute('aria-current', 'page');
  });
});
