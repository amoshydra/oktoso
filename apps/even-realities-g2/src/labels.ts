import type {
  Attention,
  AttentionType,
  Session,
} from "@amoshydra/oktoso-contracts";
import { clampLine } from "@amoshydra/oktoso-wearable-core";

export const SUBAGENT_GLYPH = "›";

export interface LegendEntry {
  glyph: string;
  label: string;
}

export const GLYPH_LEGEND: LegendEntry[] = [
  { glyph: "●", label: "Unread" },
  { glyph: "?", label: "Question" },
  { glyph: "■", label: "Permission" },
  { glyph: "▲", label: "Approval" },
  { glyph: "!", label: "Error" },
  { glyph: "▶", label: "Running" },
  { glyph: "▼", label: "Offline" },
  { glyph: "◇", label: "Idle" },
  { glyph: "◆", label: "Attention" },
  { glyph: SUBAGENT_GLYPH, label: "Selected / child" },
  { glyph: `${SUBAGENT_GLYPH}?`, label: "Child question" },
  { glyph: `${SUBAGENT_GLYPH}■`, label: "Child permission" },
];

export function legendRows(): string[] {
  return GLYPH_LEGEND.map((entry) => `${entry.glyph}  ${entry.label}`);
}

const ATTENTION_GLYPHS: Record<AttentionType, string> = {
  permission: "■",
  approval: "▲",
  question: "?",
  unread: "●",
  error: "!",
};

export function attentionGlyph(type: AttentionType): string {
  return ATTENTION_GLYPHS[type] ?? "◆";
}

export function subagentPrefix(parentRef?: string): string {
  return parentRef ? SUBAGENT_GLYPH : "";
}

/** Error rows name the provider so a failure is attributable at a glance. */
function providerPrefix(item: Attention): string {
  if (item.type !== "error") return "";
  const provider = item.sessionRef.split(":")[0];
  return provider ? `${provider} · ` : "";
}

/** One label string for both the inbox row and the attention header. */
function attentionLabel(item: Attention): string {
  return `${subagentPrefix(item.parentRef)}${attentionGlyph(item.type)} ${providerPrefix(item)}${item.title}`;
}

export function attentionRowLabel(item: Attention): string {
  return clampLine(attentionLabel(item), 54);
}

export function attentionHeader(item: Attention): string {
  return clampLine(attentionLabel(item), 40);
}

export function sessionMarker(
  parentRef: string | undefined,
  hasQuestion: boolean,
): string {
  const parent = subagentPrefix(parentRef);
  const glyph = hasQuestion ? "?" : "";
  return parent && glyph
    ? `${parent}${glyph} `
    : parent
      ? `${parent} `
      : glyph
        ? `${glyph} `
        : "";
}

export function sessionGlyph(
  session: Session,
  hasQuestion: boolean,
): string {
  if (hasQuestion) return "?";
  if (session.status === "error") return "!";
  if (session.unread) return "●";
  if (session.status === "running") return "▶";
  if (session.status === "offline") return "▼";
  return "◇";
}

/** The glyph for a status when only the status is known (no full session). */
export function statusGlyph(status: Session["status"] | undefined): string {
  if (status === "error") return "!";
  if (status === "running") return "▶";
  if (status === "offline") return "▼";
  return "◇";
}

export function sessionRowLabel(
  session: Session,
  hasQuestion: boolean,
): string {
  return clampLine(
    `${subagentPrefix(session.parentRef)}${sessionGlyph(session, hasQuestion)} ${session.title}`,
    54,
  );
}

export function sessionHeader(
  session: Pick<Session, "parentRef" | "project" | "title">,
): string {
  const title = session.project
    ? `${session.project} · ${session.title}`
    : session.title;
  return clampLine(`${subagentPrefix(session.parentRef)}${title}`, 40);
}
