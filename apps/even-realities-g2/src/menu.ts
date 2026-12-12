/** Contextual-menu item ids stay stable so handlers never guess by label. */
export const MENU_ID = {
  stop: 1,
  bottom: 2,
  read: 3,
  retry: 4,
  dismiss: 5,
} as const;

export interface MenuEntry {
  id: number;
  label: string;
}

export interface MenuOptions {
  /** Read-aloud is configured on the hub. */
  speech?: boolean;
  /** Phone playback is active, so Stop must be reachable from every screen. */
  reading?: boolean;
  /** The last read used the formatter fallback. */
  retry?: boolean;
  /** The open session has an error attention item to dismiss. */
  dismissError?: boolean;
}

/**
 * The glasses contextual menu (tap then long press) is the shortcut surface for
 * the chat. Stop is always first: it is idempotent ("make it not running"), the
 * provider no-ops cleanly when nothing is running, and the confirmation screen
 * is the safety, not a state guess. Scroll-to-bottom sits below it.
 */
export function menuForScreen(
  screen: string,
  options: MenuOptions = {},
): MenuEntry[] {
  if (options.reading) {
    const entries: MenuEntry[] = [
      { id: MENU_ID.read, label: "Stop reading" },
    ];
    if (options.retry) {
      entries.push({ id: MENU_ID.retry, label: "Retry formatting" });
    }
    return entries;
  }
  if (screen !== "chat") return [];
  const entries: MenuEntry[] = [
    { id: MENU_ID.stop, label: "Stop agent" },
    { id: MENU_ID.bottom, label: "Scroll to the bottom" },
  ];
  if (options.dismissError) {
    entries.push({ id: MENU_ID.dismiss, label: "Dismiss failure" });
  }
  if (options.speech) {
    entries.push({ id: MENU_ID.read, label: "Read from here" });
    if (options.retry) {
      entries.push({ id: MENU_ID.retry, label: "Retry formatting" });
    }
  }
  return entries;
}
