import { useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "@amoshydra/oktoso-contracts";
import type { HubClient } from "@amoshydra/oktoso-client";
import { useDialogBack } from "./dialog-history";
import { Icon } from "./Icon";

const MISSING_COPY =
  "This session's working directory is gone. The transcript is safe; sending is paused.";

function baseName(directory: string): string {
  const clean = directory.replace(/\/+$/, "");
  return clean.slice(clean.lastIndexOf("/") + 1) || clean;
}

export function WorkspaceBanner(props: {
  session: Session;
  busy?: boolean;
  onMove: () => void;
  onArchive: () => void;
  onUnarchive: () => void;
}) {
  const state = props.session.workspace?.state;
  if (state !== "missing" && state !== "archived") return null;
  const archived = state === "archived";
  return (
    <section
      className={`workspace-banner${archived ? " archived" : ""}`}
      role="status"
      aria-labelledby="workspace-banner-title"
    >
      <span className="workspace-banner-icon" aria-hidden="true">
        <Icon name={archived ? "folder" : "alert-triangle"} size={16} />
      </span>
      <div className="workspace-banner-copy">
        <h2 className="workspace-banner-title" id="workspace-banner-title">
          {archived ? "Workspace archived" : "Workspace unavailable"}
        </h2>
        <p id="workspace-banner-copy">
          {archived
            ? "The transcript is safe. Move the session to a directory to resume sending."
            : MISSING_COPY}
        </p>
      </div>
      <div className="workspace-banner-actions">
        <button
          className="btn primary small workspace-banner-action"
          type="button"
          onClick={props.onMove}
        >
          {archived ? "Restore workspace" : "Move session"}
        </button>
        <button
          className="text-button workspace-banner-secondary"
          type="button"
          disabled={props.busy}
          onClick={archived ? props.onUnarchive : props.onArchive}
        >
          {archived ? "Unarchive" : "Archive"}
        </button>
      </div>
    </section>
  );
}

interface Destination {
  directory: string;
  label: string;
  detail: string;
  recommended: boolean;
}

export function MoveSessionDialog(props: {
  open: boolean;
  client: HubClient;
  session: Session;
  onClose: () => void;
  onMoved: (session: Session) => void;
}) {
  const { open, client, session, onClose, onMoved } = props;
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const userEdited = useRef(false);
  const [extraDirectories, setExtraDirectories] = useState<string[]>([]);
  const [value, setValue] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useDialogBack(open, onClose);

  const workspaceDirectories = useMemo(
    () => session.workspace?.directories ?? [],
    [session.workspace?.directories],
  );

  const destinations = useMemo<Destination[]>(() => {
    const seen = new Set<string>();
    const result: Destination[] = [];
    const add = (
      directory: string | undefined,
      label: string,
      detail: string,
      recommended: boolean,
    ) => {
      if (!directory || directory === session.directory || seen.has(directory)) {
        return;
      }
      seen.add(directory);
      result.push({ directory, label, detail, recommended });
    };

    workspaceDirectories.forEach((directory, index) => {
      if (index === 0) {
        add(
          directory,
          session.parentRef ? "Parent session" : baseName(directory),
          session.parentRef
            ? "Recommended · parent session"
            : "Recommended · main checkout",
          true,
        );
      } else {
        add(directory, baseName(directory), "Project directory", false);
      }
    });
    extraDirectories.forEach((directory) => {
      add(directory, baseName(directory), "Recent directory", false);
    });
    return result;
  }, [
    extraDirectories,
    session.directory,
    session.parentRef,
    workspaceDirectories,
  ]);

  const recommended = workspaceDirectories[0] ?? "";
  const recommendedRef = useRef(recommended);
  recommendedRef.current = recommended;

  useEffect(() => {
    if (!open) return;
    previousFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    userEdited.current = false;
    setError(undefined);
    setBusy(false);
    setValue(recommendedRef.current);
    setListOpen(false);
    setActiveIndex(0);
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }, [open]);

  // The workspace directories can land after the session opens. Fill the
  // recommendation only when the user has not started typing.
  useEffect(() => {
    if (!open || userEdited.current) return;
    setValue(recommended);
  }, [open, recommended]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    client
      .options(session.providerID)
      .then((next) => {
        if (!cancelled) setExtraDirectories(next.directories ?? []);
      })
      .catch(() => {
        // The provider's directory catalog is optional.
        if (!cancelled) setExtraDirectories([]);
      });
    return () => {
      cancelled = true;
    };
  }, [client, open, session.providerID]);

  const query = value.trim().toLowerCase();
  const visible = useMemo(
    () =>
      query.length === 0
        ? destinations
        : destinations.filter(
            (destination) =>
              destination.directory.toLowerCase().includes(query) ||
              destination.label.toLowerCase().includes(query),
          ),
    [destinations, query],
  );

  const activeDestination = visible[activeIndex];
  const showRecommended =
    !listOpen && recommended.length > 0 && value.trim() === recommended;

  function choose(destination: Destination) {
    userEdited.current = true;
    setValue(destination.directory);
    setError(undefined);
    setListOpen(false);
    setActiveIndex(0);
    inputRef.current?.focus();
  }

  function close() {
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
    else onClose();
  }

  function handleDialogClose() {
    const focus = previousFocus.current;
    previousFocus.current = null;
    if (focus?.isConnected) focus.focus();
    if (open) onClose();
  }

  async function move() {
    const directory = value.trim();
    if (!directory) {
      setError("Enter a destination directory.");
      inputRef.current?.focus();
      return;
    }
    if (!directory.startsWith("/")) {
      setError("Use an absolute directory path.");
      inputRef.current?.focus();
      return;
    }
    if (directory === session.directory) {
      setError("That directory is missing. Choose another.");
      inputRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const moved = await client.moveSession(session.ref, directory);
      onMoved(moved);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Unable to move the session.",
      );
      setBusy(false);
    }
  }

  return (
    <dialog
      className="move-session-dialog"
      ref={dialogRef}
      aria-labelledby="move-session-title"
      aria-describedby="move-session-desc"
      onClose={handleDialogClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <form
        className="move-session-form"
        onSubmit={(event) => {
          event.preventDefault();
          void move();
        }}
      >
        <div className="move-session-head">
          <div>
            <p className="move-session-eyebrow">Workspace unavailable</p>
            <h2 id="move-session-title">Move session</h2>
          </div>
          <button
            className="icon-btn move-session-close"
            type="button"
            aria-label="Close move dialog"
            onClick={close}
          >
            <Icon name="x" size={16} />
          </button>
        </div>
        <p className="move-session-desc" id="move-session-desc">
          The checkout was removed. Choose where this session should continue.
          The transcript stays; uncommitted files are not restored.
        </p>

        <div className="move-session-current">
          <div>
            <span className="move-session-label">Current directory</span>
            <code>{session.directory ?? "Not set"}</code>
          </div>
          <span className="workspace-missing-badge">Missing</span>
        </div>

        <label className="move-session-label" htmlFor="move-session-directory">
          Destination
        </label>
        <div className="move-session-combobox">
          <div className="move-session-field">
            <input
              ref={inputRef}
              id="move-session-directory"
              className="move-session-input"
              role="combobox"
              aria-expanded={listOpen}
              aria-controls="move-session-options"
              aria-autocomplete="list"
              aria-activedescendant={
                listOpen && activeDestination
                  ? `move-session-option-${destinations.indexOf(activeDestination)}`
                  : undefined
              }
              aria-describedby="move-session-hint"
              autoComplete="off"
              spellCheck={false}
              value={value}
              placeholder="/home/me/project"
              onChange={(event) => {
                userEdited.current = true;
                setValue(event.currentTarget.value);
                setError(undefined);
                setListOpen(true);
                setActiveIndex(0);
              }}
              onClick={() => {
                if (!listOpen) {
                  setListOpen(true);
                  setActiveIndex(0);
                }
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  if (!listOpen) {
                    setListOpen(true);
                    setActiveIndex(0);
                    return;
                  }
                  if (visible.length === 0) return;
                  const delta = event.key === "ArrowDown" ? 1 : -1;
                  setActiveIndex(
                    (activeIndex + delta + visible.length) % visible.length,
                  );
                  return;
                }
                if (event.key === "Enter" && listOpen && activeDestination) {
                  event.preventDefault();
                  choose(activeDestination);
                  return;
                }
                if (event.key === "Escape" && listOpen) {
                  event.preventDefault();
                  event.stopPropagation();
                  setListOpen(false);
                  return;
                }
                if (event.key === "Tab") setListOpen(false);
              }}
            />
            <button
              className="move-session-toggle"
              type="button"
              aria-label={listOpen ? "Hide destinations" : "Show destinations"}
              tabIndex={-1}
              onClick={() => {
                setListOpen((current) => !current);
                setActiveIndex(0);
                inputRef.current?.focus();
              }}
            >
              <Icon name="chevron-down" size={14} />
            </button>
          </div>
          {listOpen ? (
            <ul
              className="move-session-options"
              id="move-session-options"
              role="listbox"
              aria-label="Project directories"
            >
              {visible.map((destination) => {
                const index = destinations.indexOf(destination);
                const active = index === destinations.indexOf(activeDestination);
                return (
                  <li
                    key={destination.directory}
                    id={`move-session-option-${index}`}
                    role="option"
                    aria-selected={value === destination.directory}
                    className={active ? "active" : undefined}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => choose(destination)}
                  >
                    <span className="move-session-option-copy">
                      <span className="move-session-option-title">
                        {destination.label}
                      </span>
                      <span className="move-session-option-path">
                        {destination.directory}
                      </span>
                    </span>
                    <span className="move-session-option-meta">
                      {destination.recommended ? (
                        <span className="recommended-badge">Recommended</span>
                      ) : null}
                      <span className="move-session-option-kind">
                        {destination.detail.replace("Recommended · ", "")}
                      </span>
                    </span>
                  </li>
                );
              })}
              {visible.length === 0 ? (
                <li className="move-session-option-empty" role="presentation">
                  No matching directories. Type an absolute path.
                </li>
              ) : null}
            </ul>
          ) : null}
        </div>
        <p className="move-session-hint" id="move-session-hint">
          {showRecommended ? (
            <span className="move-session-recommendation">
              <span className="recommended-badge">Recommended</span>
              <span>
                {session.parentRef
                  ? "The parent session's directory."
                  : `${baseName(recommended)} · main checkout.`}
              </span>
            </span>
          ) : null}
          <span>Type a project name or an absolute path.</span>
        </p>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="move-session-actions">
          <button className="btn small" type="button" onClick={close}>
            Cancel
          </button>
          <button
            className="btn primary small"
            type="submit"
            disabled={busy || !value.trim()}
          >
            {busy ? "Moving…" : "Move session"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function ArchiveSessionDialog(props: {
  open: boolean;
  client: HubClient;
  session: Session;
  onClose: () => void;
  onArchived: (session: Session) => void;
}) {
  const { open, client, session, onClose, onArchived } = props;
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useDialogBack(open, onClose);

  useEffect(() => {
    if (!open) return;
    previousFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setBusy(false);
    setError(undefined);
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    requestAnimationFrame(() => cancelRef.current?.focus());
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  function close() {
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
    else onClose();
  }

  function handleClose() {
    const focus = previousFocus.current;
    previousFocus.current = null;
    if (focus?.isConnected) focus.focus();
    if (open) onClose();
  }

  async function archive() {
    setBusy(true);
    setError(undefined);
    try {
      const archived = await client.archiveSession(session.ref);
      onArchived(archived);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Unable to archive the session.",
      );
      setBusy(false);
    }
  }

  return (
    <dialog
      className="move-session-dialog archive-session-dialog"
      ref={dialogRef}
      aria-labelledby="archive-session-title"
      aria-describedby="archive-session-desc"
      onClose={handleClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <form
        className="move-session-form"
        onSubmit={(event) => {
          event.preventDefault();
          void archive();
        }}
      >
        <div className="move-session-head">
          <div>
            <p className="move-session-eyebrow">Workspace unavailable</p>
            <h2 id="archive-session-title">Archive session</h2>
          </div>
          <button
            className="icon-btn move-session-close"
            type="button"
            aria-label="Close archive dialog"
            onClick={close}
          >
            <Icon name="x" size={16} />
          </button>
        </div>
        <p className="move-session-desc" id="archive-session-desc">
          The checkout is already missing. Archiving keeps the transcript
          read-only and clears unread and attention. No checkout is removed by
          the hub.
        </p>
        <div className="move-session-current">
          <div>
            <span className="move-session-label">Current directory</span>
            <code>{session.directory ?? "Not set"}</code>
          </div>
          <span className="workspace-missing-badge">Missing</span>
        </div>
        <p className="move-session-hint">
          You can unarchive the session, or move it to a directory later.
        </p>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="move-session-actions">
          <button
            ref={cancelRef}
            className="btn small"
            type="button"
            onClick={close}
          >
            Cancel
          </button>
          <button className="btn primary small" type="submit" disabled={busy}>
            {busy ? "Archiving…" : "Archive session"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
