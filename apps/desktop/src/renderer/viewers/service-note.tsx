// KAI-122 lane H: the quiet note a viewer shows when the running Kairos service (or this app's
// relay) does not have a request it needs yet; service-version.ts decides that.
export function ServiceNote(props: { what: string }) {
  return (
    <div className="pane-empty viewer-service-note">
      <div>
        <p>{props.what} needs the updated Kairos service.</p>
        <p className="muted">It shows here after Kairos installs its next service update.</p>
      </div>
    </div>
  );
}
