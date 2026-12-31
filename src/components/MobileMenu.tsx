import { useEffect, useRef, useState, type MouseEvent, type RefObject } from 'react';

const MOBILE_QUERY = '(max-width: 900px)';

/** Shared disclosure behavior for the public headers; desktop navigation stays unchanged. */
export function useMobileMenu() {
  const [open, setOpen] = useState(false);
  const [mobile, setMobile] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(MOBILE_QUERY);
    const sync = () => {
      setMobile(query.matches);
      if (!query.matches) {
        setOpen(false);
        if (document.activeElement === buttonRef.current) navRef.current?.querySelector<HTMLAnchorElement>('a')?.focus({ preventScroll: true });
      }
    };
    sync();
    if (query.addEventListener) query.addEventListener('change', sync);
    else query.addListener(sync);
    return () => {
      if (query.removeEventListener) query.removeEventListener('change', sync);
      else query.removeListener(sync);
    };
  }, []);

  useEffect(() => {
    if (!open || !mobile) return;
    navRef.current?.querySelector<HTMLAnchorElement>('a')?.focus({ preventScroll: true });
    const outside = (target: EventTarget | null) => target instanceof Node && !navRef.current?.contains(target) && !buttonRef.current?.contains(target);
    const pointer = (event: PointerEvent) => { if (outside(event.target)) setOpen(false); };
    const focus = (event: FocusEvent) => { if (outside(event.target)) setOpen(false); };
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      buttonRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', pointer);
    document.addEventListener('focusin', focus);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', pointer);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('keydown', key);
    };
  }, [mobile, open]);

  const closeOnLink = (event: MouseEvent<HTMLElement>) => {
    if (event.target instanceof Element && event.target.closest('a')) setOpen(false);
  };

  return { open, mobile, buttonRef, navRef, toggle: () => setOpen((value) => !value), closeOnLink };
}

export function MobileMenuButton({ controls, open, buttonRef, onClick }: { controls: string; open: boolean; buttonRef: RefObject<HTMLButtonElement | null>; onClick: () => void }) {
  return (
    <button ref={buttonRef} type="button" className="workspace-mobile-menu-toggle" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} aria-controls={controls} onClick={onClick}>
      <span className="workspace-mobile-menu-icon" aria-hidden="true"><i /><i /><i /></span>
    </button>
  );
}
