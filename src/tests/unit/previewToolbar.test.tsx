import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PREVIEW_VIEWPORTS, PreviewToolbar, previewFit } from '@/pages/PreviewToolbar';

describe('PreviewToolbar', () => {
  it('uses the documented fixed viewport dimensions', () => {
    expect(PREVIEW_VIEWPORTS).toEqual({
      phone: { label: 'Phone', width: 390, height: 844 },
      tablet: { label: 'Tablet', width: 768, height: 1024 },
      desktop: { label: 'Desktop', width: 1440, height: 900 },
    });
  });
  it('switches among fixed viewport presets accessibly', () => {
    const onViewportChange = vi.fn();
    render(<PreviewToolbar viewport="desktop" onViewportChange={onViewportChange} selectedNode="hero" onComment={vi.fn()} annotations={[]} />);
    expect(screen.getByRole('button', { name: 'Phone 390×844' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Tablet 768×1024' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Desktop 1440×900' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Phone 390×844' }));
    expect(onViewportChange).toHaveBeenCalledWith('phone');
  });
  it('distinguishes actual size from a panel-capped preview without changing presets', () => {
    expect(previewFit(390, 500)).toEqual({ mode: 'actual', width: 390 });
    expect(previewFit(390, 320)).toEqual({ mode: 'fitted', width: 320 });
    const { rerender } = render(<PreviewToolbar viewport="phone" availableWidth={500} onViewportChange={vi.fn()} selectedNode={null} onComment={vi.fn()} annotations={[]} />);
    expect(screen.getByRole('status')).toHaveTextContent('Actual size · 390×844');
    expect(screen.getByRole('status')).toHaveAttribute('data-mode', 'actual');
    rerender(<PreviewToolbar viewport="phone" availableWidth={320} onViewportChange={vi.fn()} selectedNode={null} onComment={vi.fn()} annotations={[]} />);
    expect(screen.getByRole('status')).toHaveTextContent('Fitted to panel · 320 px wide (preset 390×844)');
    expect(screen.getByRole('status')).toHaveAttribute('data-mode', 'fitted');
    rerender(<PreviewToolbar viewport="desktop" availableWidth={500} onViewportChange={vi.fn()} selectedNode={null} onComment={vi.fn()} annotations={[]} />);
    expect(screen.getByRole('status')).toHaveTextContent('preset 1440×900');
  });
  it('captures an anchored comment for the selected preview node', () => {
    const onComment = vi.fn();
    render(<PreviewToolbar viewport="desktop" onViewportChange={vi.fn()} selectedNode="hero" onComment={onComment} annotations={[]} />);
    fireEvent.change(screen.getByRole('textbox', { name: /comment/i }), { target: { value: 'Make this quieter' } });
    fireEvent.click(screen.getByRole('button', { name: /add comment/i }));
    expect(onComment).toHaveBeenCalledWith({ nodeId: 'hero', text: 'Make this quieter' });
  });
  it('waits for an explicit action before applying or discarding a visual edit', () => {
    const onApplyEdit = vi.fn();
    const onDiscardEdit = vi.fn();
    render(<PreviewToolbar viewport="desktop" onViewportChange={vi.fn()} selectedNode="hero" onComment={vi.fn()} annotations={[]} editDraft={{ files: { '/styles.css': 'body {}' }, property: 'padding', value: '32' }} onApplyEdit={onApplyEdit} onDiscardEdit={onDiscardEdit} />);
    expect(screen.getByRole('group', { name: /review visual edit/i })).toBeInTheDocument();
    expect(onApplyEdit).not.toHaveBeenCalled();
    expect(onDiscardEdit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /apply edit/i }));
    expect(onApplyEdit).toHaveBeenCalledOnce();
  });
  it('does not allow a comment without a selected node or text', () => {
    render(<PreviewToolbar viewport="desktop" onViewportChange={vi.fn()} selectedNode={null} onComment={vi.fn()} annotations={[]} />);
    expect(screen.getByRole('button', { name: /add comment/i })).toBeDisabled();
  });
});
