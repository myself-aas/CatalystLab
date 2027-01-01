import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { GenUiAction } from '../../agents/genui';
import {
  OPENUI_BROKEN_PROGRAM,
  OPENUI_HOTEL_PROGRAM,
} from '../../pages/studio/genui/openuiPrograms';
import {
  OpenUiRenderer,
  validateOpenUiProgram,
} from '../../pages/studio/genui/OpenUiRenderer';

describe('validateOpenUiProgram', () => {
  it('accepts the hotel reference program', () => {
    expect(validateOpenUiProgram(OPENUI_HOTEL_PROGRAM)).toEqual({ ok: true, hasUi: true });
  });

  it('rejects unknown components wholesale', () => {
    const result = validateOpenUiProgram(OPENUI_BROKEN_PROGRAM);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain('unknown-component');
  });

  it('rejects unknown functions', () => {
    const program = [
      'root = Stack([h])',
      'h = Heading(@Evil("x"))',
    ].join('\n');
    expect(validateOpenUiProgram(program).ok).toBe(false);
  });

  it('rejects Query/Mutation programs (no tools in this library)', () => {
    const program = [
      'tickets = Query("list_tickets", {}, { rows: [] })',
      'root = Stack([h])',
      'h = Heading("Tickets")',
    ].join('\n');
    const result = validateOpenUiProgram(program);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain('Query/Mutation');
  });

  it('rejects oversized programs at the v1 payload bound', () => {
    const program = `root = Stack([h])\nh = Heading("${'x'.repeat(64_001)}")`;
    expect(validateOpenUiProgram(program).ok).toBe(false);
  });

  it('treats plain text as no-UI, not an error', () => {
    expect(validateOpenUiProgram('Just a refusal sentence.')).toEqual({ ok: true, hasUi: false });
  });
});

describe('OpenUiRenderer', () => {
  it('renders the hotel program through the custom library', () => {
    render(<OpenUiRenderer program={OPENUI_HOTEL_PROGRAM} />);
    expect(screen.getByRole('heading', { name: 'Available hotels in Kyoto' })).toBeInTheDocument();
    expect(screen.getByText('¥48,600')).toBeInTheDocument();
    expect(screen.getByText(/Free cancellation until/)).toBeInTheDocument();
  });

  it('shows the accessible fallback for a malformed program and renders nothing of it', () => {
    render(<OpenUiRenderer program={OPENUI_BROKEN_PROGRAM} />);
    const fallback = screen.getByRole('status');
    expect(fallback).toHaveTextContent(/unavailable/i);
    expect(fallback).toHaveTextContent(/unknown-component/);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('shows plain-text replies as text in the fallback', () => {
    render(<OpenUiRenderer program="Sorry, no stays match those dates." />);
    expect(screen.getByRole('status')).toHaveTextContent(/no stays match/);
  });

  it('approval emits only after confirmation, mapped to the v1 action shape', () => {
    const onAction = vi.fn<(action: GenUiAction) => void>();
    render(<OpenUiRenderer program={OPENUI_HOTEL_PROGRAM} onAction={onAction} />);

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(onAction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith({
      actionId: 'booking-42',
      kind: 'approve',
      label: 'Approve',
      mutating: true,
      approvalId: 'booking-42',
    });
  });

  it('reject emits immediately as a non-mutating action', () => {
    const onAction = vi.fn<(action: GenUiAction) => void>();
    render(<OpenUiRenderer program={OPENUI_HOTEL_PROGRAM} onAction={onAction} />);

    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(onAction).toHaveBeenCalledWith({
      actionId: 'booking-42',
      kind: 'reject',
      label: 'Reject',
      mutating: false,
      approvalId: 'booking-42',
    });
  });
});
