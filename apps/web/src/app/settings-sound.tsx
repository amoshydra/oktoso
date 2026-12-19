import { useState } from "react";
import {
  previewSoundCue,
  readSoundCueSettings,
  SOUND_CUES,
  writeSoundCueSettings,
  type SoundCue,
  type SoundCueSettings,
} from "./sound-cues";

const CUE_COPY: Record<SoundCue, { label: string; short: string }> = {
  attention: {
    label: "Needs attention",
    short: "attention",
  },
  complete: {
    label: "Reply finished",
    short: "finished",
  },
  error: {
    label: "Error",
    short: "error",
  },
  sent: {
    label: "Message sent",
    short: "sent",
  },
};

const VOLUME_LEVELS = [
  { value: "soft", label: "Soft", volume: 0.35 },
  { value: "medium", label: "Medium", volume: 0.6 },
  { value: "loud", label: "Loud", volume: 0.85 },
] as const;

type VolumeLevel = (typeof VOLUME_LEVELS)[number]["value"];

function volumeLevel(volume: number): VolumeLevel {
  if (volume >= 0.75) return "loud";
  if (volume >= 0.5) return "medium";
  return "soft";
}

/**
 * Device-local sound preferences.
 *
 * Nothing here is hub state: two browsers can have different cues, and the
 * settings survive a reload through localStorage.
 */
export function SoundSettingsPanel() {
  const [settings, setSettings] = useState<SoundCueSettings>(() =>
    readSoundCueSettings(),
  );
  const [saved, setSaved] = useState(false);

  const update = (next: SoundCueSettings) => {
    setSettings(next);
    writeSoundCueSettings(next);
    setSaved(true);
  };

  const setCue = (cue: SoundCue, enabled: boolean) => {
    update({ ...settings, cues: { ...settings.cues, [cue]: enabled } });
  };

  return (
    <section className="settings-sound">
      <article className="panel">
        <div className="panel-head">
          <div>
            <h2>Sound cues</h2>
            <p>
              Short tones for attention and background work. They are generated
              in this browser and never leave the device.
            </p>
          </div>
          <span className="mode-badge">
            {settings.enabled ? "on" : "off"}
          </span>
        </div>

        <div className="form-grid">
          <label className="check-field span-2">
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={(event) =>
                update({
                  ...settings,
                  enabled: event.currentTarget.checked,
                })
              }
            />
            <span>Enable sound cues</span>
          </label>

          {settings.enabled ? (
            <>
          <label className="form-field">
            <span>Volume</span>
            <select
              value={volumeLevel(settings.volume)}
              onChange={(event) => {
                const level = VOLUME_LEVELS.find(
                  (candidate) => candidate.value === event.currentTarget.value,
                );
                if (level) update({ ...settings, volume: level.volume });
              }}
            >
              {VOLUME_LEVELS.map((level) => (
                <option value={level.value} key={level.value}>
                  {level.label}
                </option>
              ))}
            </select>
          </label>

          {SOUND_CUES.map((cue) => (
            <label className="check-field" key={cue}>
              <input
                type="checkbox"
                checked={settings.cues[cue]}
                onChange={(event) => setCue(cue, event.currentTarget.checked)}
              />
              <span>{CUE_COPY[cue].label}</span>
            </label>
          ))}
            </>
          ) : null}
        </div>

        <p className="form-note" role="status">
          <span className={saved ? "settings-save-status saved" : "settings-save-status"}>
            {saved
              ? "Saved on this device."
              : "Changes save automatically on this device."}
          </span>{" "}
          Cues play only while this tab is visible; notifications cover
          background tabs.
        </p>

        {settings.enabled ? (
          <div className="form-actions sound-preview-actions">
            {SOUND_CUES.map((cue) => (
              <button
                className="btn small"
                type="button"
                key={cue}
                onClick={() => previewSoundCue(cue, settings)}
              >
                Preview {CUE_COPY[cue].short}
              </button>
            ))}
          </div>
        ) : null}
      </article>
    </section>
  );
}
