/**
 * One compact save state for Settings form footers.
 *
 * Dirty wins over an old success notice so an edit is never mistaken for a
 * saved change. Errors stay in the footer where the user just acted.
 */
export function SettingsStatus(props: {
  dirty?: boolean;
  saving?: boolean;
  notice?: string;
  error?: string;
}) {
  if (props.error) {
    return (
      <span className="settings-save-status error" role="alert">
        {props.error}
      </span>
    );
  }
  if (props.saving) {
    return (
      <span className="settings-save-status" role="status">
        Saving…
      </span>
    );
  }
  if (props.dirty) {
    return (
      <span className="settings-save-status dirty" role="status">
        Unsaved changes
      </span>
    );
  }
  if (!props.notice) return null;
  return (
    <span className="settings-save-status saved" role="status">
      {props.notice}
    </span>
  );
}
