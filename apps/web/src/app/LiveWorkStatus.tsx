import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Shell } from "@amoshydra/oktoso-contracts";
import type { HubClient } from "@amoshydra/oktoso-client";
import { copyTextToClipboard } from "./clipboard";
import { useDialogBack } from "./dialog-history";
import { Icon } from "./Icon";
import { formatBytes, formatDuration } from "./metrics";
import { safeExternalURL } from "./app-helpers";

export type LiveWorkItem =
  | {
      kind: "shell";
      key: string;
      shell: Shell;
    }
  | {
      kind: "subagent";
      key: string;
      ref: string;
      agent?: string;
      title: string;
      detail?: string;
      startedAt?: number;
    };

type SubagentItem = Extract<LiveWorkItem, { kind: "subagent" }>;

const OUTPUT_PAGE_BYTES = 32 * 1024;
const OUTPUT_MAX_PAGES = 8;
const LINK_PREVIEW_COUNT = 2;

function itemTitle(item: LiveWorkItem): string {
  return item.kind === "shell" ? item.shell.command : item.title;
}

function itemStartedAt(item: LiveWorkItem): number | undefined {
  return item.kind === "shell" ? item.shell.startedAt : item.startedAt;
}

function itemCompletedAt(item: LiveWorkItem): number | undefined {
  return item.kind === "shell" ? item.shell.completedAt : undefined;
}

function compactUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname === "/" ? "" : parsed.pathname;
    return `${parsed.host}${path}${parsed.search ? "?…" : ""}`;
  } catch {
    return url;
  }
}

function portOnly(shell: Shell): number[] {
  const covered = new Set<number>();
  for (const url of shell.urls ?? []) {
    try {
      const port = new URL(url).port;
      if (port) covered.add(Number(port));
    } catch {
      // Keep the link; it just has no covered port.
    }
  }
  return (shell.ports ?? []).filter((port) => !covered.has(port));
}

export function LiveWorkStatus(props: {
  client: HubClient;
  sessionRef: string;
  items: LiveWorkItem[];
  onOpenSession: (ref: string) => void;
  onRefreshShells: () => void;
  onRefreshChildren: () => void;
  onShellStopped: (nativeID: string) => void;
  onSubagentStopped: (ref: string) => void;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | undefined>(
    props.items[0]?.key,
  );
  const [pinnedSelection, setPinnedSelection] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [copyState, setCopyState] = useState<{
    shellID: string;
    status: "copied" | "error";
  }>();
  const [actionError, setActionError] = useState<string>();
  const [stoppingShell, setStoppingShell] = useState<string>();
  const [linksShell, setLinksShell] = useState<Shell>();
  const [outputShell, setOutputShell] = useState<Shell>();
  const [outputText, setOutputText] = useState("");
  const [outputState, setOutputState] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [outputError, setOutputError] = useState<string>();
  const [outputNote, setOutputNote] = useState<string>();
  const [outputCopyState, setOutputCopyState] = useState<
    "idle" | "copied" | "error"
  >("idle");
  const [stopItem, setStopItem] = useState<SubagentItem>();
  const [stopping, setStopping] = useState(false);
  const [stopError, setStopError] = useState<string>();
  const linksDialog = useRef<HTMLDialogElement | null>(null);
  const outputDialog = useRef<HTMLDialogElement | null>(null);
  const stopDialog = useRef<HTMLDialogElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const outputRequest = useRef(0);
  const outputCursor = useRef(0);
  const outputTruncated = useRef(false);
  const outputBodyRef = useRef<HTMLDivElement | null>(null);
  const outputAtBottom = useRef(false);
  const outputPolling = useRef(false);

  const updateScrollHint = useCallback(() => {
    const body = bodyRef.current;
    if (!body) return;
    const scrollable = body.scrollHeight > body.clientHeight + 1;
    const atBottom =
      body.scrollTop + body.clientHeight >= body.scrollHeight - 1;
    body.classList.toggle("is-scrollable", scrollable && !atBottom);
  }, []);

  const closeOutput = () => {
    outputRequest.current += 1;
    setOutputShell(undefined);
    setOutputText("");
    setOutputState("idle");
  };

  useDialogBack(Boolean(linksShell), () => setLinksShell(undefined));
  useDialogBack(Boolean(outputShell), closeOutput);
  useDialogBack(Boolean(stopItem), () => setStopItem(undefined));

  useEffect(() => {
    setPinnedSelection(false);
    setSelectedKey(undefined);
    setOpen(false);
    props.onOpenChange?.(false);
  }, [props.sessionRef, props.onOpenChange]);

  useEffect(() => {
    if (props.items.length === 0) {
      setOpen(false);
      setSelectedKey(undefined);
      setPinnedSelection(false);
      props.onOpenChange?.(false);
      return;
    }
    if (!pinnedSelection) {
      if (props.items[0]?.key !== selectedKey) {
        setSelectedKey(props.items[0]?.key);
      }
      return;
    }
    if (!props.items.some((item) => item.key === selectedKey)) {
      setSelectedKey(props.items[0]?.key);
      setPinnedSelection(false);
    }
  }, [props.items, selectedKey, pinnedSelection, props.onOpenChange]);

  useEffect(() => {
    if (props.items.length === 0) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [props.items.length]);

  useEffect(() => {
    if (!copyState) return;
    const timer = setTimeout(() => setCopyState(undefined), 2_000);
    return () => clearTimeout(timer);
  }, [copyState]);

  useEffect(() => {
    if (outputCopyState === "idle") return;
    const timer = setTimeout(() => setOutputCopyState("idle"), 2_000);
    return () => clearTimeout(timer);
  }, [outputCopyState]);

  useEffect(() => {
    const dialog = linksDialog.current;
    if (!dialog) return;
    if (linksShell && !dialog.open) dialog.showModal();
    if (!linksShell && dialog.open) dialog.close();
  }, [linksShell]);

  useEffect(() => {
    const dialog = outputDialog.current;
    if (!dialog) return;
    if (outputShell && !dialog.open) dialog.showModal();
    if (!outputShell && dialog.open) dialog.close();
  }, [outputShell]);

  useEffect(() => {
    const dialog = stopDialog.current;
    if (!dialog) return;
    if (stopItem && !dialog.open) dialog.showModal();
    if (!stopItem && dialog.open) dialog.close();
  }, [stopItem]);

  const selected = useMemo(
    () =>
      props.items.find((item) => item.key === selectedKey) ??
      props.items[0],
    [props.items, selectedKey],
  );
  const selectedShell =
    selected?.kind === "shell" ? selected.shell : undefined;
  const selectedSubagent =
    selected?.kind === "subagent" ? selected : undefined;

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [selected?.key]);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(updateScrollHint);
    const body = bodyRef.current;
    const observer =
      body && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(updateScrollHint)
        : undefined;
    if (body && observer) observer.observe(body);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [
    open,
    selected?.key,
    selectedShell?.output,
    selectedSubagent?.detail,
    updateScrollHint,
  ]);

  const elapsed = selected
    ? itemStartedAt(selected) !== undefined
      ? Math.max(
          0,
          (itemCompletedAt(selected) ?? now) - itemStartedAt(selected)!,
        )
      : undefined
    : undefined;

  const setPanelOpen = (next: boolean) => {
    setOpen(next);
    props.onOpenChange?.(next);
  };

  const toggle = () => setPanelOpen(!open);

  const chooseNext = () => {
    const index = props.items.findIndex((item) => item.key === selected?.key);
    const next = props.items[(index + 1) % props.items.length];
    if (next) {
      setSelectedKey(next.key);
      setPinnedSelection(true);
    }
  };

  const copyCommand = async (shell: Shell) => {
    const copied = await copyTextToClipboard(shell.command);
    setCopyState({
      shellID: shell.id,
      status: copied ? "copied" : "error",
    });
  };

  const loadFullOutput = useCallback(
    async (shell: Shell) => {
      const request = outputRequest.current + 1;
      outputRequest.current = request;
      setOutputState("loading");
      setOutputError(undefined);
      setOutputNote(undefined);
      setOutputText("");
      const chunks: string[] = [];
      let cursor = 0;
      let size = 0;
      let truncated = false;
      let pages = 0;
      try {
        do {
          const previous = cursor;
          const page = await props.client.shellOutput(shell.id, {
            sessionRef: props.sessionRef,
            cursor,
            limit: OUTPUT_PAGE_BYTES,
          });
          chunks.push(page.output);
          cursor = page.cursor;
          size = page.size;
          truncated = truncated || page.truncated;
          pages += 1;
          if (cursor <= previous && cursor < size) break;
        } while (cursor < size && pages < OUTPUT_MAX_PAGES);
        if (request !== outputRequest.current) return;
        outputCursor.current = cursor;
        outputTruncated.current = truncated;
        setOutputText(chunks.join(""));
        setOutputState("ready");
        if (cursor < size) {
          setOutputNote(
            `Showing the first ${formatBytes(cursor)} of ${formatBytes(size)}.`,
          );
        } else if (truncated) {
          setOutputNote("The provider retained only part of this output.");
        }
      } catch (error) {
        if (request !== outputRequest.current) return;
        setOutputState("error");
        setOutputError(
          error instanceof Error ? error.message : "Unable to load output",
        );
      }
    },
    [props.client, props.sessionRef],
  );

  const openOutput = (shell: Shell) => {
    outputCursor.current = 0;
    outputTruncated.current = false;
    outputAtBottom.current = true;
    if (outputBodyRef.current) outputBodyRef.current.scrollTop = 0;
    setOutputShell(shell);
    setOutputCopyState("idle");
    void loadFullOutput(shell);
  };

  const copyOutput = async () => {
    const copied = await copyTextToClipboard(outputText);
    setOutputCopyState(copied ? "copied" : "error");
  };

  const stopShell = async (shell: Shell) => {
    setStoppingShell(shell.id);
    setActionError(undefined);
    try {
      await props.client.stopShell(shell.id, {
        sessionRef: props.sessionRef,
      });
      props.onShellStopped(shell.nativeID);
      props.onRefreshShells();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "Unable to stop shell",
      );
    } finally {
      setStoppingShell(undefined);
    }
  };

  const refreshOutputTail = useCallback(
    async (shell: Shell) => {
      if (outputPolling.current) return;
      const request = outputRequest.current;
      const start = outputCursor.current;
      outputPolling.current = true;
      try {
        const page = await props.client.shellOutput(shell.id, {
          sessionRef: props.sessionRef,
          cursor: start,
          limit: OUTPUT_PAGE_BYTES,
        });
        if (request !== outputRequest.current) return;
        if (page.size < start) {
          // The provider trimmed or reset its retained output; start over.
          await loadFullOutput(shell);
          return;
        }
        if (page.output) {
          setOutputText((current) => current + page.output);
        }
        outputCursor.current = page.cursor;
        outputTruncated.current = outputTruncated.current || page.truncated;
        if (page.cursor < page.size) {
          setOutputNote(
            `Showing the first ${formatBytes(page.cursor)} of ${formatBytes(page.size)}.`,
          );
        } else if (outputTruncated.current) {
          setOutputNote("The provider retained only part of this output.");
        } else {
          setOutputNote(undefined);
        }
      } catch {
        // Keep the text already shown; the next tick can retry.
      } finally {
        outputPolling.current = false;
      }
    },
    [props.client, props.sessionRef, loadFullOutput],
  );

  const outputShellRunning = outputShell
    ? props.items.some(
        (item) =>
          item.kind === "shell" &&
          item.shell.id === outputShell.id &&
          item.shell.status === "running",
      )
    : false;

  useEffect(() => {
    if (!outputShell || outputState !== "ready") return;
    const shell = outputShell;
    let cancelled = false;
    const tick = () => {
      if (cancelled || document.visibilityState !== "visible") return;
      void refreshOutputTail(shell);
    };
    if (!outputShellRunning) {
      tick();
      return () => {
        cancelled = true;
      };
    }
    const timer = setInterval(tick, 5_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [
    outputShell,
    outputState,
    outputShellRunning,
    refreshOutputTail,
  ]);

  useEffect(() => {
    const body = outputBodyRef.current;
    if (!body || !outputAtBottom.current) return;
    body.scrollTop = body.scrollHeight;
  }, [outputText]);

  const confirmSubagentStop = async () => {
    if (!stopItem) return;
    setStopping(true);
    setStopError(undefined);
    try {
      await props.client.interrupt(stopItem.ref);
      setStopItem(undefined);
      props.onSubagentStopped(stopItem.ref);
      props.onRefreshChildren();
    } catch (error) {
      setStopError(
        error instanceof Error ? error.message : "Unable to stop subagent",
      );
    } finally {
      setStopping(false);
    }
  };

  if (!selected) return null;

  const urls = (selectedShell?.urls ?? [])
    .map((url) => safeExternalURL(url))
    .filter((url): url is string => Boolean(url));
  const previewUrls = urls.slice(0, LINK_PREVIEW_COUNT);
  const moreLinks = urls.length > previewUrls.length;
  const ports = selectedShell ? portOnly(selectedShell) : [];
  const lineTitle = itemTitle(selected);
  const runningLabel = `${props.items.length} ${props.items.length === 1 ? "item" : "items"} running`;
  const lineLabel = `${selected.kind === "shell" ? "Shell" : "Subagent"}: ${lineTitle}${elapsed !== undefined ? `, ${formatDuration(elapsed)}` : ""}. ${runningLabel}. ${open ? "Hide" : "Show"} live work.`;

  return (
    <section className={`live-work${open ? " is-open" : ""}`} aria-label="Live work">
      <button
        className="live-work-line"
        type="button"
        aria-expanded={open}
        aria-controls="live-work-panel"
        aria-label={lineLabel}
        onClick={toggle}
      >
        <span className="live-work-dot" aria-hidden="true" />
        <span className="live-work-title">{lineTitle}</span>
        {elapsed !== undefined ? (
          <span className="live-work-time">{formatDuration(elapsed)}</span>
        ) : null}
        {props.items.length > 1 ? (
          <span className="live-work-more">+{props.items.length - 1}</span>
        ) : null}
        <span className="live-work-chevron" aria-hidden="true">
          <Icon name="chevron-down" size={13} />
        </span>
      </button>

      {open ? (
        <div className="live-work-panel" id="live-work-panel">
          <div className="live-work-head">
            <span className="live-work-kind">
              {selected.kind === "shell" ? "Shell" : "Subagent"}
            </span>
            {selectedSubagent?.agent ? (
              <span className="live-work-agent">
                {selectedSubagent.agent} agent
              </span>
            ) : null}
          </div>

          {selectedShell ? (
            <>
              {urls.length > 0 || ports.length > 0 ? (
                <div className="live-work-links">
                  {moreLinks ? (
                    <button
                      className="live-work-links-more"
                      type="button"
                      onClick={() => setLinksShell(selectedShell)}
                      aria-label={`Show all ${urls.length} links`}
                    >
                      Serving · {urls.length} links
                      <Icon name="chevron-down" size={11} />
                    </button>
                  ) : (
                    <span className="live-work-links-label">Serving</span>
                  )}
                  {previewUrls.map((url) => (
                    <a
                      className="live-work-link"
                      href={url}
                      key={url}
                      target="_blank"
                      rel="noreferrer"
                      title={url}
                      aria-label={url}
                    >
                      <span className="live-work-link-label">
                        {compactUrl(url)}
                      </span>
                      <Icon name="globe" size={11} />
                    </a>
                  ))}
                  {ports.map((port) => (
                    <span className="live-work-port" key={port}>
                      port {port}
                    </span>
                  ))}
                </div>
              ) : null}

              <div
                className="live-work-body"
                ref={bodyRef}
                onScroll={updateScrollHint}
              >
                <div className="live-work-command">
                  <span className="live-work-command-label">Command</span>
                  <code className="live-work-command-text">
                    {selectedShell.command}
                  </code>
                  <button
                    className="live-work-command-copy"
                    type="button"
                    onClick={() => void copyCommand(selectedShell)}
                    aria-label="Copy command"
                  >
                    <Icon
                      name={
                        copyState?.shellID === selectedShell.id &&
                        copyState.status === "copied"
                          ? "check"
                          : "copy"
                      }
                      size={13}
                    />
                    {copyState?.shellID === selectedShell.id
                      ? copyState.status === "copied"
                        ? "Copied"
                        : "Copy failed"
                      : "Copy"}
                  </button>
                </div>
                {selectedShell.output ? (
                  <pre className="live-work-output">
                    {selectedShell.output}
                  </pre>
                ) : (
                  <p className="live-work-empty">No output yet.</p>
                )}
              </div>

              <div className="live-work-actions">
                <button
                  className="btn ghost small"
                  type="button"
                  onClick={() => openOutput(selectedShell)}
                >
                  <Icon name="terminal" size={13} /> Full output
                </button>
                <span className="sr-only" role="status" aria-live="polite">
                  {copyState?.shellID === selectedShell.id
                    ? copyState.status === "copied"
                      ? "Command copied to clipboard"
                      : "Could not copy the command"
                    : ""}
                </span>
                <button
                  className="btn danger small"
                  type="button"
                  disabled={stoppingShell === selectedShell.id}
                  onClick={() => void stopShell(selectedShell)}
                >
                  <Icon name="stop" size={13} />
                  {stoppingShell === selectedShell.id ? "Stopping…" : "Stop"}
                </button>
                {props.items.length > 1 ? (
                  <button
                    className="btn ghost small live-work-next"
                    type="button"
                    onClick={chooseNext}
                  >
                    Next ·{" "}
                    {props.items.findIndex(
                      (item) => item.key === selected.key,
                    ) + 1}
                    /{props.items.length}
                  </button>
                ) : null}
              </div>
              {actionError ? (
                <p className="live-work-error" role="alert">
                  {actionError}
                </p>
              ) : null}
            </>
          ) : selectedSubagent ? (
            <>
              <div
                className="live-work-body"
                ref={bodyRef}
                onScroll={updateScrollHint}
              >
                {selectedSubagent.detail ? (
                  <div className="live-work-task">
                    <span className="live-work-command-label">Task</span>
                    <p>{selectedSubagent.detail}</p>
                  </div>
                ) : (
                  <p className="live-work-empty">Child session is running.</p>
                )}
              </div>
              <div className="live-work-actions">
                <button
                  className="btn primary small"
                  type="button"
                  onClick={() => props.onOpenSession(selectedSubagent.ref)}
                >
                  <Icon name="message" size={13} /> Open chat
                </button>
                <button
                  className="btn danger small"
                  type="button"
                  onClick={() => {
                    setStopError(undefined);
                    setStopItem(selectedSubagent);
                  }}
                >
                  <Icon name="stop" size={13} /> Stop
                </button>
                {props.items.length > 1 ? (
                  <button
                    className="btn ghost small live-work-next"
                    type="button"
                    onClick={chooseNext}
                  >
                    Next ·{" "}
                    {props.items.findIndex(
                      (item) => item.key === selected.key,
                    ) + 1}
                    /{props.items.length}
                  </button>
                ) : null}
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      <dialog
        className="live-work-dialog"
        ref={linksDialog}
        aria-labelledby="live-work-links-title"
        onClose={() => setLinksShell(undefined)}
        onClick={(event) => {
          if (event.target === event.currentTarget) linksDialog.current?.close();
        }}
      >
        <div className="live-work-dialog-head">
          <h2 id="live-work-links-title">Links</h2>
          <span className="live-work-dialog-count">
            · {linksShell?.urls?.length ?? 0}
          </span>
          <button
            className="live-work-dialog-close"
            type="button"
            onClick={() => linksDialog.current?.close()}
            aria-label="Close links"
          >
            <Icon name="x" size={15} />
          </button>
        </div>
        <div className="live-work-dialog-body">
          {(linksShell?.urls ?? []).map((url) => {
            const href = safeExternalURL(url);
            return href ? (
              <a
                className="live-work-link-row"
                href={href}
                key={url}
                target="_blank"
                rel="noreferrer"
                title={url}
              >
                <span>{url.replace(/^https?:\/\//, "")}</span>
                <Icon name="globe" size={12} />
              </a>
            ) : (
              <span className="live-work-link-row" key={url}>
                <span>{url}</span>
              </span>
            );
          })}
        </div>
      </dialog>

      <dialog
        className="live-work-dialog live-work-output-dialog"
        ref={outputDialog}
        aria-labelledby="live-work-output-title"
        onClose={closeOutput}
        onClick={(event) => {
          if (event.target === event.currentTarget) outputDialog.current?.close();
        }}
      >
        <div className="live-work-dialog-head">
          <h2 id="live-work-output-title">Full output</h2>
          <span className="live-work-dialog-count">
            {outputShell?.command}
          </span>
          <button
            className="live-work-dialog-close"
            type="button"
            onClick={() => outputDialog.current?.close()}
            aria-label="Close output"
          >
            <Icon name="x" size={15} />
          </button>
        </div>
        <div
          className="live-work-dialog-body live-work-output-dialog-body"
          ref={outputBodyRef}
          onScroll={() => {
            const body = outputBodyRef.current;
            if (!body) return;
            outputAtBottom.current =
              body.scrollHeight - body.scrollTop - body.clientHeight < 24;
          }}
        >
          {outputState === "loading" ? (
            <p className="live-work-empty">Loading output…</p>
          ) : outputState === "error" ? (
            <p className="live-work-error" role="alert">
              {outputError}
              {outputShell ? (
                <button
                  className="text-button"
                  type="button"
                  onClick={() => void loadFullOutput(outputShell)}
                >
                  Retry
                </button>
              ) : null}
            </p>
          ) : (
            <pre className="live-work-output-full">{outputText}</pre>
          )}
          {outputNote ? (
            <p className="live-work-note">{outputNote}</p>
          ) : null}
        </div>
        <div className="live-work-dialog-foot">
          <button
            className="btn small"
            type="button"
            disabled={outputState !== "ready" || !outputText}
            onClick={() => void copyOutput()}
          >
            <Icon name="copy" size={13} />
            {outputCopyState === "copied"
              ? "Copied"
              : outputCopyState === "error"
                ? "Copy failed"
                : "Copy output"}
          </button>
          <span className="sr-only" role="status" aria-live="polite">
            {outputCopyState === "copied"
              ? "Output copied to clipboard"
              : outputCopyState === "error"
                ? "Could not copy the output"
                : ""}
          </span>
        </div>
      </dialog>

      <dialog
        className="live-work-dialog live-work-stop-dialog"
        ref={stopDialog}
        aria-labelledby="live-work-stop-title"
        onClose={() => setStopItem(undefined)}
        onClick={(event) => {
          if (event.target === event.currentTarget) stopDialog.current?.close();
        }}
      >
        <div className="live-work-dialog-head">
          <h2 id="live-work-stop-title">Stop subagent?</h2>
          <button
            className="live-work-dialog-close"
            type="button"
            onClick={() => stopDialog.current?.close()}
            aria-label="Cancel stop"
          >
            <Icon name="x" size={15} />
          </button>
        </div>
        <div className="live-work-dialog-body">
          <p>
            Stop <strong>{stopItem?.title}</strong>? This interrupts the child
            session.
          </p>
          {stopError ? (
            <p className="live-work-error" role="alert">
              {stopError}
            </p>
          ) : null}
        </div>
        <div className="live-work-dialog-foot">
          <button
            className="btn small"
            type="button"
            onClick={() => stopDialog.current?.close()}
          >
            Cancel
          </button>
          <button
            className="btn danger small"
            type="button"
            disabled={stopping}
            onClick={() => void confirmSubagentStop()}
          >
            {stopping ? "Stopping…" : "Stop"}
          </button>
        </div>
      </dialog>
    </section>
  );
}
