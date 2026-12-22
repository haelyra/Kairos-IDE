// KAI-110 lane 3: "Create a project", Focus Queue's 5-step project wizard (ProjectCreationWizard.swift)
// with its questions, placeholders, captions, Required outlines, messages and Continue rules.
// KAI-194: creating a GitHub repository is chosen on step 1 with the folder, so it has 4 steps.
// The rules live in api/projects.ts; this file lays them out. kairosd does the work (project.discover,
// project.github_check, project.validate, project.setup, project.choose_path). Kairos adds two switches
// on Review, from Focus Queue's project settings row: Development process (on) and Planning guidelines.
// ProjectWizard is the sheet (queue/Sheet.tsx, which carries `.fq-sheet` for the walkthrough's project
// step); ProjectWizardForm is its contents.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Sheet } from "./Sheet.js";
import type { KairosBridge } from "../bridge.js";
import { CopyButton } from "../CopyButton.js";
import { useListState } from "../hooks.js";
import type { ListModel } from "../load.js";
import { Button, Checkbox, RadioGroup, RadioItem, Spinner, TextArea, TextInput } from "../ui/index.js";
import { useViewPrefs } from "../shell/view-prefs.js";
import { composing } from "../commands/keyboard.js";
import {
  canContinue, checkGitHub, checkMessage, checksRepository, choosePath, discoverFolder, documentationSummary, documentCandidates,
  githubCheckInput, githubRepositoryName, githubSignInCommand, GITHUB_IDLE, hasValidTaskPrefix, nameOrPrefixInUse, newProjectDraft,
  normalizedRemote, PREFIX_IN_USE, resetDiscovery, reviewRows, sameInput, setUpProjectFromDraft, STEP_TITLES,
  stepNumber, validateDraft, withCreateRepository, withProjectName, withRepositoryName, wizardSteps, workingFolder,
  type Discovery, type GitHubState, type ProjectDraft, type WizardStep,
} from "../api/projects.js";

/** The development-process texts, word for word from Focus Queue's DevelopmentProcessSettingsRow. */
export const DEVELOPMENT_HELP = "Track planning, scaffolding, module implementation, QA, and release for this project. The placement model keeps it current in the background; agents get one line naming their step.";
export const GUIDELINES_HELP = "Shows each Planning step's guideline (format, prompt, self-check, review checklist), adds technical-design.md to the PRD step, and points agents linked to a Planning step at the guideline in one line.";
const GITHUB_DEBOUNCE_MS = 350;

export type ProjectWizardProps = {
  bridge: KairosBridge;
  model: ListModel;
  onClose: () => void;
  /** Focus Queue's init(draft:step:discovery:), for tests and previews. */
  initial?: { draft?: Partial<ProjectDraft>; step?: WizardStep; discovery?: Discovery | null; github?: Partial<GitHubState> };
  /** Called when the wizard starts or stops discovering, validating or creating; the sheet does not close meanwhile. */
  onBusy?: (busy: boolean) => void;
};

/** A field outlined until it holds a valid value (Focus Queue's `requiredField(missing:)`). */
function Required(props: { missing: boolean; children: ReactNode }) {
  return (
    <div className={`pw-required${props.missing ? " missing" : ""}`}>
      {props.children}
      {props.missing ? <span className="pw-required-badge" aria-hidden="true">Required</span> : null}
    </div>
  );
}

const lastComponent = (path: string) => path.replace(/\/+$/, "").split("/").at(-1) ?? "";
const parentOf = (path: string) => path.slice(0, Math.max(1, path.lastIndexOf("/")));

export function ProjectWizard(props: ProjectWizardProps) {
  const [busy, setBusy] = useState(false);
  return (
    <Sheet title="Create a project" wide onClose={() => { if (!busy) props.onClose(); }}>
      <ProjectWizardForm {...props} onBusy={setBusy} />
    </Sheet>
  );
}

export function ProjectWizardForm(props: ProjectWizardProps) {
  const { experimental } = useViewPrefs();
  const { bridge, model } = props;
  const { projects } = useListState(model);
  // The development process is experimental: with experimental features off it is not offered, so it starts off.
  const [draft, setDraft] = useState<ProjectDraft>(() => ({ ...newProjectDraft(), ...(experimental ? {} : { enable_development_process: false }), ...props.initial?.draft }));
  const [step, setStep] = useState<WizardStep>(props.initial?.step ?? "folder");
  const [discovery, setDiscovery] = useState<Discovery | null>(props.initial?.discovery ?? null);
  const [discoveredFolder, setDiscoveredFolder] = useState<string | null>(props.initial?.discovery ? (props.initial.draft?.folder_path ?? null) : null);
  const [discovering, setDiscovering] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [validating, setValidating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [github, setGithub] = useState<GitHubState>({ ...GITHUB_IDLE, ...props.initial?.github });
  const [checkRequest, setCheckRequest] = useState(0);
  const locked = useRef(false);
  const busy = discovering || submitting || validating;
  const onBusy = props.onBusy;
  useEffect(() => { onBusy?.(busy); }, [onBusy, busy]);
  const update = (patch: Partial<ProjectDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const input = githubCheckInput(step, draft, checkRequest);
  const inputKey = input === null ? null : JSON.stringify(input);
  const ready = canContinue(step, draft, github, input);

  // Focus Queue's `.task(id: githubCheckInput)`: every input change re-checks after 350 ms; a newer input owns the status.
  useEffect(() => {
    if (input === null) return;
    let stale = false;
    setGithub({ ...GITHUB_IDLE, checking: true });
    const timer = setTimeout(() => {
      void checkGitHub(bridge, input).then((status) => {
        if (stale) return;
        const check = checksRepository(input) ? status.check ?? null : null;
        const account = status.error?.code === "sign_in_required" ? null : status.account ?? null;
        setGithub({ account, check, error: status.error?.message ?? null, checking: false, checked: input });
      }, (failure: unknown) => {
        if (stale) return;
        setGithub({ ...GITHUB_IDLE, error: String((failure as Error)?.message ?? failure), checked: input });
      });
    }, GITHUB_DEBOUNCE_MS);
    return () => { stale = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputKey]);

  const steps = wizardSteps(draft);
  const goTo = (next: WizardStep) => { setError(null); setStep(next); };
  const back = () => { setError(null); setStep(steps[Math.max(0, steps.indexOf(step) - 1)]!); };
  const next = () => steps[steps.indexOf(step) + 1]!;

  async function discoverAndContinue(): Promise<void> {
    if (draft.folder_mode === "new") {
      if (discoveredFolder !== null) {
        setDiscovery(null); setDiscoveredFolder(null);
        setDraft((d) => ({ ...resetDiscovery(d), create_repository: d.create_repository }));
      }
      goTo(next());
      return;
    }
    if (discoveredFolder === draft.folder_path) { goTo("repository"); return; }
    setDiscovering(true);
    try {
      const found = await discoverFolder(bridge, draft.folder_path);
      setDiscovery(found);
      setDiscoveredFolder(draft.folder_path);
      setDraft((d) => ({ ...resetDiscovery(d), repository_path: found.repository_path ?? "", remote: found.suggested_remote?.url ?? "" }));
      goTo("repository");
    } catch (failure) {
      setError(String((failure as Error)?.message ?? failure));
    } finally { setDiscovering(false); }
  }

  async function advance(): Promise<void> {
    if (locked.current || !ready) return;
    locked.current = true;
    setError(null);
    try {
      if (step === "folder") {
        setValidating(true);
        const refused = await validateDraft(bridge, draft, "folder").finally(() => setValidating(false));
        if (refused !== null) { setError(refused); return; }
        if (nameOrPrefixInUse(draft, projects)) { setError(PREFIX_IN_USE); return; }
        await discoverAndContinue();
      } else if (step === "documentation") {
        // Validate before review as well as before final submission.
        setValidating(true);
        const refused = await validateDraft(bridge, draft, "all").finally(() => setValidating(false));
        if (refused !== null) { setError(refused); return; }
        goTo("review");
      } else if (step === "review") {
        setSubmitting(true);
        const result = await setUpProjectFromDraft(bridge, draft).finally(() => setSubmitting(false));
        if (!result.ok) {
          if (result.draft !== null) setDraft(result.draft); // the folder or repository it already made
          setError(result.message);
          return;
        }
        void model.selectProject(result.projectId);
        props.onClose();
      } else {
        goTo(next());
      }
    } finally { locked.current = false; }
  }

  async function chooseFolder(): Promise<void> {
    setError(null);
    try {
      const [path] = await choosePath(bridge, "folder", draft.folder_mode === "new" ? "Choose a parent folder" : "Choose a working folder");
      if (path !== undefined) setDraft((d) => ({ ...d, folder_path: path, name: d.name === "" ? lastComponent(path) : d.name }));
    } catch (failure) { setError(String((failure as Error)?.message ?? failure)); }
  }

  async function chooseDocuments(): Promise<void> {
    setError(null);
    try {
      const paths = await choosePath(bridge, "documents", "Choose documents to copy into this project");
      if (paths.length > 0) setDraft((d) => ({ ...d, documents: [...new Set([...d.documents, ...paths])].sort() }));
    } catch (failure) { setError(String((failure as Error)?.message ?? failure)); }
  }

  const remotes = discovery?.remotes ?? [];
  const remotesId = useId();
  const hasRemotes = remotes.length > 0;
  const status = github.check !== null && sameInput(github.checked, input) ? checkMessage(draft, github.check) : null;
  const githubStatus = (
    <div className="pw-github" aria-live="polite">
      {github.checking ? <div className="pw-progress"><Spinner />Checking GitHub account and repository…</div> : null}
      {github.account !== null ? <div className="pw-success">Signed in to GitHub as {github.account}</div> : null}
      {github.error !== null ? <div className="pw-warning">{github.error}</div> : null}
      {status !== null ? (
        status.offerExisting ? (
          <>
            <div className="pw-warning">{status.text}</div>
            <Button variant="secondary" onClick={() => update({ remote: github.check!.url, create_repository: false })}>Use existing repository</Button>
          </>
        ) : <small className={status.warning ? "pw-warning" : "muted"}>{status.text}</small>
      ) : null}
      <div className="pw-row small">
        <Button variant="secondary" size="sm" onClick={() => setCheckRequest((n) => n + 1)}>Check again</Button>
        {github.account === null ? (
          <CopyButton variant="secondary" size="sm" text={() => githubSignInCommand(input?.directory ?? draft.folder_path)} label="Copy sign-in command" />
        ) : null}
      </div>
      {github.account === null && !github.checking ? <small className="muted">Run the copied command in your terminal to sign in from the selected folder, then Check again.</small> : null}
    </div>
  );

  // KAI-194: the folder and a new GitHub repository are one choice. Creating the repository creates
  // its folder, so the Create new folder switch only appears without it.
  const creating = draft.create_repository;
  const newFolder = draft.folder_mode === "new";
  const folderQuestions = (
    <>
      <h3>What is your project called?</h3>
      <Required missing={draft.name.trim() === ""}>
        <TextInput value={draft.name} onChange={(e) => { const name = e.target.value; setDraft((d) => withProjectName(d, name)); }} placeholder="Project name" maxLength={200} autoFocus aria-label="Project name" />
      </Required>
      <h3>Task prefix</h3>
      <Required missing={!hasValidTaskPrefix(draft)}>
        <TextInput value={draft.task_prefix} onChange={(e) => update({ task_prefix: e.target.value })} placeholder="Choose 2 to 5 letters, e.g. APP" maxLength={16} spellCheck={false} aria-label="Task prefix" />
      </Required>
      <small className="muted">The letters before each task number. For example, APP creates APP-001 and APP-002. Use letters only, without spaces or numbers.</small>
      {draft.task_prefix !== "" && !hasValidTaskPrefix(draft) ? <small className="pw-warning">Enter 2 to 5 letters. Spaces, numbers, and punctuation are not accepted.</small> : null}
      <h3 className="pw-gap">Working folder and repository</h3>
      <Checkbox checked={creating} onCheckedChange={(on) => setDraft((d) => withCreateRepository(d, on))} label="Create new GitHub repository (private)" />
      {creating ? null : <Checkbox checked={newFolder} onCheckedChange={(on) => update({ folder_mode: on ? "new" : "existing" })} label="Create new folder" />}
      <div className="pw-row">
        <Required missing={!draft.folder_path.startsWith("/")}>
          <TextInput className="mono" value={draft.folder_path} onChange={(e) => update({ folder_path: e.target.value })} spellCheck={false}
            placeholder={newFolder ? "Parent folder for the new project" : "Existing project folder"}
            aria-label={newFolder ? "Parent folder for the new project" : "Existing project folder"} />
        </Required>
        <Button variant="secondary" onClick={() => void chooseFolder()}>Choose…</Button>
      </div>
      {creating ? (
        <>
          <Required missing={draft.new_folder_name === ""}>
            <TextInput className="mono" spellCheck={false} value={draft.repository_name} onChange={(e) => { const name = e.target.value; setDraft((d) => withRepositoryName(d, name)); }}
              placeholder="Repository name, owner/name, or GitHub URL" aria-label="Repository name, owner/name, or GitHub URL" />
          </Required>
          {githubRepositoryName(draft.repository_name) === null ? <small className="pw-warning">Use a repository name, owner/name, or a GitHub repository URL. Spaces are not accepted.</small> : null}
          {draft.folder_path !== "" && draft.new_folder_name !== "" ? <small className="muted pw-selectable">Create: {workingFolder(draft)}</small> : null}
          <small className="muted">The folder is created, named after the repository, when you submit the final review. Uses your GitHub CLI account. The repository will be private. Your files will stay local until you choose to commit and push them.</small>
          {githubStatus}
        </>
      ) : (
        <>
          {newFolder ? (
            <>
              <Required missing={draft.new_folder_name === ""}>
                <TextInput value={draft.new_folder_name} onChange={(e) => update({ new_folder_name: e.target.value })} placeholder="New folder name" spellCheck={false} aria-label="New folder name" />
              </Required>
              {draft.folder_path !== "" && draft.new_folder_name !== "" ? <small className="muted pw-selectable">Create: {workingFolder(draft)}</small> : null}
            </>
          ) : null}
          <small className="muted">{newFolder ? "The folder is created when you submit the final review." : "We will look for Git remotes, a PRD, and other documentation in this folder."}</small>
        </>
      )}
    </>
  );

  const repositoryQuestions = (
    <>
      <h3>Which repository belongs to this project?</h3>
      {discovery?.repository_path ? (
        <div>
          <div className="pw-success">✓ Git repository found</div>
          <small className="muted pw-selectable">{discovery.repository_path}</small>
        </div>
      ) : null}
      {hasRemotes ? (
        <>
          <strong className="pw-subhead" id={remotesId}>Suggested main repository</strong>
          <RadioGroup aria-labelledby={remotesId} value={draft.remote} onValueChange={(remote) => update({ remote })}>
            {remotes.map((remote) => (
              <RadioItem key={remote.name} value={remote.url} className="pw-remote">
                <span>{remote.name}</span><small className="mono">{remote.url}</small>
              </RadioItem>
            ))}
          </RadioGroup>
        </>
      ) : <p className="muted">No repository URL detected. Add one below, or continue without one. To create a GitHub repository, go Back and turn on Create new GitHub repository.</p>}
      <TextInput className="mono" spellCheck={false} value={draft.remote} onChange={(e) => update({ remote: e.target.value })}
        placeholder="Git repository URL (optional)" aria-label="Git repository URL (optional)" />
      {draft.remote !== "" && normalizedRemote(draft.remote) === null
        ? <small className="pw-warning">Enter a repository URL such as https://github.com/owner/repo or git@github.com:owner/repo.git.</small> : null}
      {draft.remote !== "" ? <Button variant="link" onClick={() => update({ remote: "" })}>Continue without a repository URL</Button> : null}
      {githubStatus}
    </>
  );

  const purposeQuestions = (
    <>
      <h3>What is the purpose of this project?</h3>
      <Required missing={draft.purpose.trim() === ""}>
        <TextArea rows={3} value={draft.purpose} onChange={(e) => update({ purpose: e.target.value })} placeholder="What are you building, and why?" aria-label="What is the purpose of this project?" autoFocus />
      </Required>
      <h3>Who is it for? (optional)</h3>
      <TextArea rows={2} value={draft.audience} onChange={(e) => update({ audience: e.target.value })} placeholder="Users, audience, or team" aria-label="Who is it for? (optional)" />
      <h3>What would success look like? (optional)</h3>
      <TextArea rows={2} value={draft.success_criteria} onChange={(e) => update({ success_criteria: e.target.value })} placeholder="Outcomes or acceptance criteria" aria-label="What would success look like? (optional)" />
      <small className="muted">These answers become project guidance that your agents can read.</small>
    </>
  );

  const candidates = documentCandidates(discovery, draft);
  const documentationQuestions = (
    <>
      <h3>Would you like to include a PRD or documentation?</h3>
      <p className="muted">Select documents to copy into this project's Files. Original files stay in their current folder.</p>
      {candidates.length === 0 ? <p className="muted">No documentation found. Add files or start a PRD below.</p> : null}
      {candidates.map((path) => (
        <Checkbox key={path} className="pw-document" checked={draft.documents.includes(path)} label={lastComponent(path)} description={parentOf(path)}
          onCheckedChange={(on) => setDraft((d) => ({ ...d, documents: on ? [...d.documents, path] : d.documents.filter((p) => p !== path) }))} />
      ))}
      <div><Button variant="secondary" onClick={() => void chooseDocuments()}>Add documents…</Button></div>
      <Checkbox checked={draft.create_prd} onCheckedChange={(on) => update({ create_prd: on })} label="Create a PRD starter from my answers" />
      <small className="muted">An imported Markdown PRD takes precedence over the starter. You can skip documentation and add it later.</small>
    </>
  );

  const review = (
    <>
      <h3>Ready to create {draft.name}?</h3>
      <dl className="pw-review">
        {reviewRows(draft).map((row) => <div key={row.label}><dt>{row.label}</dt><dd className="pw-selectable">{row.value}</dd></div>)}
      </dl>
      <hr />
      <p className="pw-selectable pw-purpose">{draft.purpose}</p>
      <dl className="pw-review">
        {draft.audience !== "" ? <div><dt>Audience</dt><dd>{draft.audience}</dd></div> : null}
        {draft.success_criteria !== "" ? <div><dt>Success</dt><dd>{draft.success_criteria}</dd></div> : null}
        <div><dt>Documentation</dt><dd>{documentationSummary(draft)}</dd></div>
      </dl>
      {experimental ? <div className="pw-process">
        <div className="pw-row">
          <Checkbox checked={draft.enable_development_process} onCheckedChange={(on) => update({ enable_development_process: on, planning_guidelines: on ? draft.planning_guidelines : false })} label="Development process (experimental)" />
        </div>
        <small className="muted">{DEVELOPMENT_HELP}</small>
        <div className="pw-row">
          <Checkbox checked={draft.planning_guidelines} disabled={!draft.enable_development_process} onCheckedChange={(on) => update({ planning_guidelines: on })} label="Planning guidelines (experimental)" />
        </div>
        <small className="muted">{GUIDELINES_HELP}</small>
      </div> : null}
      <small className="muted">You can edit the project and its documents after setup.</small>
    </>
  );

  const body = { folder: folderQuestions, repository: repositoryQuestions, purpose: purposeQuestions, documentation: documentationQuestions, review }[step];
  const close = () => { if (!busy) props.onClose(); };
  return (
    <div className="pw-wizard"
      onKeyDown={(e) => {
        // Focus Queue's default action: Return continues, except in a multi-line answer or on a button it
        // presses. A checkbox, switch or radio is a button in the DOM too, but only Space changes it.
        const target = e.target as HTMLElement;
        const presses = target instanceof HTMLButtonElement && target.closest("[data-slot='checkbox'], [data-slot='switch'], [data-slot='radio-item']") === null;
        if (e.key === "Enter" && !composing(e.nativeEvent) && !(target instanceof HTMLTextAreaElement) && !presses) { e.preventDefault(); void advance(); }
      }}>
      <ol className="pw-steps" aria-label={`Step ${stepNumber(step, draft)} of ${steps.length}: ${STEP_TITLES[step]}`}>
        {steps.map((item, index) => (
          <li key={item} className={item === step ? "current" : undefined} aria-current={item === step ? "step" : undefined}>
            {index > 0 ? <span className="pw-sep" aria-hidden="true">› </span> : null}{`${stepNumber(item, draft)}. ${STEP_TITLES[item]}`}
          </li>
        ))}
      </ol>
      <fieldset className="pw-body" disabled={busy}>{body}</fieldset>
      {error !== null ? <div className="pw-error pw-selectable" role="alert">{error}</div> : null}
      {discovering ? <div className="pw-progress"><Spinner />Looking for repositories and documentation…</div> : null}
      {submitting ? <div className="pw-progress"><Spinner />{draft.create_repository ? "Creating repository and project…" : "Saving project…"}</div> : null}
      <div className="pw-footer">
        <Button variant="ghost" onClick={close} disabled={busy}>Cancel</Button>
        <span className="pw-spacer" />
        {step !== "folder" ? <Button variant="secondary" onClick={back} disabled={busy}>Back</Button> : null}
        <Button variant="primary" disabled={!ready || busy} title={ready ? "" : "Fill in the fields marked Required"} onClick={() => void advance()}>
          {step === "review" ? "Create project" : "Continue"}
        </Button>
      </div>
    </div>
  );
}
