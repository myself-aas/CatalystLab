import { afterEach, describe, expect, it, vi } from 'vitest';
import { dialogFocusables, trapDialogFocus } from '@/pages/dialogFocus';

let cleanup: (() => void) | undefined;

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  document.body.innerHTML = '';
});

function key(target: HTMLElement, value: string, shiftKey = false) {
  const event = new KeyboardEvent('keydown', { key: value, shiftKey, bubbles: true, cancelable: true, composed: true });
  target.dispatchEvent(event);
  return event;
}

function fixture() {
  document.body.innerHTML = '<button id="trigger">Open</button><section id="dialog" tabindex="-1"><button id="close">Close</button><md-outlined-text-field id="field"></md-outlined-text-field><button id="disabled" disabled>Disabled</button><a id="hidden" href="#hidden" hidden>Hidden</a><a id="last" href="#last">Last</a></section><button id="outside">Outside</button>';
  const dialog = document.querySelector<HTMLElement>('#dialog')!;
  const trigger = document.querySelector<HTMLElement>('#trigger')!;
  const close = document.querySelector<HTMLElement>('#close')!;
  const field = document.querySelector<HTMLElement>('#field')!;
  const last = document.querySelector<HTMLElement>('#last')!;
  return { dialog, trigger, close, field, last };
}

describe('dialog focus management', () => {
  it('wraps Tab and Shift+Tab and restores the previous focus', () => {
    const { dialog, trigger, close, last } = fixture();
    trigger.focus();
    cleanup = trapDialogFocus(dialog, close, vi.fn());
    expect(close).toHaveFocus();
    expect(key(close, 'Tab', true).defaultPrevented).toBe(true);
    expect(last).toHaveFocus();
    expect(key(last, 'Tab').defaultPrevented).toBe(true);
    expect(close).toHaveFocus();
    cleanup();
    cleanup = undefined;
    expect(trigger).toHaveFocus();
  });

  it('includes Material hosts but skips disabled and hidden controls', () => {
    const { dialog, close, field, last } = fixture();
    expect(field.tabIndex).toBe(-1);
    expect(dialogFocusables(dialog)).toEqual([close, field, last]);
    (field as HTMLElement & { disabled: boolean }).disabled = true;
    expect(dialogFocusables(dialog)).toEqual([close, last]);
  });

  it('brings outside focus back in and handles Escape', () => {
    const { dialog, close } = fixture();
    const outside = document.querySelector<HTMLElement>('#outside')!;
    const onEscape = vi.fn();
    cleanup = trapDialogFocus(dialog, close, onEscape);
    outside.focus();
    expect(key(outside, 'Tab').defaultPrevented).toBe(true);
    expect(close).toHaveFocus();
    expect(key(close, 'Escape').defaultPrevented).toBe(true);
    expect(onEscape).toHaveBeenCalledOnce();
  });
});
