import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { GenUiAction, GenUiDocument } from '../../agents/genui';
import { GenUiRenderer } from '../../pages/studio/genui/GenUiRenderer';

function doc(components: GenUiDocument['components'], overrides: Partial<GenUiDocument> = {}): GenUiDocument {
  return { schemaVersion: 1, id: 'test', components, ...overrides };
}

const formDoc = (mutating: boolean): GenUiDocument => doc([
  {
    type: 'form', key: 'f1',
    props: { formId: 'booking', submitLabel: 'Check availability', mutating },
    children: [
      { type: 'input', key: 'i1', props: { name: 'city', label: 'City', defaultValue: 'Kyoto' } },
      {
        type: 'select', key: 's1',
        props: { name: 'room', label: 'Room', options: [{ value: 'twin', label: 'Twin' }, { value: 'double', label: 'Double' }] },
      },
    ],
  },
]);

describe('GenUiRenderer rendering', () => {
  it('renders the core component types as accessible text', () => {
    render(
      <GenUiRenderer document={doc([
        { type: 'heading', key: 'h', props: { text: 'Fleet status', level: 2 } },
        { type: 'metric', key: 'm', props: { label: 'Online', value: 42, unit: 'devices' } },
        { type: 'status', key: 'st', props: { label: '3 need attention', tone: 'warn' } },
        { type: 'list', key: 'l', props: { items: ['alpha', 'beta'] } },
        { type: 'stepper', key: 'sp', props: { steps: ['Start', 'Review', 'Done'], current: 1 } },
        { type: 'chart', key: 'ch', props: { chartType: 'bar', labels: ['Jan', 'Feb'], values: [3, 6] } },
      ])} />,
    );
    expect(screen.getByRole('heading', { name: 'Fleet status' })).toBeInTheDocument();
    expect(screen.getByText('Online')).toBeInTheDocument();
    expect(screen.getByText(/42/)).toBeInTheDocument();
    expect(screen.getByText('3 need attention')).toBeInTheDocument();
    expect(screen.getByText('alpha')).toBeInTheDocument();
    expect(screen.getByText('Review')).toBeInTheDocument();
    expect(screen.getByText('Feb')).toBeInTheDocument();
    expect(screen.getByText('6')).toBeInTheDocument();
  });

  it('renders tables with caption and scoped headers', () => {
    render(
      <GenUiRenderer document={doc([
        { type: 'table', key: 't', props: { caption: 'Availability', columns: ['Hotel', 'Price'], rows: [['Ryokan', 120]] } },
      ])} />,
    );
    expect(screen.getByText('Availability')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Hotel' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Ryokan' })).toBeInTheDocument();
  });

  it('treats markup-looking strings as inert text, never elements', () => {
    const { container } = render(
      <GenUiRenderer document={doc([
        { type: 'text', key: 't', props: { text: '<script>alert(1)</script>' } },
      ])} />,
    );
    expect(screen.getByText('<script>alert(1)</script>')).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
  });

  it('tabs switch panels by card title', () => {
    render(
      <GenUiRenderer document={doc([
        {
          type: 'tabs', key: 'tabs',
          children: [
            { type: 'card', key: 'c1', props: { title: 'Summary' }, children: [{ type: 'text', key: 't1', props: { text: 'First panel' } }] },
            { type: 'card', key: 'c2', props: { title: 'Files' }, children: [{ type: 'text', key: 't2', props: { text: 'Second panel' } }] },
          ],
        },
      ])} />,
    );
    expect(screen.getByText('First panel')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Files' }));
    expect(screen.getByText('Second panel')).toBeInTheDocument();
    expect(screen.queryByText('First panel')).not.toBeInTheDocument();
  });

  it('accordion expands and collapses card sections', () => {
    render(
      <GenUiRenderer document={doc([
        {
          type: 'accordion', key: 'acc',
          children: [
            { type: 'card', key: 'c1', props: { title: 'Details' }, children: [{ type: 'text', key: 't1', props: { text: 'Hidden gem' } }] },
          ],
        },
      ])} />,
    );
    // First section starts expanded; toggling collapses and re-expands it.
    expect(screen.getByText('Hidden gem')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /details/i }));
    expect(screen.queryByText('Hidden gem')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /details/i }));
    expect(screen.getByText('Hidden gem')).toBeInTheDocument();
  });
});

describe('GenUiRenderer fallback', () => {
  it('invalid documents render the accessible fallback with a reason, no partial tree', () => {
    render(
      <GenUiRenderer document={{
        schemaVersion: 1, id: 'bad',
        components: [{ type: 'script', key: 'x', props: { source: 'alert(1)' } }],
      }} />,
    );
    const fallback = screen.getByRole('status');
    expect(fallback).toHaveTextContent(/unavailable/i);
    expect(fallback).toHaveTextContent(/invalid/i);
    expect(screen.queryByText(/alert\(1\)/)).not.toBeInTheDocument();
  });

  it('unsupported versions render the fallback too', () => {
    render(<GenUiRenderer document={{ schemaVersion: 99, id: 'bad', components: [] }} />);
    expect(screen.getByRole('status')).toHaveTextContent(/version/i);
  });
});

describe('GenUiRenderer form state and streaming updates', () => {
  it('typed values and focus survive a document update', () => {
    const first = formDoc(false);
    const second: GenUiDocument = {
      ...first,
      components: [
        { type: 'text', key: 'note', props: { text: 'Prices updated just now' } },
        ...first.components,
      ],
    };
    const { rerender } = render(<GenUiRenderer document={first} />);
    const input = screen.getByLabelText('City') as HTMLInputElement;
    input.focus();
    fireEvent.change(input, { target: { value: 'Osaka' } });
    expect(document.activeElement).toBe(input);

    rerender(<GenUiRenderer document={second} />);
    expect(screen.getByText('Prices updated just now')).toBeInTheDocument();
    expect(screen.getByLabelText('City')).toBe(input);
    expect((screen.getByLabelText('City') as HTMLInputElement).value).toBe('Osaka');
    expect(document.activeElement).toBe(input);
  });

  it('non-mutating submit emits a typed action with collected values', () => {
    const onAction = vi.fn<(action: GenUiAction) => void>();
    const { container } = render(<GenUiRenderer document={formDoc(false)} onAction={onAction} />);
    fireEvent.change(screen.getByLabelText('City'), { target: { value: 'Nara' } });
    fireEvent.change(screen.getByLabelText('Room'), { target: { value: 'double' } });
    fireEvent.submit(container.querySelector('form') as HTMLFormElement);
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'submit',
      formId: 'booking',
      mutating: false,
      values: expect.objectContaining({ city: 'Nara', room: 'double' }),
    }));
  });

  it('mutating submit waits for inline confirmation before emitting', () => {
    const onAction = vi.fn<(action: GenUiAction) => void>();
    const { container } = render(<GenUiRenderer document={formDoc(true)} onAction={onAction} />);
    fireEvent.submit(container.querySelector('form') as HTMLFormElement);
    expect(onAction).not.toHaveBeenCalled();
    expect(screen.getByRole('group', { name: 'Confirm submission' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'submit',
      formId: 'booking',
      mutating: true,
      values: expect.objectContaining({ city: 'Kyoto' }),
    }));
  });
});

describe('GenUiRenderer approval actions', () => {
  const approvalDoc = doc([
    {
      type: 'approval', key: 'a1',
      props: { approvalId: 'confirmBooking', title: 'Confirm booking', summary: 'Charge the card.', confirmLabel: 'Confirm booking', cancelLabel: 'Not now' },
    },
  ]);

  it('approve requires confirmation; reject emits immediately', () => {
    const onAction = vi.fn<(action: GenUiAction) => void>();
    render(<GenUiRenderer document={approvalDoc} onAction={onAction} />);

    fireEvent.click(within(document.body).getByRole('button', { name: 'Not now' }));
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'reject', approvalId: 'confirmBooking', mutating: false,
    }));
    onAction.mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm booking' }));
    expect(onAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'approve', approvalId: 'confirmBooking', mutating: true,
    }));
  });

  it('confirmation can be backed out without emitting', () => {
    const onAction = vi.fn<(action: GenUiAction) => void>();
    render(<GenUiRenderer document={approvalDoc} onAction={onAction} />);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm booking' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onAction).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Confirm booking' })).toBeInTheDocument();
  });
});
