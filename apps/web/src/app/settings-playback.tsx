import { useState } from "react";
import { checkForHeadphones, useHeadphones } from "./audio-output";
import { Icon } from "./Icon";
import { previewLoadingCue } from "@amoshydra/oktoso-read-aloud";
import {
  setAutoSpeak,
  setLoadingCue,
  useAutoSpeak,
  useLoadingCue,
} from "./playback-settings";
import { SettingsStatus } from "./settings-status";

function headphoneLabel(
  state: ReturnType<typeof useHeadphones>,
): string {
  if (state.status === "detected") {
    return `Headphones connected${state.label ? ` · ${state.label}` : ""}`;
  }
  if (state.status === "none") return "No headphones detected.";
  if (state.status === "unknown") {
    return "Device names are hidden. Check devices to grant microphone access.";
  }
  return "This browser cannot list audio devices.";
}

export function PlaybackSettingsPanel() {
  const autoSpeak = useAutoSpeak();
  const loadingCue = useLoadingCue();
  const headphones = useHeadphones();
  const [checking, setChecking] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string>();
  const unsupported = headphones.status === "unsupported";

  const check = async () => {
    setChecking(true);
    setError(undefined);
    try {
      const result = await checkForHeadphones();
      if (result.status === "unknown") {
        setError(
          "The browser did not expose device names. Headphone detection is unavailable.",
        );
      }
    } catch {
      setError("Unable to check audio devices.");
    } finally {
      setChecking(false);
    }
  };

  return (
    <article className="panel settings-playback">
      <div className="panel-head">
        <div>
          <h2>Read-aloud playback</h2>
          <p>Device-local playback options. The hub owns the speech endpoint and key.</p>
        </div>
        <span className="mode-badge">this device</span>
      </div>
      <label className="check-field">
        <input
          type="checkbox"
          checked={autoSpeak}
          disabled={unsupported}
          onChange={(event) => {
            setAutoSpeak(event.currentTarget.checked);
            setSaved(true);
          }}
        />
        <span>
          Auto-speak new replies when headphones are connected
          <span className="form-note">
            Visible session only, after a turn finishes; the tab must be visible.
          </span>
        </span>
      </label>
      <label className="check-field">
        <input
          type="checkbox"
          checked={loadingCue}
          onChange={(event) => {
            setLoadingCue(event.currentTarget.checked);
            setSaved(true);
          }}
        />
        <span>
          Play a loading pulse while audio is being prepared
          <span className="form-note">
            392Hz once per second after 350ms; stops when audio starts.
          </span>
        </span>
      </label>
      <div className="playback-status" data-status={headphones.status}>
        <Icon name="headphones" size={16} />
        <span>{headphoneLabel(headphones)}</span>
      </div>
      <div className="form-actions">
        <SettingsStatus
          notice={saved ? "Saved in this browser." : undefined}
        />
        <button
          className="btn small"
          type="button"
          onClick={previewLoadingCue}
        >
          Preview loading pulse
        </button>
        <button
          className="btn small"
          type="button"
          disabled={checking || unsupported}
          onClick={() => void check()}
        >
          {checking ? "Checking…" : "Check for headphones"}
        </button>
      </div>
      {error ? (
        <p className="form-note form-error" role="alert">
          {error}
        </p>
      ) : null}
      <p className="form-note">
        Saved in this browser. Headphone checks use microphone permission only
        to read device labels; without output labels the system audio route
        decides playback.
      </p>
    </article>
  );
}
