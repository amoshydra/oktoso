import { useEffect, useRef, useState } from "react";
import type {
  AssistantView,
  SpeechFormat,
} from "@amoshydra/oktoso-contracts";
import type { HubClient } from "@amoshydra/oktoso-client";
import { stopSpeech } from "./speech";

type SpeechSummaryMode = "off" | "auto" | "always";

function summaryModeFor(speech: {
  summarize: boolean;
  alwaysSummarize: boolean;
}): SpeechSummaryMode {
  if (!speech.summarize) return "off";
  return speech.alwaysSummarize ? "always" : "auto";
}

export function AssistantSettingsPanel(props: { client: HubClient }) {
  const [view, setView] = useState<AssistantView>();
  const [agentModels, setAgentModels] = useState<string[]>([]);
  const [replyModels, setReplyModels] = useState<string[]>([]);
  const [transcriptionModels, setTranscriptionModels] = useState<string[]>([]);
  const [agent, setAgent] = useState({
    enabled: false,
    baseUrl: "",
    model: "",
    timeoutMs: 90_000,
    maxContextMessages: 40,
    allowWrite: false,
    apiKey: "",
  });
  const [clearAgentKey, setClearAgentKey] = useState(false);
  const [agentTest, setAgentTest] = useState<{ ok: boolean; text: string }>();
  const [testingAgent, setTestingAgent] = useState(false);
  const [reply, setReply] = useState({
    enabled: false,
    baseUrl: "",
    model: "",
    timeoutMs: 8000,
    apiKey: "",
    disableThinking: true,
  });
  const [transcription, setTranscription] = useState({
    enabled: false,
    baseUrl: "",
    model: "",
    timeoutMs: 20000,
    apiKey: "",
  });
  const [speech, setSpeech] = useState({
    enabled: false,
    baseUrl: "",
    model: "kokoro",
    voice: "af_heart",
    format: "mp3" as SpeechFormat,
    speed: 1,
    timeoutMs: 90000,
    summaryMode: "auto" as SpeechSummaryMode,
    apiKey: "",
  });
  const [voiceOptions, setVoiceOptions] = useState<string[]>([]);
  const [previewState, setPreviewState] = useState<
    "idle" | "preparing" | "playing"
  >("idle");
  const sampleAudio = useRef<HTMLAudioElement | null>(null);
  const sampleUrl = useRef<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<
    "agent" | "reply" | "transcription" | "speech"
  >();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();

  const load = async () => {
    setLoading(true);
    setError(undefined);
    try {
      const next = await props.client.assistantSettings();
      setView(next);
      const agentView = next.agent;
      setAgent({
        enabled: agentView?.enabled ?? false,
        baseUrl: agentView?.baseUrl ?? "",
        model: agentView?.model ?? "",
        timeoutMs: agentView?.timeoutMs ?? 90_000,
        maxContextMessages: agentView?.maxContextMessages ?? 20,
        allowWrite: agentView?.allowWrite ?? false,
        apiKey: "",
      });
      setClearAgentKey(false);
      setReply({
        enabled: next.reply.enabled,
        baseUrl: next.reply.baseUrl,
        model: next.reply.model,
        timeoutMs: next.reply.timeoutMs,
        apiKey: "",
        disableThinking: next.reply.disableThinking,
      });
      setTranscription({
        enabled: next.transcription.enabled,
        baseUrl: next.transcription.baseUrl,
        model: next.transcription.model,
        timeoutMs: next.transcription.timeoutMs,
        apiKey: "",
      });
      setSpeech({
        enabled: next.speech.enabled,
        baseUrl: next.speech.baseUrl,
        model: next.speech.model,
        voice: next.speech.voice,
        format: next.speech.format,
        speed: next.speech.speed,
        timeoutMs: next.speech.timeoutMs,
        summaryMode: summaryModeFor(next.speech),
        apiKey: "",
      });
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Unable to load assistant settings",
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [props.client]);

  const releaseSample = () => {
    const audio = sampleAudio.current;
    sampleAudio.current = null;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
    }
    if (sampleUrl.current) {
      URL.revokeObjectURL(sampleUrl.current);
      sampleUrl.current = undefined;
    }
  };

  const stopPreview = () => {
    releaseSample();
    setPreviewState("idle");
  };

  useEffect(
    () => () => {
      releaseSample();
    },
    [],
  );

  const save = async (
    target: "agent" | "reply" | "transcription" | "speech",
  ) => {
    setSaving(target);
    setError(undefined);
    setNotice(undefined);
    try {
      const value =
        target === "agent"
          ? agent
          : target === "reply"
            ? reply
            : target === "transcription"
              ? transcription
              : speech;
      const next = await props.client.saveAssistantSettings({
        [target]: {
          enabled: value.enabled,
          baseUrl: value.baseUrl.trim(),
          model: value.model.trim(),
          timeoutMs: value.timeoutMs,
          ...(target === "agent"
            ? {
                maxContextMessages: agent.maxContextMessages,
                allowWrite: agent.allowWrite,
                ...(clearAgentKey
                  ? { apiKey: null }
                  : agent.apiKey.trim()
                    ? { apiKey: agent.apiKey.trim() }
                    : {}),
              }
            : {}),
          ...(target === "reply"
            ? { disableThinking: reply.disableThinking }
            : {}),
          ...(target === "speech"
            ? {
                voice: speech.voice.trim(),
                format: speech.format,
                speed: speech.speed,
                summarize: speech.summaryMode !== "off",
                alwaysSummarize: speech.summaryMode === "always",
              }
            : {}),
          ...(target !== "agent" && value.apiKey.trim()
            ? { apiKey: value.apiKey.trim() }
            : {}),
        },
      });
      setView(next);
      setNotice(
        `${
          target === "agent"
            ? "Assistant endpoint"
            : target === "reply"
              ? "Reply assistance"
              : target === "transcription"
                ? "Voice transcription"
                : "Voice output"
        } saved.`,
      );
      if (target === "agent") {
        setAgent((current) => ({ ...current, apiKey: "" }));
        setClearAgentKey(false);
      } else if (target === "reply") {
        setReply((current) => ({ ...current, apiKey: "" }));
      } else if (target === "transcription") {
        setTranscription((current) => ({ ...current, apiKey: "" }));
      } else {
        setSpeech((current) => ({ ...current, apiKey: "" }));
      }
      return next;
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Unable to save settings",
      );
    } finally {
      setSaving(undefined);
    }
  };

  const loadModels = async (target: "agent" | "reply" | "transcription") => {
    setError(undefined);
    setNotice(undefined);
    try {
      const result = await props.client.assistantModels(target);
      if (target === "agent") {
        setAgentModels(result.data);
        setNotice(
          `Loaded ${result.data.length} assistant model${result.data.length === 1 ? "" : "s"} from ${result.baseUrl}.`,
        );
      } else if (target === "reply") {
        setReplyModels(result.data);
        setNotice(
          `Loaded ${result.data.length} reply model${result.data.length === 1 ? "" : "s"}.`,
        );
      } else {
        setTranscriptionModels(result.data);
        setNotice(
          `Loaded ${result.data.length} transcription model${result.data.length === 1 ? "" : "s"}.`,
        );
      }
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Unable to reach the endpoint",
      );
    }
  };

  const loadVoices = async () => {
    setError(undefined);
    setNotice(undefined);
    try {
      const voices = await props.client.speechVoices();
      setVoiceOptions(voices.map((voice) => voice.id));
      setNotice(
        `Loaded ${voices.length} voice${voices.length === 1 ? "" : "s"}.`,
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Unable to load voices",
      );
    }
  };

  const previewVoice = async () => {
    if (previewState === "playing") {
      stopPreview();
      return;
    }
    if (previewState === "preparing") return;
    setError(undefined);
    setNotice(undefined);
    stopSpeech();
    setPreviewState("preparing");
    const saved = await save("speech");
    if (!saved) {
      setPreviewState("idle");
      return;
    }
    try {
      const prepared = await props.client.speechPrepare({
        text: "This is how this voice sounds. The quick brown fox jumps over the lazy dog.",
        summarize: false,
      });
      const audio = await props.client.speak({
        preparedId: prepared.id,
        chunk: 0,
      });
      const url = URL.createObjectURL(audio.blob);
      sampleUrl.current = url;
      const player = new Audio(url);
      sampleAudio.current = player;
      player.onended = () => {
        releaseSample();
        setPreviewState("idle");
      };
      player.onerror = () => {
        releaseSample();
        setPreviewState("idle");
        setError("The voice sample could not be played.");
      };
      await player.play();
      setPreviewState("playing");
    } catch (reason) {
      releaseSample();
      setPreviewState("idle");
      setError(
        reason instanceof Error
          ? reason.message
          : "Unable to preview the voice",
      );
    }
  };

  const testAgent = async () => {
    setError(undefined);
    setAgentTest(undefined);
    setTestingAgent(true);
    try {
      const result = await props.client.testAssistantAgent({
        baseUrl: agent.baseUrl.trim(),
        model: agent.model.trim(),
        ...(agent.apiKey.trim() ? { apiKey: agent.apiKey.trim() } : {}),
      });
      setAgentTest({
        ok: result.ok,
        text: result.ok
          ? `Answered in ${result.latencyMs} ms · ${result.model ?? "model"}`
          : `${result.error ?? "The endpoint failed"}${result.status ? ` (HTTP ${result.status})` : ""}`,
      });
    } catch (reason) {
      setAgentTest({
        ok: false,
        text:
          reason instanceof Error
            ? reason.message
            : "Unable to test the endpoint",
      });
    } finally {
      setTestingAgent(false);
    }
  };

  return (
    <section className="grid-two settings-assistant">
      <article className="panel settings-agent">
        <div className="panel-head">
          <div>
            <h2>Assistant agent</h2>
            <p>
              The model that answers Ask threads. Separate from reply
              suggestions and voice transcription.
            </p>
          </div>
          <span className="mode-badge">
            {view?.agent?.hasApiKey ? "key saved" : "server-side"}
          </span>
        </div>
        <div className="form-grid">
          <label className="check-field span-2">
            <input
              type="checkbox"
              checked={agent.enabled}
              onChange={(event) => {
                const enabled = (event.currentTarget as HTMLInputElement)
                  .checked;
                setAgent((current) => ({ ...current, enabled }));
              }}
            />
            <span>Enable the assistant</span>
          </label>
          <label className="check-field span-2">
            <input
              type="checkbox"
              checked={agent.allowWrite}
              onChange={(event) => {
                const allowWrite = (event.currentTarget as HTMLInputElement)
                  .checked;
                setAgent((current) => ({ ...current, allowWrite }));
              }}
            />
            <span>
              Allow confirmed writes
              <span className="form-note">
                Actions always require confirmation in the thread. This only
                lets the assistant propose them.
              </span>
            </span>
          </label>
          <label className="form-field span-2">
            <span>OpenAI-compatible base URL</span>
            <input
              value={agent.baseUrl}
              placeholder="https://host/v1"
              onChange={(event) => {
                const baseUrl = (event.currentTarget as HTMLInputElement).value;
                setAgent((current) => ({ ...current, baseUrl }));
              }}
            />
          </label>
          <label className="form-field">
            <span>Model</span>
            <input
              value={agent.model}
              list="agent-model-options"
              placeholder="Model id"
              onChange={(event) => {
                const model = (event.currentTarget as HTMLInputElement).value;
                setAgent((current) => ({ ...current, model }));
              }}
            />
            <datalist id="agent-model-options">
              {agentModels.map((model) => (
                <option value={model} key={model} />
              ))}
            </datalist>
          </label>
          <label className="form-field">
            <span>Context messages</span>
            <input
              type="number"
              min={4}
              max={200}
              value={agent.maxContextMessages}
              onChange={(event) => {
                const maxContextMessages = Number(
                  (event.currentTarget as HTMLInputElement).value,
                );
                setAgent((current) => ({ ...current, maxContextMessages }));
              }}
            />
          </label>
          <label className="form-field">
            <span>Timeout (ms)</span>
            <input
              type="number"
              min={5000}
              max={600000}
              value={agent.timeoutMs}
              onChange={(event) => {
                const timeoutMs = Number(
                  (event.currentTarget as HTMLInputElement).value,
                );
                setAgent((current) => ({ ...current, timeoutMs }));
              }}
            />
          </label>
          <label className="form-field">
            <span>
              API key{" "}
              {view?.agent?.hasApiKey
                ? "(saved; leave blank to keep)"
                : "(optional)"}
            </span>
            <input
              type="password"
              value={agent.apiKey}
              autoComplete="off"
              placeholder={
                view?.agent?.hasApiKey ? "••••••••" : "No key required"
              }
              onChange={(event) => {
                const apiKey = (event.currentTarget as HTMLInputElement).value;
                setAgent((current) => ({ ...current, apiKey }));
                setClearAgentKey(false);
              }}
            />
          </label>
          {view?.agent?.hasApiKey ? (
            <div className="form-field span-2">
              <button
                className="text-button"
                type="button"
                onClick={() => {
                  setClearAgentKey(true);
                  setAgent((current) => ({ ...current, apiKey: "" }));
                }}
              >
                {clearAgentKey
                  ? "The saved key will be cleared on save"
                  : "Clear saved key"}
              </button>
            </div>
          ) : null}
        </div>
        <div className="form-actions">
          <button
            className="btn small"
            type="button"
            aria-label="Load assistant models"
            onClick={() => void loadModels("agent")}
          >
            Load models
          </button>
          <button
            className="btn small"
            type="button"
            aria-label="Test the assistant endpoint"
            disabled={
              testingAgent || !agent.baseUrl.trim() || !agent.model.trim()
            }
            onClick={() => void testAgent()}
          >
            {testingAgent ? "Testing…" : "Test connection"}
          </button>
          <button
            className="btn primary small"
            type="button"
            aria-label="Save assistant agent"
            disabled={saving === "agent"}
            onClick={() => void save("agent")}
          >
            {saving === "agent" ? "Saving…" : "Save"}
          </button>
        </div>
        {agentTest ? (
          <p
            className={`form-note ${agentTest.ok ? "" : "form-error"}`}
            role={agentTest.ok ? "status" : "alert"}
          >
            {agentTest.text}
          </p>
        ) : null}
      </article>

      <article className="panel">
        <div className="panel-head">
          <div>
            <h2>Reply assistance</h2>
            <p>
              Short next-reply suggestions for wearable clients. Generated on
              the hub.
            </p>
          </div>
          <span className="mode-badge">
            {view?.reply.hasApiKey ? "key saved" : "server-side"}
          </span>
        </div>
        <div className="form-grid">
          <label className="check-field span-2">
            <input
              type="checkbox"
              checked={reply.enabled}
              onChange={(event) => {
                const enabled = (event.currentTarget as HTMLInputElement)
                  .checked;
                setReply((current) => ({ ...current, enabled }));
              }}
            />
            <span>Enable contextual reply suggestions</span>
          </label>
          <label className="check-field span-2">
            <input
              type="checkbox"
              checked={reply.disableThinking}
              onChange={(event) => {
                const disableThinking = (
                  event.currentTarget as HTMLInputElement
                ).checked;
                setReply((current) => ({ ...current, disableThinking }));
              }}
            />
            <span>
              Disable model thinking (recommended for short suggestions)
            </span>
          </label>
          <label className="form-field span-2">
            <span>OpenAI-compatible base URL</span>
            <input
              value={reply.baseUrl}
              placeholder="https://host/v1"
              onChange={(event) => {
                const baseUrl = (event.currentTarget as HTMLInputElement).value;
                setReply((current) => ({ ...current, baseUrl }));
              }}
            />
          </label>
          <label className="form-field">
            <span>Model</span>
            <input
              value={reply.model}
              list="reply-model-options"
              placeholder="4B model"
              onChange={(event) => {
                const model = (event.currentTarget as HTMLInputElement).value;
                setReply((current) => ({ ...current, model }));
              }}
            />
            <datalist id="reply-model-options">
              {replyModels.map((model) => (
                <option value={model} key={model} />
              ))}
            </datalist>
          </label>
          <label className="form-field">
            <span>Timeout (ms)</span>
            <input
              type="number"
              min={1000}
              max={60000}
              value={reply.timeoutMs}
              onChange={(event) => {
                const timeoutMs = Number(
                  (event.currentTarget as HTMLInputElement).value,
                );
                setReply((current) => ({ ...current, timeoutMs }));
              }}
            />
          </label>
          <label className="form-field span-2">
            <span>
              API key{" "}
              {view?.reply.hasApiKey
                ? "(saved; leave blank to keep)"
                : "(optional)"}
            </span>
            <input
              type="password"
              value={reply.apiKey}
              autoComplete="off"
              placeholder={view?.reply.hasApiKey ? "••••••••" : "No key required"}
              onChange={(event) => {
                const apiKey = (event.currentTarget as HTMLInputElement).value;
                setReply((current) => ({ ...current, apiKey }));
              }}
            />
          </label>
        </div>
        <div className="form-actions">
          <button
            className="btn small"
            type="button"
            aria-label="Load reply models"
            onClick={() => void loadModels("reply")}
          >
            Load models
          </button>
          <button
            className="btn primary small"
            type="button"
            aria-label="Save reply assistance"
            disabled={saving === "reply"}
            onClick={() => void save("reply")}
          >
            {saving === "reply" ? "Saving…" : "Save"}
          </button>
        </div>
      </article>

      <article className="panel">
        <div className="panel-head">
          <div>
            <h2>Voice transcription</h2>
            <p>
              Optional speech-to-text path for the web composer and future
              wearable microphone input. Audio goes through the hub to the
              configured OpenAI-compatible endpoint.
            </p>
          </div>
          <span className="mode-badge">
            {view?.transcription.hasApiKey ? "key saved" : "optional"}
          </span>
        </div>
        <div className="form-grid">
          <label className="check-field span-2">
            <input
              type="checkbox"
              checked={transcription.enabled}
              onChange={(event) => {
                const enabled = (event.currentTarget as HTMLInputElement)
                  .checked;
                setTranscription((current) => ({ ...current, enabled }));
              }}
            />
            <span>Enable voice transcription</span>
          </label>
          <label className="form-field span-2">
            <span>OpenAI-compatible STT base URL</span>
            <input
              value={transcription.baseUrl}
              placeholder="https://host/v1"
              onChange={(event) => {
                const baseUrl = (event.currentTarget as HTMLInputElement).value;
                setTranscription((current) => ({ ...current, baseUrl }));
              }}
            />
          </label>
          <label className="form-field">
            <span>Model</span>
            <input
              value={transcription.model}
              list="transcription-model-options"
              placeholder="whisper-large-v3"
              onChange={(event) => {
                const model = (event.currentTarget as HTMLInputElement).value;
                setTranscription((current) => ({ ...current, model }));
              }}
            />
            <datalist id="transcription-model-options">
              {transcriptionModels.map((model) => (
                <option value={model} key={model} />
              ))}
            </datalist>
          </label>
          <label className="form-field">
            <span>Timeout (ms)</span>
            <input
              type="number"
              min={1000}
              max={120000}
              value={transcription.timeoutMs}
              onChange={(event) => {
                const timeoutMs = Number(
                  (event.currentTarget as HTMLInputElement).value,
                );
                setTranscription((current) => ({ ...current, timeoutMs }));
              }}
            />
          </label>
          <label className="form-field span-2">
            <span>
              API key{" "}
              {view?.transcription.hasApiKey
                ? "(saved; leave blank to keep)"
                : "(optional)"}
            </span>
            <input
              type="password"
              value={transcription.apiKey}
              autoComplete="off"
              placeholder={
                view?.transcription.hasApiKey ? "••••••••" : "No key required"
              }
              onChange={(event) => {
                const apiKey = (event.currentTarget as HTMLInputElement).value;
                setTranscription((current) => ({ ...current, apiKey }));
              }}
            />
          </label>
        </div>
        <p className="form-note">
          Browser dictation requires HTTPS or localhost and microphone
          permission. The hub does not store the audio; the endpoint key stays
          on the hub.
        </p>
        <div className="form-actions">
          <button
            className="btn small"
            type="button"
            aria-label="Load voice transcription models"
            onClick={() => void loadModels("transcription")}
          >
            Load models
          </button>
          <button
            className="btn primary small"
            type="button"
            aria-label="Save voice transcription"
            disabled={saving === "transcription"}
            onClick={() => void save("transcription")}
          >
            {saving === "transcription" ? "Saving…" : "Save"}
          </button>
        </div>
      </article>

      <article className="panel settings-voice">
        <div className="panel-head">
          <div>
            <h2>Voice output</h2>
            <p>
              Read assistant replies aloud through an OpenAI-compatible TTS
              endpoint. Code, tables, and URLs are skipped before speaking.
            </p>
          </div>
          <span className="mode-badge">
            {view?.speech.hasApiKey ? "key saved" : "optional"}
          </span>
        </div>
        <div className="form-grid">
          <label className="check-field span-2">
            <input
              type="checkbox"
              checked={speech.enabled}
              onChange={(event) => {
                const enabled = (event.currentTarget as HTMLInputElement)
                  .checked;
                setSpeech((current) => ({ ...current, enabled }));
              }}
            />
            <span>Enable read-aloud</span>
          </label>
          <label className="form-field span-2">
            <span>OpenAI-compatible TTS base URL</span>
            <input
              value={speech.baseUrl}
              placeholder="https://host/v1"
              onChange={(event) => {
                const baseUrl = (event.currentTarget as HTMLInputElement).value;
                setSpeech((current) => ({ ...current, baseUrl }));
              }}
            />
          </label>
          <label className="form-field">
            <span>Model</span>
            <input
              value={speech.model}
              placeholder="kokoro"
              onChange={(event) => {
                const model = (event.currentTarget as HTMLInputElement).value;
                setSpeech((current) => ({ ...current, model }));
              }}
            />
          </label>
          <label className="form-field">
            <span>Voice</span>
            <input
              value={speech.voice}
              list="speech-voice-options"
              placeholder="af_heart"
              onChange={(event) => {
                const voice = (event.currentTarget as HTMLInputElement).value;
                setSpeech((current) => ({ ...current, voice }));
              }}
            />
            <datalist id="speech-voice-options">
              {voiceOptions.map((voice) => (
                <option value={voice} key={voice} />
              ))}
            </datalist>
          </label>
          <label className="form-field">
            <span>Format</span>
            <select
              value={speech.format}
              onChange={(event) => {
                const format = (event.currentTarget as HTMLSelectElement)
                  .value as SpeechFormat;
                setSpeech((current) => ({ ...current, format }));
              }}
            >
              <option value="mp3">MP3</option>
              <option value="wav">WAV</option>
              <option value="opus">Opus</option>
              <option value="flac">FLAC</option>
              <option value="aac">AAC</option>
              <option value="pcm">PCM</option>
            </select>
          </label>
          <label className="form-field">
            <span>Speed</span>
            <input
              type="number"
              min={0.25}
              max={4}
              step={0.05}
              value={speech.speed}
              onChange={(event) => {
                const speed = Number(
                  (event.currentTarget as HTMLInputElement).value,
                );
                setSpeech((current) => ({ ...current, speed }));
              }}
            />
          </label>
          <label className="form-field">
            <span>Timeout (ms)</span>
            <input
              type="number"
              min={1000}
              max={180000}
              value={speech.timeoutMs}
              onChange={(event) => {
                const timeoutMs = Number(
                  (event.currentTarget as HTMLInputElement).value,
                );
                setSpeech((current) => ({ ...current, timeoutMs }));
              }}
            />
          </label>
          <label className="form-field span-2">
            <span>
              API key{" "}
              {view?.speech.hasApiKey
                ? "(saved; leave blank to keep)"
                : "(optional)"}
            </span>
            <input
              type="password"
              value={speech.apiKey}
              autoComplete="off"
              placeholder={
                view?.speech.hasApiKey ? "••••••••" : "No key required"
              }
              onChange={(event) => {
                const apiKey = (event.currentTarget as HTMLInputElement).value;
                setSpeech((current) => ({ ...current, apiKey }));
              }}
            />
          </label>
          <label className="form-field span-2">
            <span>Spoken version</span>
            <select
              value={speech.summaryMode}
              onChange={(event) => {
                const summaryMode = (event.currentTarget as HTMLSelectElement)
                  .value as SpeechSummaryMode;
                setSpeech((current) => ({ ...current, summaryMode }));
              }}
            >
              <option value="off">Off</option>
              <option value="auto">When useful</option>
              <option value="always">Always</option>
            </select>
          </label>
        </div>
        <p className="form-note">
          The reply model turns Markdown, code, and tables into listenable
          prose without shortening the reply. When useful covers long or
          code-heavy replies; Always adds one model call before every Listen.
          If the model is unavailable, the stripped draft is read instead.
        </p>
        <p className="form-note">
          Listen appears on completed assistant messages and opens the app-level
          player, which keeps playing across sessions. The browser fetches audio
          through the hub; nothing is stored and the engine key stays on the
          hub. Device-local auto-speak and headphone detection sit in Read-aloud
          playback below.
        </p>
        <div className="form-actions">
          <button
            className="btn small"
            type="button"
            aria-label="Load speech voices"
            onClick={() => void loadVoices()}
          >
            Load voices
          </button>
          <button
            className="btn small"
            type="button"
            aria-label="Preview the selected voice"
            disabled={previewState === "preparing"}
            onClick={() => void previewVoice()}
          >
            {previewState === "preparing"
              ? "Preparing…"
              : previewState === "playing"
                ? "Stop preview"
                : "Preview voice"}
          </button>
          <button
            className="btn primary small"
            type="button"
            aria-label="Save voice output"
            disabled={saving === "speech"}
            onClick={() => void save("speech")}
          >
            {saving === "speech" ? "Saving…" : "Save"}
          </button>
        </div>
      </article>

      {loading ? (
        <div className="form-note">Loading assistant settings…</div>
      ) : null}
      {notice ? <div className="form-note">{notice}</div> : null}
      {error ? (
        <div className="form-error span-2" role="alert">
          {error}
        </div>
      ) : null}
    </section>
  );
}
