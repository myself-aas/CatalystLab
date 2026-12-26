const MATERIAL_CONTROLS = 'md-outlined-text-field, md-filled-text-field, md-filled-button, md-outlined-button, md-text-button, md-icon-button';
const FOCUSABLE = `a[href], button, input:not([type="hidden"]), select, textarea, [tabindex], ${MATERIAL_CONTROLS}`;

function isDisabled(element: HTMLElement): boolean {
  return element.matches(':disabled') || element.hasAttribute('disabled') || (element as HTMLElement & { disabled?: boolean }).disabled === true || element.getAttribute('aria-disabled') === 'true';
}

function isAvailable(element: HTMLElement): boolean {
  const style = getComputedStyle(element);
  return !isDisabled(element) && !element.closest('[hidden], [inert], [aria-hidden="true"]') && style.display !== 'none' && style.visibility !== 'hidden';
}

export function dialogFocusables(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((element) => {
    if (!isAvailable(element)) return false;
    return element.matches(MATERIAL_CONTROLS) || element.tabIndex >= 0;
  });
}

function containsFocus(container: HTMLElement, element: Element | null): boolean {
  return element !== null && (container.contains(element) || [...container.querySelectorAll<HTMLElement>(MATERIAL_CONTROLS)].some((host) => host.shadowRoot?.contains(element)));
}

/** Trap native and Material controls without adding tab stops to custom-element hosts. */
export function trapDialogFocus(container: HTMLElement, initialFocus: HTMLElement | null, onEscape: () => void): () => void {
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  (initialFocus ?? dialogFocusables(container)[0] ?? container).focus();

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onEscape();
      return;
    }
    if (event.key !== 'Tab') return;
    const controls = dialogFocusables(container);
    if (!controls.length) {
      event.preventDefault();
      container.focus();
      return;
    }
    const active = document.activeElement;
    const index = controls.findIndex((control) => control === active || control.shadowRoot?.contains(active));
    if (index < 0 || !containsFocus(container, active)) {
      event.preventDefault();
      (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
    } else if (event.shiftKey && index === 0) {
      event.preventDefault();
      controls.at(-1)?.focus();
    } else if (!event.shiftKey && index === controls.length - 1) {
      event.preventDefault();
      controls[0]?.focus();
    }
  }

  document.addEventListener('keydown', handleKeyDown, true);
  return () => {
    document.removeEventListener('keydown', handleKeyDown, true);
    if (previousFocus?.isConnected && previousFocus !== document.body && !container.contains(previousFocus)) previousFocus.focus();
  };
}
