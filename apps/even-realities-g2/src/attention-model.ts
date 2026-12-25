import type { Attention } from "@amoshydra/oktoso-contracts";

/**
 * Blocking items always come first. The hub sorts too, but the glass keeps its
 * own guarantee so a provider-specific list cannot push a permission or
 * question behind an unread row.
 */
export function sortAttention(items: Attention[]): Attention[] {
  return [...items].sort((left, right) => {
    const leftBlocking = left.priority === "blocking" ? 0 : 1;
    const rightBlocking = right.priority === "blocking" ? 0 : 1;
    return leftBlocking - rightBlocking;
  });
}

/**
 * The first Inbox page holds five rows, but every blocking item must remain
 * reachable. Unread rows fill the remaining slots and `More` expands the rest.
 */
export function visibleAttention(
  items: Attention[],
  expanded: boolean,
): Attention[] {
  if (expanded) return items;
  const blocking = items.filter((item) => item.priority === "blocking");
  const normal = items.filter((item) => item.priority !== "blocking");
  const limit = Math.max(5, blocking.length);
  return [...blocking, ...normal.slice(0, Math.max(0, limit - blocking.length))];
}

/**
 * Which Inbox rows skip the action screen.
 *
 * An unread or error row has one meaningful next step: open the chat. Opening
 * already marks unread read, and an error's Dismiss lives in the chat menu. A
 * Mark read / Open chooser only adds a tap. Permission, approval, and question
 * rows keep their screen because approving, denying, or answering is the point.
 */
export function opensChatDirectly(item: Attention): boolean {
  return item.type === "unread" || item.type === "error";
}

export interface AttentionActionRow {
  id: string;
  label: string;
}

/**
 * Rows for the attention detail. A provider-native question leads with
 * `Answer in chat`, where the normal answer/voice flow sends the answer and
 * the hub maps it onto the provider form. The raw provider answer action is
 * hidden on the glass because it carries no field values; the phone form
 * remains available for complex forms. Unread question summaries keep the chat
 * action because their detail is the only triage entry.
 */
export function attentionActionsFor(
  item: Attention,
  hasQuestionSummary: boolean,
): AttentionActionRow[] {
  const actions = item.actions
    .filter((action) => action.id !== "answer")
    .map((action) => ({ id: action.id, label: action.label }));
  const openChat: AttentionActionRow = {
    id: "open_chat",
    label: hasQuestionSummary ? "Answer in chat" : "Open chat",
  };
  if (item.type === "question") {
    return [openChat, ...actions];
  }
  return [...actions, openChat];
}
