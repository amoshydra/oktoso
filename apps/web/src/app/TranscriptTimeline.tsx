import { memo } from "react";
import type {
  BranchPoint,
  Handoff,
  Message,
  Session,
} from "@amoshydra/oktoso-contracts";
import type { HubClient } from "@amoshydra/oktoso-client";
import type { ResourceContext } from "./urls";
import {
  ActivityTiles,
  CompactionRow,
  DateSeparator,
  HandoffMessage,
  ShellRow,
  TranscriptMessage,
  type TranscriptItem,
} from "./TranscriptViews";

/**
 * Callbacks the timeline forwards, bundled so the memoized list takes one
 * stable prop instead of a dozen recreated closures.
 */
export type TranscriptActions = {
  switchBranch(point: BranchPoint, siblingId: string): void;
  retry(messageId: string): void;
  continueTurn(messageId: string): void;
  retryOptimistic(message: Message): void;
  discardOptimistic(message: Message): void;
  edit(message: Message): void;
  editTextChange(value: string): void;
  saveEdit(): void;
  cancelEdit(): void;
  previewFile(path: string): void;
  openSession(ref: string): void;
  stepOpenChange(ownerID: string, open: boolean): void;
  handoffAuto(handoff: Handoff, value: boolean): void;
};

export interface TranscriptTimelineProps {
  items: TranscriptItem[];
  messageID?: string;
  client: HubClient;
  sessionRef: string;
  sessionTitle: string;
  providerID?: string;
  directory?: string;
  resource: ResourceContext;
  branches: BranchPoint[];
  branchBusy?: string;
  canRetry: boolean;
  retryBusy?: string;
  canContinue: boolean;
  continueBusy?: string;
  canEdit: boolean;
  editMode?: "branch" | "fork";
  editingMessageID?: string;
  editText: string;
  editBusy: boolean;
  editError?: string;
  editDraftStatus?: string;
  suppressError: boolean;
  subagentStatus?: Record<string, Session["status"] | "unknown">;
  speechEnabled: boolean;
  handoffBusy?: string;
  /** Expand and highlight a step when the artifacts panel jumps to it. */
  artifactFocus?: { messageId: string; partId: string; token: number };
  actions: TranscriptActions;
}

/**
 * The mounted transcript rows.
 *
 * This is the expensive part of the session view: every message, activity
 * group, shell row, and handoff receipt. It is memoized as one unit so typing
 * in the composer — which re-renders its parent — does not rebuild it. Props
 * are state values and one stable action map; nothing here changes per
 * keystroke.
 */
export const TranscriptTimeline = memo(function TranscriptTimeline(
  props: TranscriptTimelineProps,
) {
  const { actions } = props;
  return props.items.map((item) =>
    item.kind === "date" ? (
      <DateSeparator at={item.at} key={item.key} />
    ) : item.kind === "message" ? (
      <TranscriptMessage
        message={item.message}
        focused={item.message.id === props.messageID}
        key={item.message.id}
        client={props.client}
        sessionRef={props.sessionRef}
        sessionTitle={props.sessionTitle}
        resource={props.resource}
        branchPoint={props.branches.find(
          (point) => point.messageId === item.message.id,
        )}
        branchBusy={props.branchBusy === item.message.id}
        onSwitchBranch={actions.switchBranch}
        canRetry={props.canRetry}
        retryBusy={props.retryBusy === item.message.id}
        onRetry={actions.retry}
        canContinue={props.canContinue}
        continueBusy={props.continueBusy === item.message.id}
        onContinue={actions.continueTurn}
        onRetryOptimistic={actions.retryOptimistic}
        onDiscardOptimistic={actions.discardOptimistic}
        canEdit={props.canEdit}
        editMode={props.editMode}
        onEdit={actions.edit}
        editing={props.editingMessageID === item.message.id}
        editText={
          props.editingMessageID === item.message.id ? props.editText : ""
        }
        editBusy={props.editBusy}
        editError={props.editError}
        editDraftStatus={props.editDraftStatus}
        onEditTextChange={actions.editTextChange}
        onSaveEdit={actions.saveEdit}
        onCancelEdit={actions.cancelEdit}
        suppressError={props.suppressError}
        onPreviewFile={actions.previewFile}
        onOpenSession={actions.openSession}
        onStepOpenChange={actions.stepOpenChange}
        subagentStatus={props.subagentStatus}
        speechEnabled={props.speechEnabled}
        {...(props.artifactFocus?.messageId === item.message.id
          ? {
              focusPartId: props.artifactFocus.partId,
              focusToken: props.artifactFocus.token,
            }
          : {})}
      />
    ) : item.kind === "compaction" ? (
      <div
        id={`message-${item.message.id}`}
        data-message-ids={item.message.id}
        className={
          item.message.id === props.messageID
            ? "chat-focus-target"
            : undefined
        }
        key={item.key}
      >
        <CompactionRow
          message={item.message}
          client={props.client}
          resource={props.resource}
        />
      </div>
    ) : item.kind === "shell" ? (
      <div
        id={`message-${item.message.id}`}
        data-message-ids={item.message.id}
        className={
          item.message.id === props.messageID
            ? "chat-focus-target"
            : undefined
        }
        key={item.key}
      >
        <ShellRow
          message={item.message}
          client={props.client}
          providerID={props.providerID}
          sessionRef={props.sessionRef}
          directory={props.directory}
        />
      </div>
    ) : item.kind === "handoff" ? (
      <HandoffMessage
        key={item.key}
        handoff={item.handoff}
        autoBusy={props.handoffBusy === item.handoff.id}
        onAutoChange={(value) => actions.handoffAuto(item.handoff, value)}
      />
    ) : (
      <div
        id={`message-${item.messages[0]?.id}`}
        data-message-ids={item.messages
          .map((message) => message.id)
          .join(" ")}
        className={
          item.messages.some((message) => message.id === props.messageID)
            ? "chat-focus-target"
            : undefined
        }
        key={item.key}
      >
        <ActivityTiles
          steps={item.steps}
          client={props.client}
          resource={props.resource}
          onPreviewFile={actions.previewFile}
          onOpenSession={actions.openSession}
          onStepOpenChange={actions.stepOpenChange}
          subagentStatus={props.subagentStatus}
          {...(props.artifactFocus &&
          item.messages.some(
            (message) => message.id === props.artifactFocus!.messageId,
          )
            ? {
                focusPartId: props.artifactFocus.partId,
                focusToken: props.artifactFocus.token,
              }
            : {})}
          header={{
            label: "Agent activity",
            at: item.messages[0]?.createdAt ?? 0,
            endAt:
              item.messages.at(-1)?.completedAt ??
              item.messages.at(-1)?.createdAt,
          }}
        />
      </div>
    ),
  );
});
