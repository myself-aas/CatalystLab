import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CapabilityOverview } from '@/pages/CapabilityOverview';

describe('CapabilityOverview', () => {
  it('describes planned features without presenting them as available', () => {
    render(<CapabilityOverview />);
    expect(screen.getByRole('heading', { name: /from first idea to a careful launch/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /plan, then build/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /bring your backend/i })).toBeInTheDocument();
    expect(screen.getByText('Optional · planned')).toBeInTheDocument();
    expect(screen.getByText('Preview available')).toBeInTheDocument();
  });

  it('makes BYOK billing and no-silent-fallback expectations visible', () => {
    render(<CapabilityOverview />);
    expect(screen.getByText(/BYOK may incur provider charges and will never be a silent fallback/i)).toBeInTheDocument();
    expect(screen.getByText(/optional services are never enabled by default/i)).toBeInTheDocument();
  });
});
