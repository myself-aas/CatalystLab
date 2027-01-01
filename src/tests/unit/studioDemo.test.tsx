import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { StudioDemo } from '../../pages/StudioDemo';

describe('public studio demo surface (item 158)', () => {
  it('renders the §7-sized preview with an honest label and a studio link', () => {
    const { container } = render(
      <MemoryRouter>
        <StudioDemo />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Design the agent before it runs.' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'open Agent Studio' })).toHaveAttribute('href', '/studio');
    expect(screen.getByText(/This is a preview of the studio/)).toBeInTheDocument();

    const windowEl = container.querySelector('.studio-demo-window');
    expect(windowEl).not.toBeNull();
    // The mock itself is decorative; the section copy carries the meaning.
    expect(windowEl).toHaveAttribute('aria-hidden', 'true');
    expect(container.querySelector('.studio-demo-section')).not.toBeNull();
  });
});
