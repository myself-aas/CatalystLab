import React from 'react';
import { Link } from 'react-router-dom';
import { TriangleAlert, Home, RotateCcw } from 'lucide-react';
import { errorMessage } from '../lib/utils';
import { logger } from '../lib/logger';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  /**
   * root — wraps <App />; keeps the palette and offers a reload.
   * route — wraps one lazy route; a broken page never takes the chrome down.
   */
  variant?: 'root' | 'route';
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Last-resort UI for render crashes. Errors are logged through the same
 * redacting logger as everything else; nothing is sent anywhere off-device
 * unless the deployment wires its own sink in `lib/logger.ts`.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    logger.error({ err: error, componentStack: info.componentStack ?? '' }, '[ErrorBoundary] render crash');
  }

  private reset = () => this.setState({ error: null });

  render(): React.ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    const isRoute = this.props.variant === 'route';

    return (
      <div
        role="alert"
        className={
          isRoute
            ? 'mx-auto my-16 max-w-lg rounded-2xl border border-[var(--color-line)] bg-[var(--color-card)] p-8 text-center'
            : 'flex min-h-screen flex-col items-center justify-center gap-4 bg-[var(--color-paper)] px-6 text-center'
        }
      >
        <TriangleAlert size={36} strokeWidth={1.75} className="text-[var(--color-warn)]" aria-hidden="true" />
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--color-ink)]">
          {isRoute ? 'This page hit a snag' : 'The workspace hit a snag'}
        </h1>
        <p className="max-w-md text-[0.95rem] leading-relaxed text-[var(--color-ink-soft)]">
          {isRoute
            ? 'That section failed to render. The rest of the site is fine — head home and keep going.'
            : 'The workspace failed to load. Reload the page and try again.'}
        </p>
        {import.meta.env.DEV && (
          <pre className="max-w-full overflow-auto rounded-lg border border-[var(--color-line)] bg-[var(--color-paper-deep)] p-3 text-left font-mono-data text-xs text-[var(--color-fail)]">
            {errorMessage(error)}
          </pre>
        )}
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button type="button" className="btn btn--amber btn--sm" onClick={this.reset}>
            <RotateCcw size={14} aria-hidden="true" /> Try again
          </button>
          <Link to="/" className="btn btn--ghost btn--sm" onClick={(event) => { if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) this.reset(); }}>
            <Home size={14} aria-hidden="true" /> Back to Agent Platform
          </Link>
        </div>
      </div>
    );
  }
}
