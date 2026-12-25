import type {
  Attention,
  AutomationApproval,
  Handoff,
} from "@amoshydra/oktoso-contracts";

export interface NeedsSummary {
  total: number;
  /** Non-zero groups in blocking-first order, e.g. `1 approval`, `2 questions`. */
  parts: string[];
}

function countLabel(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

/**
 * Roll the read-only attention lists into one line for the Overview.
 *
 * A permission prompt and an automation approval are the same act to the
 * owner, so they share the approval group. Unread and errors still count as
 * work waiting even though no decision is required.
 */
export function summarizeNeeds(
  items: Attention[],
  approvals: AutomationApproval[],
  handoffs: Handoff[] = [],
): NeedsSummary {
  const approvalsTotal =
    approvals.length +
    handoffs.length +
    items.filter(
      (item) => item.type === "permission" || item.type === "approval",
    ).length;
  const questions = items.filter((item) => item.type === "question").length;
  const unread = items.filter((item) => item.type === "unread").length;
  const errors = items.filter((item) => item.type === "error").length;

  const parts = [
    approvalsTotal > 0 ? countLabel(approvalsTotal, "approval") : undefined,
    questions > 0 ? countLabel(questions, "question") : undefined,
    unread > 0 ? `${unread} unread` : undefined,
    errors > 0 ? countLabel(errors, "error") : undefined,
  ].filter((part): part is string => Boolean(part));

  return {
    total: approvalsTotal + questions + unread + errors,
    parts,
  };
}

/**
 * The one-line answer to "does anything need me?" on the Overview.
 *
 * It is a summary, not a second Inbox: no item rows and no approve, deny, or
 * answer controls. Opening the Inbox is the only handoff, and the Inbox owns
 * the details and the actions.
 */
export function OverviewNeeds(props: {
  items: Attention[];
  approvals: AutomationApproval[];
  handoffs: Handoff[];
  onOpenInbox: () => void;
}) {
  const summary = summarizeNeeds(props.items, props.approvals, props.handoffs);
  if (summary.total === 0) return null;

  return (
    <section className="overview-needs" aria-label="Work waiting on you">
      <span className="overview-needs-marker" aria-hidden="true" />
      <p className="overview-needs-copy">
        <strong>
          {summary.total} need{summary.total === 1 ? "s" : ""} you
        </strong>
        {summary.parts.length > 0 ? (
          <span className="overview-needs-parts">
            {summary.parts.join(" · ")}
          </span>
        ) : null}
      </p>
      <button
        className="text-button overview-needs-open"
        type="button"
        onClick={props.onOpenInbox}
      >
        Open Inbox →
      </button>
    </section>
  );
}
