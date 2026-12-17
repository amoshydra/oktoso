import { useMemo } from "react";
import { diffLines, type DiffLineKind } from "./line-diff";
import { formatDiff } from "./metrics";

function fileName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
}

function kindLabel(kind: DiffLineKind): string {
  if (kind === "add") return "Added line";
  if (kind === "remove") return "Removed line";
  return "Unchanged line";
}

/**
 * The edit tool's old/new blocks as a compact unified diff.
 *
 * Context stays visible, line numbers are relative to the snippet, and long
 * lines scroll horizontally instead of wrapping away their indentation.
 */
export function ActivityDiff(props: {
  path?: string;
  oldText: string;
  newText: string;
}) {
  const diff = useMemo(
    () => diffLines(props.oldText, props.newText),
    [props.oldText, props.newText],
  );
  const name = props.path ? fileName(props.path) : "Edit";

  return (
    <div className="activity-diff">
      <div className="activity-diff-head">
        <div className="activity-diff-file">
          <span className="activity-file-name">{name}</span>
          {props.path && props.path !== name ? (
            <span className="activity-file-path">{props.path}</span>
          ) : null}
        </div>
        <span className="activity-diff-counts">
          {formatDiff(diff.adds, diff.removes)}
        </span>
      </div>
      {diff.lines.length > 0 ? (
        <div
          className="activity-diff-body"
          role="group"
          aria-label={`Diff for ${props.path ?? "edited block"}`}
          tabIndex={0}
        >
          {diff.lines.map((line, index) => (
            <div
              className={`activity-diff-line ${line.kind}`}
              key={`${line.kind}:${index}`}
            >
              <span className="activity-diff-number" aria-hidden="true">
                {line.oldLine ?? ""}
              </span>
              <span className="activity-diff-number" aria-hidden="true">
                {line.newLine ?? ""}
              </span>
              <span className="activity-diff-sign" aria-hidden="true">
                {line.kind === "add" ? "+" : line.kind === "remove" ? "-" : " "}
              </span>
              <span className="sr-only">{kindLabel(line.kind)}: </span>
              <code>{line.text || " "}</code>
            </div>
          ))}
        </div>
      ) : (
        <p className="activity-diff-empty">No text change.</p>
      )}
    </div>
  );
}
