import type { Attention } from "@amoshydra/oktoso-contracts";

export type SoundCue = "attention" | "complete" | "error" | "sent";

export interface SoundCueSettings {
  enabled: boolean;
  /** 0..1; the UI exposes soft, medium, and loud. */
  volume: number;
  cues: Record<SoundCue, boolean>;
}

export const SOUND_CUES: SoundCue[] = [
  "attention",
  "complete",
  "error",
  "sent",
];

const STORAGE_KEY = "oktoso-sound-cues";

const DEFAULT_SETTINGS: SoundCueSettings = {
  enabled: true,
  volume: 0.6,
  cues: {
    attention: true,
    complete: true,
    error: true,
    // A tick on every send is the easiest cue to regret; keep it opt-in.
    sent: false,
  },
};

export function defaultSoundCueSettings(): SoundCueSettings {
  return {
    enabled: DEFAULT_SETTINGS.enabled,
    volume: DEFAULT_SETTINGS.volume,
    cues: { ...DEFAULT_SETTINGS.cues },
  };
}

export function normalizeSoundCueSettings(value: unknown): SoundCueSettings {
  const raw =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  const rawCues =
    raw.cues && typeof raw.cues === "object"
      ? (raw.cues as Record<string, unknown>)
      : {};
  const cues = {} as Record<SoundCue, boolean>;
  for (const cue of SOUND_CUES) {
    cues[cue] =
      typeof rawCues[cue] === "boolean"
        ? (rawCues[cue] as boolean)
        : DEFAULT_SETTINGS.cues[cue];
  }
  return {
    enabled:
      typeof raw.enabled === "boolean"
        ? raw.enabled
        : DEFAULT_SETTINGS.enabled,
    volume:
      typeof raw.volume === "number" && Number.isFinite(raw.volume)
        ? Math.min(1, Math.max(0, raw.volume))
        : DEFAULT_SETTINGS.volume,
    cues,
  };
}

export function readSoundCueSettings(): SoundCueSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return normalizeSoundCueSettings(raw ? JSON.parse(raw) : undefined);
  } catch {
    return defaultSoundCueSettings();
  }
}

export function writeSoundCueSettings(settings: SoundCueSettings): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(normalizeSoundCueSettings(settings)),
    );
  } catch {
    // A blocked storage write must not break the settings screen.
  }
}

/**
 * Classify the attention snapshot into at most one cue.
 *
 * The first snapshot after sign-in is a baseline and must be passed with an
 * empty set by the caller, which then ignores the returned cue. Later snapshots
 * compare IDs so a refresh of the same item never re-cues.
 */
export function newAttentionCue(
  seen: ReadonlySet<string>,
  items: ReadonlyArray<Pick<Attention, "id" | "type" | "priority">>,
  approvalIDs: ReadonlyArray<string>,
): { cue?: SoundCue; seen: Set<string> } {
  const next = new Set(items.map((item) => item.id));
  for (const id of approvalIDs) next.add(`approval:${id}`);

  const isFresh = (id: string) => !seen.has(id);
  const freshApproval = approvalIDs.some((id) =>
    isFresh(`approval:${id}`),
  );
  const freshBlocking = items.some(
    (item) => item.priority === "blocking" && isFresh(item.id),
  );
  const freshError = items.some(
    (item) => item.type === "error" && isFresh(item.id),
  );
  const freshUnread = items.some(
    (item) => item.type === "unread" && isFresh(item.id),
  );

  const cue: SoundCue | undefined =
    freshApproval || freshBlocking
      ? "attention"
      : freshError
        ? "error"
        : freshUnread
          ? "complete"
          : undefined;
  return { cue, seen: next };
}

interface Tone {
  at: number;
  hz: number;
  duration: number;
  type: OscillatorType;
  gain: number;
}

const TONES: Record<SoundCue, Tone[]> = {
  attention: [
    { at: 0, hz: 659.25, duration: 0.14, type: "triangle", gain: 1 },
    { at: 0.14, hz: 880, duration: 0.18, type: "triangle", gain: 0.9 },
  ],
  complete: [
    { at: 0, hz: 523.25, duration: 0.12, type: "sine", gain: 0.8 },
    { at: 0.11, hz: 659.25, duration: 0.18, type: "sine", gain: 0.7 },
  ],
  error: [
    { at: 0, hz: 220, duration: 0.16, type: "triangle", gain: 0.9 },
    { at: 0.16, hz: 164.81, duration: 0.22, type: "triangle", gain: 0.8 },
  ],
  sent: [{ at: 0, hz: 880, duration: 0.045, type: "sine", gain: 0.5 }],
};

const LOADING_PULSE: Tone[] = [
  { at: 0, hz: 392, duration: 0.08, type: "sine", gain: 0.8 },
];
// The speech output measures around -26 dB mean / -8 dB peak. A short
// 392 Hz pulse needs a higher peak than a notification cue to sit at the same
// perceived level; 2.5 yields a ~0.16 peak through the existing envelope.
const LOADING_VOLUME = 2.5;
const LOADING_INTERVAL_MS = 1_000;

type AudioContextConstructor = new () => AudioContext;

let context: AudioContext | undefined;
let loadingTimer: ReturnType<typeof setInterval> | undefined;

function audioContextConstructor(): AudioContextConstructor | undefined {
  if (typeof window === "undefined") return undefined;
  const candidate =
    window.AudioContext ??
    (
      window as Window & {
        webkitAudioContext?: AudioContextConstructor;
      }
    ).webkitAudioContext;
  return candidate as AudioContextConstructor | undefined;
}

function getAudioContext(): AudioContext | undefined {
  if (context) return context;
  const Constructor = audioContextConstructor();
  if (!Constructor) return undefined;
  try {
    context = new Constructor();
  } catch {
    return undefined;
  }
  return context;
}

/** Call from a pointer/key gesture so later event-driven cues can play. */
export function unlockSoundCues(): void {
  const current = getAudioContext();
  if (current?.state === "suspended") {
    void current.resume().catch(() => undefined);
  }
}

/**
 * Install the one-time gesture unlock. Returns a cleanup for the app effect.
 */
export function installSoundUnlock(): () => void {
  if (typeof window === "undefined") return () => {};
  const unlock = () => {
    unlockSoundCues();
    window.removeEventListener("pointerdown", unlock, true);
    window.removeEventListener("keydown", unlock, true);
  };
  window.addEventListener("pointerdown", unlock, true);
  window.addEventListener("keydown", unlock, true);
  return () => {
    window.removeEventListener("pointerdown", unlock, true);
    window.removeEventListener("keydown", unlock, true);
  };
}

function scheduleTones(tones: Tone[], volume: number): void {
  const current = getAudioContext();
  if (!current || current.state !== "running") return;
  const now = current.currentTime;
  for (const tone of tones) {
    const start = now + tone.at;
    const peak = Math.max(0.0001, volume * tone.gain * 0.08);
    const oscillator = current.createOscillator();
    const gain = current.createGain();
    oscillator.type = tone.type;
    oscillator.frequency.setValueAtTime(tone.hz, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(
      0.0001,
      start + tone.duration,
    );
    oscillator.connect(gain);
    gain.connect(current.destination);
    oscillator.start(start);
    oscillator.stop(start + tone.duration + 0.02);
  }
}

function schedule(cue: SoundCue, settings: SoundCueSettings): void {
  scheduleTones(TONES[cue], settings.volume);
}

function loadingPulse(): void {
  scheduleTones(LOADING_PULSE, LOADING_VOLUME);
}

/** A quiet, once-per-second pulse while the next TTS part is buffering. */
export function startLoadingCue(): void {
  if (loadingTimer) return;
  const current = getAudioContext();
  if (!current) return;
  if (current.state === "suspended") {
    void current
      .resume()
      .then(() => loadingPulse())
      .catch(() => undefined);
  } else {
    loadingPulse();
  }
  loadingTimer = setInterval(loadingPulse, LOADING_INTERVAL_MS);
}

export function stopLoadingCue(): void {
  if (!loadingTimer) return;
  clearInterval(loadingTimer);
  loadingTimer = undefined;
}

let previewTimer: ReturnType<typeof setTimeout> | undefined;

/** Settings preview: play the loading pulse for a few seconds. */
export function previewLoadingCue(): void {
  startLoadingCue();
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => {
    stopLoadingCue();
    previewTimer = undefined;
  }, 2_600);
}

export function playSoundCue(
  cue: SoundCue,
  settings: SoundCueSettings = readSoundCueSettings(),
): void {
  if (!settings.enabled || !settings.cues[cue] || settings.volume <= 0) {
    return;
  }
  // Web Push covers background tabs; a hidden tab must stay silent.
  if (
    typeof document !== "undefined" &&
    document.visibilityState !== "visible"
  ) {
    return;
  }
  const current = getAudioContext();
  if (!current) return;
  if (current.state === "suspended") {
    void current
      .resume()
      .then(() => schedule(cue, settings))
      .catch(() => undefined);
    return;
  }
  schedule(cue, settings);
}

/** Settings preview: play even while the master switch is off. */
export function previewSoundCue(
  cue: SoundCue,
  settings: SoundCueSettings,
): void {
  playSoundCue(cue, {
    ...settings,
    enabled: true,
    cues: { ...settings.cues, [cue]: true },
  });
}
