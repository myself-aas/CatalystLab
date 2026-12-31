import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRevisionedAutosave, type AutosaveOptions } from '../../pages/useRevisionedAutosave';

interface TextValue { text: string }

const CONFLICT_MESSAGE = 'This changed elsewhere. Your edits are still here.';

function isTextValue(value: unknown): value is TextValue {
  return typeof value === 'object' && value !== null && 'text' in value && typeof value.text === 'string';
}

function statusError(status: number, message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

interface Harness {
  options: AutosaveOptions<TextValue>;
  save: ReturnType<typeof vi.fn>;
  load: ReturnType<typeof vi.fn>;
  onSaved: ReturnType<typeof vi.fn>;
}

function makeHarness(overrides: Partial<AutosaveOptions<TextValue>> = {}): Harness {
  const save = vi.fn(async (_value: TextValue, revision: number) => ({ revision: revision + 1 }));
  const load = vi.fn(async () => ({ value: { text: 'from-server' }, revision: 5 }));
  const onSaved = vi.fn();
  const options: AutosaveOptions<TextValue> = {
    storageKey: 'test.revisionedDraft',
    initial: { value: { text: 'original' }, revision: 1 },
    isSame: (left, right) => left.text === right.text,
    isStoredValue: isTextValue,
    save,
    load,
    onSaved,
    conflictMessage: CONFLICT_MESSAGE,
    ...overrides,
  };
  return { options, save, load, onSaved };
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});

afterEach(() => { vi.useRealTimers(); });

describe('useRevisionedAutosave', () => {
  it('saves edits made during an in-flight save next, with the returned revision', async () => {
    const { options, save, onSaved } = makeHarness();
    let finishFirst!: (value: { revision: number }) => void;
    save.mockImplementationOnce(() => new Promise<{ revision: number }>((resolve) => { finishFirst = resolve; }));
    save.mockResolvedValueOnce({ revision: 3 });

    const { result } = renderHook(() => useRevisionedAutosave(options));
    act(() => result.current.enqueue({ text: 'first' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ text: 'first' }, 1);

    act(() => result.current.enqueue({ text: 'latest' }));
    await act(async () => { finishFirst({ revision: 2 }); await vi.advanceTimersByTimeAsync(0); });
    expect(save).toHaveBeenNthCalledWith(2, { text: 'latest' }, 2);
    expect(result.current.status).toBe('saved');
    expect(onSaved).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem('test.revisionedDraft')).toBeNull();
  });

  it('a 409 sets conflict, keeps the edit, and stops saving', async () => {
    const { options, save } = makeHarness();
    save.mockRejectedValueOnce(statusError(409, 'conflict'));

    const { result } = renderHook(() => useRevisionedAutosave(options));
    act(() => result.current.enqueue({ text: 'mine' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });

    expect(result.current.status).toBe('error');
    expect(result.current.conflict).toBe(true);
    expect(result.current.error).toBe(CONFLICT_MESSAGE);
    expect(localStorage.getItem('test.revisionedDraft')).toContain('mine');
    await act(async () => { await result.current.flush(); });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it.each([
    [401, 'Sign in again to continue.'],
    [404, 'No longer available.'],
  ])('a %i failure shows the server message, keeps the edit in storage, and a remount restores it', async (status, message) => {
    const { options, save } = makeHarness();
    save.mockRejectedValueOnce(statusError(status, message));

    const first = renderHook(() => useRevisionedAutosave(options));
    act(() => first.result.current.enqueue({ text: 'unsaved-edit' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });

    expect(first.result.current.status).toBe('error');
    expect(first.result.current.error).toBe(message);
    expect(first.result.current.conflict).toBe(false);
    expect(localStorage.getItem('test.revisionedDraft')).toContain('unsaved-edit');
    first.unmount();

    const recovered = renderHook(() => useRevisionedAutosave(options));
    expect(recovered.result.current.initialDraft).toEqual({ text: 'unsaved-edit' });
    save.mockResolvedValueOnce({ revision: 2 });
    await act(async () => { await recovered.result.current.retry(); });
    expect(save).toHaveBeenLastCalledWith({ text: 'unsaved-edit' }, 1);
    expect(recovered.result.current.status).toBe('saved');
    expect(localStorage.getItem('test.revisionedDraft')).toBeNull();
  });

  it('validation blocks saving with its message and never calls save', async () => {
    const { options, save } = makeHarness({
      validate: (value) => (value.text.trim() ? null : 'Give it text before saving.'),
    });
    const { result } = renderHook(() => useRevisionedAutosave(options));
    act(() => result.current.enqueue({ text: '   ' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });

    expect(save).not.toHaveBeenCalled();
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBe('Give it text before saving.');
  });

  it('overwrite adopts the loaded revision and then saves the kept edit', async () => {
    const { options, save, load } = makeHarness();
    save.mockRejectedValueOnce(statusError(409, 'conflict'));
    save.mockResolvedValueOnce({ revision: 6 });
    load.mockResolvedValueOnce({ value: { text: 'from-server' }, revision: 5 });

    const { result } = renderHook(() => useRevisionedAutosave(options));
    act(() => result.current.enqueue({ text: 'mine' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(result.current.conflict).toBe(true);

    await act(async () => { await result.current.overwrite(); });
    expect(load).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenLastCalledWith({ text: 'mine' }, 5);
    expect(result.current.conflict).toBe(false);
    expect(result.current.status).toBe('saved');
    expect(result.current.getRevision()).toBe(6);
  });

  it('discard loads the server value, clears pending and storage, and returns it', async () => {
    const { options, load } = makeHarness();
    load.mockResolvedValueOnce({ value: { text: 'from-server' }, revision: 5 });

    const { result } = renderHook(() => useRevisionedAutosave(options));
    act(() => result.current.enqueue({ text: 'mine' }));
    expect(localStorage.getItem('test.revisionedDraft')).toContain('mine');

    let discarded: { value: TextValue; revision: number } | null = null;
    await act(async () => { discarded = await result.current.discard(); });
    expect(discarded).toEqual({ value: { text: 'from-server' }, revision: 5 });
    expect(result.current.getRevision()).toBe(5);
    expect(result.current.status).toBe('saved');
    expect(localStorage.getItem('test.revisionedDraft')).toBeNull();
  });
});
