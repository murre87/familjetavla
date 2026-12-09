import { useEffect, useRef, type RefObject } from "react";

/**
 * The board's sheets are modal dialogs, so they behave like one for a keyboard
 * or a screen reader too – not just for a finger on the backdrop:
 *
 *   const dialogRef = useDialog(onClose);
 *   <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="…">
 *
 * - Escape closes (only the topmost sheet, when one sheet opens another).
 * - Tab / Shift+Tab cycle inside the sheet instead of wandering off behind it.
 * - Focus starts on the sheet itself, so its label is read out and no button
 *   (least of all a destructive one) is armed for Enter – unless something
 *   inside already took focus with autoFocus, which is left alone.
 * - Closing gives focus back to whatever opened the sheet.
 *
 * For a sheet that is part of a bigger component instead of its own, pass
 * whether it is open: useDialog(() => setAsking(null), asking !== null).
 */

/** Everything Tab can land on. Filtered further by isTabbable. */
export const FOCUSABLE =
  'a[href], button, input:not([type="hidden"]), select, textarea, summary, [contenteditable]:not([contenteditable="false"]), [tabindex]';

interface TabbableLike {
  tabIndex: number;
  disabled?: boolean;
  hidden?: boolean;
  getClientRects: () => { length: number };
  closest: (selector: string) => unknown;
  checkVisibility?: (options?: { checkVisibilityCSS?: boolean }) => boolean;
}

/** Can Tab land on this element right now? (Not disabled, not hidden, on screen.) */
export function isTabbable(el: TabbableLike): boolean {
  if (el.disabled || el.hidden || el.tabIndex < 0) return false;
  if (el.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
  // Older iPads have no checkVisibility; the rectangle check covers them.
  if (el.checkVisibility && !el.checkVisibility({ checkVisibilityCSS: true })) return false;
  return el.getClientRects().length > 0;
}

export function tabbablesIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(isTabbable);
}

/**
 * Where Tab should be sent to keep it inside the sheet, or null to let the
 * browser move focus as usual (it is already on its way within the sheet).
 */
export function trapTarget<T>(tabbables: T[], active: T | null, shiftKey: boolean): T | null {
  if (!tabbables.length) return null;
  const first = tabbables[0]!;
  const last = tabbables[tabbables.length - 1]!;
  if (active === first && shiftKey) return last;
  if (active === last && !shiftKey) return first;
  if (active === null || !tabbables.includes(active)) return shiftKey ? last : first;
  return null;
}

/**
 * The last few elements that had focus, newest first. The opener of a sheet
 * cannot just be read from document.activeElement when the sheet opens: an
 * autoFocus inside the sheet has already taken focus by then, and a tap or a
 * long press may not have focused the opener at all. The newest element in
 * this list that is not inside the sheet is the one to hand focus back to
 * (for a sheet opened from another sheet, that is a button in the first one).
 */
const focusHistory: HTMLElement[] = [];
if (typeof document !== "undefined") {
  document.addEventListener(
    "focusin",
    (e) => {
      const el = e.target;
      if (!(el instanceof HTMLElement)) return;
      const at = focusHistory.indexOf(el);
      if (at >= 0) focusHistory.splice(at, 1);
      focusHistory.unshift(el);
      focusHistory.length = Math.min(focusHistory.length, 8);
    },
    true,
  );
}

/** Open sheets, in the order they opened: only the last one answers keys. */
const openSheets: object[] = [];

export function useDialog<T extends HTMLElement = HTMLDivElement>(onClose: () => void, open = true): RefObject<T | null> {
  const ref = useRef<T>(null);
  // The sheet closes through the latest onClose, without re-running the
  // open/close effect (which would steal and hand back focus) on every render.
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!open) return;
    const sheet = ref.current;
    if (!sheet) return;
    const token = {};
    openSheets.push(token);
    const opener =
      focusHistory.find((el) => el.isConnected && !sheet.contains(el)) ??
      (document.activeElement instanceof HTMLElement && !sheet.contains(document.activeElement) ? document.activeElement : null);
    // autoFocus inside the sheet has already run: that choice stands.
    if (!sheet.contains(document.activeElement)) sheet.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (openSheets[openSheets.length - 1] !== token || e.defaultPrevented || e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close.current();
      } else if (e.key === "Tab" && !e.altKey && !e.metaKey && !e.ctrlKey) {
        const tabbables = tabbablesIn(sheet);
        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const target = trapTarget(tabbables, active && sheet.contains(active) ? active : null, e.shiftKey);
        if (target || !tabbables.length) {
          e.preventDefault();
          (target ?? sheet).focus({ preventScroll: true });
        }
      }
    };
    // Capture, so Escape closes the sheet instead of also cancelling whatever
    // is behind it (arranging the home screen, for one).
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      const at = openSheets.indexOf(token);
      if (at >= 0) openSheets.splice(at, 1);
      // Hand focus back – unless it has deliberately moved somewhere else
      // already (navigating away, another sheet taking over).
      const active = document.activeElement;
      if (opener?.isConnected && (!active || active === document.body || sheet.contains(active))) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [open]);

  return ref;
}
