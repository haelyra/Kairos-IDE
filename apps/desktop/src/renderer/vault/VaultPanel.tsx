// KAI-298: the Vault tab of Review's project view (Main branch | Worktree | Docs | Vault), and the parts
// the full Vault Manager (VaultManagerPanel.tsx) shares with it: the lock screen, pending agent
// requests, the filter row, entry rows, and the Add/Edit dialog.
//
// Every value shows masked. Only the user's View click reveals one (vault.reveal), with a countdown
// that hides it again; Hide, locking, switching projects and closing the panel hide it sooner. Agents
// never see values: they run `kairos vault run --keys KEY -- <command>`, which each row's menu copies.
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { EllipsisIcon, LockIcon, PlusIcon } from "lucide-react";
import { copyText } from "../clipboard.js";
import { CopyButton } from "../CopyButton.js";
import { joinDisplayParts } from "@kairos/domain/format-status";
import { VAULT_KIND_LABELS, type VaultEntryKind, type VaultEntryMeta, type VaultSecretRequest, type VaultStatus } from "@kairos/domain/vault";
import type { KairosBridge } from "../bridge.js";
import {
  Badge, Banner, Button, Checkbox, ConfirmStrip, Dialog, Field, MenuButton, SegmentedControl, Spinner, TextArea, TextInput, type MenuItem,
} from "../ui/index.js";
import {
  VAULT_FILTERS, VAULT_FILTER_LABELS, VAULT_MASK, draftFromEntry, draftFromRequest, emptyEntryDraft, entryDraftError, filterVaultEntries, revealSecondsLeft,
  unlockPrompt, vaultCounts, vaultRunCommand, vaultStoreFor, vaultWhen,
  type VaultEntryDraft, type VaultFilter, type VaultManagerTab, type VaultSnapshot, type VaultStore,
} from "./model.js";

/** Search shows once the list is longer than this; a short list is read at a glance. */
export const VAULT_SEARCH_FROM = 8;

// ------------------------------------------------------------------ shared hooks

/** The project's store, read live; reads on mount and again each time the panel shows. */
export function useVaultStore(bridge: KairosBridge, projectId: string, visible: boolean): { store: VaultStore; snap: VaultSnapshot } {
  const store = vaultStoreFor(bridge, projectId);
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  useEffect(() => { if (visible) void store.refresh(); }, [store, visible]);
  return { store, snap };
}


/** Whether the vault has a lock of its own: a standard vault is never locked. */
export function canLock(status: Pick<VaultStatus, "locked" | "protection">): boolean {
  return !status.locked && status.protection !== "standard";
}

// ------------------------------------------------------------------ notices, loading, lock screen

export function VaultNotice(props: { snap: VaultSnapshot; store: VaultStore }) {
  const { notice } = props.snap;
  if (notice === null) return null;
  return (
    <Banner tone={notice.tone} className="vault-banner" role={notice.tone === "danger" ? "alert" : "status"}
      actions={<Button variant="link" size="sm" onClick={() => props.store.dismissNotice()}>Dismiss</Button>}>
      {notice.text}
    </Banner>
  );
}

/** What shows instead of the vault when it cannot load: the update hint, or the error with Retry. */
export function VaultUnavailable(props: { snap: VaultSnapshot; store: VaultStore }) {
  const { snap } = props;
  if (snap.phase === "loading") return <div className="vault-empty vault-loading"><Spinner />Opening the vault…</div>;
  return (
    <div className="vault-empty" role="alert">
      <p>{snap.error ?? "The vault could not be read."}</p>
      {snap.phase === "error" ? <Button size="sm" onClick={() => void props.store.refresh()}>Retry</Button> : null}
    </div>
  );
}

export function VaultLockScreen(props: { snap: VaultSnapshot; store: VaultStore }) {
  const { snap, store } = props;
  const [password, setPassword] = useState("");
  const status = snap.status!;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (password === "" || snap.busy !== null) return;
    const typed = password;
    setPassword(""); // The password never outlives the attempt.
    void store.unlock(typed);
  };
  const failed = snap.notice?.tone === "danger" ? snap.notice.text : null;
  return (
    <form className="vault-lock" onSubmit={submit} aria-label="Unlock the vault">
      <LockIcon className="vault-lock-icon" size={20} aria-hidden="true" />
      <h3>Vault locked</h3>
      <Field label={unlockPrompt(status.protection)} error={failed}>
        {(id, describedBy) => (
          <TextInput id={id} aria-describedby={describedBy} aria-invalid={failed !== null} type="password" autoComplete="current-password" spellCheck={false}
            value={password} onChange={(e) => setPassword(e.target.value)} disabled={snap.busy !== null} />
        )}
      </Field>
      <Button type="submit" variant="primary" disabled={password === "" || snap.busy !== null}>{snap.busy === "Unlocking…" ? "Unlocking…" : "Unlock"}</Button>
    </form>
  );
}

// ------------------------------------------------------------------ pending agent requests

export function VaultPendingRequests(props: { requests: readonly VaultSecretRequest[]; store: VaultStore; busy: boolean; now: number; onAdd(request: VaultSecretRequest): void }) {
  if (props.requests.length === 0) return null;
  return (
    <section className="vault-requests" aria-label="Pending agent requests">
      {props.requests.map((r) => (
        <Banner key={r.request_id} tone="warning" className="vault-request"
          actions={<>
            <Button size="sm" disabled={props.busy} onClick={() => props.onAdd(r)}>Add value</Button>
            <Button size="sm" variant="ghost" disabled={props.busy} onClick={() => void props.store.dismissRequest(r.request_id)}>Dismiss</Button>
          </>}>
          <span className="vault-request-line">
            <span className="vault-key mono">{r.key}</span>
            <Badge className="vault-kind">{VAULT_KIND_LABELS[r.kind]}</Badge>
            <span className="vault-muted">{joinDisplayParts([r.task_key !== null ? `asked by ${r.task_key}` : "asked by an agent", vaultWhen(r.requested_at, props.now)])}</span>
          </span>
          <span className="vault-request-reason">{r.reason}</span>
        </Banner>
      ))}
    </section>
  );
}

// ------------------------------------------------------------------ filters and rows

/**
 * The kind filter (with `kinds`, when both kinds are present) and, on a long list, the search. Null
 * when neither helps. The narrow tab leaves the kind filter out: each row's badge says its kind.
 */
export function VaultFilterBar(props: { entries: readonly VaultEntryMeta[]; filter: VaultFilter; onFilter(f: VaultFilter): void; query: string; onQuery(q: string): void; kinds?: boolean }) {
  const counts = vaultCounts(props.entries);
  // A chosen kind keeps its control after its last entry goes, so the filter can be set back to All.
  const showKinds = props.kinds === true && ((counts.secret > 0 && counts.env > 0) || props.filter !== "all");
  const showSearch = props.entries.length > VAULT_SEARCH_FROM || props.query !== "";
  if (!showKinds && !showSearch) return null;
  return (
    <div className="vault-filters">
      {showKinds ? (
        <SegmentedControl size="sm" ariaLabel="Show" value={props.filter} onValueChange={props.onFilter}
          options={VAULT_FILTERS.map((f) => ({ value: f, label: VAULT_FILTER_LABELS[f], count: counts[f] }))} />
      ) : null}
      {showSearch ? (
        <TextInput type="search" className="vault-search" value={props.query} placeholder="Search" aria-label="Search vault keys and descriptions" spellCheck={false}
          onChange={(e) => props.onQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape" && props.query !== "") { e.stopPropagation(); props.onQuery(""); } }} />
      ) : null}
    </div>
  );
}

/** One entry's menu: Edit, Copy agent command, Delete. A plain function, so tests can read it. */
export function vaultEntryMenuItems(busy: boolean, act: { edit(): void; copyCommand(): void; remove(): void }): MenuItem[] {
  return [
    { label: "Edit…", disabled: busy, onSelect: act.edit },
    { label: "Copy agent command", onSelect: act.copyCommand },
    { kind: "separator" },
    { label: "Delete…", danger: true, disabled: busy, onSelect: act.remove },
  ];
}

/** One entry: its name and kind, the masked value with View (then the value, Hide with its countdown, and Copy), and a menu. */
export function VaultEntryRow(props: { entry: VaultEntryMeta; snap: VaultSnapshot; store: VaultStore; onEdit(entry: VaultEntryMeta): void; wide?: boolean }) {
  const { entry, snap, store } = props;
  const [confirming, setConfirming] = useState(false);
  const revealed = snap.revealed.get(entry.key);
  const left = revealed !== undefined ? revealSecondsLeft(revealed.until, snap.now) : 0;
  const busy = snap.busy !== null;
  const wide = props.wide === true;
  const used = entry.use_count > 0 ? joinDisplayParts([`Used ${entry.use_count}×`, vaultWhen(entry.last_used_at, snap.now)]) : "Not used yet";
  return (
    <li className={`vault-entry${wide ? " wide" : ""}${revealed !== undefined ? " revealed" : ""}`} data-key={entry.key}>
      <div className="vault-entry-name">
        <span className="vault-entry-head">
          <span className="vault-key mono" title={entry.key}>{entry.key}</span>
          <Badge className="vault-kind">{VAULT_KIND_LABELS[entry.kind]}</Badge>
        </span>
        {entry.description !== "" ? <span className="vault-entry-desc">{entry.description}</span> : null}
      </div>
      {confirming ? (
        <ConfirmStrip className="vault-entry-confirm" message={`Delete ${entry.key}?`} action="Delete" danger busy={busy}
          onKeep={() => setConfirming(false)} onConfirm={() => { setConfirming(false); void store.remove(entry.key); }} />
      ) : (
        <div className="vault-entry-value">
          {revealed !== undefined
            ? <code className="vault-value revealed mono" aria-label={`${entry.key} value, hides in ${left} seconds`}>{revealed.value}</code>
            : <code className="vault-value mono" aria-label={`${entry.key} value hidden`}>{VAULT_MASK}</code>}
          {revealed !== undefined ? (
            <span className="vault-value-actions">
              <Button size="sm" variant="ghost" flush title="Hide the value now" onClick={() => store.hide(entry.key)}>Hide ({left}s)</Button>
              <CopyButton size="sm" variant="ghost" icon text={() => store.current.revealed.get(entry.key)?.value ?? ""} title={`Copy ${entry.key}'s value`} />
            </span>
          ) : (
            <Button size="sm" className="vault-view" title="Show the value for 30 seconds" disabled={busy || !entry.has_value} onClick={() => void store.reveal(entry.key)}>View</Button>
          )}
        </div>
      )}
      {wide && !confirming ? <span className="vault-entry-used" title={entry.last_used_at ?? undefined}>{used}</span> : null}
      <MenuButton variant="ghost" size="sm" iconOnly className="vault-entry-menu" align="end" label={<EllipsisIcon />} ariaLabel={`Actions for ${entry.key}`}
        items={() => vaultEntryMenuItems(snap.busy !== null, {
          edit: () => props.onEdit(entry),
          // The menu has closed by now, so the result shows as the vault's notice.
          copyCommand: () => {
            const command = vaultRunCommand([entry.key]);
            void copyText(command).then((ok) => props.store.showNotice(ok ? { tone: "success", text: `Copied ${command}` } : { tone: "danger", text: `Could not copy. The command is ${command}` }));
          },
          remove: () => setConfirming(true),
        })} />
    </li>
  );
}

export function VaultEntryList(props: { snap: VaultSnapshot; store: VaultStore; filter: VaultFilter; query: string; onEdit(entry: VaultEntryMeta): void; wide?: boolean }) {
  const { snap } = props;
  const shown = filterVaultEntries(snap.entries, props.filter, props.query);
  if (snap.entries.length === 0) {
    return (
      <div className="vault-empty">
        <p className="vault-empty-title">No secrets or env vars yet</p>
        <p>Add API keys, tokens and settings. Agents use them through <code className="mono">kairos vault run</code> and never see the values.</p>
      </div>
    );
  }
  if (shown.length === 0) return <div className="vault-empty">Nothing matches.</div>;
  const wide = props.wide === true;
  return <ul className={`vault-entries${wide ? " wide" : ""}`}>{shown.map((e) => <VaultEntryRow key={e.key} entry={e} snap={snap} store={props.store} onEdit={props.onEdit} {...(wide ? { wide: true } : {})} />)}</ul>;
}

// ------------------------------------------------------------------ Add / Edit

export type VaultEditorState = { draft: VaultEntryDraft; editing: string | null };

/** The Add or Edit dialog. Open while mounted; its owner closes it by unmounting it. */
export function VaultEntryEditor(props: { state: VaultEditorState; snap: VaultSnapshot; store: VaultStore; onClose(): void }) {
  const editing = props.state.editing;
  return (
    <Dialog onClose={props.onClose} title={editing === null ? "Add to the vault" : `Edit ${editing}`} size="sm" dismissOnOutsideClick={false} className="vault-editor"
      footer={<VaultEntryEditorFooter editing={editing} snap={props.snap} onClose={props.onClose} />}>
      <VaultEntryForm {...props} />
    </Dialog>
  );
}

const EDITOR_FORM_ID = "vault-entry-form";

function VaultEntryEditorFooter(props: { editing: string | null; snap: VaultSnapshot; onClose(): void }) {
  return (
    <>
      <Button onClick={props.onClose}>Cancel</Button>
      <Button type="submit" form={EDITOR_FORM_ID} variant="primary" disabled={props.snap.busy !== null}>{props.snap.busy === "Saving…" ? "Saving…" : props.editing === null ? "Add" : "Save"}</Button>
    </>
  );
}

/** The dialog's form, outside the portal so tests can render it. */
export function VaultEntryForm(props: { state: VaultEditorState; snap: VaultSnapshot; store: VaultStore; onClose(): void }) {
  const { snap, store } = props;
  const [draft, setDraft] = useState(props.state.draft);
  const [showValue, setShowValue] = useState(false);
  const [tried, setTried] = useState(false);
  const editing = props.state.editing;
  const keyRef = useRef<HTMLInputElement | null>(null);
  const valueRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => { (editing !== null || draft.key !== "" ? valueRef : keyRef).current?.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const error = entryDraftError(draft, snap.entries.map((e) => e.key), editing);
  const set = (part: Partial<VaultEntryDraft>) => setDraft((d) => ({ ...d, ...part }));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (error !== null || snap.busy !== null) return;
    if (await store.save(draft, editing)) props.onClose();
  };
  const kinds: VaultEntryKind[] = ["secret", "env"];
  const failed = tried && error !== null ? error : snap.notice?.tone === "danger" ? snap.notice.text : null;
  return (
    <form id={EDITOR_FORM_ID} className="vault-form" aria-label={editing === null ? "Add to the vault" : `Edit ${editing}`} onSubmit={(e) => void submit(e)}>
      {editing === null ? (
        <Field label="Name">
          {(id) => <TextInput id={id} ref={keyRef} className="mono" value={draft.key} placeholder="OPENAI_API_KEY" spellCheck={false} autoComplete="off"
            onChange={(e) => set({ key: e.target.value.replace(/\s/g, "") })} />}
        </Field>
      ) : null}
      <div className="vault-form-kind">
        <span className="vault-label" aria-hidden="true">Kind</span>
        <SegmentedControl ariaLabel="Kind" value={draft.kind} onValueChange={(k) => set({ kind: k })} options={kinds.map((k) => ({ value: k, label: VAULT_KIND_LABELS[k] }))} />
      </div>
      <div className="vault-form-value">
        <Field label={editing === null ? "Value" : "New value"} {...(editing !== null ? { hint: "Leave empty to keep the current value." } : {})}>
          {(id, describedBy) => (
            <TextArea id={id} aria-describedby={describedBy} ref={valueRef} className={`mono vault-value-input${showValue ? "" : " masked"}`} value={draft.value} rows={3} spellCheck={false} autoComplete="off"
              onChange={(e) => set({ value: e.target.value })} />
          )}
        </Field>
        <Checkbox label="Show value" checked={showValue} onCheckedChange={setShowValue} />
      </div>
      <Field label="Description (optional)">
        {(id) => <TextInput id={id} value={draft.description} placeholder="Used by the evals" onChange={(e) => set({ description: e.target.value })} />}
      </Field>
      {failed !== null ? <p className="vault-form-error" role="alert">{failed}</p> : null}
    </form>
  );
}

export function editorForRequest(request: VaultSecretRequest): VaultEditorState {
  return { draft: draftFromRequest(request), editing: null };
}
export function editorForEntry(entry: VaultEntryMeta): VaultEditorState {
  return { draft: draftFromEntry(entry), editing: entry.key };
}
export function editorForNew(): VaultEditorState {
  return { draft: emptyEntryDraft(), editing: null };
}

// ------------------------------------------------------------------ the Review tab

export type VaultPanelProps = {
  bridge: KairosBridge;
  projectId: string;
  visible: boolean;
  /** Opens the full Vault Manager in the center column (WorkbenchIntents.openProjectVault). */
  onOpenManager?: (() => void) | undefined;
};

export function VaultPanel(props: VaultPanelProps) {
  const { store, snap } = useVaultStore(props.bridge, props.projectId, props.visible);
  return <VaultPanelView store={store} snap={snap} onOpenManager={props.onOpenManager} />;
}

/** The tab's ⋯ menu: the manager's sections, and Lock for a vault with a password. A plain function, so tests can read it. */
export function vaultTabMenuItems(status: VaultStatus | null, busy: boolean, act: { open?: ((tab: VaultManagerTab) => void) | undefined; lock(): void }): MenuItem[] {
  const items: MenuItem[] = [];
  if (act.open !== undefined) {
    const open = act.open;
    items.push({ label: "Open Vault Manager", onSelect: () => open("entries") }, { label: "Import .env…", onSelect: () => open("import") }, { label: "Security", onSelect: () => open("security") });
  }
  if (status !== null && canLock(status)) {
    if (items.length > 0) items.push({ kind: "separator" });
    items.push({ label: "Lock now", disabled: busy, onSelect: act.lock });
  }
  return items;
}

/** The tab's view over a store; split out so tests render it without a bridge. */
export function VaultPanelView(props: { store: VaultStore; snap: VaultSnapshot; onOpenManager?: (() => void) | undefined }) {
  const { store, snap } = props;
  const [filter, setFilter] = useState<VaultFilter>("all");
  const [query, setQuery] = useState("");
  const [editor, setEditor] = useState<VaultEditorState | null>(null);
  const status = snap.status;
  const busy = snap.busy !== null;
  const open = props.onOpenManager !== undefined ? (tab: VaultManagerTab) => { store.setManagerTab(tab); props.onOpenManager?.(); } : undefined;
  const menu = vaultTabMenuItems(status, busy, { open, lock: () => void store.lock() });
  const ready = snap.phase === "ready" && status !== null;
  const unlocked = ready && !status.locked;
  return (
    <div className="vault vault-tab" role="region" aria-label="Project vault" aria-busy={busy}>
      <div className="vault-toolbar">
        {unlocked ? <VaultFilterBar entries={snap.entries} filter={filter} onFilter={setFilter} query={query} onQuery={setQuery} /> : null}
        <span className="vault-toolbar-actions">
          {menu.length > 0 ? <MenuButton variant="ghost" size="sm" iconOnly align="end" label={<EllipsisIcon />} ariaLabel="Vault options" items={() => vaultTabMenuItems(store.current.status, store.current.busy !== null, { open, lock: () => void store.lock() })} /> : null}
          {unlocked ? <Button size="sm" icon={<PlusIcon />} disabled={busy} onClick={() => setEditor(editorForNew())}>Add</Button> : null}
        </span>
      </div>
      {!ready ? <VaultUnavailable snap={snap} store={store} /> : status.locked ? <VaultLockScreen snap={snap} store={store} /> : (
        <div className="vault-body">
          {editor === null ? <VaultNotice snap={snap} store={store} /> : null}
          <VaultPendingRequests requests={status.pending_requests} store={store} busy={busy} now={snap.now} onAdd={(r) => setEditor(editorForRequest(r))} />
          <VaultEntryList snap={snap} store={store} filter={filter} query={query} onEdit={(e) => setEditor(editorForEntry(e))} />
        </div>
      )}
      {editor !== null ? <VaultEntryEditor key={`${editor.editing ?? "new"}:${editor.draft.key}`} state={editor} snap={snap} store={store} onClose={() => { setEditor(null); store.dismissNotice(); }} /> : null}
    </div>
  );
}
