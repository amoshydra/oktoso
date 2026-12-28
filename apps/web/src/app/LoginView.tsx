import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { canScanPairingQr, scanPairingQr } from "@amoshydra/oktoso-client";
import { BrandMark } from "./BrandMark";
import { useDialogBack } from "./dialog-history";
import { trapTabKey } from "./focus";
import { Icon } from "./Icon";

export function Login(props: {
  busy: boolean;
  error?: string;
  theme: string;
  onSubmit: (token: string) => Promise<void>;
  onToggleTheme: () => void;
}) {
  const [value, setValue] = useState(
    import.meta.env.DEV ? import.meta.env.VITE_DEV_TOKEN ?? "" : "",
  );
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string>();
  const scanVideo = useRef<HTMLVideoElement | null>(null);
  const scanOverlayRef = useRef<HTMLDialogElement | null>(null);
  const scanCloseRef = useRef<HTMLButtonElement | null>(null);
  const scanOpenerRef = useRef<HTMLElement | null>(null);
  const canScan = useMemo(() => canScanPairingQr(), []);

  useDialogBack(scanning, () => setScanning(false));

  useLayoutEffect(() => {
    const dialog = scanOverlayRef.current;
    if (!scanning || !dialog) return;
    scanOpenerRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [scanning]);

  useEffect(() => {
    if (!scanning) return;
    const video = scanVideo.current;
    if (!video) return;

    const controller = new AbortController();
    setScanError(undefined);
    void scanPairingQr(video, controller.signal, {
      origin: window.location.origin,
    })
      .then((url) => {
        if (url) {
          window.location.assign(url);
          return;
        }
        if (!controller.signal.aborted) {
          setScanError(
            "No pairing QR found. Point the camera at the terminal QR code.",
          );
        }
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setScanError(
          reason instanceof Error
            ? reason.message
            : "Unable to open the camera",
        );
      });

    return () => controller.abort();
  }, [scanning]);

  useEffect(() => {
    if (!scanning) return;
    scanCloseRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setScanning(false);
        return;
      }
      trapTabKey(event, scanOverlayRef.current);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const opener = scanOpenerRef.current;
      scanOpenerRef.current = null;
      if (opener?.isConnected) opener.focus();
    };
  }, [scanning]);

  return (
    <div className="login-page">
      <button
        className="icon-btn login-theme"
        type="button"
        onClick={props.onToggleTheme}
        aria-label={
          props.theme === "dark"
            ? "Switch to light theme"
            : "Switch to dark theme"
        }
        title={
          props.theme === "dark"
            ? "Switch to light theme"
            : "Switch to dark theme"
        }
      >
        <Icon name={props.theme === "dark" ? "sun" : "moon"} size={16} />
      </button>
      <div className="login-card">
        <div className="brand-mark">
          <BrandMark size={40} />
        </div>
        <p className="eyebrow">Oktoso</p>
        <h1>Connect to your hub</h1>
        <p className="login-copy">
          Pair this browser once, or paste a token or pairing code below.
        </p>
        <ol className="login-steps">
          <li>
            On the machine running the hub, run{" "}
            <span className="mono">oktoso pair</span> or type{" "}
            <span className="mono">p</span> in the hub terminal.
          </li>
          <li>Open the pairing link it prints in this browser.</li>
          <li>
            Click <strong>Pair this device</strong>. This browser stays signed
            in for 30 days.
          </li>
        </ol>
        {canScan ? (
          <button
            className="btn login-scan"
            type="button"
            onClick={() => setScanning(true)}
          >
            Scan pairing QR
          </button>
        ) : null}
        <div className="login-divider" role="separator">
          <span>Or use a token</span>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const trimmed = value.trim();
            if (!trimmed) return;
            // Pasting the whole pairing link is a common shortcut; follow it
            // to the server-rendered confirmation page instead of submitting
            // it as a token.
            try {
              const url = new URL(trimmed, window.location.origin);
              if (
                url.origin === window.location.origin &&
                url.pathname.startsWith("/pair/")
              ) {
                window.location.assign(url.pathname);
                return;
              }
            } catch {
              // Not a URL; treat it as a token.
            }
            // Pairing codes are 16 random bytes, base64url (22 chars). A
            // pasted code belongs on the pairing page, not the token check.
            if (/^[A-Za-z0-9_-]{22}$/.test(trimmed)) {
              window.location.assign(`/pair/${encodeURIComponent(trimmed)}`);
              return;
            }
            void props.onSubmit(trimmed);
          }}
        >
          <label className="field-label" htmlFor="hub-token">
            Token or pairing code
          </label>
          <input
            id="hub-token"
            className="token-input"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder="Paste token or code"
            value={value}
            onChange={(event) =>
              setValue((event.currentTarget as HTMLInputElement).value)
            }
          />
          {props.error ? (
            <div className="form-error" role="alert">
              {props.error}
            </div>
          ) : null}
          <button
            className="btn primary login-submit"
            type="submit"
            disabled={props.busy || !value.trim()}
          >
            {props.busy ? "Connecting…" : "Connect to hub"}
          </button>
        </form>
        {import.meta.env.DEV && import.meta.env.VITE_DEV_TOKEN ? (
          <p className="dev-hint">
            Development token prefilled from{" "}
            <span className="mono">VITE_DEV_TOKEN</span>.
          </p>
        ) : null}
        <p className="login-footnote">
          Provider credentials stay on the hub and never reach this browser.
        </p>
      </div>

      {scanning ? (
        <dialog
          className="qr-scan-overlay"
          aria-label="Scan pairing QR code"
          ref={scanOverlayRef}
          onCancel={(event) => {
            event.preventDefault();
            setScanning(false);
          }}
        >
          <div className="qr-scan-panel">
            <h2>Scan pairing QR</h2>
            <p>
              Type <span className="mono">p</span> in the hub terminal, then
              point the camera at the QR code it shows.
            </p>
            <video
              ref={scanVideo}
              className="qr-scan-video"
              autoPlay
              muted
              playsInline
            />
            {scanError ? (
              <div className="form-error" role="alert">
                {scanError}
              </div>
            ) : null}
            <button
              className="btn login-scan"
              type="button"
              ref={scanCloseRef}
              onClick={() => setScanning(false)}
            >
              Cancel
            </button>
          </div>
        </dialog>
      ) : null}
    </div>
  );
}
