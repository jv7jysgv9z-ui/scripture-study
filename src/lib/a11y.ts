import { useEffect, type KeyboardEvent, type RefObject } from 'react';

/** Props that make a non-button element (a list row, a heading, an SVG bar) work like a button:
 *  it can be reached with Tab, and Enter or Space runs the same action as a click. */
export function pressable(action: () => void, label?: string) {
  return {
    role: 'button',
    tabIndex: 0,
    'aria-label': label,
    onClick: action,
    onKeyDown: (e: KeyboardEvent) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        action();
      }
    },
  };
}

/** Keyboard for a list of verses that uses one Tab stop (a "roving" tab index):
 *  Up/Down (and Home/End) move to the neighbouring verse and select it, Enter or Space toggles it. */
export function verseKeys(v: number, count: number, selected: boolean, select: (v: number | null) => void) {
  return (e: KeyboardEvent<HTMLElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    let to: number | null = null;
    if (e.key === 'ArrowDown') to = Math.min(count, v + 1);
    else if (e.key === 'ArrowUp') to = Math.max(1, v - 1);
    else if (e.key === 'Home') to = 1;
    else if (e.key === 'End') to = count;
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      select(selected ? null : v);
      return;
    } else return;
    e.preventDefault();
    select(to);
    const list = e.currentTarget.parentElement;
    const next = list?.querySelector<HTMLElement>(`:scope > [data-v="${to}"]`);
    next?.focus();
    next?.scrollIntoView({ block: 'nearest' });
  };
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** For a modal window: moves focus into it when it opens, keeps Tab and Shift+Tab inside it,
 *  and puts focus back where it was when it closes. */
export function useFocusTrap(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const before = document.activeElement as HTMLElement | null;
    (box.querySelector<HTMLElement>(FOCUSABLE) ?? box).focus();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (!box.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      before?.focus?.();
    };
  }, [ref]);
}
