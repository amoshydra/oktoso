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

const artifactCache = new WeakMap<Message, string[]>();
const subagentCache = new WeakMap<
  Message,
  { providerID: string | undefined; refs: string[] }
>();

/** Every distinct absolute path named by a write/edit/read tool part. */
export function artifactPathsIncremental(
  messages: readonly Message[],
  directory: string | undefined,
): string[] {
  const paths = new Set<string>();
  for (const message of messages) {
    let raws = artifactCache.get(message);
    if (!raws) {
      raws = [];
      for (const part of message.parts) {
        const raw = artifactPathFromToolPart(part);
        if (raw) raws.push(raw);
      }
      artifactCache.set(message, raws);
    }
    for (const raw of raws) {
      const absolute = resolveArtifactPath(directory, raw);
      if (absolute) paths.add(absolute);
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
    let entry = subagentCache.get(message);
    if (!entry || entry.providerID !== providerID) {
      const found: string[] = [];
      for (const part of message.parts) {
        if (part.type !== "tool" || toolKind(part.name) !== "subagent") continue;
        const ref = subagentRef(part, providerID);
        if (ref) found.push(ref);
      }
      entry = { providerID, refs: found };
      subagentCache.set(message, entry);
    }
    for (const ref of entry.refs) refs.add(ref);
  }
  return [...refs].sort();
}
