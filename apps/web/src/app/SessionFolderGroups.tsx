import { Icon } from "./Icon";
import { SessionTree, type SessionTreeLabels } from "./SessionTree";
import { folderSignal, previewFolderNodes } from "./session-preview";
import type { SessionFolderTreeGroup } from "./session-context";
import { providerLabel, relativeTime } from "./app-helpers";

export interface SessionFolderGroupsProps {
  groups: SessionFolderTreeGroup[];
  /** The open session, kept in the preview even when it is not active. */
  activeRef?: string;
  expanded: Set<string>;
  onToggle: (ref: string) => void;
  onOpen: (ref: string) => void;
  labels: SessionTreeLabels;
  collapsed: Set<string>;
  full: Set<string>;
  onToggleFolder: (key: string) => void;
  onToggleFull: (key: string) => void;
  /** Show a quiet running or attention marker in the folder header. */
  showSignals?: boolean;
  /** Keeps DOM ids unique when two folder lists render at once. */
  idPrefix?: string;
}

/**
 * Folder-grouped session rows with an inline `+N` control.
 *
 * Shared by the chat sidebar and the Sessions page so both surfaces use the
 * same preview rule, hover grammar, and expansion state.
 */
export function SessionFolderGroups(props: SessionFolderGroupsProps) {
  const now = Date.now();
  const prefix = props.idPrefix ?? "folder";

  return (
    <div className="session-folder-groups">
      {props.groups.map((group) => {
        const open = !props.collapsed.has(group.key);
        const full = props.full.has(group.key);
        const baseVisible = previewFolderNodes(
          group.nodes,
          props.activeRef ?? "",
          now,
        );
        const extraNodes = group.nodes.filter(
          (node) => !baseVisible.includes(node),
        );
        const collapsibleCount = extraNodes.length;
        const bodyId = `${prefix}-${group.key.replace(
          /[^a-zA-Z0-9_-]+/g,
          "-",
        )}`;
        const extraId = `${bodyId}-extra`;
        const provider = providerLabel(
          group.nodes[0]?.session.providerID ?? "",
        );
        const signal = props.showSignals
          ? folderSignal(group.nodes)
          : undefined;
        const signalText =
          signal === "attention"
            ? ", needs attention"
            : signal === "running"
              ? ", running"
              : "";

        const renderTree = (nodes: typeof group.nodes) => (
          <SessionTree
            nodes={nodes}
            expanded={props.expanded}
            onToggle={props.onToggle}
            onOpen={props.onOpen}
            labels={props.labels}
            activeRef={props.activeRef}
            rowLayout="c"
          />
        );

        return (
          <section
            className="session-folder-group"
            key={group.key}
            data-folder-key={group.key}
          >
            <div className="session-folder-head">
              <button
                className="session-folder-toggle"
                type="button"
                aria-expanded={open}
                aria-controls={bodyId}
                aria-label={`${group.path}${signalText}, ${provider}, ${group.nodes.length} sessions, latest ${relativeTime(
                  group.latestAt,
                )} ago`}
                onClick={() => props.onToggleFolder(group.key)}
              >
                <Icon
                  name="chevron-right"
                  size={12}
                  className={`session-folder-chevron ${open ? "open" : ""}`}
                />
                <span className="session-folder-path">{group.path}</span>
                <span className="session-folder-dot" aria-hidden="true">
                  ·
                </span>
                <span className="session-folder-provider" aria-hidden="true">
                  {provider}
                </span>
                {signal && !open ? (
                  <span
                    className={`session-folder-signal ${signal}`}
                    aria-hidden="true"
                  />
                ) : null}
              </button>
              <div className="session-folder-actions">
                {!open ? (
                  <span className="session-folder-count" aria-hidden="true">
                    {group.nodes.length}
                  </span>
                ) : null}
                {open && collapsibleCount > 0 ? (
                  <button
                    className="session-folder-more"
                    type="button"
                    aria-expanded={full}
                    aria-controls={extraId}
                    aria-label={
                      full
                        ? `Show fewer sessions in ${group.path}`
                        : `Show ${collapsibleCount} more sessions in ${group.path}`
                    }
                    onClick={() => props.onToggleFull(group.key)}
                  >
                    {full ? "Less" : `+${collapsibleCount}`}
                  </button>
                ) : null}
              </div>
            </div>
            <div
              className="session-folder-body"
              id={bodyId}
              data-open={open}
              inert={!open}
              aria-hidden={!open}
            >
              <div className="session-folder-body-inner">
                {renderTree(baseVisible)}
                {extraNodes.length > 0 ? (
                  <div
                    className="session-folder-extra"
                    id={extraId}
                    data-open={full}
                    inert={!full}
                    aria-hidden={!full}
                  >
                    <div className="session-folder-extra-inner">
                      {renderTree(extraNodes)}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}
