const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), video[controls], audio[controls], [tabindex]:not([tabindex="-1"])';

/**
 * True when a modal `<dialog>` is open, optionally ignoring `owner`.
 *
 * Escape shortcuts outside the top layer use this so closing a nested viewer
 * does not also dismiss the inline surface or dock behind it.
 */
export function hasOpenModalDialog(except?: Element | null): boolean {
  return Array.from(
    document.querySelectorAll<HTMLDialogElement>("dialog[open]"),
  ).some((dialog) => dialog !== except && dialog.matches(":modal"));
}

/**
 * Keep Tab inside a modal surface. If focus has escaped the surface, the next
 * Tab re-enters it instead of walking the page behind the scrim.
 */
export function trapTabKey(event: KeyboardEvent, root: HTMLElement | null): void {
  if (event.key !== "Tab" || !root) return;
  const focusable = Array.from(
    root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter((node) => node.getClientRects().length > 0);
  if (focusable.length === 0) return;
  const first = focusable[0]!;
  const last = focusable[focusable.length - 1]!;
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !root.contains(active)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
    return;
  }
  if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}
