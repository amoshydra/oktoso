/** Contextual-menu item ids stay stable so handlers never guess by label. */
export const MENU_ID = {
  stop: 1,
  bottom: 2,
  read: 3,
  retry: 4,
  dismiss: 5,
  reload: 6,
  images: 7,
  fitImage: 8,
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
  /** Number of images in the open transcript; 0 hides the viewer entry. */
  images?: number;
  /** Current mode of the full-screen image viewer. */
  imageFit?: "fit" | "width";
  /** Whether the open image is tall enough to fit width and pan. */
  imageCanFitWidth?: boolean;
}

function imageEntries(options: MenuOptions): MenuEntry[] {
  const count = options.images ?? 0;
  if (count <= 0) return [];
  return [
    {
      id: MENU_ID.images,
      label: count > 1 ? `View images (${count})` : "View image",
    },
  ];
}

function imageFitEntry(options: MenuOptions): MenuEntry[] {
  if (!options.imageCanFitWidth) return [];
  return [
    {
      id: MENU_ID.fitImage,
      label: options.imageFit === "width" ? "Fit whole image" : "Fit width",
    },
  ];
}

/**
 * The glasses contextual menu (tap then long press). Every screen carries
 * `Reload app` so a newly deployed build can be loaded without navigating to
 * Settings; while reading, Stop and Retry stay ahead of it. On the chat, Stop
 * is always first: it is idempotent ("make it not running"), the provider
 * no-ops cleanly when nothing is running, and the confirmation screen is the
 * safety, not a state guess. Scroll-to-bottom sits below it.
 */
export function menuForScreen(
  screen: string,
  options: MenuOptions = {},
): MenuEntry[] {
  const reload: MenuEntry = { id: MENU_ID.reload, label: "Reload app" };
  if (options.reading) {
    const entries: MenuEntry[] = [
      { id: MENU_ID.read, label: "Stop reading" },
    ];
    if (options.retry) {
      entries.push({ id: MENU_ID.retry, label: "Retry formatting" });
    }
    entries.push(reload);
    return entries;
  }
  if (screen === "image") {
    return [...imageFitEntry(options), reload];
  }
  if (screen === "reply") {
    return [...imageEntries(options), reload];
  }
  if (screen !== "chat") return [reload];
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
  entries.push(...imageEntries(options));
  entries.push(reload);
  return entries;
}
