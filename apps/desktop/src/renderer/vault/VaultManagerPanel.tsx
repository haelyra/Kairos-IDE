// KAI-298: the full Vault Manager (panel kind "vaultview"), opened in Review's center column beside the
// project's Main branch | Worktree | Docs | Vault group. Four sections: Secrets & Env Vars, Import .env,
// Security, Audit Log. Values stay masked until View, as in the Vault tab, and share its store, so a
// reveal or a lock shows in both.
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { LockIcon, PlusIcon, RefreshCwIcon } from "lucide-react";
import { parseDotEnv, VAULT_KIND_LABELS, type VaultEntryKind, type VaultStatus } from "@kairos/domain/vault";
import type { KairosBridge } from "../bridge.js";
import { Badge, Banner, Button, Checkbox, Field, RadioGroup, RadioItem, SegmentedControl, Select, Tab, TabList, TabPanel, Tabs, TextArea, TextInput, VisuallyHidden } from "../ui/index.js";
import {
  VAULT_AUDIT_LABELS, VAULT_AUTO_LOCK_CHOICES, VAULT_MANAGER_TABS, VAULT_PROTECTION_CHOICES, auditActor, auditOutcome, configureInputFrom, importItems, importRows,
  needsCurrentPassword, securityDraftError, securityDraftFrom, vaultRunCommand, vaultWhen,
  type VaultFilter, type VaultManagerTab, type VaultSecurityDraft, type VaultSnapshot, type VaultStore,
} from "./model.js";
import {
  VaultEntryEditor, VaultEntryList, VaultFilterBar, VaultLockScreen, VaultNotice, VaultPendingRequests, VaultUnavailable,
  canLock, editorForEntry, editorForNew, editorForRequest, useVaultStore, type VaultEditorState,
} from "./VaultPanel.js";
import { CopyButton } from "../CopyButton.js";
import { remoteHost } from "@kairos/domain/host";

export type VaultManagerPanelProps = { bridge: KairosBridge; projectId: string; projectName: string | null; visible: boolean };

export function VaultManagerPanel(props: VaultManagerPanelProps) {
  const { store, snap } = useVaultStore(props.bridge, props.projectId, props.visible);
  return <VaultManagerView store={store} snap={snap} projectName={props.projectName} />;
}

/** The manager's view over a store; split out so tests render it without a bridge. */
export function VaultManagerView(props: { store: VaultStore; snap: VaultSnapshot; projectName: string | null }) {
  const { store, snap } = props;
  const [editor, setEditor] = useState<VaultEditorState | null>(null);
  const [filter, setFilter] = useState<VaultFilter>("all");
  const [query, setQuery] = useState("");
  const status = snap.status;
  const busy = snap.busy !== null;
  const tab = snap.managerTab;
  const ready = snap.phase === "ready" && status !== null;
  return (
    <div className="vault vault-manager" role="region" aria-label="Project Vault" aria-busy={busy}>
      <header className="vault-manager-head">
        <div className="vault-manager-heading">
          <h2>{props.projectName !== null ? `${props.projectName} Vault` : "Project Vault"}</h2>
          <p className="vault-posture">Agents run via <code className="mono">kairos vault run</code> without seeing values</p>
        </div>
        <div className="vault-manager-actions">
          {ready && canLock(status) ? <Button size="sm" variant="ghost" icon={<LockIcon />} disabled={busy} onClick={() => void store.lock()}>Lock</Button> : null}
          {/* Add works from any tab. Its editor is a dialog, so the tab under it (an import being pasted) keeps its state. */}
          {ready && !status.locked ? <Button size="sm" variant="primary" icon={<PlusIcon />} disabled={busy} onClick={() => setEditor(editorForNew())}>Add</Button> : null}
        </div>
      </header>
      <Tabs value={tab} onValueChange={(next) => store.setManagerTab(next as VaultManagerTab)} className="vault-manager-tabs">
        {/* The entries' kind filter and search sit on the tab row, at its right end. */}
        <div className="vault-subtabs">
          <TabList aria-label="Vault sections">
            {VAULT_MANAGER_TABS.map((t) => <Tab key={t.tab} value={t.tab}>{t.label}</Tab>)}
          </TabList>
          {ready && !status.locked && tab === "entries" ? <VaultFilterBar entries={snap.entries} filter={filter} onFilter={setFilter} query={query} onQuery={setQuery} kinds /> : null}
        </div>
        <TabPanel value={tab} className="vault-manager-body">
          {!ready ? <VaultUnavailable snap={snap} store={store} />
            : status.locked && tab !== "audit" ? <VaultLockScreen snap={snap} store={store} />
            : (
              <>
                {editor === null ? <VaultNotice snap={snap} store={store} /> : null}
                {tab === "entries" ? <EntriesSection snap={snap} store={store} status={status} filter={filter} query={query} onEditor={setEditor} /> : null}
                {tab === "import" ? <ImportSection snap={snap} store={store} /> : null}
                {tab === "security" ? <SecuritySection key={`${status.protection}:${status.auto_lock_minutes}`} snap={snap} store={store} status={status} /> : null}
                {tab === "audit" ? <AuditSection snap={snap} store={store} /> : null}
              </>
            )}
        </TabPanel>
      </Tabs>
      {editor !== null ? <VaultEntryEditor key={`${editor.editing ?? "new"}:${editor.draft.key}`} state={editor} snap={snap} store={store} onClose={() => { setEditor(null); store.dismissNotice(); }} /> : null}
    </div>
  );
}

function EntriesSection(props: { snap: VaultSnapshot; store: VaultStore; status: VaultStatus; filter: VaultFilter; query: string; onEditor(state: VaultEditorState): void }) {
  const { snap, store, status, filter, query } = props;
  return (
    <section className="vault-section" aria-label="Secrets and env vars">
      <VaultPendingRequests requests={status.pending_requests} store={store} busy={snap.busy !== null} now={snap.now} onAdd={(r) => props.onEditor(editorForRequest(r))} />
      <VaultEntryList snap={snap} store={store} filter={filter} query={query} onEdit={(e) => props.onEditor(editorForEntry(e))} wide />
      {snap.entries.length > 0 ? (
        <section className="vault-agents" aria-label="For agents">
          <h3>For agents</h3>
          <p>An agent puts keys into one command inside Kairos; the output comes back with every value replaced.</p>
          <SnippetLine text={vaultRunCommand(snap.entries.slice(0, 2).map((e) => e.key), "npm run deploy")} />
          <SnippetLine text={vaultRunCommand([], "pytest")} />
          <SnippetLine text={'kairos vault request NEW_KEY --reason "what it is for"'} />
        </section>
      ) : null}
    </section>
  );
}

function SnippetLine(props: { text: string }) {
  const { text } = props;
  return (
    <div className="vault-snippet">
      <code className="mono">{text}</code>
      <CopyButton size="sm" variant="ghost" icon text={text} title={`Copy: ${text}`} />
    </div>
  );
}

function ImportSection(props: { snap: VaultSnapshot; store: VaultStore }) {
  const { snap, store } = props;
  const [text, setText] = useState("");
  const [kinds, setKinds] = useState<Record<string, VaultEntryKind>>({});
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [overwrite, setOverwrite] = useState(false);
  const parsed = useMemo(() => parseDotEnv(text), [text]);
  const rows = useMemo(() => importRows(parsed, snap.entries.map((e) => e.key), kinds, excluded), [parsed, snap.entries, kinds, excluded]);
  const items = importItems(rows, overwrite);
  const anyExists = rows.some((r) => r.exists);
  const clear = () => { setText(""); setKinds({}); setExcluded(new Set()); };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (items.length === 0 || snap.busy !== null) return;
    if (await store.importEnv(items, overwrite)) clear();
  };
  const toggle = (key: string, on: boolean) => setExcluded((prev) => { const next = new Set(prev); if (on) next.delete(key); else next.add(key); return next; });
  return (
    <form className="vault-section vault-import" aria-label="Import .env" onSubmit={(e) => void submit(e)}>
      <p className="vault-lead">Paste a <code className="mono">.env</code> file. Names that look secret (TOKEN, KEY, PASSWORD) import as secrets; change any row before importing.</p>
      <TextArea className="mono vault-import-text" rows={8} value={text} spellCheck={false} autoComplete="off" placeholder={"OPENAI_API_KEY=sk-…\nNODE_ENV=production"}
        aria-label=".env text" onChange={(e) => setText(e.target.value)} />
      {parsed.errors.length > 0 ? (
        <Banner tone="danger" role="alert">
          {parsed.errors.map((e) => <span key={e.line} className="vault-import-error">Line {e.line}: {e.message}</span>)}
        </Banner>
      ) : null}
      {rows.length > 0 ? (
        <table className="vault-table">
          <thead><tr><th scope="col"><VisuallyHidden>Import</VisuallyHidden></th><th scope="col">Name</th><th scope="col">Kind</th><th scope="col">Value</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className={r.include ? "" : "off"}>
                <td className="vault-table-check"><Checkbox checked={r.include} ariaLabel={`Import ${r.key}`} onCheckedChange={(on) => toggle(r.key, on)} /></td>
                <td>
                  <span className="vault-key mono">{r.key}</span>
                  {r.exists ? <span className="vault-exists">{overwrite ? "Replaces the saved value" : "Already saved, skipped"}</span> : null}
                </td>
                <td>
                  <SegmentedControl size="sm" ariaLabel={`${r.key} kind`} value={r.kind} onValueChange={(k) => setKinds((prev) => ({ ...prev, [r.key]: k }))}
                    options={(["secret", "env"] as const).map((k) => ({ value: k, label: VAULT_KIND_LABELS[k] }))} />
                </td>
                <td><code className="vault-value mono">{r.kind === "secret" ? "••••••" : r.value.length > 40 ? `${r.value.slice(0, 40)}…` : r.value}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <div className="vault-form-foot">
        {anyExists ? <Checkbox label="Replace keys already in the vault" checked={overwrite} onCheckedChange={setOverwrite} /> : null}
        <span className="vault-spacer" />
        {text !== "" ? <Button variant="ghost" onClick={clear}>Clear</Button> : null}
        <Button type="submit" variant="primary" disabled={items.length === 0 || snap.busy !== null}>{snap.busy === "Importing…" ? "Importing…" : items.length === 0 ? "Import" : `Import ${items.length}`}</Button>
      </div>
    </form>
  );
}

function SecuritySection(props: { snap: VaultSnapshot; store: VaultStore; status: VaultStatus }) {
  const { snap, store, status } = props;
  const [draft, setDraft] = useState<VaultSecurityDraft>(() => securityDraftFrom(status));
  const [tried, setTried] = useState(false);
  const set = (part: Partial<VaultSecurityDraft>) => setDraft((d) => ({ ...d, ...part }));
  const error = securityDraftError(status, draft);
  const changing = draft.protection !== status.protection;
  const changed = changing || draft.autoLockMinutes !== status.auto_lock_minutes;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (error !== null || snap.busy !== null) return;
    const ok = await store.configure(configureInputFrom(status, draft));
    // Passwords never stay in the form, applied or not.
    setDraft((d) => ({ ...d, password: "", confirm: "", currentPassword: "" }));
    if (ok) setTried(false);
  };
  const password = (label: string, value: string, onChange: (v: string) => void, autoComplete: "current-password" | "new-password") => (
    <Field label={label}>
      {(id) => <TextInput id={id} type="password" autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
  return (
    <form className="vault-section vault-security" aria-label="Encryption and security" onSubmit={(e) => void submit(e)}>
      <p className="vault-lead">Every value is encrypted with AES-256-GCM in a file of its own, outside the database, backups and sync.</p>
      <RadioGroup aria-label="Protection" value={draft.protection} onValueChange={(mode) => set({ protection: mode as VaultSecurityDraft["protection"], password: "", confirm: "" })} className="vault-protection">
        {VAULT_PROTECTION_CHOICES.map((c) => {
          const unavailable = c.mode === "system_password" && !status.system_password_supported;
          return (
            <RadioItem key={c.mode} value={c.mode} disabled={unavailable} className="vault-protection-choice">
              <span className="vault-protection-label">{c.label}{c.mode === status.protection ? <Badge>Current</Badge> : null}</span>
              <span className="vault-protection-detail">{unavailable ? `Not available on this ${remoteHost()}.` : c.detail}</span>
            </RadioItem>
          );
        })}
      </RadioGroup>
      {changing && needsCurrentPassword(status, draft)
        ? password(status.protection === "system_password" ? "Current Mac login password" : "Current vault password", draft.currentPassword, (v) => set({ currentPassword: v }), "current-password") : null}
      {changing && draft.protection === "passphrase" ? (
        <div className="vault-field-row">
          {password("New vault password", draft.password, (v) => set({ password: v }), "new-password")}
          {password("Confirm", draft.confirm, (v) => set({ confirm: v }), "new-password")}
        </div>
      ) : null}
      {changing && draft.protection === "system_password" ? password("Mac login password (checked by macOS, never stored)", draft.password, (v) => set({ password: v }), "current-password") : null}
      <Field label="Auto-lock after" className="vault-auto-lock"
        hint={status.protection === "standard" && !changing ? "Applies to a vault with a password. A standard vault stays open while Kairos runs." : "A locked vault asks for its password again; agents' commands wait until you unlock it."}>
        {(id, describedBy) => (
          <Select id={id} aria-describedby={describedBy} value={draft.autoLockMinutes} onChange={(e) => set({ autoLockMinutes: Number(e.target.value) })}>
            {VAULT_AUTO_LOCK_CHOICES.map((c) => <option key={c.minutes} value={c.minutes}>{c.label}</option>)}
          </Select>
        )}
      </Field>
      {tried && error !== null ? <p className="vault-form-error" role="alert">{error}</p> : null}
      <div className="vault-form-foot">
        <span className="vault-spacer" />
        {changed ? <Button variant="ghost" onClick={() => { setDraft(securityDraftFrom(status)); setTried(false); }}>Reset</Button> : null}
        <Button type="submit" variant="primary" disabled={!changed || snap.busy !== null}>{snap.busy === "Applying…" ? "Applying…" : "Apply"}</Button>
      </div>
    </form>
  );
}

function AuditSection(props: { snap: VaultSnapshot; store: VaultStore }) {
  const { snap, store } = props;
  const audit = snap.audit;
  useEffect(() => { void store.loadAudit(); }, [store]);
  return (
    <section className="vault-section" aria-label="Agent audit log">
      <div className="vault-section-head">
        <p className="vault-lead">Every command an agent ran with vault keys, and every view, change and denial. Values are never logged.</p>
        <Button size="sm" variant="ghost" icon={<RefreshCwIcon />} disabled={audit?.loading === true} onClick={() => void store.loadAudit()}>Refresh</Button>
      </div>
      {audit?.error != null ? <Banner tone="danger" role="alert">{audit.error}</Banner> : null}
      {audit === null || (audit.loading && audit.entries.length === 0) ? <div className="vault-empty">Reading the audit log…</div>
        : audit.entries.length === 0 ? <div className="vault-empty">No vault activity yet.</div> : (
          <div className="vault-table-scroll">
            <table className="vault-table vault-audit">
              <thead><tr><th scope="col">Time</th><th scope="col">Action</th><th scope="col">Who</th><th scope="col">Keys</th><th scope="col">Outcome</th></tr></thead>
              <tbody>
                {audit.entries.map((e) => (
                  <tr key={e.id} className={e.action === "exec_denied" || e.denied_reason !== null ? "denied" : ""}>
                    <td title={e.at}>{vaultWhen(e.at, snap.now)}</td>
                    <td className="vault-audit-action">
                      <span>{VAULT_AUDIT_LABELS[e.action] ?? e.action}</span>
                      {e.command !== null ? <code className="mono vault-audit-command" title={e.command}>{e.command}</code> : null}
                    </td>
                    <td title={auditActor(e)}>{e.task_key ?? auditActor(e)}</td>
                    <td className="mono">{e.keys.length === 0 ? "—" : e.keys.join(", ")}</td>
                    <td className="vault-audit-outcome">{auditOutcome(e) || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </section>
  );
}
