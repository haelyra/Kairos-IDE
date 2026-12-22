// KAI-091 Lane 5 (M17): the editor panel for one file. It hosts the
// EditorSession (save, merge, poll, drafts) and the CodeMirror view, and
// renders the tier, the conflict and draft banners, and the close dialog.
// onDirtyChange drives the workbench tab marker; registerCloseGuard lets the
// workbench ask before closing a dirty editor (an in-app dialog: WKWebView
// ignores window.confirm). Polling runs only while the panel is visible.
// Focus rule (M14 decision B): disk changes and polls never move focus.
// KAI-221: an agent worktree file (root "workspace") loads its base text once through file.diff
// and marks its changed lines beside the line numbers.
import { LockIcon, TriangleAlertIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import type { KairosBridge } from "../bridge.js";
import { formatBytes } from "../format.js";
import { rootKey, useWorkbenchIntents, type FileRoot } from "../workbench/intents.js";
import { CodeEditor } from "./CodeEditor.js";
import { EditorSession, type EditorSnapshot, type SaveOutcome } from "./editor-session.js";
import { DevelopmentReviewBar, useContractSigner } from "../development/viewer-bar.js"; // KAI-110 lane 4
import { onEditorViewRequest, takeEditorViewRequest } from "./view-requests.js";
import { baseName } from "./tree-model.js";
import { fileKindFor, type FileKind, type FileView } from "../viewers/view-registry.js";
import { goneRootText, type FileRead } from "../api/files.js";
import type { LivePreviewConfig } from "./live-preview.js";
import { readDiff } from "../review/diff-api.js";
import { DataFullNotice, dataRoot } from "../viewers/DataFullNotice.js"; // KAI-240
import { PageView, type PageViewHandle } from "./PageView.js"; // KAI-174
import { Badge, Button, Dialog, SegmentedControl, TextInput, refocusIfLost } from "../ui/index.js";

/** Resolves true when the panel may close (clean, saved, or discarded). */
export type CloseGuard = () => Promise<boolean>;

export type EditorPanelProps = {
  bridge: KairosBridge;
  root: FileRoot;
  path: string;
  onDirtyChange?: (dirty: boolean) => void;
  /** Lane 5 addition: false pauses disk polling (for example, a hidden tab). Defaults to visible. */
  visible?: boolean;
  /** Lane 5 addition: receives the close guard on mount and null on unmount. */
  registerCloseGuard?: (guard: CloseGuard | null) => void;
  /** KAI-181: the view a Markdown panel opens in (Reading unless an Edit asked for Live Preview). */
  initialView?: EditorViewMode;
};

/** Disk poll interval (KAI-091 contract: at most every 2 s, visible documents only). */
export const POLL_MS = 2_000;

/** Kinds whose first view renders the buffer itself (KAI-181); LaTeX's PDF view compiles from disk, so it is left out. */
const PREVIEW_KINDS = new Set(["markdown", "html"]);

/** The rendered view an editor can preview its buffer through, or null for a plain source file. */
export function previewViewFor(path: string): { kind: FileKind; view: FileView } | null {
  const kind = fileKindFor(path);
  if (kind === null || !PREVIEW_KINDS.has(kind.id)) return null;
  const view = kind.views.find((v) => v.id !== "source");
  return view === undefined ? null : { kind, view };
}

/**
 * KAI-181. Markdown, as in Obsidian: "reading" (rendered), "live" (Live Preview: editable, syntax
 * hidden away from the cursor), "source" (raw). HTML: "source" and "preview" (the sandboxed page).
 * KAI-174, a dropped HTML file: "preview" (the running page), "design" (edited in place), "source".
 */
export type EditorViewMode = "source" | "preview" | "reading" | "live" | "design";

export type ViewChoice = { id: EditorViewMode; label: string; title: string };

const MARKDOWN_VIEWS: readonly ViewChoice[] = [
  { id: "reading", label: "Reading", title: "Read it rendered (⌘E switches to editing)" },
  { id: "live", label: "Live Preview", title: "Edit it rendered: Markdown shows only where the cursor is (⌘E switches to reading)" },
  { id: "source", label: "Source", title: "Edit the raw Markdown" },
];
const HTML_VIEWS: readonly ViewChoice[] = [
  { id: "source", label: "Source", title: "Edit the source (⌘E)" },
  { id: "preview", label: "Preview", title: "Show the unsaved page rendered (⌘E)" },
];

const PAGE_VIEWS: readonly ViewChoice[] = [
  { id: "preview", label: "Preview", title: "Show the page running (⌘E switches to editing)" },
  { id: "design", label: "Design", title: "Edit the page itself: select, move, restyle, change text (⌘E switches to the preview)" },
  { id: "source", label: "Source", title: "Edit the HTML" },
];

/**
 * The views an editor offers for a path: three for Markdown, two for HTML, none for other files.
 * `page` is a dropped HTML file on a host with a preview surface (PageView.tsx).
 */
export function editorViewsFor(path: string, page = false): readonly ViewChoice[] {
  const preview = previewViewFor(path);
  if (preview === null) return [];
  return preview.kind.id === "markdown" ? MARKDOWN_VIEWS : page ? PAGE_VIEWS : HTML_VIEWS;
}

/** True for the views that draw the buffer rendered instead of in CodeMirror. */
export function isRenderedView(mode: EditorViewMode): boolean {
  return mode === "reading" || mode === "preview";
}

/** One session per root and path: a panel reused for another file starts fresh. */
export function EditorPanel(props: EditorPanelProps) {
  return <EditorPanelFor key={`${rootKey(props.root)}\n${props.path}`} {...props} />;
}

function EditorPanelFor({ bridge, root, path, onDirtyChange, visible = true, registerCloseGuard, initialView }: EditorPanelProps) {
  const intents = useWorkbenchIntents();
  const [session] = useState(() => new EditorSession(bridge, root, path));
  const snapshot = useSyncExternalStore((fn) => session.subscribe(fn), () => session.snapshot(), () => session.snapshot());
  const panel = useRef<HTMLDivElement | null>(null);
  const [closing, setClosing] = useState<((ok: boolean) => void) | null>(null);

  // Host callbacks are read through a ref refreshed after each render, so an
  // inline arrow from the host never re-runs the effects below (an inline
  // registerCloseGuard that sets host state would otherwise loop).
  const latest = useRef({ intents, root, onDirtyChange, registerCloseGuard });
  useEffect(() => {
    latest.current = { intents, root, onDirtyChange, registerCloseGuard };
  });

  // KAI-181: Markdown and HTML keep the viewer's switch while editing; Reading and Preview render the unsaved buffer.
  const preview = previewViewFor(path);
  const markdown = preview?.kind.id === "markdown";
  const surface = bridge.preview;
  const page = preview?.kind.id === "html" && surface !== undefined;
  const views = editorViewsFor(path, page);
  const pageView = useRef<PageViewHandle | null>(null);
  const [viewMode, setViewModeState] = useState<EditorViewMode>(() => {
    const wanted = takeEditorViewRequest(root, path) ?? initialView;
    return views.find((v) => v.id === wanted)?.id ?? views[0]?.id ?? "source";
  });
  // ⌘E returns to the editing view used last (Live Preview until Source is chosen).
  const lastEditing = useRef<EditorViewMode>(markdown ? "live" : page ? "design" : "source");
  const setViewMode = useCallback((mode: EditorViewMode) => {
    if (!isRenderedView(mode)) lastEditing.current = mode;
    // Leaving Design takes its last edit along.
    const leave = pageView.current?.flush();
    if (leave === undefined) setViewModeState(mode);
    else void leave.then(() => setViewModeState(mode));
  }, []);
  useEffect(() => onEditorViewRequest(() => {
    const wanted = takeEditorViewRequest(latest.current.root, path);
    if (wanted !== null) setViewMode(wanted);
  }), [path, setViewMode]);
  const rendered = preview !== null && snapshot.phase === "ready" && snapshot.mode !== "binary";
  const paging = page && rendered && viewMode !== "source";
  const previewing = rendered && !page && isRenderedView(viewMode);
  const openDocument = useCallback((p: string) => latest.current.intents.openDocument(latest.current.root, p), []);
  const live = viewMode === "live" ? { documentPath: path, onOpenDocument: openDocument } : null;

  useEffect(() => {
    session.setOpenPath((p) => latest.current.intents.openDocument(latest.current.root, p, baseName(p)));
    void session.open();
    return () => session.dispose();
  }, [session]);

  useEffect(() => {
    latest.current.onDirtyChange?.(snapshot.dirty);
  }, [snapshot.dirty]);

  // KAI-221: the base the change marks compare with. The workspace base commit never moves, so one
  // read serves the panel's life. A new file marks every line (""); a failed read marks none.
  const [changeBase, setChangeBase] = useState<string | null>(null);
  const workspaceAgent = root.kind === "workspace" ? root.agent_id : null;
  useEffect(() => {
    if (workspaceAgent === null) return;
    const run = { live: true };
    readDiff(bridge, workspaceAgent, path).then(
      (file) => { if (run.live && !file.binary && !file.too_large && file.work_text !== null) setChangeBase(file.base_text ?? ""); },
      () => { /* No marks: the file still edits. */ },
    );
    return () => { run.live = false; };
  }, [bridge, workspaceAgent, path]);

  // Disk poll: one tick at a time, every 2 s, only while the panel shows.
  useEffect(() => {
    if (!visible) return;
    const tick = { busy: false };
    const timer = setInterval(() => {
      const el = panel.current;
      const shown = el !== null && el.isConnected && el.offsetParent !== null && (typeof document === "undefined" || document.visibilityState === "visible");
      if (tick.busy || !shown) return;
      tick.busy = true;
      void session.poll().finally(() => { tick.busy = false; });
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [session, visible]);

  useEffect(() => {
    // A second close request while the dialog shows gets the same answer.
    const dialog: { pending: Promise<boolean> | null } = { pending: null };
    const guard: CloseGuard = () => {
      if (!session.needsCloseConfirm()) return Promise.resolve(true);
      dialog.pending ??= new Promise<boolean>((resolve) => setClosing(() => (ok: boolean) => {
        dialog.pending = null;
        resolve(ok);
      }));
      return dialog.pending;
    };
    const host = latest.current.registerCloseGuard;
    host?.(guard);
    return () => host?.(null);
  }, [session]);

  // KAI-110 lane 4: a contract file saves, then signs off exactly the saved text (Focus Queue "Save & sign off").
  const signer = useContractSigner(root, path);
  const save = () => {
    void (pageView.current?.flush() ?? Promise.resolve()).then(() => session.save()).then(async (outcome) => {
      if (signer !== null && (outcome === "saved" || outcome === "merged")) await signer.sign(session.text());
    }).finally(() => {
      // Save leaves once the file is clean: the keyboard goes to the text, so ⌘S and ⌘E keep working.
      refocusIfLost(() => panel.current?.querySelector<HTMLElement>("[contenteditable='true']"));
    });
  };
  const finishClose = (ok: boolean) => {
    closing?.(ok);
    setClosing(null);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "s") {
      event.preventDefault();
      save();
    }
    // ⌘E toggles reading and editing, as in Obsidian.
    if (preview !== null && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "e") {
      event.preventDefault();
      setViewMode(isRenderedView(viewMode) ? lastEditing.current : markdown ? "reading" : "preview");
    }
  };

  const data = dataRoot(root, path);

  return (
    <div className="files-editor" ref={panel} onKeyDown={onKeyDown}>
      <EditorHeader path={path} snapshot={snapshot} onSave={save} {...(signer !== null ? { saveLabel: signer.label, saveTitle: signer.help } : {})} {...(views.length > 0 ? { views, viewMode, onViewMode: setViewMode } : {})}
        extra={root.kind === "project" && markdown ? <DevelopmentReviewBar projectId={root.project_id} path={path} text={snapshot.phase === "ready" && !snapshot.dirty ? session.text() : null} /> : null} />
      {data !== null ? <DataFullNotice bridge={bridge} root={data} visible={visible} refresh={`${snapshot.generation}:${snapshot.saving}:${snapshot.notice?.text ?? ""}`} /> : null}
      <EditorBanner snapshot={snapshot} path={path} session={session} inPlace={root.kind === "dropped"} />
      <EditorNotice snapshot={snapshot} onDismiss={() => session.dismissNotice()} />
      {paging ? <PageView ref={pageView} bridge={{ ...bridge, preview: surface }} session={session} snapshot={snapshot} design={viewMode === "design"} onMode={(mode) => setViewMode(mode === "edit" ? "design" : "preview")} visible={visible} /> : null}
      {previewing ? (
        <EditorPreview bridge={bridge} root={root} path={path} read={snapshot.read!} text={session.text()} view={preview.view} visible={visible} onOpenDocument={openDocument} />
      ) : null}
      {/* The CodeMirror view stays mounted while previewing: it is the session's buffer. */}
      <div className="files-editor-source" hidden={previewing || paging}>
        <EditorBody session={session} snapshot={snapshot} onSave={save} live={live} changeBase={snapshot.mode === "viewer" ? null : changeBase} />
      </div>
      {closing !== null ? (
        <CloseDialog
          name={baseName(path)}
          saving={snapshot.saving}
          onSave={async () => {
            const outcome = await session.save();
            finishClose(outcome === "saved" || outcome === "merged");
          }}
          onDiscard={() => { session.revert(); finishClose(true); }}
          onCancel={() => finishClose(false)}
        />
      ) : null}
    </div>
  );
}

/** The reduced tiers, named in the header; a full read needs no label. */
const TIER_LABEL = { plain: "Plain text", viewer: "Viewer", binary: "Binary" } as const;

/** KAI-181: the buffer drawn through the file kind's rendered view, as the document panel draws the disk text. */
export function EditorPreview({ bridge, root, path, read, text, view, visible, onOpenDocument }: { bridge: KairosBridge; root: FileRoot; path: string; read: FileRead; text: string; view: FileView; visible: boolean; onOpenDocument: (path: string) => void }) {
  // The buffer is the whole text the editor holds, so the view must not re-read the file for more.
  const buffer: FileRead = { ...read, text, truncated: false };
  const View = view.Component;
  return (
    <div className="files-editor-preview viewer-doc-panel" data-kind={fileKindFor(path)?.id} data-view={view.id}>
      <div className="viewer-doc-scroll">
        <View bridge={bridge} root={root} path={path} read={buffer} visible={visible} onOpenDocument={onOpenDocument} />
      </div>
    </div>
  );
}

export function EditorHeader({ path, snapshot, onSave, saveLabel = "Save", saveTitle = "Save (⌘S)", views, viewMode, onViewMode, extra = null }: { path: string; snapshot: EditorSnapshot; onSave: () => void; saveLabel?: string; saveTitle?: string; views?: readonly ViewChoice[]; viewMode?: EditorViewMode; onViewMode?: (mode: EditorViewMode) => void; extra?: ReactNode }) {
  const read = snapshot.read;
  const editable = snapshot.phase === "ready" && snapshot.mode === "edit";
  // The tab names the file and marks it unsaved (PanelViews), so the header adds only the folders, when there are any.
  const folders = path.includes("/");
  const tier = read !== null && read.tier !== "full" ? read.tier : null;
  const longLines = read !== null && read.long_lines && read.tier === "full";
  const readOnly = snapshot.readOnlyReason !== null && snapshot.mode !== "edit";
  const switchable = views !== undefined && views.length > 0 && viewMode !== undefined && onViewMode !== undefined;
  // Save shows once there is something to save (or a sign-off to give); ⌘S works either way.
  const saveable = editable && (snapshot.dirty || saveLabel !== "Save");
  // A top-level file with nothing to note has no header band over the text: nothing at all until there
  // is something to save, then Save floats in the corner, so the text never moves while you type or save.
  const bare = !folders && tier === null && !longLines && !readOnly && !switchable && extra === null;
  if (bare && !snapshot.saving && !saveable) return null;
  return (
    <div className={`files-editor-header${bare ? " floating" : ""}`}>
      {folders ? <span className="files-editor-path" title={path}><bdi>{path}</bdi></span> : null}
      {tier !== null ? <Badge title={`file.read tier: ${tier}`}>{TIER_LABEL[tier]}</Badge> : null}
      {longLines ? <Badge title="A line over 10,000 characters turns highlighting off">No highlighting</Badge> : null}
      {snapshot.readOnlyReason !== null && readOnly ? <Badge title={snapshot.readOnlyReason}><LockIcon size={12} /> Read-only</Badge> : null}
      <span className="files-spacer" />
      {switchable && views !== undefined && viewMode !== undefined && onViewMode !== undefined ? (
        <SegmentedControl size="sm" ariaLabel="Editor view" value={viewMode} onValueChange={onViewMode} options={views.map((v) => ({ value: v.id, label: v.label, title: v.title }))} />
      ) : null}
      {extra}
      {snapshot.saving ? <span className="files-muted">Saving…</span> : null}
      {saveable ? <Button variant="primary" size="sm" onClick={onSave} disabled={snapshot.saving} title={saveTitle}>{saveLabel}</Button> : null}
    </div>
  );
}

/** `inPlace` (a dropped file): it can be saved at its own path only, so no copy or other name is offered. */
export function EditorBanner({ snapshot, path, session, inPlace = false }: { snapshot: EditorSnapshot; path: string; inPlace?: boolean; session: Pick<EditorSession, "restoreDraft" | "discardDraft" | "toggleCompare" | "keepMine" | "takeDisk" | "saveCopy" | "saveAs" | "text"> }) {
  const banner = snapshot.banner;
  const [target, setTarget] = useState(path);
  if (banner === null) return null;
  if (banner.kind === "draft") {
    const at = new Date(banner.savedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    return (
      <div className="files-banner files-banner-info" role="status">
        <span className="files-banner-text">
          Unsaved draft from {at}{banner.stale ? ", based on an older version of this file" : ""}.
        </span>
        <Button size="sm" onClick={() => session.restoreDraft()}>Restore</Button>
        <Button size="sm" onClick={() => session.discardDraft()}>Discard</Button>
      </div>
    );
  }
  if (banner.kind === "deleted") {
    return (
      <div className="files-banner files-banner-warning" role="status">
        <TriangleAlertIcon />
        <span className="files-banner-text">This file was deleted on disk. Your buffer is kept.</span>
        {inPlace ? null : <TextInput className="files-save-as" aria-label="Save as path" spellCheck={false} autoComplete="off" value={target} onChange={(e) => setTarget(e.target.value)} disabled={snapshot.saving} />}
        <Button size="sm" disabled={snapshot.saving} onClick={() => { void session.saveAs(target); }}>{inPlace ? "Save it again" : "Save as"}</Button>
      </div>
    );
  }
  if (banner.kind === "refused") {
    const copyText = () => { void navigator.clipboard?.writeText(session.text()); };
    return (
      <div className="files-banner files-banner-danger" role="alert">
        <TriangleAlertIcon />
        <span className="files-banner-text">Kairos could not save this file ({banner.message}). Your text is kept as a recovery draft until you copy it or close without saving.</span>
        <Button size="sm" onClick={copyText}>Copy text</Button>
        {inPlace ? null : <Button size="sm" disabled={snapshot.saving} onClick={() => { void session.saveCopy(); }}>Save copy</Button>}
      </div>
    );
  }
  const text = banner.reason === "save"
    ? "Your edits overlap changes on disk. Save is blocked until you choose."
    : banner.reason === "draft"
      ? "This draft was based on an older version of the file. Choose which version to keep."
      : "Changed on disk. Save merges edits that do not overlap.";
  const run = (fn: () => Promise<SaveOutcome> | void) => () => { void fn(); };
  return (
    <div className={`files-banner ${banner.blocking ? "files-banner-danger" : "files-banner-warning"}`} role="alert">
      <TriangleAlertIcon />
      {/* The text and the actions share one body, so the actions move under the text as one group. */}
      <div className="files-banner-body">
        <span className="files-banner-text">{text}</span>
        <span className="files-banner-actions">
          {snapshot.canCompare ? (
            <Button size="sm" aria-pressed={snapshot.comparing} onClick={() => session.toggleCompare()}>{snapshot.comparing ? "Hide compare" : "Compare"}</Button>
          ) : null}
          <Button size="sm" disabled={snapshot.saving} onClick={run(() => session.keepMine())}>Keep mine</Button>
          <Button size="sm" disabled={snapshot.saving} onClick={run(() => session.takeDisk())}>Take disk</Button>
          {inPlace ? null : <Button size="sm" disabled={snapshot.saving} onClick={run(() => session.saveCopy())}>Save copy</Button>}
        </span>
      </div>
    </div>
  );
}

export function EditorNotice({ snapshot, onDismiss }: { snapshot: EditorSnapshot; onDismiss: () => void }) {
  const notice = snapshot.notice;
  if (notice === null) return null;
  return (
    <div className={`files-notice files-notice-${notice.tone}`} role="status">
      <span className="files-banner-text">{notice.text}</span>
      <Button variant="link" size="sm" onClick={onDismiss}>Dismiss</Button>
    </div>
  );
}

export function EditorBody({ session, snapshot, onSave, live = null, changeBase = null }: { session: EditorSession; snapshot: EditorSnapshot; onSave: () => void; live?: LivePreviewConfig | null; changeBase?: string | null }) {
  if (snapshot.phase === "loading") return <div className="files-editor-empty">Loading {baseName(session.path)}…</div>;
  if (snapshot.phase === "error" && snapshot.missing === true && snapshot.gone != null) return <div className="files-editor-empty">{goneRootText(snapshot.gone)}</div>;
  if (snapshot.phase === "error" && snapshot.missing === true) {
    return <div className="files-editor-empty"><div><p>{session.path} does not exist yet</p><p className="files-muted">It opens here as soon as it is written.</p></div></div>;
  }
  if (snapshot.phase === "error") return <div className="files-editor-empty files-danger-text">{snapshot.error}</div>;
  const read = snapshot.read!;
  if (snapshot.mode === "binary") {
    return <div className="files-editor-empty">Binary file ({formatBytes(read.bytes)}). Kairos does not show binary content.</div>;
  }
  const windowStart = read.offset ?? 0;
  const windowEnd = windowStart + (read.length ?? 0);
  const status = [
    read.encoding === "utf-8-bom" ? "UTF-8 with BOM" : read.encoding === "utf-8" ? null : "Other encoding",
    read.eol === "crlf" ? "CRLF line endings" : read.eol === "mixed" ? "Mixed line endings" : null,
    snapshot.readOnlyReason !== null && snapshot.mode !== "edit" ? snapshot.readOnlyReason : null,
  ].filter((text): text is string => text !== null);
  return (
    <>
      {snapshot.mode === "viewer" ? (
        <div className="files-viewer-bar">
          <span>Bytes {windowStart.toLocaleString("en-US")} to {windowEnd.toLocaleString("en-US")} of {read.bytes.toLocaleString("en-US")}</span>
          <span className="files-spacer" />
          <Button size="sm" disabled={windowStart <= 0} onClick={() => { void session.loadWindow(Math.max(0, windowStart - (read.length ?? 0))); }}>Previous</Button>
          <Button size="sm" disabled={windowEnd >= read.bytes} onClick={() => { void session.loadWindow(windowEnd); }}>Next</Button>
        </div>
      ) : null}
      <CodeEditor session={session} snapshot={snapshot} onSave={onSave} live={live} changeBase={changeBase} />
      {/* Shown only for what differs from plain UTF-8 with LF endings, or why the file cannot be edited. */}
      {status.length > 0 ? <div className="files-editor-status">{status.map((text) => <span key={text}>{text}</span>)}</div> : null}
    </>
  );
}

/** The in-app close confirmation (never window.confirm, a no-op in WKWebView). Escape cancels. */
export function CloseDialog({ name, saving, onSave, onDiscard, onCancel }: { name: string; saving: boolean; onSave: () => void; onDiscard: () => void; onCancel: () => void }) {
  return (
    <Dialog size="sm" dismissOnOutsideClick={false} onClose={onCancel}
      title={`Save changes to ${name}?`} description="Your changes are lost if you close without saving."
      footer={<CloseDialogActions saving={saving} onSave={onSave} onDiscard={onDiscard} onCancel={onCancel} />} />
  );
}

/** The close dialog's buttons, apart from the portal so tests can render them. */
export function CloseDialogActions({ saving, onSave, onDiscard, onCancel }: { saving: boolean; onSave: () => void; onDiscard: () => void; onCancel: () => void }) {
  return (
    <>
      <Button onClick={onDiscard} disabled={saving}>Don't Save</Button>
      <span className="files-spacer" />
      <Button onClick={onCancel} disabled={saving}>Cancel</Button>
      <Button variant="primary" onClick={onSave} disabled={saving} autoFocus>Save</Button>
    </>
  );
}
