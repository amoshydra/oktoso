import {
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";
import { useDialogBack } from "./dialog-history";
import { trapTabKey } from "./focus";
import { Icon } from "./Icon";

/**
 * Mobile model/agent/reasoning picker as a native modal bottom sheet.
 *
 * `showModal` supplies the top layer, inert page behind, and native close
 * requests (Escape and Android Back); `useDialogBack` covers browsers that
 * report Back as history navigation.
 */
export function ComposerContextSheet(props: {
  open: boolean;
  note: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(props.onClose);
  onCloseRef.current = props.onClose;

  useDialogBack(props.open, () => onCloseRef.current());

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (props.open && !dialog.open) {
      previousFocus.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      dialog.showModal();
    } else if (!props.open && dialog.open) {
      dialog.close();
    }
  }, [props.open]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  useEffect(() => {
    if (!props.open) return;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      trapTabKey(event, dialogRef.current);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const previous = previousFocus.current;
      previousFocus.current = null;
      if (previous?.isConnected) previous.focus();
    };
  }, [props.open]);

  useEffect(() => {
    if (!props.open) return;
    const mq = window.matchMedia("(min-width: 761px)");
    const onChange = () => {
      if (mq.matches) onCloseRef.current();
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [props.open]);

  return (
    <dialog
      ref={dialogRef}
      className="composer-sheet"
      id="composer-context-sheet"
      aria-labelledby="composer-context-title"
      onCancel={(event) => {
        event.preventDefault();
        onCloseRef.current();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onCloseRef.current();
      }}
    >
      {props.open ? (
        <>
          <header className="composer-sheet-head">
            <h2 className="composer-sheet-title" id="composer-context-title">
              Model &amp; agent
            </h2>
            <button
              ref={closeRef}
              className="icon-btn"
              type="button"
              aria-label="Close model and agent"
              onClick={() => onCloseRef.current()}
            >
              <Icon name="x" size={16} />
            </button>
          </header>
          <div className="composer-sheet-body">{props.children}</div>
          <footer className="composer-sheet-foot">
            <span className="composer-sheet-note">{props.note}</span>
            <button
              className="btn small"
              type="button"
              onClick={() => onCloseRef.current()}
            >
              Done
            </button>
          </footer>
        </>
      ) : null}
    </dialog>
  );
}
