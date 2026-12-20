import { useEffect, useRef, useState } from "react";
import type {
  AssistantInput,
  AssistantView,
  SpeechFormat,
  SpeechVoice,
} from "@amoshydra/oktoso-contracts";
import type { HubClient } from "@amoshydra/oktoso-client";
import {
  startLoadingCue,
  stopLoadingCue,
} from "@amoshydra/oktoso-read-aloud";
import { stopSpeech } from "./speech";
import { SettingsStatus } from "./settings-status";
import { PlaybackSettingsPanel } from "./settings-playback";
import { isLoadingCueEnabled } from "./playback-settings";

type SpeechSummaryMode = "off" | "auto" | "always";

const DEFAULT_VOICE_PREVIEW_TEXT =
  "The release passed 12 checks. 请运行 npm install 命令，然后重启 API 服务，可以吗？";
const VOICE_PREVIEW_STORAGE_KEY = "oktoso-voice-preview-text";
const PREVIEW_CUE_DELAY_MS = 350;

function readVoicePreviewText(): string {
  if (typeof window === "undefined") return DEFAULT_VOICE_PREVIEW_TEXT;
  try {
    const stored = window.localStorage.getItem(VOICE_PREVIEW_STORAGE_KEY);
    return stored?.trim() ? stored : DEFAULT_VOICE_PREVIEW_TEXT;
  } catch {
    return DEFAULT_VOICE_PREVIEW_TEXT;
  }
}

function storeVoicePreviewText(value: string): void {
  try {
    if (value) window.localStorage.setItem(VOICE_PREVIEW_STORAGE_KEY, value);
    else window.localStorage.removeItem(VOICE_PREVIEW_STORAGE_KEY);
  } catch {
    // A blocked storage area still keeps the in-memory preview text.
  }
}

function voiceGenderLabel(
  gender: NonNullable<SpeechVoice["gender"]>,
): string {
  return gender === "female" ? "Female" : "Male";
}

function voiceOptionLabel(voice: SpeechVoice): string {
  const base =
    voice.name && voice.name !== voice.id
      ? `${voice.name} (${voice.id})`
      : voice.id;
  return voice.gender
    ? `${base} — ${voiceGenderLabel(voice.gender)}`
    : base;
}

const KOKORO_AUTO_LANGUAGE_VOICES = {
  zh: { female: "zf_xiaoxiao", male: "zm_yunxi" },
  ja: { female: "jf_alpha", male: "jm_kumo" },
} as const;

function kokoroAutomaticVoice(
  language: "zh" | "ja",
  voice: string,
): string {
  const trimmed = voice.trim();
  const first = trimmed.toLowerCase().charAt(0);
  if (language === "zh" && first === "z") return trimmed;
  if (language === "ja" && first === "j") return trimmed;
  const gender = /^[a-z]([fm])_/i.exec(trimmed)?.[1]?.toLowerCase() === "m"
    ? "male"
    : "female";
  return KOKORO_AUTO_LANGUAGE_VOICES[language][gender];
}

function languageVoiceOptions(
  voices: SpeechVoice[],
  language: "zh" | "ja",
  current: string,
): SpeechVoice[] {
  const prefix = language === "zh" ? /^z[fm]_/i : /^j[fm]_/i;
  const matching = voices.filter((voice) => prefix.test(voice.id));
  return matching.some((voice) => voice.id === current)
    ? matching
    : current
      ? [{ id: current }, ...matching]
      : matching;
}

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

type SpeechFormatterForm = {
  source: "reply" | "custom";
  baseUrl: string;
  model: string;
  timeoutMs: number;
  disableThinking: boolean;
  apiKey: string;
};

function speechFormatterFormFrom(
  formatter: AssistantView["speech"]["formatter"],
): SpeechFormatterForm {
  return {
    source: formatter.source,
    baseUrl: formatter.baseUrl,
    model: formatter.model,
    timeoutMs: formatter.timeoutMs,
    disableThinking: formatter.disableThinking,
    apiKey: "",
  };
}

function emptySpeechFormatterForm(): SpeechFormatterForm {
  return {
    source: "reply",
    baseUrl: "",
    model: "",
    timeoutMs: 60_000,
    disableThinking: true,
    apiKey: "",
  };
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

function ModelSelect(props: {
  id?: string;
  value: string;
  models: string[];
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const { id, value, models, disabled = false, onChange } = props;
  const options =
    value && !models.includes(value) ? [value, ...models] : models;
  return (
    <select
      id={id}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.currentTarget.value)}
    >
      {!value ? <option value="">Select a model</option> : null}
      {options.map((model) => (
        <option value={model} key={model}>
          {model}
        </option>
      ))}
    </select>
  );
}

function ReplyFields(props: {
  value: ReplyForm;
  onChange: (update: (current: ReplyForm) => ReplyForm) => void;
  models: string[];
  hasApiKey: boolean;
  disabled?: boolean;
}) {
  const { value, onChange, models, hasApiKey, disabled = false } = props;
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
        <ModelSelect
          value={value.model}
          models={models}
          disabled={disabled}
          onChange={(model) =>
            onChange((current) => ({ ...current, model }))
          }
        />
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
    instruct: "",
    languageVoices: { zh: "", ja: "" },
    apiKey: "",
  });
  const [formatter, setFormatter] = useState<SpeechFormatterForm>(
    emptySpeechFormatterForm,
  );
  const [formatterModels, setFormatterModels] = useState<string[]>([]);
  const [voiceOptions, setVoiceOptions] = useState<SpeechVoice[]>([]);
  const [previewText, setPreviewText] = useState(readVoicePreviewText);
  const [previewState, setPreviewState] = useState<
    "idle" | "preparing" | "playing"
  >("idle");
  const sampleAudio = useRef<HTMLAudioElement | null>(null);
  const sampleUrl = useRef<string | undefined>(undefined);
  const previewCueTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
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
        instruct: next.speech.instruct,
        languageVoices: { ...next.speech.languageVoices },
        apiKey: "",
      });
      setFormatter(speechFormatterFormFrom(next.speech.formatter));
      if (next.agent?.enabled && next.agent.baseUrl.trim()) {
        void loadModels("agent", { silent: true });
      }
      if (next.reply.enabled && next.reply.baseUrl.trim()) {
        void loadModels("reply", { silent: true });
      }
      if (
        next.transcription.enabled &&
        next.transcription.baseUrl.trim()
      ) {
        void loadModels("transcription", { silent: true });
      }
      if (
        next.speech.enabled &&
        next.speech.summarize &&
        next.speech.formatter.source === "custom" &&
        next.speech.formatter.baseUrl.trim()
      ) {
        void loadModels("speech-formatter", { silent: true });
      }
      if (next.speech.enabled) void loadVoices({ silent: true });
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

  const stopPreviewCue = () => {
    clearTimeout(previewCueTimer.current);
    previewCueTimer.current = undefined;
    stopLoadingCue();
  };

  const schedulePreviewCue = () => {
    stopPreviewCue();
    if (!isLoadingCueEnabled()) return;
    previewCueTimer.current = setTimeout(() => {
      previewCueTimer.current = undefined;
      startLoadingCue();
    }, PREVIEW_CUE_DELAY_MS);
  };

  const stopPreview = () => {
    stopPreviewCue();
    releaseSample();
    setPreviewState("idle");
  };

  useEffect(
    () => () => {
      stopPreviewCue();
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
          instruct: speech.instruct.trim(),
          languageVoices: {
            zh: speech.languageVoices.zh,
            ja: speech.languageVoices.ja,
          },
          formatter:
            formatter.source === "custom"
              ? {
                  baseUrl: formatter.baseUrl.trim(),
                  model: formatter.model.trim(),
                  timeoutMs: formatter.timeoutMs,
                  disableThinking: formatter.disableThinking,
                  ...(formatter.apiKey.trim()
                    ? { apiKey: formatter.apiKey.trim() }
                    : {}),
                }
              : null,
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
        if (next.agent?.enabled && next.agent.baseUrl.trim()) {
          void loadModels("agent", { silent: true });
        }
      } else if (target === "reply") {
        setReply((current) => ({ ...current, apiKey: "" }));
        if (next.reply.enabled && next.reply.baseUrl.trim()) {
          void loadModels("reply", { silent: true });
        }
      } else if (target === "transcription") {
        setTranscription((current) => ({ ...current, apiKey: "" }));
        if (
          next.transcription.enabled &&
          next.transcription.baseUrl.trim()
        ) {
          void loadModels("transcription", { silent: true });
        }
      } else {
        setSpeech((current) => ({ ...current, apiKey: "" }));
        setFormatter((current) => ({ ...current, apiKey: "" }));
        if (
          next.speech.enabled &&
          next.speech.summarize &&
          next.speech.formatter.source === "custom" &&
          next.speech.formatter.baseUrl.trim()
        ) {
          void loadModels("speech-formatter", { silent: true });
        }
        if (next.speech.enabled) void loadVoices({ silent: true });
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
    target:
      | "agent"
      | "reply"
      | "transcription"
      | "speech-formatter",
    options: { silent?: boolean } = {},
  ) => {
    if (!options.silent) {
      setFeedback((current) => ({ ...current, [target]: {} }));
    }
    try {
      const result = await props.client.assistantModels(target);
      let notice = "";
      if (target === "agent") {
        setAgentModels(result.data);
        notice = `Loaded ${result.data.length} assistant model${result.data.length === 1 ? "" : "s"} from ${result.baseUrl}.`;
      } else if (target === "reply") {
        setReplyModels(result.data);
        notice = `Loaded ${result.data.length} reply model${result.data.length === 1 ? "" : "s"}.`;
      } else if (target === "speech-formatter") {
        setFormatterModels(result.data);
        notice = `Loaded ${result.data.length} formatter model${result.data.length === 1 ? "" : "s"}.`;
      } else {
        setTranscriptionModels(result.data);
        notice = `Loaded ${result.data.length} transcription model${result.data.length === 1 ? "" : "s"}.`;
      }
      if (options.silent) return;
      setFeedback((current) => ({
        ...current,
        [target]: { notice },
      }));
    } catch (reason) {
      if (options.silent) return;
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

  const loadVoices = async (options: { silent?: boolean } = {}) => {
    if (!options.silent) {
      setFeedback((current) => ({ ...current, speech: {} }));
    }
    try {
      const voices = await props.client.speechVoices();
      setVoiceOptions(voices);
      if (options.silent) return;
      setFeedback((current) => ({
        ...current,
        speech: {
          notice: `Loaded ${voices.length} voice${voices.length === 1 ? "" : "s"}.`,
        },
      }));
    } catch (reason) {
      if (options.silent) return;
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
    const text = previewText.trim();
    if (!text) return;
    setFeedback((current) => ({ ...current, speech: {} }));
    stopSpeech();
    schedulePreviewCue();
    setPreviewState("preparing");
    const saved = await save("speech");
    if (!saved) {
      stopPreviewCue();
      setPreviewState("idle");
      return;
    }
    try {
      const prepared = await props.client.speechPrepare({
        text,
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
        stopPreviewCue();
        releaseSample();
        setPreviewState("idle");
        setFeedback((current) => ({
          ...current,
          speech: { error: "The voice sample could not be played." },
        }));
      };
      await player.play();
      stopPreviewCue();
      setPreviewState("playing");
    } catch (reason) {
      stopPreviewCue();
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
    speech.instruct.trim() !== view!.speech.instruct.trim() ||
    speech.languageVoices.zh !== view!.speech.languageVoices.zh ||
    speech.languageVoices.ja !== view!.speech.languageVoices.ja ||
    speech.apiKey.trim().length > 0 ||
    formatter.source !== view!.speech.formatter.source ||
    (formatter.source === "custom" && (
      formatter.baseUrl.trim() !== view!.speech.formatter.baseUrl ||
      formatter.model.trim() !== view!.speech.formatter.model ||
      formatter.timeoutMs !== view!.speech.formatter.timeoutMs ||
      formatter.disableThinking !== view!.speech.formatter.disableThinking ||
      formatter.apiKey.trim().length > 0
    ))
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
            <ModelSelect
              value={agent.model}
              models={agentModels}
              onChange={(model) =>
                setAgent((current) => ({ ...current, model }))
              }
            />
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
            <ModelSelect
              value={transcription.model}
              models={transcriptionModels}
              onChange={(model) =>
                setTranscription((current) => ({ ...current, model }))
              }
            />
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
          <div className="form-field">
            <div className="voice-field-head">
              <label htmlFor="speech-voice">Voice</label>
              <button
                className="voice-reset"
                type="button"
                aria-label="Load speech voices"
                onClick={() => void loadVoices()}
              >
                Load voices
              </button>
            </div>
            <select
              id="speech-voice"
              value={speech.voice}
              onChange={(event) => {
                const voice = (event.currentTarget as HTMLSelectElement).value;
                setSpeech((current) => ({ ...current, voice }));
              }}
            >
              {!voiceOptions.some((voice) => voice.id === speech.voice) ? (
                <option value={speech.voice}>
                  {speech.voice || "Select a voice"}
                </option>
              ) : null}
              {voiceOptions.map((voice) => (
                <option value={voice.id} key={voice.id}>
                  {voiceOptionLabel(voice)}
                </option>
              ))}
            </select>
          </div>
          {view?.speech.capabilities.languageVoices ? (
            <>
              <label className="form-field">
                <span>Chinese voice</span>
                <select
                  id="speech-zh-voice"
                  value={speech.languageVoices.zh}
                  onChange={(event) => {
                    const zh = (event.currentTarget as HTMLSelectElement).value;
                    setSpeech((current) => ({
                      ...current,
                      languageVoices: { ...current.languageVoices, zh },
                    }));
                  }}
                >
                  <option value="">
                    Automatic — {kokoroAutomaticVoice("zh", speech.voice)}
                  </option>
                  {languageVoiceOptions(
                    voiceOptions,
                    "zh",
                    speech.languageVoices.zh,
                  ).map((voice) => (
                    <option value={voice.id} key={voice.id}>
                      {voiceOptionLabel(voice)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                <span>Japanese voice</span>
                <select
                  id="speech-ja-voice"
                  value={speech.languageVoices.ja}
                  onChange={(event) => {
                    const ja = (event.currentTarget as HTMLSelectElement).value;
                    setSpeech((current) => ({
                      ...current,
                      languageVoices: { ...current.languageVoices, ja },
                    }));
                  }}
                >
                  <option value="">
                    Automatic — {kokoroAutomaticVoice("ja", speech.voice)}
                  </option>
                  {languageVoiceOptions(
                    voiceOptions,
                    "ja",
                    speech.languageVoices.ja,
                  ).map((voice) => (
                    <option value={voice.id} key={voice.id}>
                      {voiceOptionLabel(voice)}
                    </option>
                  ))}
                </select>
              </label>
            </>
          ) : null}
          {view?.speech.capabilities.voiceGender &&
          voiceOptions.length > 0 ? (
            <div
              className="voice-options span-2"
              role="group"
              aria-label="Available voices"
            >
              {voiceOptions.map((voice) => (
                <button
                  className={`voice-option${speech.voice === voice.id ? " active" : ""}`}
                  key={voice.id}
                  type="button"
                  aria-pressed={speech.voice === voice.id}
                  onClick={() => {
                    setSpeech((current) => ({
                      ...current,
                      voice: voice.id,
                    }));
                  }}
                >
                  <span>{voice.name ?? voice.id}</span>
                  {voice.gender ? (
                    <span className="voice-option-gender">
                      {voiceGenderLabel(voice.gender)}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          ) : null}
          <div className="voice-group-head span-2">Voice preview</div>
          {view?.speech.capabilities.voiceInstruct ? (
            <div className="form-field span-2">
              <div className="voice-field-head">
                <label htmlFor="voice-instruction">Voice instruction</label>
                <button
                  className="voice-reset"
                  type="button"
                  aria-label="Reset voice instruction"
                  disabled={!speech.instruct.trim()}
                  onClick={() => {
                    setSpeech((current) => ({ ...current, instruct: "" }));
                  }}
                >
                  Reset
                </button>
              </div>
              <textarea
                id="voice-instruction"
                className="voice-instruction-input"
                value={speech.instruct}
                maxLength={2000}
                rows={4}
                placeholder="Leave blank for the preset's built-in voice. Example: Speak like a calm airport announcer."
                onChange={(event) => {
                  const instruct = (
                    event.currentTarget as HTMLTextAreaElement
                  ).value;
                  setSpeech((current) => ({ ...current, instruct }));
                }}
              />
              <span className="voice-field-note">
                Blank uses the selected preset&apos;s built-in style. Preview
                saves and applies this edit before speaking.
              </span>
            </div>
          ) : null}
          <div className="form-field span-2">
            <div className="voice-field-head">
              <label htmlFor="voice-preview-text">Preview text</label>
              <button
                className="voice-reset"
                type="button"
                aria-label="Reset preview text"
                disabled={previewText === DEFAULT_VOICE_PREVIEW_TEXT}
                onClick={() => {
                  setPreviewText(DEFAULT_VOICE_PREVIEW_TEXT);
                  storeVoicePreviewText("");
                }}
              >
                Reset
              </button>
            </div>
            <textarea
              id="voice-preview-text"
              className="voice-preview-text-input"
              value={previewText}
              maxLength={1000}
              rows={2}
              placeholder="Type anything to preview with the selected voice."
              onChange={(event) => {
                const value = (
                  event.currentTarget as HTMLTextAreaElement
                ).value;
                setPreviewText(value);
                storeVoicePreviewText(value);
              }}
            />
          </div>
          <div className="voice-preview-actions span-2">
            <button
              className="btn small"
              type="button"
              aria-label="Preview the selected voice"
              disabled={previewState === "preparing" || !previewText.trim()}
              onClick={() => void previewVoice()}
            >
              {previewState === "preparing"
                ? "Preparing…"
                : previewState === "playing"
                  ? "Stop preview"
                  : "Preview voice"}
            </button>
          </div>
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
          {speech.summaryMode !== "off" ? (
            <>
              <label className="form-field span-2">
                <span>Spoken rewrite model</span>
                <select
                  value={formatter.source}
                  onChange={(event) => {
                    const source = (event.currentTarget as HTMLSelectElement)
                      .value as SpeechFormatterForm["source"];
                    setFormatter((current) => ({ ...current, source }));
                  }}
                >
                  <option value="reply">Reply assistance model</option>
                  <option value="custom">Dedicated rewrite model</option>
                </select>
              </label>
              {formatter.source === "reply" ? (
                <p className="form-note span-2">
                  Inherits Reply assistance.{" "}
                  {view?.speech.formatter.source === "reply" &&
                  !view.speech.formatter.enabled
                    ? "Reply assistance is currently off, so the stripped draft is read instead."
                    : "Choose a dedicated model to enable rewriting while reply suggestions stay off."}
                </p>
              ) : (
                <>
                  <label className="check-field span-2">
                    <input
                      type="checkbox"
                      checked={formatter.disableThinking}
                      onChange={(event) => {
                        const disableThinking = (
                          event.currentTarget as HTMLInputElement
                        ).checked;
                        setFormatter((current) => ({
                          ...current,
                          disableThinking,
                        }));
                      }}
                    />
                    <span>Disable rewrite thinking</span>
                  </label>
                  <label className="form-field span-2">
                    <span>Rewrite base URL</span>
                    <input
                      value={formatter.baseUrl}
                      placeholder="https://host/v1"
                      onChange={(event) => {
                        const baseUrl = (
                          event.currentTarget as HTMLInputElement
                        ).value;
                        setFormatter((current) => ({ ...current, baseUrl }));
                      }}
                    />
                  </label>
                  <div className="form-field">
                    <div className="voice-field-head">
                      <label htmlFor="speech-formatter-model">
                        Rewrite model
                      </label>
                      <button
                        className="voice-reset"
                        type="button"
                        aria-label="Load rewrite models"
                        onClick={() => void loadModels("speech-formatter")}
                      >
                        Load models
                      </button>
                    </div>
                    <ModelSelect
                      id="speech-formatter-model"
                      value={formatter.model}
                      models={formatterModels}
                      onChange={(model) =>
                        setFormatter((current) => ({ ...current, model }))
                      }
                    />
                  </div>
                  <label className="form-field">
                    <span>Rewrite timeout (ms)</span>
                    <input
                      type="number"
                      min={1000}
                      max={60000}
                      value={formatter.timeoutMs}
                      onChange={(event) => {
                        const timeoutMs = Number(
                          (event.currentTarget as HTMLInputElement).value,
                        );
                        setFormatter((current) => ({ ...current, timeoutMs }));
                      }}
                    />
                  </label>
                  <label className="form-field span-2">
                    <span>
                      Rewrite API key{" "}
                      {view?.speech.formatter.hasApiKey
                        ? "(saved; leave blank to keep)"
                        : "(optional)"}
                    </span>
                    <input
                      type="password"
                      value={formatter.apiKey}
                      autoComplete="off"
                      placeholder={
                        view?.speech.formatter.hasApiKey
                          ? "••••••••"
                          : "No key required"
                      }
                      onChange={(event) => {
                        const apiKey = (
                          event.currentTarget as HTMLInputElement
                        ).value;
                        setFormatter((current) => ({ ...current, apiKey }));
                      }}
                    />
                  </label>
                </>
              )}
            </>
          ) : null}
            </>
          ) : null}
        </div>
        {speech.enabled ? (
          <p className="form-note">
            Spoken rewrite turns Markdown, code, tables, and JSON into
            listenable prose. When rewriting is unavailable or fails, the
            stripped reply is read instead. Audio and engine keys stay on the
            hub.
          </p>
        ) : null}
        <div className="form-actions">
          <SettingsStatus
            dirty={dirtySpeech}
            saving={saving === "speech"}
            notice={feedback.speech?.notice}
            error={feedback.speech?.error}
          />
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
