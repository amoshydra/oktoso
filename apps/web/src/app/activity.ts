import type { Message, MessagePart } from "@amoshydra/oktoso-contracts";
import {
  formatBytes,
  formatChars,
  formatDiff,
  formatDuration,
  formatExit,
  formatFiles,
  formatHits,
  formatLines,
} from "./metrics";
import { collectToolImages, toolOutputText } from "./tool-images";
import { answeredQuestions } from "./question-answer";

export type StepKind =
  | "think"
  | "shell"
  | "execute"
  | "read"
  | "write"
  | "edit"
  | "search"
  | "fetch"
  | "subagent"
  | "image"
  | "other";

export type StepStatus = "completed" | "running" | "error";

export type ToolPart = Extract<MessagePart, { type: "tool" }>;
export type ReasoningPart = Extract<MessagePart, { type: "reasoning" }>;
export type CompactionPart = Extract<MessagePart, { type: "compaction" }>;
export type ShellPart = Extract<MessagePart, { type: "shell" }>;
export type SyntheticPart = Extract<MessagePart, { type: "synthetic" }>;

export interface StepImagePreview {
  url: string;
  name: string;
  count: number;
}

export interface StepMetric {
  label: string;
  title: string;
  /** The label follows the clock while a tool is still running. */
  live?: boolean;
}

export interface ActivityStep {
  key: string;
  kind: StepKind;
  label: string;
  status: StepStatus;
  /** Short value under the icon; always paired with an exact `title`. */
  metric?: string;
  title?: string;
  part: ToolPart | ReasoningPart;
  /** First image returned by an image-producing tool call, if any. */
  preview?: StepImagePreview;
  startedAt?: number;
  /** Present on running steps; used to keep their duration live. */
  running?: boolean;
  /** The metric is a duration fallback that changes while the tool runs. */
  liveMetric?: boolean;
}

const TOOL_KINDS: Record<string, StepKind> = {
  shell: "shell",
  bash: "shell",
  execute: "execute",
  read: "read",
  write: "write",
  edit: "edit",
  editor: "edit",
  apply_patch: "edit",
  grep: "search",
  glob: "search",
  webfetch: "fetch",
  websearch: "fetch",
  task: "subagent",
  subagent: "subagent",
  image: "image",
};

const TOOL_LABELS: Record<StepKind, string> = {
  think: "Reasoning",
  shell: "Shell",
  execute: "Execute",
  read: "Read",
  write: "Write",
  edit: "Edit",
  search: "Search files",
  fetch: "Fetch",
  subagent: "Subagent",
  image: "Image",
  other: "Tool",
};

const LABEL_OVERRIDES: Record<string, string> = {
  grep: "Grep",
  glob: "Glob",
  webfetch: "Fetch",
  websearch: "Web search",
  apply_patch: "Patch",
};

export function toolKind(name: string): StepKind {
  return TOOL_KINDS[name.toLowerCase()] ?? "other";
}

export function stepLabel(name: string, kind: StepKind): string {
  return LABEL_OVERRIDES[name.toLowerCase()] ?? TOOL_LABELS[kind];
}

export function isCompactionPart(part: MessagePart): part is CompactionPart {
  return part.type === "compaction";
}

export function shellPart(message: Message): ShellPart | undefined {
  return message.parts.find((part): part is ShellPart => part.type === "shell");
}

export function syntheticPart(message: Message): SyntheticPart | undefined {
  return message.parts.find(
    (part): part is SyntheticPart => part.type === "synthetic",
  );
}

/** Child session reference for a subagent tool part, when the provider gives one. */
export function subagentRef(
  part: ToolPart,
  providerID: string | undefined,
): string | undefined {
  const sessionID = part.metadata?.sessionID;
  if (!providerID || typeof sessionID !== "string" || !sessionID) return undefined;
  return `${providerID}:${sessionID}`;
}

export function compactionPart(message: Message): CompactionPart | undefined {
  return message.parts.find(isCompactionPart);
}

export function stepStatus(part: ToolPart): StepStatus {
  const status = part.status.toLowerCase();
  if (status === "error" || status === "failed") return "error";
  if (status === "running" || status === "pending" || status === "streaming") {
    return "running";
  }
  return "completed";
}

const partsStepsCache = new WeakMap<
  readonly MessagePart[],
  Map<string, ActivityStep[]>
>();

export function stepsFromParts(parts: MessagePart[], keyPrefix = ""): ActivityStep[] {
  let cachedByPrefix = partsStepsCache.get(parts);
  const cached = cachedByPrefix?.get(keyPrefix);
  if (cached) return cached;
  const steps: ActivityStep[] = [];
  for (const part of parts) {
    if (part.type === "reasoning") {
      const chars = part.text.length;
      steps.push({
        key: `${keyPrefix}${steps.length}:think`,
        kind: "think",
        label: TOOL_LABELS.think,
        status: "completed",
        metric: formatChars(chars),
        title: `${chars.toLocaleString()} characters`,
        part,
      });
      continue;
    }
    if (part.type !== "tool") continue;

    const kind = toolKind(part.name);
    const status = stepStatus(part);
    const metric = stepMetric(part, kind, status);
    const preview = previewForPart(part);
    steps.push({
      key: `${keyPrefix}${part.id || steps.length}`,
      kind,
      label: stepLabel(part.name, kind),
      status,
      part,
      startedAt: part.startedAt,
      ...(status === "running" ? { running: true } : {}),
      ...(metric ? { metric: metric.label, title: metric.title } : {}),
      ...(metric?.live ? { liveMetric: true } : {}),
      ...(preview ? { preview } : {}),
    });
  }
  if (parts.length > 0) {
    if (!cachedByPrefix) {
      cachedByPrefix = new Map();
      partsStepsCache.set(parts, cachedByPrefix);
    }
    cachedByPrefix.set(keyPrefix, steps);
  }
  return steps;
}

/**
 * Recompute a live duration metric for display without invalidating the step
 * cache. Called by the activity clock each second while a tool is running.
 */
export function liveActivityStep(
  step: ActivityStep,
  now = Date.now(),
): ActivityStep {
  if (!step.liveMetric || step.part.type !== "tool") return step;
  const metric = stepMetric(step.part, step.kind, step.status, now);
  if (!metric) return step;
  return { ...step, metric: metric.label, title: metric.title };
}

export type MessageSegment =
  | { kind: "content"; parts: MessagePart[] }
  | { kind: "steps"; parts: MessagePart[]; start: number };

/**
 * Split a message into ordered content and step runs.
 *
 * Providers emit reasoning and tool calls before the text they produced.
 * Rendering the runs in order keeps the answer as the last thing the reader
 * sees; rendering all text first put the reasoning underneath its own answer.
 */
export function messageSegments(parts: MessagePart[]): MessageSegment[] {
  const segments: MessageSegment[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index]!;
    // An answered question is a visible record, not a collapsed tool step.
    const answeredQuestion =
      part.type === "tool" && answeredQuestions(part) !== undefined;
    const stepPart =
      (part.type === "tool" && !answeredQuestion) || part.type === "reasoning";
    const last = segments.at(-1);
    if (stepPart) {
      if (last?.kind === "steps") last.parts.push(part);
      else segments.push({ kind: "steps", parts: [part], start: index });
    } else if (last?.kind === "content") {
      last.parts.push(part);
    } else {
      segments.push({ kind: "content", parts: [part] });
    }
  }
  return segments;
}

/**
 * Steps are derived from immutable message objects: a stream update replaces
 * one message and leaves the rest of the transcript untouched. Caching by
 * object identity means a whole-transcript derivation only recomputes the
 * message that actually changed.
 */
const stepsCache = new WeakMap<Message, ActivityStep[]>();
const previewCache = new WeakMap<ToolPart, StepImagePreview | undefined>();

function previewForPart(part: ToolPart): StepImagePreview | undefined {
  if (previewCache.has(part)) return previewCache.get(part);
  const images = collectToolImages(part.output);
  const preview = images[0]
    ? {
        url: images[0].url,
        name: images[0].name,
        count: images.length,
      }
    : undefined;
  previewCache.set(part, preview);
  return preview;
}

export function stepsFromMessages(messages: readonly Message[]): ActivityStep[] {
  return messages.flatMap((message) => {
    let steps = stepsCache.get(message);
    if (!steps) {
      steps = stepsFromParts(message.parts, `${message.id}:`);
      stepsCache.set(message, steps);
    }
    return steps;
  });
}

export function stepMetric(
  part: ToolPart,
  kind: StepKind,
  status: StepStatus,
  now = Date.now(),
): StepMetric | undefined {
  const metadata = part.metadata ?? {};

  switch (kind) {
    case "think":
      return undefined;
    case "shell": {
      const signal = numberOrString(metadata.signal);
      const exit = numberValue(metadata.exit);
      if (signal !== undefined && signal !== 0) {
        return { label: formatExit(0, signal), title: `killed by signal ${signal}` };
      }
      if (exit !== undefined) {
        return { label: formatExit(exit), title: `exit code ${exit}` };
      }
      return durationMetric(part, status, now);
    }
    case "execute": {
      const calls = Array.isArray(metadata.toolCalls) ? metadata.toolCalls.length : undefined;
      if (calls !== undefined) {
        return {
          label: `${calls} ${calls === 1 ? "call" : "calls"}`,
          title: `${calls} tool ${calls === 1 ? "call" : "calls"}`,
        };
      }
      return durationMetric(part, status, now);
    }
    case "read": {
      const text = toolOutputText(part.output);
      if (!text) return durationMetric(part, status, now);
      const lines = text.split("\n").length;
      return { label: formatLines(lines), title: `${lines.toLocaleString()} lines` };
    }
    case "write": {
      const content = inputString(part.input, ["content", "text", "body"]);
      if (content !== undefined) {
        const bytes = new TextEncoder().encode(content).byteLength;
        return { label: formatBytes(bytes), title: `${bytes.toLocaleString()} bytes` };
      }
      return durationMetric(part, status, now);
    }
    case "edit": {
      const diff = diffStats(metadata);
      if (diff) {
        return {
          label: formatDiff(diff.adds, diff.removes),
          title: `+${diff.adds.toLocaleString()} −${diff.removes.toLocaleString()} lines`,
        };
      }
      return durationMetric(part, status, now);
    }
    case "search": {
      const matches = numberValue(metadata.matches);
      if (matches !== undefined) {
        return { label: formatHits(matches), title: `${matches.toLocaleString()} matches` };
      }
      const count = numberValue(metadata.count);
      if (count !== undefined) {
        return { label: formatFiles(count), title: `${count.toLocaleString()} files` };
      }
      return durationMetric(part, status, now);
    }
    case "subagent":
      return { label: "launched", title: "child session launched" };
    default:
      return durationMetric(part, status, now);
  }
}

export function stepDuration(
  part: ToolPart,
  now = Date.now(),
): number | undefined {
  if (part.startedAt === undefined) return undefined;
  const end = part.completedAt ?? (stepStatus(part) === "running" ? now : undefined);
  if (end === undefined || end < part.startedAt) return undefined;
  return end - part.startedAt;
}

function durationMetric(
  part: ToolPart,
  status: StepStatus,
  now: number,
): StepMetric | undefined {
  const duration = stepDuration(part, now);
  if (duration === undefined) return undefined;
  return {
    label: formatDuration(duration),
    title: `${duration.toLocaleString()} ms`,
    ...(status === "running" ? { live: true } : {}),
  };
}

function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function numberOrString(value: unknown): number | string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.length > 0) return value;
  return undefined;
}

function inputString(input: unknown, keys: string[]): string | undefined {
  if (!input || typeof input !== "object") return undefined;
  const record = input as Record<string, unknown>;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string") return value;
  }
  return undefined;
}

function diffStats(
  metadata: Record<string, unknown>,
): { adds: number; removes: number } | undefined {
  const files = metadata.files;
  if (!Array.isArray(files)) return undefined;
  let adds = 0;
  let removes = 0;
  let found = false;
  for (const file of files) {
    if (!file || typeof file !== "object") continue;
    const patch = (file as Record<string, unknown>).patch;
    if (typeof patch !== "string") continue;
    found = true;
    for (const line of patch.split("\n")) {
      if (line.startsWith("+++") || line.startsWith("---")) continue;
      if (line.startsWith("+")) adds += 1;
      else if (line.startsWith("-")) removes += 1;
    }
  }
  return found ? { adds, removes } : undefined;
}
