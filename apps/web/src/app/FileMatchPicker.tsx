import { useEffect, useMemo, useRef, useState } from "react";
import type { FileMatch } from "@amoshydra/oktoso-contracts";

/**
 * Candidate picker for a short file mention that matched more than one file.
 *
 * Rendered inside the file preview sheet body. Every candidate is a native
 * button so focus, keyboard activation, and touch stay ordinary; the list caps
 * at the server limit and only shows a filter once eight candidates exist.
 */
export function FileMatchPicker(props: {
  query: string;
  candidates: FileMatch[];
  truncated?: boolean;
  /** Keep the filter visible after a filtered response shrinks the list. */
  filterable?: boolean;
  searching?: boolean;
  onFilter?: (filter: string) => void;
  onPick: (path: string) => void;
}) {
  const [filter, setFilter] = useState("");
  const filterRef = useRef<HTMLInputElement | null>(null);
  const firstOptionRef = useRef<HTMLButtonElement | null>(null);
  const onFilterRef = useRef(props.onFilter);
  onFilterRef.current = props.onFilter;
  const sentFilter = useRef("");
  const showFilter = props.filterable ?? props.candidates.length > 8;
  const query = props.query;

  useEffect(() => {
    setFilter("");
  }, [query]);

  useEffect(() => {
    if (showFilter) filterRef.current?.focus();
    else firstOptionRef.current?.focus();
  }, [query, showFilter]);

  useEffect(() => {
    const onFilter = onFilterRef.current;
    if (!onFilter || filter === sentFilter.current) return;
    sentFilter.current = filter;
    const timer = setTimeout(() => onFilter(filter.trim()), 250);
    return () => clearTimeout(timer);
  }, [filter]);

  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (!needle) return props.candidates;
    return props.candidates.filter((candidate) =>
      candidate.path.toLowerCase().includes(needle),
    );
  }, [filter, props.candidates]);

  const moveFocus = (event: React.KeyboardEvent<HTMLUListElement>) => {
    if (
      event.key !== "ArrowDown" &&
      event.key !== "ArrowUp" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    const buttons = [
      ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
        "button.file-match-option",
      ),
    ];
    if (buttons.length === 0) return;
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    event.preventDefault();
    let next = index;
    if (event.key === "ArrowDown") next = (index + 1) % buttons.length;
    else if (event.key === "ArrowUp") {
      next = (index - 1 + buttons.length) % buttons.length;
    } else if (event.key === "Home") next = 0;
    else next = buttons.length - 1;
    buttons[next]?.focus();
  };

  return (
    <div
      className="file-match-picker"
      aria-busy={props.searching === true ? "true" : undefined}
    >
      <p className="file-match-summary">
        {props.candidates.length === 1
          ? "1 file matches"
          : `${props.candidates.length} files match`}{" "}
        <code>{query}</code>
      </p>
      {props.searching ? (
        <p className="file-match-note" role="status">
          Searching matching paths…
        </p>
      ) : null}
      {showFilter ? (
        <input
          ref={filterRef}
          className="file-match-filter"
          type="search"
          value={filter}
          placeholder="Filter by path"
          aria-label="Filter matching files"
          onChange={(event) => setFilter(event.currentTarget.value)}
        />
      ) : null}
      {visible.length === 0 ? (
        <p className="file-match-empty">No matching paths.</p>
      ) : (
        <ul className="file-match-list" onKeyDown={moveFocus}>
          {visible.map((candidate, index) => {
            const { name, directory } = splitCandidatePath(candidate.path);
            return (
              <li key={candidate.path}>
                <button
                  ref={index === 0 ? firstOptionRef : undefined}
                  type="button"
                  className="file-match-option"
                  onClick={() => props.onPick(candidate.path)}
                >
                  <span className="file-match-text">
                    <span className="file-match-name">{name}</span>
                    <span className="file-match-dir">
                      {directory || "Session root"}
                    </span>
                  </span>
                  <span className="file-match-source">
                    {sourceLabel(candidate)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {props.truncated ? (
        <p className="file-match-note">
          Showing the first {props.candidates.length} sorted matches. Type to
          filter more.
        </p>
      ) : null}
    </div>
  );
}

function splitCandidatePath(path: string): {
  name: string;
  directory: string;
} {
  const parts = path.split("/").filter((part) => part.length > 0);
  const name = parts.at(-1) ?? path;
  const directory = parts.slice(0, -1).join("/");
  return { name, directory };
}

function sourceLabel(candidate: FileMatch): string {
  if (candidate.source === "artifact") {
    if (candidate.operation === "edit") return "Edited in this session";
    if (candidate.operation === "write") return "Written in this session";
    if (candidate.operation === "read") return "Read in this session";
    return "Touched in this session";
  }
  return "Found in project";
}
