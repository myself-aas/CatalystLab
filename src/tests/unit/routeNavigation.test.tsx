import { useEffect, useRef, useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RouteNavigation } from '../../components/RouteNavigation';

function DelayedSection() {
  const [ready, setReady] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => setReady(true), 30); return () => window.clearTimeout(timer); }, []);
  return ready ? <section id="workflow" tabIndex={-1}>Workflow target</section> : <div className="workspace-loading">Loading</div>;
}

function DialogPage() {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => { close.current?.focus(); }, []);
  return <><h1>Dialog route</h1><div role="dialog" aria-modal="true"><button ref={close} type="button">Close dialog</button></div></>;
}

function Harness({ initial = '/first', delayed = false }: { initial?: string; delayed?: boolean }) {
  return (
    <MemoryRouter initialEntries={[initial]}>
      <nav><Link to="/second">Go second</Link><Link to="/first">Go first</Link><Link to="/dialog">Open dialog</Link></nav>
      <RouteNavigation />
      <main id="main-content" tabIndex={-1}>
        <Routes>
          <Route path="/first" element={<><h1>First heading</h1>{delayed ? <DelayedSection /> : <section id="workflow" tabIndex={-1}>Workflow target</section>}</>} />
          <Route path="/second" element={<h1>Second heading</h1>} />
          <Route path="/dialog" element={<DialogPage />} />
        </Routes>
      </main>
    </MemoryRouter>
  );
}

beforeEach(() => { vi.stubGlobal('scrollTo', vi.fn()); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('route navigation', () => {
  it('focuses and scrolls a fragment on initial load instead of scrolling to the top', async () => {
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
    render(<Harness initial="/first#workflow" />);
    const target = screen.getByText('Workflow target');
    await waitFor(() => expect(target).toHaveFocus());
    expect(scroll).toHaveBeenCalledWith({ block: 'start', behavior: 'instant' });
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('waits for a fragment rendered after a loading state', async () => {
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
    render(<Harness initial="/first#workflow" delayed />);
    expect(screen.getByText('Loading')).toBeInTheDocument();
    const target = await screen.findByText('Workflow target');
    await waitFor(() => expect(target).toHaveFocus());
    expect(scroll).toHaveBeenCalledWith({ block: 'start', behavior: 'instant' });
  });

  it('moves focus from persistent navigation to the new route heading', async () => {
    render(<Harness />);
    const link = screen.getByRole('link', { name: 'Go second' });
    link.focus();
    fireEvent.click(link);
    const heading = screen.getByRole('heading', { name: 'Second heading' });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(heading).toHaveAttribute('tabindex', '-1');
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' });
  });

  it('does not take focus away from a route dialog', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('link', { name: 'Open dialog' }));
    const close = screen.getByRole('button', { name: 'Close dialog' });
    await waitFor(() => expect(close).toHaveFocus());
    expect(screen.getByRole('heading', { name: 'Dialog route' })).not.toHaveFocus();
  });

  it('does not let a fragment outside a route dialog steal its focus', async () => {
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
    render(<Harness initial="/dialog#main-content" />);
    const close = screen.getByRole('button', { name: 'Close dialog' });
    await waitFor(() => expect(close).toHaveFocus());
    await new Promise((resolve) => window.setTimeout(resolve, 40));
    expect(close).toHaveFocus();
    expect(scroll).not.toHaveBeenCalled();
  });

  it('scrolls a same-route brand-style link without remounting the route', async () => {
    render(<Harness />);
    const heading = screen.getByRole('heading', { name: 'First heading' });
    fireEvent.click(screen.getByRole('link', { name: 'Go first' }));
    await waitFor(() => expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' }));
    expect(screen.getByRole('heading', { name: 'First heading' })).toBe(heading);
  });

  it('scrolls to the top when a same-route brand removes a fragment', async () => {
    render(<Harness initial="/first#workflow" />);
    await waitFor(() => expect(screen.getByText('Workflow target')).toHaveFocus());
    fireEvent.click(screen.getByRole('link', { name: 'Go first' }));
    await waitFor(() => expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' }));
    expect(screen.getByText('Workflow target')).toBeInTheDocument();
  });
});
