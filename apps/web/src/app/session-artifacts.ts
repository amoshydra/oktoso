import type { Message, MessagePart } from "@amoshydra/oktoso-contracts";
import {
  artifactPathFromToolPart,
  resolveArtifactPath,
} from "@amoshydra/oktoso-contracts";
import { diffLines } from "./line-diff";
import { compactNumber, formatBytes, formatDiff } from "./metrics";
import { lineCount } from "./payload";
import { collectToolImages, toolOutputText } from "./tool-images";

export type ArtifactOp = "read" | "write" | "edit";

export interface ArtifactStepRef {
  messageId: string;
  partId: string;
}

export interface SessionImageArtifact {
  kind: "image";
  id: string;
  name: string;
  /** Absolute path when it resolves, otherwise the raw tool input path. */
  path: string;
  /** Path relative to the session directory when inside it. */
  displayPath: string;
  folder: string;
  url: string;
  mimeType?: string;
  op: "read";
  at: number;
  count: number;
  ref: ArtifactStepRef;
}

export interface SessionFileArtifact {
  kind: "file";
  id: string;
  name: string;
  path: string;
  displayPath: string;
  folder: string;
  op: ArtifactOp;
  at: number;
  count: number;
  metric: string;
  /** Snapshot text for a read result or a write call. */
  content?: string;
  /** Edit tool old/new blocks. */
  oldText?: string;
  newText?: string;
  language?: string;
  ref: ArtifactStepRef;
}

export type SessionArtifact = SessionImageArtifact | SessionFileArtifact;

export interface SessionArtifacts {
  images: SessionImageArtifact[];
  files: SessionFileArtifact[];
  total: number;
}

const TOOL_OPS: Record<string, ArtifactOp> = {
  read: "read",
  write: "write",
  edit: "edit",
};

const IMAGE_PATH =
  /\.(?:png|jpe?g|gif|webp|avif|bmp|tiff?)(?:[?#]|$)/i;

interface RawImageEvent {
  kind: "image";
  rawPath: string;
  url: string;
  mimeType?: string;
  partId: string;
  messageId: string;
  at: number;
  index: number;
}

interface RawFileEvent {
  kind: "file";
  op: ArtifactOp;
  rawPath: string;
  content?: string;
  oldText?: string;
  newText?: string;
  partId: string;
  messageId: string;
  at: number;
}

type RawArtifactEvent = RawImageEvent | RawFileEvent;

const eventCache = new WeakMap<Message, RawArtifactEvent[]>();
const messageDescriptorCache = new WeakMap<Message, string>();
let descriptorSequence = 0;

interface ResolvedArtifactPath {
  directory: string | undefined;
  absolute: string;
  displayPath: string;
  name: string;
  folder: string;
}

const resolvedPathCache = new WeakMap<RawArtifactEvent, ResolvedArtifactPath>();

function resolvedPathFor(
  event: RawArtifactEvent,
  directory: string | undefined,
): ResolvedArtifactPath {
  const cached = resolvedPathCache.get(event);
  if (cached && cached.directory === directory) return cached;
  const absolute =
    resolveArtifactPath(directory, event.rawPath) ?? event.rawPath.trim();
  const displayPath = displayPathFor(absolute, event.rawPath, directory);
  const resolved: ResolvedArtifactPath = {
    directory,
    absolute,
    displayPath,
    name: baseName(displayPath) || baseName(absolute),
    folder: folderFor(displayPath),
  };
  resolvedPathCache.set(event, resolved);
  return resolved;
}

/**
 * Exact descriptor for one message's artifact-affecting events.
 *
 * Messages are immutable in the client, so a text-only streaming update gets a
 * new message object whose descriptor is empty; messages carrying tool events
 * receive a fresh sequence number, which invalidates any aggregate fingerprint.
 */
function artifactMessageDescriptor(message: Message): string {
  const cached = messageDescriptorCache.get(message);
  if (cached !== undefined) return cached;
  const events = eventsForMessage(message);
  const descriptor =
    events.length > 0
      ? `${message.id}:${++descriptorSequence}:${events.length}`
      : "";
  messageDescriptorCache.set(message, descriptor);
  return descriptor;
}

function partTime(part: Extract<MessagePart, { type: "tool" }>, message: Message): number {
  return part.completedAt ?? part.startedAt ?? message.createdAt;
}

function inputString(input: unknown, keys: readonly string[]): string | undefined {
  if (!input || typeof input !== "object") return undefined;
  const record = input as Record<string, unknown>;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string") return value;
  }
  return undefined;
}

function eventsForMessage(message: Message): RawArtifactEvent[] {
  const cached = eventCache.get(message);
  if (cached) return cached;
  const events: RawArtifactEvent[] = [];
  for (const part of message.parts) {
    if (part.type !== "tool") continue;
    const op = TOOL_OPS[part.name.toLowerCase()];
    const rawPath = artifactPathFromToolPart(part);
    if (!op || !rawPath) continue;
    const at = partTime(part, message);
    const partId = part.id;

    if (op === "read") {
      const images = collectToolImages(part.output);
      if (images.length > 0) {
        images.forEach((image, index) => {
          events.push({
            kind: "image",
            rawPath,
            url: image.url,
            ...(image.mimeType ? { mimeType: image.mimeType } : {}),
            partId,
            messageId: message.id,
            at,
            index,
          });
        });
        continue;
      }
      const content = toolOutputText(part.output);
      events.push({
        kind: "file",
        op,
        rawPath,
        ...(content !== undefined ? { content } : {}),
        partId,
        messageId: message.id,
        at,
      });
      continue;
    }

    if (op === "write") {
      const content = inputString(part.input, ["content", "text", "body"]);
      events.push({
        kind: "file",
        op,
        rawPath,
        ...(content !== undefined ? { content } : {}),
        partId,
        messageId: message.id,
        at,
      });
      continue;
    }

    const oldText = inputString(part.input, ["oldString", "old_string", "old"]);
    const newText = inputString(part.input, ["newString", "new_string", "new"]);
    events.push({
      kind: "file",
      op,
      rawPath,
      ...(oldText !== undefined ? { oldText } : {}),
      ...(newText !== undefined ? { newText } : {}),
      partId,
      messageId: message.id,
      at,
    });
  }
  eventCache.set(message, events);
  return events;
}

function baseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
}

function displayPathFor(absolute: string, raw: string, directory?: string): string {
  const root = directory?.trim().replace(/\/+$/, "");
  if (root && absolute === root) return baseName(root);
  if (root && absolute.startsWith(`${root}/`)) {
    return absolute.slice(root.length + 1);
  }
  return absolute || raw;
}

function folderFor(displayPath: string): string {
  const normalized = displayPath.replace(/\\/g, "/");
  const slash = normalized.lastIndexOf("/");
  return slash > 0 ? normalized.slice(0, slash) : slash === 0 ? "/" : "";
}

function languageFor(name: string): string | undefined {
  const dot = name.lastIndexOf(".");
  if (dot < 0 || dot === name.length - 1) return undefined;
  const extension = name.slice(dot + 1).toLowerCase();
  const language: Record<string, string> = {
    ts: "typescript",
    tsx: "tsx",
    js: "javascript",
    jsx: "jsx",
    mjs: "javascript",
    cjs: "javascript",
    json: "json",
    py: "python",
    sh: "bash",
    bash: "bash",
    zsh: "bash",
    yml: "yaml",
    yaml: "yaml",
    md: "markdown",
    markdown: "markdown",
    css: "css",
    scss: "css",
    html: "html",
    htm: "html",
    xml: "xml",
    go: "go",
    rs: "rust",
    sql: "sql",
    diff: "diff",
    patch: "diff",
  };
  return language[extension] ?? extension;
}

function linesLabel(content: string | undefined): string {
  if (content === undefined) return "—";
  const lines = lineCount(content);
  return `${compactNumber(lines)} ${lines === 1 ? "line" : "lines"}`;
}

function imageMime(url: string, mimeType?: string): string | undefined {
  if (mimeType) return mimeType;
  const match = /^data:(image\/[a-z0-9.+-]+);/i.exec(url);
  return match?.[1];
}

interface FileAccumulator {
  path: string;
  displayPath: string;
  name: string;
  folder: string;
  count: number;
  lastRead?: Extract<RawFileEvent, { kind: "file" }>;
  lastWrite?: Extract<RawFileEvent, { kind: "file" }>;
  lastEdit?: Extract<RawFileEvent, { kind: "file" }>;
}

interface FileDetails {
  metric: string;
  content?: string;
  oldText?: string;
  newText?: string;
  language?: string;
}

const fileDetailsCache = new WeakMap<RawFileEvent, FileDetails>();

function fileDetailsFor(chosen: RawFileEvent, name: string): FileDetails {
  const cached = fileDetailsCache.get(chosen);
  if (cached) return cached;
  const op = chosen.op;
  const language = languageFor(name);
  let metric = "—";
  let content: string | undefined;
  let oldText: string | undefined;
  let newText: string | undefined;
  if (op === "edit") {
    oldText = chosen.oldText;
    newText = chosen.newText;
    if (oldText !== undefined || newText !== undefined) {
      const diff = diffLines(oldText ?? "", newText ?? "");
      metric = formatDiff(diff.adds, diff.removes);
    }
  } else {
    content = chosen.content;
    if (op === "write") {
      const bytes = new TextEncoder().encode(content ?? "").byteLength;
      metric = formatBytes(bytes);
    } else {
      metric = linesLabel(content);
    }
  }
  const details: FileDetails = {
    metric,
    ...(content !== undefined ? { content } : {}),
    ...(oldText !== undefined ? { oldText } : {}),
    ...(newText !== undefined ? { newText } : {}),
    ...(language ? { language } : {}),
  };
  fileDetailsCache.set(chosen, details);
  return details;
}

function fileArtifactFrom(accumulator: FileAccumulator): SessionFileArtifact | undefined {
  const changedOp =
    accumulator.lastWrite && accumulator.lastEdit
      ? accumulator.lastEdit.at >= accumulator.lastWrite.at
        ? accumulator.lastEdit
        : accumulator.lastWrite
      : accumulator.lastEdit ?? accumulator.lastWrite;
  const chosen = changedOp ?? accumulator.lastRead;
  if (!chosen) return undefined;
  const details = fileDetailsFor(chosen, accumulator.name);
  return {
    kind: "file",
    id: accumulator.path,
    name: accumulator.name,
    path: accumulator.path,
    displayPath: accumulator.displayPath,
    folder: accumulator.folder,
    op: chosen.op,
    at: chosen.at,
    count: accumulator.count,
    metric: details.metric,
    ...(details.content !== undefined ? { content: details.content } : {}),
    ...(details.oldText !== undefined ? { oldText: details.oldText } : {}),
    ...(details.newText !== undefined ? { newText: details.newText } : {}),
    ...(details.language ? { language: details.language } : {}),
    ref: { messageId: chosen.messageId, partId: chosen.partId },
  };
}

/**
 * Derive the session-level image and file artifacts from loaded transcript
 * messages.
 *
 * Per-message work is cached by message identity, matching the other
 * whole-transcript derivations: a streaming update only re-parses the changed
 * message. Images are keyed by read path; files keep their read/write/edit
 * history and surface the latest change, or the latest read when untouched.
 */
export function deriveSessionArtifacts(
  messages: readonly Message[],
  directory: string | undefined,
): SessionArtifacts {
  const images = new Map<string, SessionImageArtifact>();
  const files = new Map<string, FileAccumulator>();

  // Keep raw events stable across calls so the message id can be attached
  // without re-parsing the message.
  const rawEvents: RawArtifactEvent[] = [];
  for (const message of messages) {
    for (const event of eventsForMessage(message)) rawEvents.push(event);
  }

  for (const event of rawEvents) {
    if (event.kind === "image") {
      const resolved = resolvedPathFor(event, directory);
      const { absolute, displayPath, folder } = resolved;
      const id = event.index > 0 ? `${absolute}#${event.index}` : absolute;
      const existing = images.get(id);
      const name = resolved.name || `Image ${event.index + 1}`;
      const mimeType = imageMime(event.url, event.mimeType);
      if (existing) {
        existing.count += 1;
        if (event.at >= existing.at) {
          existing.at = event.at;
          existing.url = event.url;
          existing.name = name;
          existing.displayPath = displayPath;
          existing.folder = folder;
          existing.ref = {
            messageId: event.messageId,
            partId: event.partId,
          };
          if (mimeType) existing.mimeType = mimeType;
        }
      } else {
        images.set(id, {
          kind: "image",
          id,
          name,
          path: absolute,
          displayPath,
          folder,
          url: event.url,
          ...(mimeType ? { mimeType } : {}),
          op: "read",
          at: event.at,
          count: 1,
          ref: { messageId: event.messageId, partId: event.partId },
        });
      }
      continue;
    }

    const resolved = resolvedPathFor(event, directory);
    const { absolute, displayPath, name, folder } = resolved;
    if (IMAGE_PATH.test(name)) {
      // A read of an image without image bytes in the output still stays out of
      // the files list; it has no renderable thumbnail to show.
      continue;
    }
    const existing = files.get(absolute);
    const accumulator =
      existing ??
      ({
        path: absolute,
        displayPath,
        name,
        folder,
        count: 0,
      } satisfies FileAccumulator);
    accumulator.count += 1;
    if (event.op === "read") accumulator.lastRead = event;
    else if (event.op === "write") accumulator.lastWrite = event;
    else accumulator.lastEdit = event;
    files.set(absolute, accumulator);
  }

  const imageList = [...images.values()].sort(
    (left, right) => right.at - left.at || left.name.localeCompare(right.name),
  );
  const fileList: SessionFileArtifact[] = [];
  for (const accumulator of files.values()) {
    const artifact = fileArtifactFrom(accumulator);
    if (artifact) fileList.push(artifact);
  }
  fileList.sort((left, right) => {
    const leftChanged = left.op === "read" ? 1 : 0;
    const rightChanged = right.op === "read" ? 1 : 0;
    if (leftChanged !== rightChanged) return leftChanged - rightChanged;
    return right.at - left.at || left.name.localeCompare(right.name);
  });

  return {
    images: imageList,
    files: fileList,
    total: imageList.length + fileList.length,
  };
}

export interface SessionArtifactsTracker {
  /**
   * Re-derive artifacts only when an artifact-bearing message or the session
   * directory changed. Text-only stream updates return the previous object
   * identity, so the memoized panel does not re-render.
   */
  update(
    messages: readonly Message[],
    directory: string | undefined,
  ): SessionArtifacts;
  /**
   * Cheap total for the topbar badge. It resolves only each event's artifact
   * identity (no snapshots, diffs, metrics, or sorting), and diffs the message
   * list by identity so prepending older pages only indexes the new page.
   * `update` remains the full derivation for the mounted Artifacts panel.
   */
  count(
    messages: readonly Message[],
    directory: string | undefined,
  ): number;
}

interface MessageArtifactKeys {
  directory: string | undefined;
  keys: string[];
}

const countKeysCache = new WeakMap<Message, MessageArtifactKeys>();

function artifactKeyForEvent(
  event: RawArtifactEvent,
  directory: string | undefined,
): string | undefined {
  const resolved = resolvedPathFor(event, directory);
  if (event.kind === "image") {
    const id =
      event.index > 0 ? `${resolved.absolute}#${event.index}` : resolved.absolute;
    return `image:${id}`;
  }
  return IMAGE_PATH.test(resolved.name) ? undefined : `file:${resolved.absolute}`;
}

function artifactKeysForMessage(
  message: Message,
  directory: string | undefined,
): string[] {
  const cached = countKeysCache.get(message);
  if (cached && cached.directory === directory) return cached.keys;
  const keys = new Set<string>();
  for (const event of eventsForMessage(message)) {
    const key = artifactKeyForEvent(event, directory);
    if (key) keys.add(key);
  }
  const entry: MessageArtifactKeys = { directory, keys: [...keys] };
  countKeysCache.set(message, entry);
  return entry.keys;
}

/**
 * Per-session tracker for the memoized artifacts panel.
 *
 * The transcript is a live list: every streaming delta produces a new message
 * object. Scanning messages for their cached descriptor is cheap, and when the
 * descriptor list and directory match the previous update, the previous result
 * is returned unchanged. It is safe for one tracker to live for one session
 * view; directory changes and any tool-event change invalidate it.
 */
export function createSessionArtifactsTracker(): SessionArtifactsTracker {
  let lastKey: string | undefined;
  let lastArtifacts: SessionArtifacts | undefined;
  let previousMessages: readonly Message[] | undefined;
  let previousDirectory: string | undefined;
  const keyCounts = new Map<string, number>();
  let uniqueCount = 0;

  const addMessage = (message: Message, directory: string | undefined) => {
    for (const key of artifactKeysForMessage(message, directory)) {
      const next = (keyCounts.get(key) ?? 0) + 1;
      keyCounts.set(key, next);
      if (next === 1) uniqueCount += 1;
    }
  };

  const removeMessage = (
    message: Message,
    directory: string | undefined,
  ) => {
    for (const key of artifactKeysForMessage(message, directory)) {
      const next = (keyCounts.get(key) ?? 0) - 1;
      if (next <= 0) {
        if (keyCounts.delete(key)) uniqueCount -= 1;
      } else {
        keyCounts.set(key, next);
      }
    }
  };

  return {
    update(messages, directory) {
      const descriptors: string[] = [];
      for (const message of messages) {
        const descriptor = artifactMessageDescriptor(message);
        if (descriptor) descriptors.push(descriptor);
      }
      const key = JSON.stringify([directory ?? null, descriptors]);
      if (lastArtifacts && key === lastKey) return lastArtifacts;
      const next = deriveSessionArtifacts(messages, directory);
      lastKey = key;
      lastArtifacts = next;
      return next;
    },
    count(messages, directory) {
      const previous = previousMessages;
      if (!previous || previousDirectory !== directory) {
        keyCounts.clear();
        uniqueCount = 0;
        for (const message of messages) addMessage(message, directory);
      } else {
        const shared = Math.min(previous.length, messages.length);
        let prefix = 0;
        while (prefix < shared && previous[prefix] === messages[prefix]) {
          prefix += 1;
        }
        const maxSuffix = shared - prefix;
        let suffix = 0;
        while (
          suffix < maxSuffix &&
          previous[previous.length - 1 - suffix] ===
            messages[messages.length - 1 - suffix]
        ) {
          suffix += 1;
        }
        const previousEnd = previous.length - suffix;
        for (let index = prefix; index < previousEnd; index += 1) {
          removeMessage(previous[index]!, directory);
        }
        const nextEnd = messages.length - suffix;
        for (let index = prefix; index < nextEnd; index += 1) {
          addMessage(messages[index]!, directory);
        }
      }
      previousMessages = messages;
      previousDirectory = directory;
      return uniqueCount;
    },
  };
}

/** Whether a file name looks like a raster image path. */
export function isImagePath(value: string): boolean {
  return IMAGE_PATH.test(value);
}
