import {
  setSidebarExperiment,
  useSidebarExperiment,
  type SidebarExperiment,
} from "./experimental-sidebar";

const VARIANTS: Array<{
  id: Exclude<SidebarExperiment, "off">;
  label: string;
  note: string;
}> = [
  {
    id: "a",
    label: "A · Prefix lift",
    note: "Keeps day groups. The task title stands alone and the folder breadcrumb moves under it.",
  },
  {
    id: "b",
    label: "B · Path-first",
    note: "Puts the folder path on the first line and the task underneath. Best for scanning by workspace.",
  },
  {
    id: "c",
    label: "C · Folder groups",
    note: "All folders stay open. Each shows the newest three roots in chronological order — or one when the folder only has stale sessions — with an inline +N in its header. Selecting a session never reorders; a deeplink opens and reveals it. Folders never collapse automatically. C also groups the Sessions page this way.",
  },
];

/**
 * Device-local experiment switches. These are deliberately not hub settings:
 * one browser can try a layout without changing another client.
 */
export function ExperimentalSettingsPanel() {
  const experiment = useSidebarExperiment();
  const enabled = experiment !== "off";
  const active = VARIANTS.find((variant) => variant.id === experiment);

  return (
    <article className="panel settings-experimental">
      <div className="panel-head">
        <div>
          <h2>Experimental</h2>
          <p>
            Unshipped interface changes for this browser. They can change or
            disappear without notice.
          </p>
        </div>
        <span className="mode-badge">
          {enabled ? `variant ${experiment}` : "off"}
        </span>
      </div>

      <label className="check-field">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) =>
            setSidebarExperiment(event.currentTarget.checked ? "a" : "off")
          }
        />
        <span>Folder-aware session sidebar</span>
      </label>

      <div
        className="experimental-variants"
        role="group"
        aria-label="Sidebar experiment variant"
      >
        {VARIANTS.map((variant) => (
          <button
            className={`chip ${experiment === variant.id ? "active" : ""}`}
            type="button"
            aria-pressed={experiment === variant.id}
            key={variant.id}
            onClick={() => setSidebarExperiment(variant.id)}
          >
            {variant.label}
          </button>
        ))}
      </div>

      <p className="form-note">
        {active
          ? active.note
          : "Off keeps the shipped session sidebar. Choose A, B, or C to turn the experiment on."}
      </p>
      <p className="form-note">
        The experiment treats a leading <code>Folder - </code> in a session
        title as the repo label and the provider project as the worktree. The
        stored title is never changed. Saved on this device only.
      </p>
    </article>
  );
}
