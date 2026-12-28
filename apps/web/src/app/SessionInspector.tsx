import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type UIEvent,
} from "react";
import { hasOpenModalDialog, trapTabKey } from "./focus";
import { Icon } from "./Icon";
import type { InspectorTab } from "./router";

const TABS: readonly InspectorTab[] = ["details", "artifacts"];

/**
 * The single right-slot Inspector for a session.
 *
 * Details and Artifacts share one column, drawer, or bottom sheet; the tab bar
 * swaps between them without unmounting either panel, so filters, search, open
 * inline forms, and scroll positions survive a tab switch. The wrapper owns
 * overlay focus trapping, Escape, the scrim, and focus return to the topbar
 * toggle.
 */
export function SessionInspector(props: {
  tab: InspectorTab;
  artifactCount: number;
  onTabChange: (tab: InspectorTab) => void;
  onClose: () => void;
  details: ReactNode;
  artifacts: ReactNode;
}) {
  const [overlay, setOverlay] = useState(() =>
    window.matchMedia("(max-width: 1319px)").matches,
  );
  const [visitedTabs, setVisitedTabs] = useState<Set<InspectorTab>>(
    () => new Set([props.tab]),
  );
  const previousOverlay = useRef(overlay);
  const asideRef = useRef<HTMLDialogElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const detailsTabRef = useRef<HTMLButtonElement | null>(null);
  const artifactsTabRef = useRef<HTMLButtonElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  const onCloseRef = useRef(props.onClose);
  onCloseRef.current = props.onClose;
  const scrollPositions = useRef<Record<InspectorTab, number>>({
    details: 0,
    artifacts: 0,
  });

  useEffect(() => {
    const media = window.matchMedia("(max-width: 1319px)");
    const onChange = () => setOverlay(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useLayoutEffect(() => {
    const dialog = asideRef.current;
    if (!dialog) return;
    if (overlay) {
      if (!dialog.matches(":modal")) {
        if (dialog.open) dialog.close();
        dialog.showModal();
      }
      return;
    }
    if (dialog.matches(":modal")) dialog.close();
    if (!dialog.open) dialog.setAttribute("open", "");
  }, [overlay]);

  useLayoutEffect(() => {
    const dialog = asideRef.current;
    const opener = openerRef.current;
    return () => {
      if (!dialog?.open) return;
      const wasModal = dialog.matches(":modal");
      dialog.close();
      if (wasModal && opener?.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    if (window.matchMedia("(max-width: 1319px)").matches) {
      closeRef.current?.focus({ preventScroll: true });
    }
  }, []);

  useEffect(() => {
    const wasOverlay = previousOverlay.current;
    previousOverlay.current = overlay;
    if (overlay && !wasOverlay) {
      closeRef.current?.focus({ preventScroll: true });
    }
  }, [overlay]);

  // Mount a tab the first time it is activated; after that it stays mounted
  // so filters, inline forms, and scroll survive tab switches.
  useEffect(() => {
    setVisitedTabs((current) =>
      current.has(props.tab) ? current : new Set(current).add(props.tab),
    );
  }, [props.tab]);

  useLayoutEffect(() => {
    const body =
      props.tab === "details"
        ? asideRef.current?.querySelector<HTMLElement>(".chat-details-body")
        : asideRef.current?.querySelector<HTMLElement>(".session-artifacts-body");
    if (body) body.scrollTop = scrollPositions.current[props.tab];
  }, [props.tab]);

  const rememberScroll = (event: UIEvent<HTMLElement>) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const panel = target.closest<HTMLElement>(".session-inspector-panel");
    if (!panel || panel.hidden) return;
    if (target.classList.contains("chat-details-body")) {
      scrollPositions.current.details = target.scrollTop;
    } else if (target.classList.contains("session-artifacts-body")) {
      scrollPositions.current.artifacts = target.scrollTop;
    }
  };

  const closePanel = () => {
    const opener = openerRef.current;
    const focusableOpener =
      opener &&
      opener.isConnected &&
      opener.matches(
        'button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      )
        ? opener
        : null;
    const dialog = asideRef.current;
    if (dialog?.matches(":modal")) dialog.close();
    onCloseRef.current();
    const target =
      focusableOpener ??
      document.querySelector<HTMLElement>(".topbar-inspector");
    target?.focus({ preventScroll: true });
  };

  const cancelInlineForm = (): boolean => {
    const inlineForm = asideRef.current?.querySelector<HTMLFormElement>(
      ".session-rename-form, .session-move-form",
    );
    if (!inlineForm) return false;
    const cancel = Array.from(
      inlineForm.querySelectorAll<HTMLButtonElement>('button[type="button"]'),
    ).find((button) => !button.disabled);
    cancel?.click();
    return true;
  };

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        if (hasOpenModalDialog(asideRef.current)) return;
        if (cancelInlineForm()) {
          event.preventDefault();
          return;
        }
        event.preventDefault();
        closePanel();
        return;
      }
      if (event.key === "Tab" && overlay) {
        if (hasOpenModalDialog(asideRef.current)) return;
        trapTabKey(event, asideRef.current);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [overlay]);

  const selectTab = (next: InspectorTab, focus = false) => {
    if (next !== props.tab) props.onTabChange(next);
    if (focus) {
      requestAnimationFrame(() => {
        (next === "details" ? detailsTabRef.current : artifactsTabRef.current)?.focus();
      });
    }
  };

  const onTabListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
      return;
    }
    event.preventDefault();
    const focused: InspectorTab =
      event.target instanceof HTMLElement &&
      event.target.id === "session-inspector-tab-artifacts"
        ? "artifacts"
        : event.target instanceof HTMLElement &&
            event.target.id === "session-inspector-tab-details"
          ? "details"
          : props.tab;
    const index = TABS.indexOf(focused);
    const next =
      event.key === "Home"
        ? TABS[0]!
        : event.key === "End"
          ? TABS[TABS.length - 1]!
          : TABS[(index + (event.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length]!;
    selectTab(next, true);
  };

  return (
      <dialog
        className="session-inspector"
        id="session-inspector"
        aria-labelledby="session-inspector-title"
        {...(overlay ? { role: "dialog", "aria-modal": true } : {})}
        ref={asideRef}
        onScrollCapture={rememberScroll}
        onCancel={(event) => {
          if (!overlay) return;
          if (hasOpenModalDialog(asideRef.current)) return;
          event.preventDefault();
          if (!cancelInlineForm()) closePanel();
        }}
        onClick={(event) => {
          if (overlay && event.target === asideRef.current) closePanel();
        }}
      >
        <header className="session-inspector-head">
          <div className="session-inspector-head-main">
            <h2 className="session-inspector-title" id="session-inspector-title">
              Inspector
            </h2>
            <p className="session-inspector-sub">
              {props.tab === "artifacts"
                ? "Images and files from agent activity"
                : "Session details"}
            </p>
          </div>
          <button
            className="icon-btn session-inspector-close"
            type="button"
            ref={closeRef}
            aria-label="Close inspector"
            onClick={closePanel}
          >
            <Icon name="x" size={16} />
          </button>
        </header>
        <div
          className="session-inspector-tabs"
          role="tablist"
          aria-label="Inspector sections"
          onKeyDown={onTabListKeyDown}
        >
          <button
            className="session-inspector-tab"
            type="button"
            role="tab"
            id="session-inspector-tab-details"
            aria-controls="session-details"
            aria-selected={props.tab === "details"}
            tabIndex={props.tab === "details" ? 0 : -1}
            ref={detailsTabRef}
            onClick={() => selectTab("details")}
          >
            Details
          </button>
          <button
            className="session-inspector-tab"
            type="button"
            role="tab"
            id="session-inspector-tab-artifacts"
            aria-controls="session-artifacts"
            aria-selected={props.tab === "artifacts"}
            tabIndex={props.tab === "artifacts" ? 0 : -1}
            ref={artifactsTabRef}
            onClick={() => selectTab("artifacts")}
          >
            Artifacts
            {props.artifactCount > 0 ? (
              <span className="session-inspector-tab-count">
                {props.artifactCount}
              </span>
            ) : null}
          </button>
        </div>
        <section
          className="session-inspector-panel inspector-details"
          id="session-details"
          role="tabpanel"
          aria-labelledby="session-inspector-tab-details"
          hidden={props.tab !== "details"}
        >
          {visitedTabs.has("details") || props.tab === "details"
            ? props.details
            : null}
        </section>
        <section
          className="session-inspector-panel inspector-artifacts"
          id="session-artifacts"
          role="tabpanel"
          aria-labelledby="session-inspector-tab-artifacts"
          hidden={props.tab !== "artifacts"}
        >
          {visitedTabs.has("artifacts") || props.tab === "artifacts"
            ? props.artifacts
            : null}
        </section>
      </dialog>
  );
}
