import type { ReactNode } from "react";

export type IconName =
  | "activity"
  | "inbox"
  | "message"
  | "search"
  | "server"
  | "sliders"
  | "arrow-left"
  | "arrow-up"
  | "arrow-down"
  | "ellipsis"
  | "sun"
  | "moon"
  | "x"
  | "chevron-left"
  | "chevron-right"
  | "chevron-down"
  | "terminal"
  | "code"
  | "file"
  | "file-plus"
  | "folder"
  | "pencil"
  | "globe"
  | "bot"
  | "fork"
  | "subagent"
  | "image"
  | "layers"
  | "bulb"
  | "brain"
  | "eye"
  | "paperclip"
  | "mic"
  | "undo"
  | "copy"
  | "download"
  | "lock"
  | "check"
  | "plus"
  | "minus"
  | "expand"
  | "fit"
  | "stop"
  | "play"
  | "pause"
  | "headphones"
  | "alert-triangle";

const PATHS: Record<IconName, ReactNode> = {
  activity: <path d="M3 12h4l2.5-7 4 14 2.5-7H21" />,
  inbox: (
    <>
      <path d="M4 13V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7" />
      <path d="M4 13h4l2 3h4l2-3h4v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-5Z" />
    </>
  ),
  message: (
    <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z" />
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  server: (
    <>
      <rect x="4" y="4" width="16" height="6" rx="1.5" />
      <rect x="4" y="14" width="16" height="6" rx="1.5" />
      <path d="M8 7h.01M8 17h.01" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 7h4m4 0h8M4 17h10m4 0h2" />
      <circle cx="10" cy="7" r="2" />
      <circle cx="16" cy="17" r="2" />
    </>
  ),
  "arrow-left": <path d="M19 12H5m7 7-7-7 7-7" />,
  "arrow-up": <path d="M12 19V5m-7 7 7-7 7 7" />,
  "arrow-down": <path d="M12 5v14m7-7-7 7-7-7" />,
  ellipsis: (
    <>
      <circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" />
    </>
  ),
  moon: <path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79Z" />,
  x: <path d="M18 6 6 18M6 6l12 12" />,
  "chevron-left": <path d="m15 18-6-6 6-6" />,
  "chevron-right": <path d="m9 18 6-6-6-6" />,
  "chevron-down": <path d="m6 9 6 6 6-6" />,
  terminal: (
    <>
      <path d="M4 6h16v13H4z" />
      <path d="M8 11l2 2-2 2" />
      <path d="M13 15h3" />
    </>
  ),
  code: (
    <>
      <path d="M9 8l-4 4 4 4" />
      <path d="M15 8l4 4-4 4" />
      <path d="M13 5l-2 14" />
    </>
  ),
  file: (
    <>
      <path d="M7 3h7l4 4v14H7z" />
      <path d="M14 3v4h4" />
      <path d="M10 12h6M10 16h6" />
    </>
  ),
  "file-plus": (
    <>
      <path d="M7 3h7l4 4v14H7z" />
      <path d="M14 3v4h4" />
      <path d="M12 12v5M9.5 14.5h5" />
    </>
  ),
  folder: (
    <path d="M3 7a1 1 0 0 1 1-1h4l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7Z" />
  ),
  pencil: (
    <>
      <path d="M4 20h4L18 10l-4-4L4 16z" />
      <path d="M13 7l4 4" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M4 12h16M12 4a14 14 0 0 1 0 16 14 14 0 0 1 0-16" />
    </>
  ),
  bot: (
    <>
      <rect x="4" y="8" width="16" height="11" rx="3" />
      <path d="M12 4v4" />
      <circle cx="12" cy="3.4" r="1" />
      <path d="M9 13h.01M15 13h.01M9.5 16h5" />
    </>
  ),
  fork: (
    <>
      <circle cx="7" cy="5" r="2.1" />
      <circle cx="7" cy="19" r="2.1" />
      <circle cx="17" cy="9" r="2.1" />
      <path d="M7 7.1v9.8M17 11.1v2.9a4 4 0 0 1-4 4H9" />
    </>
  ),
  subagent: (
    <>
      <rect x="6" y="8.4" width="12" height="10" rx="2.4" />
      <path d="M12 8.4V5.6" />
      <circle cx="12" cy="4.4" r="1.6" />
      <path d="M9.4 13.2h.01M14.6 13.2h.01" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="8.5" cy="10" r="1.5" />
      <path d="M21 15l-5-4-6 6" />
    </>
  ),
  layers: (
    <>
      <path d="M12 4 3 9l9 5 9-5-9-5z" />
      <path d="M3 14l9 5 9-5" />
    </>
  ),
  bulb: (
    <>
      <path d="M12 3a5 5 0 0 0-3 9v2h6v-2a5 5 0 0 0-3-9z" />
      <path d="M10 18h4M10.5 21h3" />
    </>
  ),
  brain: (
    <>
      <path d="M12 5.5a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0-1.5 5.6A3 3 0 0 0 7 16.8a3 3 0 0 0 5 2.7V5.5Z" />
      <path d="M12 5.5a3 3 0 0 1 3-3 3 3 0 0 1 3 3 3 3 0 0 1 1.5 5.6A3 3 0 0 1 17 16.8a3 3 0 0 1-5 2.7" />
      <path d="M9 9h3M15 9h-3M9 13.5h3M15 13.5h-3" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12s3.5-7 9.5-7 9.5 7 9.5 7-3.5 7-9.5 7S2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  paperclip: (
    <path d="M21.4 11.6 12.6 20.4a5 5 0 0 1-7.1-7.1l8.5-8.5a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-2.8-2.8l7.8-7.8" />
  ),
  mic: (
    <>
      <rect x="9" y="2" width="6" height="12" rx="3" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3" />
    </>
  ),
  undo: (
    <>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </>
  ),
  stop: (
    <rect x="6" y="6" width="12" height="12" rx="2" />
  ),
  download: <path d="M12 4v10m-4-4 4 4 4-4M4 19h16" />,
  lock: (
    <>
      <rect x="4.5" y="10" width="15" height="10" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </>
  ),
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </>
  ),
  check: <path d="m5 12 4 4L19 6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  expand: (
    <>
      <path d="M9 4H4v5" />
      <path d="M15 4h5v5" />
      <path d="M15 20h5v-5" />
      <path d="M9 20H4v-5" />
    </>
  ),
  fit: (
    <>
      <path d="M9 4v5H4" />
      <path d="M15 4v5h5" />
      <path d="M15 20v-5h5" />
      <path d="M9 20v-5H4" />
    </>
  ),
  play: <path d="M8 5v14l11-7z" fill="currentColor" stroke="none" />,
  pause: (
    <>
      <rect x="7" y="5" width="3.5" height="14" rx="1" fill="currentColor" stroke="none" />
      <rect x="13.5" y="5" width="3.5" height="14" rx="1" fill="currentColor" stroke="none" />
    </>
  ),
  headphones: (
    <>
      <path d="M4 14v-2a8 8 0 0 1 16 0v2" />
      <path d="M4 14h3v6H5a1 1 0 0 1-1-1v-5Z" />
      <path d="M20 14h-3v6h2a1 1 0 0 0 1-1v-5Z" />
    </>
  ),
  "alert-triangle": (
    <>
      <path d="M12 4 2.8 20h18.4L12 4Z" />
      <path d="M12 10v4M12 17h.01" />
    </>
  ),
};

export function Icon({
  name,
  size = 18,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
