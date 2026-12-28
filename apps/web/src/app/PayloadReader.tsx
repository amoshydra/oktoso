import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { copyTextToClipboard } from "./clipboard";
import { useDialogBack } from "./dialog-history";
import { Icon } from "./Icon";
import { closePayload, usePayloadRequest, type PayloadRequest } from "./payload-store";
import { READER_LIMIT } from "./payload";

const EXTENSIONS: Record<string, string> = {
  ts: "ts",
  tsx: "tsx",
  js: "js",
  jsx: "jsx",
  json: "json",
  sh: "sh",
  bash: "sh",
  py: "py",
  go: "go",
  rust: "rs",
  sql: "sql",
  yaml: "yaml",
  yml: "yaml",
  html: "html",
  css: "css",
};

export function PayloadReader() {
  const request = usePayloadRequest();
  useDialogBack(Boolean(request), closePayload);
  if (!request) return null;
  return createPortal(<ReaderSheet key={request.id} request={request} />, document.body);
}

function ReaderSheet({ request }: { request: PayloadRequest }) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const readable = request.text.length <= READER_LIMIT;

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    previousFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (!dialog.open) dialog.showModal();
    closeRef.current?.focus();
    return () => {
      if (dialog.open) dialog.close();
      const previous = previousFocus.current;
      previousFocus.current = null;
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  const copy = () => {
    void copyTextToClipboard(request.text).then((copied) => {
      setCopyState(copied ? "copied" : "error");
      window.setTimeout(() => setCopyState("idle"), 2_000);
    });
  };

  const download = () => {
    const extension = request.language
      ? (EXTENSIONS[request.language.toLowerCase()] ?? "txt")
      : "txt";
    const blob = new Blob([request.text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `payload.${extension}`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  };

  return (
    <dialog
      className="live-work-dialog payload-reader"
      ref={dialogRef}
      aria-labelledby="payload-reader-title"
      onClose={() => closePayload()}
    >
      <div className="live-work-dialog-head">
        <h2 id="payload-reader-title">{request.title}</h2>
        <span className="live-work-dialog-count">{request.meta}</span>
        <button
          className="live-work-dialog-close"
          type="button"
          ref={closeRef}
          onClick={() => dialogRef.current?.close()}
          aria-label="Close reader"
        >
          <Icon name="x" size={15} />
        </button>
      </div>
      <div className="live-work-dialog-body payload-reader-body">
        {readable ? (
          <pre>{request.text}</pre>
        ) : (
          <p className="payload-reader-note">
            This payload is too large to read here. Download it instead.
          </p>
        )}
      </div>
      <div className="live-work-dialog-foot">
        <span className="sr-only" role="status" aria-live="polite">
          {copyState === "copied"
            ? "Payload copied to clipboard"
            : copyState === "error"
              ? "Could not copy the payload"
              : ""}
        </span>
        <button
          className="btn small"
          type="button"
          disabled={!readable}
          onClick={copy}
        >
          <Icon name="copy" size={13} />
          {copyState === "copied"
            ? "Copied"
            : copyState === "error"
              ? "Copy failed"
              : "Copy"}
        </button>
        <button className="btn small" type="button" onClick={download}>
          <Icon name="download" size={13} />
          Download
        </button>
      </div>
    </dialog>
  );
}
