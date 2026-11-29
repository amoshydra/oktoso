const LOADING_CUE_KEY = "oktoso-loading-cue";
const LOADING_INTERVAL_MS = 1_000;
const LOADING_VOLUME = 2.5;
const LOADING_PULSE = {
  hz: 392,
  duration: 0.08,
  gain: 0.8,
};

type AudioContextConstructor = new () => AudioContext;

let context: AudioContext | undefined;
let loadingTimer: ReturnType<typeof setInterval> | undefined;
let previewTimer: ReturnType<typeof setTimeout> | undefined;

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

export function isLoadingCueEnabled(): boolean {
  try {
    return window.localStorage.getItem(LOADING_CUE_KEY) !== "false";
  } catch {
    return true;
  }
}

function loadingPulse(): void {
  const current = getAudioContext();
  if (!current || current.state !== "running") return;
  const now = current.currentTime;
  const peak = Math.max(
    0.0001,
    LOADING_VOLUME * LOADING_PULSE.gain * 0.08,
  );
  const oscillator = current.createOscillator();
  const gain = current.createGain();
  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(LOADING_PULSE.hz, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peak, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(
    0.0001,
    now + LOADING_PULSE.duration,
  );
  oscillator.connect(gain);
  gain.connect(current.destination);
  oscillator.start(now);
  oscillator.stop(now + LOADING_PULSE.duration + 0.02);
}

/** A 392Hz pulse once per second while read-aloud is loading. */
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

/** Settings preview: play the loading pulse for a few seconds. */
export function previewLoadingCue(): void {
  startLoadingCue();
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => {
    stopLoadingCue();
    previewTimer = undefined;
  }, 2_600);
}
