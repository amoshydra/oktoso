import type { Message } from "@amoshydra/oktoso-contracts";
import {
  artifactPathFromToolPart,
  resolveArtifactPath,
} from "@amoshydra/oktoso-contracts";
import { subagentRef, toolKind } from "./activity";

/**
 * Incremental whole-transcript derivations.
 *
 * Message objects are immutable in the client: a coalesced stream update
 * replaces one message and leaves every other array entry untouched. Keying the
 * per-message work on the object itself means an update only recomputes the
 * message that changed, instead of rescanning the whole loaded transcript.
 *
 * Directory and provider are part of the result, not the message, so they are
 * stored beside it and the entry is rebuilt when they change.
 */

const rawArtifactCache = new WeakMap<Message, string[]>();
interface ResolvedArtifactPaths {
  directory: string | undefined;
  paths: string[];
}
const resolvedArtifactCache = new WeakMap<Message, ResolvedArtifactPaths>();
const subagentCache = new WeakMap<
  Message,
  { providerID: string | undefined; refs: string[] }
>();

function rawArtifactPaths(message: Message): string[] {
  let raws = rawArtifactCache.get(message);
  if (!raws) {
    raws = [];
    for (const part of message.parts) {
      const raw = artifactPathFromToolPart(part);
      if (raw) raws.push(raw);
    }
    rawArtifactCache.set(message, raws);
  }
  return raws;
}

function resolvedArtifactPaths(
  message: Message,
  directory: string | undefined,
): string[] {
  const cached = resolvedArtifactCache.get(message);
  if (cached && cached.directory === directory) return cached.paths;
  const paths: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawArtifactPaths(message)) {
    const absolute = resolveArtifactPath(directory, raw);
    if (absolute && !seen.has(absolute)) {
      seen.add(absolute);
      paths.push(absolute);
    }
  }
  const entry: ResolvedArtifactPaths = { directory, paths };
  resolvedArtifactCache.set(message, entry);
  return paths;
}

function subagentRefsForMessage(
  message: Message,
  providerID: string | undefined,
): string[] {
  let entry = subagentCache.get(message);
  if (!entry || entry.providerID !== providerID) {
    const seen = new Set<string>();
    const found: string[] = [];
    for (const part of message.parts) {
      if (part.type !== "tool" || toolKind(part.name) !== "subagent") continue;
      const ref = subagentRef(part, providerID);
      if (ref && !seen.has(ref)) {
        seen.add(ref);
        found.push(ref);
      }
    }
    entry = { providerID, refs: found };
    subagentCache.set(message, entry);
  }
  return entry.refs;
}

interface IncrementalMessageSet {
  run(
    messages: readonly Message[],
    dependency: string | undefined,
  ): string[];
}

/**
 * A content-stable set of strings contributed by each message.
 *
 * The message list is diffed by object identity: appends, streaming updates,
 * and older-page prepends only process the changed region. The returned array
 * keeps its identity when the set did not change, so memoized consumers such
 * as the transcript resource context do not re-render on every stream delta.
 */
function createIncrementalMessageSet(
  keysForMessage: (
    message: Message,
    dependency: string | undefined,
  ) => readonly string[],
  sortOutput = false,
): IncrementalMessageSet {
  let previousMessages: readonly Message[] | undefined;
  let previousDependency: string | undefined;
  const counts = new Map<string, number>();
  let current: string[] = [];

  const add = (message: Message, dependency: string | undefined) => {
    for (const key of keysForMessage(message, dependency)) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  };
  const remove = (message: Message, dependency: string | undefined) => {
    for (const key of keysForMessage(message, dependency)) {
      const remaining = (counts.get(key) ?? 0) - 1;
      if (remaining <= 0) counts.delete(key);
      else counts.set(key, remaining);
    }
  };

  return {
    run(messages, dependency) {
      if (!previousMessages || previousDependency !== dependency) {
        counts.clear();
        for (const message of messages) add(message, dependency);
        const next = [...counts.keys()];
        if (sortOutput) next.sort();
        current = next;
        previousMessages = messages;
        previousDependency = dependency;
        return current;
      }

      const previous = previousMessages;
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
      const before = new Set(counts.keys());
      const previousEnd = previous.length - suffix;
      for (let index = prefix; index < previousEnd; index += 1) {
        remove(previous[index]!, dependency);
      }
      const nextEnd = messages.length - suffix;
      for (let index = prefix; index < nextEnd; index += 1) {
        add(messages[index]!, dependency);
      }
      previousMessages = messages;

      let unchanged = before.size === counts.size;
      if (unchanged) {
        for (const key of before) {
          if (!counts.has(key)) {
            unchanged = false;
            break;
          }
        }
      }
      if (!unchanged) {
        const next = [...counts.keys()];
        if (sortOutput) next.sort();
        current = next;
      }
      return current;
    },
  };
}

/** Every distinct absolute path named by a write/edit/read tool part. */
export function artifactPathsIncremental(
  messages: readonly Message[],
  directory: string | undefined,
): string[] {
  const paths = new Set<string>();
  for (const message of messages) {
    for (const path of resolvedArtifactPaths(message, directory)) {
      paths.add(path);
    }
  }
  return [...paths];
}

/** Sorted refs of session subagents launched from this transcript. */
export function subagentRefsIncremental(
  messages: readonly Message[],
  providerID: string | undefined,
): string[] {
  const refs = new Set<string>();
  for (const message of messages) {
    for (const ref of subagentRefsForMessage(message, providerID)) {
      refs.add(ref);
    }
  }
  return [...refs].sort();
}

export interface TranscriptDerivationsTracker {
  /** Content-stable absolute artifact paths for the loaded transcript. */
  artifactPaths(
    messages: readonly Message[],
    directory: string | undefined,
  ): string[];
  /** Content-stable sorted subagent refs for the loaded transcript. */
  subagentRefs(
    messages: readonly Message[],
    providerID: string | undefined,
  ): string[];
}

/** Per-session trackers for the resource context and child-session effects. */
export function createTranscriptDerivationsTracker(): TranscriptDerivationsTracker {
  const paths = createIncrementalMessageSet(resolvedArtifactPaths);
  const refs = createIncrementalMessageSet(subagentRefsForMessage, true);
  return {
    artifactPaths: (messages, directory) => paths.run(messages, directory),
    subagentRefs: (messages, providerID) => refs.run(messages, providerID),
  };
}
