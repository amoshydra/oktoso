import { z } from "zod";
import { zProviderID } from "./common";

export const zShellStatus = z.enum([
  "running",
  "exited",
  "timeout",
  "killed",
  "unknown",
]);

/**
 * One provider shell command, normalized for every client.
 *
 * `id` is the hub-qualified ref (`providerID:nativeID`) and `nativeID` is the
 * provider's own id. `output` is a bounded preview; `outputSize` and
 * `outputCursor` describe the retained output so a client can page it.
 */
export const zShell = z.object({
  id: z.string().min(1),
  nativeID: z.string().min(1),
  providerID: zProviderID,
  sessionRef: z.string().optional(),
  /** Session title, when the hub could resolve the owning session. */
  sessionTitle: z.string().optional(),
  project: z.string().optional(),
  command: z.string(),
  directory: z.string().optional(),
  cwd: z.string().optional(),
  shell: z.string().optional(),
  status: zShellStatus,
  pid: z.number().int().optional(),
  exit: z.number().optional(),
  signal: z.string().optional(),
  startedAt: z.number().int().optional(),
  completedAt: z.number().int().optional(),
  background: z.boolean().optional(),
  /** Tail of the captured output, capped by the hub. */
  output: z.string().optional(),
  /** Absolute byte offset where `output` begins. */
  outputCursor: z.number().int().nonnegative().optional(),
  outputSize: z.number().int().nonnegative().optional(),
  outputTruncated: z.boolean().optional(),
  urls: z.array(z.string()).optional(),
  ports: z.array(z.number().int()).optional(),
});

export const zShellWarning = z.object({
  providerID: z.string(),
  message: z.string(),
});

export const zShellPage = z.object({
  data: z.array(zShell),
  /** Providers that could not answer; the page is partial. */
  warnings: z.array(zShellWarning).optional(),
});

export const zShellOutput = z.object({
  output: z.string(),
  cursor: z.number().int().nonnegative(),
  size: z.number().int().nonnegative(),
  truncated: z.boolean(),
  urls: z.array(z.string()).optional(),
  ports: z.array(z.number().int()).optional(),
});

export const zShellListQuery = z.object({
  provider: z.string().optional(),
  /** Only shells owned by this session. */
  sessionRef: z.string().optional(),
  status: z.enum(["running", "all"]).optional(),
});

export const zShellOutputQuery = z.object({
  cursor: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(1_048_576).optional(),
  /** Resolves the provider location when the shell is no longer listed. */
  sessionRef: z.string().optional(),
});

export const zShellStopQuery = z.object({
  /** Resolves the provider location when the shell is no longer listed. */
  sessionRef: z.string().optional(),
});

export type ShellStatus = z.infer<typeof zShellStatus>;
export type Shell = z.infer<typeof zShell>;
export type ShellWarning = z.infer<typeof zShellWarning>;
export type ShellPage = z.infer<typeof zShellPage>;
export type ShellOutput = z.infer<typeof zShellOutput>;
export type ShellListQuery = z.infer<typeof zShellListQuery>;
export type ShellOutputQuery = z.infer<typeof zShellOutputQuery>;
export type ShellStopQuery = z.infer<typeof zShellStopQuery>;

const URL_PATTERN = /\bhttps?:\/\/[^\s<>"'`\\]+/gi;
const LOCAL_PATTERN =
  /\b(?:localhost|127\.0\.0\.1|\[::1\]):(\d{2,5})\b/gi;
const PORT_PATTERN = /\bport\s+(\d{2,5})\b/gi;
const LISTENING_PATTERN =
  /\b(?:listening|serving) (?:on|at) (?:port )?(\d{2,5})\b/gi;

function trimUrl(value: string): string {
  return value.replace(/[),.;:!?\]]+$/g, "");
}

function addPort(ports: Set<number>, value: string | number): void {
  const port = typeof value === "number" ? value : Number.parseInt(value, 10);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) return;
  ports.add(port);
}

/**
 * Links a shell most likely opened: URLs in the command or its output, plus
 * bare localhost/port mentions. This is deliberately heuristic; it never
 * confirms that a port is reachable, only that the command mentioned it.
 */
export function shellLinksFromText(text: string): {
  urls: string[];
  ports: number[];
} {
  const urls = new Set<string>();
  const ports = new Set<number>();

  for (const match of text.matchAll(URL_PATTERN)) {
    const url = trimUrl(match[0]);
    if (!url) continue;
    urls.add(url);
    try {
      const parsed = new URL(url);
      if (parsed.port) addPort(ports, parsed.port);
    } catch {
      // A malformed URL is still worth showing as text; it just has no port.
    }
  }

  for (const match of text.matchAll(LOCAL_PATTERN)) {
    addPort(ports, match[1] ?? "");
    const host = match[0].slice(0, match[0].lastIndexOf(":"));
    urls.add(`http://${host}:${match[1]}/`);
  }

  for (const match of text.matchAll(PORT_PATTERN)) addPort(ports, match[1] ?? "");
  for (const match of text.matchAll(LISTENING_PATTERN)) {
    addPort(ports, match[1] ?? "");
  }

  return {
    urls: [...urls],
    ports: [...ports].sort((left, right) => left - right),
  };
}
