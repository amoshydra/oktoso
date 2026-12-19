import { useEffect, useRef, useState } from "react";
import type {
  AssistantInput,
  AssistantView,
  SpeechFormat,
} from "@amoshydra/oktoso-contracts";
import type { HubClient } from "@amoshydra/oktoso-client";
import { stopSpeech } from "./speech";
import { SettingsStatus } from "./settings-status";
import { PlaybackSettingsPanel } from "./settings-playback";

type SpeechSummaryMode = "off" | "auto" | "always";

function summaryModeFor(speech: {
  summarize: boolean;
  alwaysSummarize: boolean;
}): SpeechSummaryMode {
  if (!speech.summarize) return "off";
  return speech.alwaysSummarize ? "always" : "auto";
}

type ReplyForm = {
  enabled: boolean;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  apiKey: string;
  disableThinking: boolean;
};

function replyFormFrom(reply: AssistantView["reply"]): ReplyForm {
  return {
    enabled: reply.enabled,
    baseUrl: reply.baseUrl,
    model: reply.model,
    timeoutMs: reply.timeoutMs,
    apiKey: "",
    disableThinking: reply.disableThinking,
  };
}

function emptyReplyForm(): ReplyForm {
  return {
    enabled: false,
    baseUrl: "",
    model: "",
    timeoutMs: 8000,
    apiKey: "",
    disableThinking: true,
  };
}

function sameReply(value: ReplyForm, view: NonNullable<AssistantView["reply"]>): boolean {
  return (
    value.enabled === view.enabled &&
    value.baseUrl.trim() === view.baseUrl &&
    value.model.trim() === view.model &&
    value.timeoutMs === view.timeoutMs &&
    value.disableThinking === view.disableThinking &&
    value.apiKey.trim() === ""
  );
}

type AssistantTarget =
  | "agent"
  | "reply"
  | "transcription"
  | "speech";

const PANEL_LABEL: Record<AssistantTarget, string> = {
  agent: "Assistant endpoint",
  reply: "Reply assistance",
  transcription: "Voice transcription",
  speech: "Voice output",
};

function ReplyFields(props: {
  value: ReplyForm;
  onChange: (update: (current: ReplyForm) => ReplyForm) => void;
  models: string[];
  listId: string;
  hasApiKey: boolean;
  disabled?: boolean;
}) {
  const { value, onChange, models, listId, hasApiKey, disabled = false } = props;
  return (
    <div className="form-grid">
      <label className="check-field span-2">
        <input
          type="checkbox"
          checked={value.enabled}
          disabled={disabled}
          onChange={(event) => {
            const enabled = (event.currentTarget as HTMLInputElement).checked;
            onChange((current) => ({ ...current, enabled }));
          }}
        />
        <span>Enable contextual reply suggestions</span>
      </label>
      {value.enabled ? (
        <>
      <label className="check-field span-2">
        <input
          type="checkbox"
          checked={value.disableThinking}
          disabled={disabled}
          onChange={(event) => {
            const disableThinking = (
              event.currentTarget as HTMLInputElement
            ).checked;
            onChange((current) => ({ ...current, disableThinking }));
          }}
        />
        <span>Disable model thinking (recommended for short suggestions)</span>
      </label>
      <label className="form-field span-2">
        <span>OpenAI-compatible base URL</span>
        <input
          value={value.baseUrl}
          disabled={disabled}
          placeholder="https://host/v1"
          onChange={(event) => {
            const baseUrl = (event.currentTarget as HTMLInputElement).value;
            onChange((current) => ({ ...current, baseUrl }));
          }}
        />
      </label>
      <label className="form-field">
        <span>Model</span>
        <input
          value={value.model}
          disabled={disabled}
          list={listId}
          placeholder="4B model"
          onChange={(event) => {
            const model = (event.currentTarget as HTMLInputElement).value;
            onChange((current) => ({ ...current, model }));
          }}
        />
        <datalist id={listId}>
          {models.map((model) => (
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
          value={value.timeoutMs}
          disabled={disabled}
          onChange={(event) => {
            const timeoutMs = Number(
              (event.currentTarget as HTMLInputElement).value,
            );
            onChange((current) => ({ ...current, timeoutMs }));
          }}
        />
      </label>
      <label className="form-field span-2">
        <span>
          API key{" "}
          {hasApiKey ? "(saved; leave blank to keep)" : "(optional)"}
        </span>
        <input
          type="password"
          value={value.apiKey}
          disabled={disabled}
          autoComplete="off"
          placeholder={hasApiKey ? "••••••••" : "No key required"}
          onChange={(event) => {
            const apiKey = (event.currentTarget as HTMLInputElement).value;
            onChange((current) => ({ ...current, apiKey }));
          }}
        />
      </label>
        </>
      ) : null}
    </div>
  );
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
  const [reply, setReply] = useState<ReplyForm>(emptyReplyForm);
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
  const [saving, setSaving] = useState<AssistantTarget>();
  const [loadError, setLoadError] = useState<string>();
  const [feedback, setFeedback] = useState<
    Partial<Record<AssistantTarget, { notice?: string; error?: string }>>
  >({});

  const load = async () => {
    setLoading(true);
    setLoadError(undefined);
    setFeedback({});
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
      setReply(replyFormFrom(next.reply));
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
      setLoadError(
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

  const save = async (target: AssistantTarget) => {
    setSaving(target);
    setFeedback((current) => ({ ...current, [target]: {} }));
    const replyPayload = (value: ReplyForm) => ({
      enabled: value.enabled,
      baseUrl: value.baseUrl.trim(),
      model: value.model.trim(),
      timeoutMs: value.timeoutMs,
      disableThinking: value.disableThinking,
      ...(value.apiKey.trim() ? { apiKey: value.apiKey.trim() } : {}),
    });
    let input: AssistantInput;
    if (target === "agent") {
      input = {
        agent: {
          enabled: agent.enabled,
          baseUrl: agent.baseUrl.trim(),
          model: agent.model.trim(),
          timeoutMs: agent.timeoutMs,
          maxContextMessages: agent.maxContextMessages,
          allowWrite: agent.allowWrite,
          ...(clearAgentKey
            ? { apiKey: null }
            : agent.apiKey.trim()
              ? { apiKey: agent.apiKey.trim() }
              : {}),
        },
      };
    } else if (target === "reply") {
      input = { reply: replyPayload(reply) };
    } else if (target === "transcription") {
      input = {
        transcription: {
          enabled: transcription.enabled,
          baseUrl: transcription.baseUrl.trim(),
          model: transcription.model.trim(),
          timeoutMs: transcription.timeoutMs,
          ...(transcription.apiKey.trim()
            ? { apiKey: transcription.apiKey.trim() }
            : {}),
        },
      };
    } else {
      input = {
        speech: {
          enabled: speech.enabled,
          baseUrl: speech.baseUrl.trim(),
          model: speech.model.trim(),
          timeoutMs: speech.timeoutMs,
          voice: speech.voice.trim(),
          format: speech.format,
          speed: speech.speed,
          summarize: speech.summaryMode !== "off",
          alwaysSummarize: speech.summaryMode === "always",
          ...(speech.apiKey.trim() ? { apiKey: speech.apiKey.trim() } : {}),
        },
      };
    }
    try {
      const next = await props.client.saveAssistantSettings(input);
      setView(next);
      setFeedback((current) => ({
        ...current,
        [target]: { notice: `${PANEL_LABEL[target]} saved.` },
      }));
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
      setFeedback((current) => ({
        ...current,
        [target]: {
          error:
            reason instanceof Error ? reason.message : "Unable to save settings",
        },
      }));
    } finally {
      setSaving(undefined);
    }
  };

  const loadModels = async (
    target: "agent" | "reply" | "transcription",
  ) => {
    setFeedback((current) => ({ ...current, [target]: {} }));
    try {
      const result = await props.client.assistantModels(target);
      let notice = "";
      if (target === "agent") {
        setAgentModels(result.data);
        notice = `Loaded ${result.data.length} assistant model${result.data.length === 1 ? "" : "s"} from ${result.baseUrl}.`;
      } else if (target === "reply") {
        setReplyModels(result.data);
        notice = `Loaded ${result.data.length} reply model${result.data.length === 1 ? "" : "s"}.`;
      } else {
        setTranscriptionModels(result.data);
        notice = `Loaded ${result.data.length} transcription model${result.data.length === 1 ? "" : "s"}.`;
      }
      setFeedback((current) => ({
        ...current,
        [target]: { notice },
      }));
    } catch (reason) {
      setFeedback((current) => ({
        ...current,
        [target]: {
          error:
            reason instanceof Error
              ? reason.message
              : "Unable to reach the endpoint",
        },
      }));
    }
  };

  const loadVoices = async () => {
    setFeedback((current) => ({ ...current, speech: {} }));
    try {
      const voices = await props.client.speechVoices();
      setVoiceOptions(voices.map((voice) => voice.id));
      setFeedback((current) => ({
        ...current,
        speech: {
          notice: `Loaded ${voices.length} voice${voices.length === 1 ? "" : "s"}.`,
        },
      }));
    } catch (reason) {
      setFeedback((current) => ({
        ...current,
        speech: {
          error:
            reason instanceof Error ? reason.message : "Unable to load voices",
        },
      }));
    }
  };

  const previewVoice = async () => {
    if (previewState === "playing") {
      stopPreview();
      return;
    }
    if (previewState === "preparing") return;
    setFeedback((current) => ({ ...current, speech: {} }));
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
        setFeedback((current) => ({
          ...current,
          speech: { error: "The voice sample could not be played." },
        }));
      };
      await player.play();
      setPreviewState("playing");
    } catch (reason) {
      releaseSample();
      setPreviewState("idle");
      setFeedback((current) => ({
        ...current,
        speech: {
          error:
            reason instanceof Error
              ? reason.message
              : "Unable to preview the voice",
        },
      }));
    }
  };

  const testAgent = async () => {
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

  const dirtyAgent = Boolean(view?.agent) && (
    agent.enabled !== view!.agent!.enabled ||
    agent.baseUrl.trim() !== view!.agent!.baseUrl ||
    agent.model.trim() !== view!.agent!.model ||
    agent.timeoutMs !== view!.agent!.timeoutMs ||
    agent.maxContextMessages !== view!.agent!.maxContextMessages ||
    agent.allowWrite !== view!.agent!.allowWrite ||
    clearAgentKey ||
    agent.apiKey.trim().length > 0
  );
  const dirtyReply = view ? !sameReply(reply, view.reply) : false;
  const dirtyTranscription = Boolean(view) && (
    transcription.enabled !== view!.transcription.enabled ||
    transcription.baseUrl.trim() !== view!.transcription.baseUrl ||
    transcription.model.trim() !== view!.transcription.model ||
    transcription.timeoutMs !== view!.transcription.timeoutMs ||
    transcription.apiKey.trim().length > 0
  );
  const dirtySpeech = Boolean(view) && (
    speech.enabled !== view!.speech.enabled ||
    speech.baseUrl.trim() !== view!.speech.baseUrl ||
    speech.model.trim() !== view!.speech.model ||
    speech.timeoutMs !== view!.speech.timeoutMs ||
    speech.voice.trim() !== view!.speech.voice ||
    speech.format !== view!.speech.format ||
    speech.speed !== view!.speech.speed ||
    speech.summaryMode !== summaryModeFor(view!.speech) ||
    speech.apiKey.trim().length > 0
  );

  return (
    <section className="grid-two settings-assistant">
      {loadError ? (
        <div className="form-error span-2" role="alert">
          {loadError}
        </div>
      ) : null}
      {loading ? (
        <div className="form-note">Loading assistant settings…</div>
      ) : null}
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
          {agent.enabled ? (
            <>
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
            </>
          ) : null}
        </div>
        <div className="form-actions">
          <SettingsStatus
            dirty={dirtyAgent}
            saving={saving === "agent"}
            notice={feedback.agent?.notice}
            error={feedback.agent?.error}
          />
          {agent.enabled ? (
            <>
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
            </>
          ) : null}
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
        {agent.enabled && agentTest ? (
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
              Short next-reply suggestions in the web composer. Generated on
              the hub.
            </p>
          </div>
          <span className="mode-badge">
            {view?.reply.hasApiKey ? "key saved" : "server-side"}
          </span>
        </div>
        <ReplyFields
          value={reply}
          onChange={(update) => setReply(update)}
          models={replyModels}
          listId="reply-model-options"
          hasApiKey={Boolean(view?.reply.hasApiKey)}
        />
        <div className="form-actions">
          <SettingsStatus
            dirty={dirtyReply}
            saving={saving === "reply"}
            notice={feedback.reply?.notice}
            error={feedback.reply?.error}
          />
          {reply.enabled ? (
            <button
              className="btn small"
              type="button"
              aria-label="Load reply models"
              onClick={() => void loadModels("reply")}
            >
              Load models
            </button>
          ) : null}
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
          {transcription.enabled ? (
            <>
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
            </>
          ) : null}
        </div>
        {transcription.enabled ? (
          <p className="form-note">
            Browser dictation requires HTTPS or localhost and microphone
            permission. The hub does not store the audio; the endpoint key stays
            on the hub.
          </p>
        ) : null}
        <div className="form-actions">
          <SettingsStatus
            dirty={dirtyTranscription}
            saving={saving === "transcription"}
            notice={feedback.transcription?.notice}
            error={feedback.transcription?.error}
          />
          {transcription.enabled ? (
            <button
              className="btn small"
              type="button"
              aria-label="Load voice transcription models"
              onClick={() => void loadModels("transcription")}
            >
              Load models
            </button>
          ) : null}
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
          {speech.enabled ? (
            <>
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
            </>
          ) : null}
        </div>
        {speech.enabled ? (
          <>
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
          </>
        ) : null}
        <div className="form-actions">
          <SettingsStatus
            dirty={dirtySpeech}
            saving={saving === "speech"}
            notice={feedback.speech?.notice}
            error={feedback.speech?.error}
          />
          {speech.enabled ? (
            <>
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
            </>
          ) : null}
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

      {speech.enabled ? <PlaybackSettingsPanel /> : null}

    </section>
  );
}
