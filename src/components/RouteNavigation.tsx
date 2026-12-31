import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

interface Entry { key: string; pathname: string; hash: string }

function visible(element: HTMLElement): boolean {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true' || window.getComputedStyle(current).display === 'none') return false;
  }
  return true;
}

function fragmentTarget(hash: string): HTMLElement | null {
  if (!hash) return null;
  const raw = hash.slice(1);
  let id = raw;
  try { id = decodeURIComponent(raw); } catch { /* Keep malformed fragments literal. */ }
  const target = document.getElementById(id);
  return target && visible(target) ? target : null;
}

function focus(element: HTMLElement) {
  if (!element.hasAttribute('tabindex') && element.tabIndex < 0) element.setAttribute('tabindex', '-1');
  element.focus({ preventScroll: true });
}

function openDialog(main: HTMLElement): HTMLElement | undefined {
  return [...main.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')].find(visible);
}

function routeTarget(main: HTMLElement): HTMLElement | 'dialog' | null {
  if ([...main.querySelectorAll<HTMLElement>('.workspace-loading:not(.workspace-loading-error)')].some(visible)) return null;
  if (openDialog(main)) return 'dialog';
  return [...main.querySelectorAll<HTMLElement>('h1')].find(visible) ?? (main.childElementCount ? main : null);
}

function scrollTo(top: number) {
  window.scrollTo({ top, left: 0, behavior: 'instant' });
}

/** Coordinate fragment scrolling, route focus and browser-history scroll restoration. */
export function RouteNavigation() {
  const { key, pathname, hash } = useLocation();
  const navigationType = useNavigationType();
  const previous = useRef<Entry | undefined>(undefined);
  const positions = useRef(new Map<string, number>());

  useEffect(() => {
    const prior = previous.current;
    const pathChanged = Boolean(prior && prior.pathname !== pathname);
    const hashChanged = Boolean(prior && prior.hash !== hash);
    const sameRouteNavigation = Boolean(prior && prior.key !== key && !pathChanged && navigationType !== 'POP' && (!hashChanged || !hash));
    previous.current = { key, pathname, hash };

    const remember = () => { positions.current.set(key, window.scrollY); };
    window.addEventListener('scroll', remember, { passive: true });
    // Capture before a link navigates, including when scrolling was just performed by keyboard or a test driver.
    window.addEventListener('click', remember, true);

    if (!hash && (pathChanged || sameRouteNavigation || (hashChanged && navigationType === 'POP'))) {
      scrollTo(navigationType === 'POP' ? positions.current.get(key) ?? 0 : 0);
    }

    const main = document.getElementById('main-content');
    if (!main || (!hash && !pathChanged && !sameRouteNavigation)) {
      return () => {
        window.removeEventListener('scroll', remember);
        window.removeEventListener('click', remember, true);
      };
    }

    let frame = 0;
    let routeFocused = false;
    let fragmentHandled = false;
    let observer: MutationObserver | undefined;

    function attempt() {
      frame = 0;
      if (!main) return;
      if (hash && !fragmentHandled) {
        const target = fragmentTarget(hash);
        if (target) {
          fragmentHandled = true;
          const dialog = openDialog(main);
          if (!dialog || dialog.contains(target)) {
            focus(target);
            const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
            target.scrollIntoView?.({ block: 'start', behavior: !prior || pathChanged || reduced ? 'instant' : 'smooth' });
          }
          observer?.disconnect();
          return;
        }
      }

      if ((pathChanged || sameRouteNavigation) && !routeFocused) {
        const target = routeTarget(main);
        if (target) {
          routeFocused = true;
          if (target !== 'dialog') {
            const active = document.activeElement;
            const fromAuth = prior?.pathname === '/login' || prior?.pathname === '/signup';
            if (active !== main || !fromAuth) {
              if (!(active instanceof HTMLElement && active !== main && main.contains(active))) focus(target);
            }
          }
          if (!hash) observer?.disconnect();
        }
      }
    }

    function schedule() {
      if (!frame) frame = window.requestAnimationFrame(attempt);
    }

    if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(schedule);
      observer.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class', 'style'] });
    }
    schedule();

    return () => {
      window.removeEventListener('scroll', remember);
      window.removeEventListener('click', remember, true);
      observer?.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [hash, key, navigationType, pathname]);

  return null;
}
