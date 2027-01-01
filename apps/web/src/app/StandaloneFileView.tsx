import { useEffect, useRef, useState } from "react";
import type { FileMatch } from "@amoshydra/oktoso-contracts";
import { HubError, type HubClient } from "@amoshydra/oktoso-client";
import { FileMatchPicker } from "./FileMatchPicker";
import { resolveFileMention } from "./file-resolution";

function baseNameOf(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
}

function previewErrorMessage(reason: unknown): string {
  if (reason instanceof HubError) {
    if (reason.status === 404) {
      return "This file is not in the session directory.";
    }
    if (reason.status === 501) {
      return "This provider cannot preview files.";
    }
    if (reason.status === 400) {
      return "This path is outside the session directory.";
    }
  }
  return reason instanceof Error ? reason.message : "Unable to open this file.";
}

interface PickerState {
  candidates: FileMatch[];
  truncated?: boolean;
  searching?: boolean;
  filterable?: boolean;
}

/**
 * Stable entry point for new-tab file links.
 *
 * It resolves the mention (or shows the candidate picker) without rendering
 * any app shell, then redirects the tab to a freshly minted `/preview/<ticket>`
 * URL for the resolved file. The ticket URL is intentionally short-lived.
 */
export function StandaloneFileView(props: {
  client: HubClient;
  sessionRef: string;
  path: string;
}) {
  const [picker, setPicker] = useState<PickerState>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(true);
  const runRef = useRef(0);
  const filterRef = useRef(0);
  const title = picker ? "Which file?" : baseNameOf(props.path);

  useEffect(() => {
    document.title = `${title} · Oktoso`;
  }, [title]);

  const openTarget = async (target: string, run: number) => {
    setError(undefined);
    setPicker(undefined);
    setBusy(true);
    try {
      const ticket = await props.client.previewTicket(props.sessionRef, target);
      if (runRef.current !== run) return;
      window.location.replace(ticket.url);
    } catch (reason: unknown) {
      if (runRef.current !== run) return;
      setError(previewErrorMessage(reason));
      setBusy(false);
    }
  };

  useEffect(() => {
    const run = ++runRef.current;
    filterRef.current += 1;
    setPicker(undefined);
    setError(undefined);
    setBusy(true);
    const raw = props.path;
    if (raw.startsWith("/")) {
      void openTarget(raw, run);
      return;
    }
    void resolveFileMention(props.client, props.sessionRef, raw)
      .then((resolution) => {
        if (runRef.current !== run) return;
        if (resolution.status === "resolved") {
          void openTarget(resolution.path, run);
          return;
        }
        if (resolution.status === "ambiguous") {
          setPicker({
            candidates: resolution.candidates,
            ...(resolution.truncated ? { truncated: true } : {}),
            filterable:
              resolution.truncated === true ||
              resolution.candidates.length > 8,
          });
          setBusy(false);
          return;
        }
        void openTarget(raw, run);
      })
      .catch(() => {
        if (runRef.current !== run) return;
        void openTarget(raw, run);
      });
    return () => {
      if (runRef.current === run) runRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.client, props.path, props.sessionRef]);

  const filterPicker = (value: string) => {
    const run = runRef.current;
    const filter = value.trim();
    const token = ++filterRef.current;
    setPicker((current) =>
      current ? { ...current, searching: true } : current,
    );
    void resolveFileMention(props.client, props.sessionRef, props.path, {
      ...(filter ? { filter } : {}),
    })
      .then((resolution) => {
        if (runRef.current !== run || token !== filterRef.current) return;
        setPicker((current) => {
          if (!current) return current;
          const base = {
            searching: false,
            filterable: current.filterable === true,
          };
          if (resolution.status === "resolved") {
            return {
              ...base,
              candidates: [
                { path: resolution.path, source: resolution.source },
              ],
            };
          }
          if (resolution.status === "ambiguous") {
            return {
              ...base,
              candidates: resolution.candidates,
              ...(resolution.truncated ? { truncated: true } : {}),
            };
          }
          return { ...base, candidates: [] };
        });
      })
      .catch(() => {
        if (runRef.current !== run || token !== filterRef.current) return;
        setPicker((current) =>
          current ? { ...current, searching: false } : current,
        );
      });
  };

  return (
    <main
      className="file-view"
      aria-busy={busy ? "true" : undefined}
      aria-labelledby="file-preview-title"
    >
      <header className="file-preview-head">
        <div className="file-preview-titles">
          <h1 className="file-preview-title" id="file-preview-title">
            {title}
          </h1>
          <span className="file-preview-path">{props.path}</span>
        </div>
      </header>
      <div className="file-preview-body">
        {error ? (
          <div className="alert" role="alert">
            {error}
          </div>
        ) : picker ? (
          <FileMatchPicker
            query={props.path}
            sessionRef={props.sessionRef}
            candidates={picker.candidates}
            {...(picker.truncated ? { truncated: true } : {})}
            {...(picker.filterable ? { filterable: true } : {})}
            {...(picker.searching ? { searching: true } : {})}
            onFilter={filterPicker}
            onPick={(path) => {
              filterRef.current += 1;
              void openTarget(path, ++runRef.current);
            }}
          />
        ) : (
          <div className="empty">Opening file…</div>
        )}
      </div>
    </main>
  );
}
