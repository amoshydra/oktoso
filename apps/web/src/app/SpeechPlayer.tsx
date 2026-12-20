import { useEffect, useId, useState } from "react";
import type { HubClient } from "@amoshydra/oktoso-client";
import { Icon } from "./Icon";
import {
  getSpeechAudio,
  pauseSpeech,
  playSpeech,
  resumeSpeech,
  retrySpeechFormatting,
  stopSpeech,
  toggleSpeechExpanded,
  useSpeechPlayback,
} from "./speech";

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export function SpeechPlayer(props: {
  client: HubClient;
  onOpenSession: (ref: string) => void;
}) {
  const playback = useSpeechPlayback();
  const previewId = useId();
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    const audio = getSpeechAudio();
    if (!audio) {
      setCurrentTime(0);
      setDuration(0);
      return;
    }
    const update = () => {
      setCurrentTime(audio.currentTime);
      setDuration(Number.isFinite(audio.duration) ? audio.duration : 0);
    };
    update();
    audio.addEventListener("timeupdate", update);
    audio.addEventListener("loadedmetadata", update);
    audio.addEventListener("durationchange", update);
    return () => {
      audio.removeEventListener("timeupdate", update);
      audio.removeEventListener("loadedmetadata", update);
      audio.removeEventListener("durationchange", update);
    };
  }, [playback?.generation, playback?.phase, playback?.partIndex]);

  if (!playback) return null;

  const phase = playback.phase;
  const busy =
    phase === "preparing" ||
    phase === "synthesizing" ||
    phase === "buffering" ||
    phase === "starting";
  const playLabel =
    phase === "playing"
      ? "Pause read-aloud"
      : phase === "paused"
        ? "Resume read-aloud"
        : phase === "finished"
          ? "Replay read-aloud"
          : phase === "error"
            ? "Retry read-aloud"
            : "Preparing read-aloud";
  const withinPart =
    duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;
  const progress =
    playback.partCount > 1
      ? Math.min(
          100,
          ((playback.partIndex + withinPart) / playback.partCount) * 100,
        )
      : withinPart * 100;
  const partLabel =
    playback.partCount > 1
      ? `Part ${playback.partIndex + 1}/${playback.partCount} · `
      : "";
  // Progressive MediaSource streams report an unknown duration until their
  // final bytes arrive; show elapsed time alone rather than a fake 0:00 total.
  const timeLabel =
    duration > 0
      ? `${formatTime(currentTime)} / ${formatTime(duration)}`
      : formatTime(currentTime);
  const status =
    phase === "preparing"
      ? "Preparing spoken text…"
      : phase === "synthesizing"
        ? "Generating audio…"
        : phase === "buffering"
          ? `${partLabel}···`
          : phase === "starting"
            ? "Starting audio…"
            : phase === "playing"
            ? `${partLabel}${timeLabel}`
            : phase === "paused"
              ? `Paused · ${partLabel}${timeLabel}`
              : phase === "finished"
                ? `Finished${playback.partCount > 1 ? "" : ` · ${formatTime(duration)}`}`
                : (playback.error ?? "Read-aloud failed");

  const onPlay = () => {
    if (phase === "playing") {
      pauseSpeech();
      return;
    }
    if (phase === "paused" || phase === "finished") {
      resumeSpeech();
      return;
    }
    if (phase === "error") {
      void playSpeech(props.client, {
        messageId: playback.messageId,
        sessionRef: playback.sessionRef,
        sessionTitle: playback.sessionTitle,
        text: playback.sourceText,
      });
    }
  };

  return (
    <section
      className="speech-player"
      data-phase={phase}
      aria-label="Read aloud player"
      aria-busy={busy}
    >
      <div className="speech-player-bar">
        <button
          className="icon-btn speech-player-play"
          type="button"
          aria-label={playLabel}
          disabled={busy}
          onClick={onPlay}
        >
          {busy ? (
            <span className="speech-player-spinner" aria-hidden="true" />
          ) : phase === "playing" ? (
            <Icon name="pause" size={18} />
          ) : (
            <Icon name="play" size={18} />
          )}
        </button>

        <div className="speech-player-copy">
          <button
            className="speech-player-title"
            type="button"
            onClick={() => props.onOpenSession(playback.sessionRef)}
            title={playback.sessionTitle}
          >
            {playback.sessionTitle || "Read aloud"}
          </button>
          <span className="speech-player-status" title={status}>
            {status}
          </span>
        </div>

        <div className="speech-player-actions">
          {playback.summaryFailed && !playback.expanded ? (
            <button
              className="speech-player-retry speech-player-retry-bar"
              type="button"
              aria-label="Retry formatting"
              title="Retry formatting"
              onClick={retrySpeechFormatting}
            >
              Retry
            </button>
          ) : null}
          <button
            className="speech-player-text-toggle"
            type="button"
            aria-expanded={playback.expanded}
            aria-controls={playback.expanded ? previewId : undefined}
            onClick={toggleSpeechExpanded}
          >
            {playback.expanded ? "Hide text" : "Show text"}
          </button>
          <button
            className="icon-btn speech-player-stop"
            type="button"
            aria-label="Stop read-aloud"
            onClick={stopSpeech}
          >
            <Icon name="x" size={16} />
          </button>
        </div>
        <div className="speech-player-progress" aria-hidden="true">
          <span
            data-indeterminate={busy ? "true" : undefined}
            style={busy ? undefined : { width: `${progress}%` }}
          />
        </div>
      </div>

      <span className="sr-only" role="status" aria-live="polite">
        {phase === "preparing"
          ? "Preparing spoken text"
          : phase === "synthesizing"
            ? "Generating audio"
            : phase === "buffering"
              ? "Loading the next part"
              : phase === "starting"
              ? "Starting audio"
              : phase === "playing"
                ? "Playing read-aloud"
                : phase === "paused"
                ? "Read-aloud paused"
                : phase === "finished"
                  ? "Read-aloud finished"
                  : phase === "error"
                    ? "Read-aloud failed"
                    : ""}
      </span>

      {playback.expanded ? (
        <div
          className="speech-player-preview"
          id={previewId}
          role="region"
          aria-label="Spoken text"
        >
          <div className="speech-player-preview-head">
            <span>Spoken text</span>
            <span className="speech-player-preview-meta">
              {playback.note ??
                (phase === "preparing" ? "Preparing…" : "Read as written")}
              {playback.summaryFailed ? (
                <>
                  {playback.note ? (
                    <span aria-hidden="true"> · </span>
                  ) : null}
                  <button
                    className="speech-player-retry"
                    type="button"
                    onClick={retrySpeechFormatting}
                  >
                    Retry formatting
                  </button>
                </>
              ) : null}
            </span>
          </div>
          {playback.text ? (
            <p className="speech-player-preview-text" tabIndex={0}>
              {playback.text}
            </p>
          ) : (
            <p className="speech-player-preview-status">
              {phase === "error"
                ? playback.error
                : "Preparing spoken text…"}
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}
