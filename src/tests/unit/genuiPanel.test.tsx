import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GENUI_REFERENCE_SCENARIOS } from '../../agents/genui';
import { GenUiPanel } from '../../pages/studio/GenUiPanel';

describe('GenUiPanel', () => {
  it('lists the five reference scenarios and renders the hotel default', () => {
    render(<GenUiPanel />);
    const select = screen.getByLabelText('Scenario');
    expect(within(select).getAllByRole('option')).toHaveLength(GENUI_REFERENCE_SCENARIOS.length);
    expect(screen.getByText(/simulation/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Available hotels in Kyoto' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Action log' })).not.toBeInTheDocument();
  });

  it('switching scenario re-renders the generated interface', () => {
    render(<GenUiPanel />);
    fireEvent.change(screen.getByLabelText('Scenario'), { target: { value: 'clinic-appointment' } });
    expect(screen.getByRole('heading', { name: 'Book an appointment' })).toBeInTheDocument();
    expect(screen.getByText(/privacy/i)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Available hotels in Kyoto' })).not.toBeInTheDocument();
  });

  it('malformed-schema simulation swaps in the fallback with its reason', () => {
    render(<GenUiPanel />);
    fireEvent.click(screen.getByLabelText(/malformed/i));
    const fallback = screen.getByRole('status');
    expect(fallback).toHaveTextContent(/unavailable/i);
    expect(fallback).toHaveTextContent(/invalid/i);
    expect(screen.queryByRole('heading', { name: 'Available hotels in Kyoto' })).not.toBeInTheDocument();
  });

  it('OpenUI mode lazy-loads the alternate renderer; v1 stays the default', async () => {
    render(<GenUiPanel />);
    const rendererSelect = screen.getByLabelText('Renderer');
    expect(rendererSelect).toHaveValue('studio');
    expect(screen.getByRole('heading', { name: 'Available hotels in Kyoto' })).toBeInTheDocument();

    fireEvent.change(rendererSelect, { target: { value: 'openui' } });
    // Lazy chunk resolves, then the same hotel scenario renders via OpenUI.
    expect(await screen.findByText('¥48,600')).toBeInTheDocument();
    expect(screen.queryByLabelText('Scenario')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(screen.queryByRole('region', { name: 'Action log' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    const log = screen.getByRole('region', { name: 'Action log' });
    expect(within(log).getByText(/approve/i)).toBeInTheDocument();
    expect(within(log).getByText(/booking-42/)).toBeInTheDocument();
  });

  it('OpenUI malformed simulation falls back instead of rendering', async () => {
    render(<GenUiPanel />);
    fireEvent.change(screen.getByLabelText('Renderer'), { target: { value: 'openui' } });
    fireEvent.click(screen.getByLabelText(/malformed/i));
    // Wait for the validation reason text itself: the Suspense fallback
    // ("Loading OpenUI renderer…") also has role="status", so
    // findByRole('status') can resolve with the loading placeholder
    // before the lazy chunk lands when this test runs first.
    expect(await screen.findByText(/unknown-component/)).toBeInTheDocument();
  });

  it('hotel flow: typed values survive confirmation and land in the action log', () => {
    const { container } = render(<GenUiPanel />);
    fireEvent.change(screen.getByLabelText('Check-in'), { target: { value: '2027-01-15' } });

    const form = container.querySelector('form') as HTMLFormElement;
    fireEvent.submit(form);
    // Mutating submit: confirmation first, nothing logged yet.
    expect(screen.queryByRole('region', { name: 'Action log' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    const log = screen.getByRole('region', { name: 'Action log' });
    expect(within(log).getByText(/submit/i)).toBeInTheDocument();
    expect(within(log).getByText(/booking/)).toBeInTheDocument();
    expect(within(log).getByText(/2027-01-15/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear action log' }));
    expect(screen.queryByRole('region', { name: 'Action log' })).not.toBeInTheDocument();
  });
});
