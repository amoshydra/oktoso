import { useEffect, useMemo, useRef, useState } from "react";
import { canScanPairingQr, scanPairingQr } from "@amoshydra/oktoso-client";
import { BrandMark } from "./BrandMark";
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
  const scanOverlayRef = useRef<HTMLDivElement | null>(null);
  const scanCloseRef = useRef<HTMLButtonElement | null>(null);
  const canScan = useMemo(() => canScanPairingQr(), []);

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
    const opener = document.activeElement;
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
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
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
        <h1>One workbench for your agents.</h1>
        <p className="login-copy">
          Enter the hub token, or open a pairing link from the hub. On first
          run, the hub prints a link when it starts. Provider credentials stay
          on the hub and never reach this client.
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (value.trim()) void props.onSubmit(value.trim());
          }}
        >
          <label className="field-label" htmlFor="hub-token">
            Hub token
          </label>
          <input
            id="hub-token"
            className="token-input"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder="Paste the owner or session token"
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
        {canScan ? (
          <button
            className="btn login-scan"
            type="button"
            onClick={() => setScanning(true)}
          >
            Scan pairing QR
          </button>
        ) : null}
        {import.meta.env.DEV && import.meta.env.VITE_DEV_TOKEN ? (
          <p className="dev-hint">
            Development token prefilled from{" "}
            <span className="mono">VITE_DEV_TOKEN</span>.
          </p>
        ) : null}
        <p className="login-footnote">
          Single-owner build. A paired browser uses an HttpOnly cookie; a pasted
          token stays in this tab. If you run the hub, type{" "}
          <span className="mono">p</span> in its terminal or run its{" "}
          <span className="mono">pair</span> command.
        </p>
      </div>

      {scanning ? (
        <div
          className="qr-scan-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Scan pairing QR code"
          ref={scanOverlayRef}
        >
          <div className="qr-scan-panel">
            <h2>Scan pairing QR</h2>
            <p>Point the camera at the QR code shown in the hub terminal.</p>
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
        </div>
      ) : null}
    </div>
  );
}
