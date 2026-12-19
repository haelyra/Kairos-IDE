// KAI-152: Settings › Automation › Task placement agent › Task matching. A dropdown picks the
// strategy kairosd runs before placement would create a task (`placement.strategy`), and the chosen
// strategy's prompt shows below it. Each prompt is a Markdown file in the All project's folder
// (task-matching/<id>.md, which kairosd writes at start when missing); Edit in Review opens it in the
// document editor, and Reset to default saves the built-in text over it. The Join at slider sets the
// confidence every strategy needs to join (`placement.match_confidence`).
import { APP_PROJECT_ID } from "@kairos/domain/project-rules";
import {
  DEFAULT_MATCH_CONFIDENCE, defaultStrategyFile, isMatchConfidence, isStrategyId, MATCH_CONFIDENCE_MAX, MATCH_CONFIDENCE_MIN, MATCH_CONFIDENCE_STEP, MATCH_STRATEGIES, parseStrategyFile, strategyById, strategyFilePath, DEFAULT_STRATEGY,
  type MatchRule, type StrategyId,
} from "@kairos/domain/task-matching";
import { useCallback, useEffect, useState } from "react";
import { errorCode, errorMessage, readWholeFile, saveFile } from "../api/files.js";
import { uuidv7 } from "../uuid.js";
import type { FileRoot } from "../workbench/intents.js";
import type { SettingsContext } from "./model.js";
import { Button, Select } from "../ui/index.js";
import { SettingCaption, SettingField, SettingRow } from "./primitives.js";

const ROOT: FileRoot = { kind: "project", project_id: APP_PROJECT_ID };

/** One sentence for the rule in a strategy file's front matter, at the slider's confidence. */
export function ruleSentence(rule: MatchRule, confidence: number): string {
  const relations = rule.joinOn.map((r) => `“${r}”`).join(" or ");
  const votes = rule.samples === 1 ? "the answer names a task" : `${rule.minVotes} of ${rule.samples} parallel answers name the same task`;
  return `Joins when ${votes} as ${relations} at ${Math.round(confidence * 100)}% confidence or more.`;
}

export const JOIN_AT_HELP = "A match at least this sure joins the open task, though a Codex answer never joins on its own; from 30% up to here, New Task asks you first.";

/**
 * One sentence per strategy for the Task matching row: what it does. The domain's longer
 * descriptions (with test results) stay as each option's tooltip.
 */
export const STRATEGY_HELP: Readonly<Record<StrategyId, string>> = {
  off: "A prompt joins a task only when it resumes its session or names it, for example KAI-012.",
  strict: "One model check picks the open task a prompt continues, or none.",
  balanced: "Three model checks run at once; a prompt joins a task when two agree.",
  feature: "As Balanced, but a prompt also joins a task in the same product feature.",
  modules: "As Group by feature, plus the development modules and steps from the Process view.",
};

/** The confidence slider. Dragging previews; the value is saved when you let go. */
export function JoinAtRow(props: { value: number; disabled: boolean; onChange(next: number): void }) {
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? props.value;
  const percent = `${String(Math.round(shown * 100))}%`;
  const commit = () => {
    if (draft !== null && draft !== props.value) props.onChange(draft);
    setDraft(null);
  };
  return (
    <SettingRow label="Join at" detail={JOIN_AT_HELP}>
      <span className="settings-join-at">
        <input type="range" aria-label="Join at" min={MATCH_CONFIDENCE_MIN} max={MATCH_CONFIDENCE_MAX} step={MATCH_CONFIDENCE_STEP} value={shown}
          aria-valuetext={percent} disabled={props.disabled} onChange={(e) => setDraft(Math.round(Number(e.target.value) * 100) / 100)}
          onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
        <output>{percent}</output>
      </span>
    </SettingRow>
  );
}

type Loaded = { id: StrategyId; text: string; revision: string | null; missing: boolean; error: string | null };

export function TaskMatchingRows(props: { ctx: SettingsContext; disabled: boolean }) {
  const { ctx } = props;
  const raw = ctx.settings?.["placement.strategy"];
  const id: StrategyId = isStrategyId(raw) ? raw : DEFAULT_STRATEGY;
  const strategy = strategyById(id);
  const saved = ctx.settings?.["placement.match_confidence"];
  const confidence = isMatchConfidence(saved) ? saved : DEFAULT_MATCH_CONFIDENCE;
  const fallback = defaultStrategyFile(strategy);
  const path = strategyFilePath(id);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async (target: StrategyId): Promise<Loaded | null> => {
    const text = defaultStrategyFile(strategyById(target));
    if (text === null) return null;
    try {
      const read = await readWholeFile(ctx.bridge, ROOT, strategyFilePath(target));
      return { id: target, text: read.text ?? text, revision: read.disk_revision, missing: false, error: null };
    } catch (error) {
      if (errorCode(error) === "E_NOT_FOUND") return { id: target, text, revision: null, missing: true, error: null };
      return { id: target, text, revision: null, missing: false, error: errorMessage(error) };
    }
  }, [ctx.bridge]);

  // KAI-161: the phone shows the built-in prompt; the file and its editor are on the Mac. KAI-306: so is
  // another Mac's, which this one cannot open.
  const mobile = ctx.mobile === true || ctx.otherDevice !== undefined;
  useEffect(() => {
    if (mobile) return;
    // A previous strategy's answer is ignored below (its id differs), so no reset is needed here.
    const run = { live: true };
    void load(id).then((next) => { if (run.live) setLoaded(next); });
    return () => { run.live = false; };
  }, [id, load, mobile]);

  const current = loaded !== null && loaded.id === id ? loaded : null;
  // Until the file loads, the built-in rule and prompt show.
  const shownText = current?.text ?? fallback;
  const parsed = shownText === null ? null : parseStrategyFile(strategy, shownText);
  const edited = current !== null && !current.missing && current.text !== fallback;

  async function editInReview() {
    if (fallback === null) return;
    setBusy("Opening…");
    try {
      // kairosd writes the file at start; one made before this build, or deleted since, is written here.
      if (current?.missing === true) await saveFile(ctx.bridge, uuidv7(), ROOT, path, fallback, null);
      ctx.intents.openDocument(ROOT, path, `Task matching · ${strategy.label}`);
      setBusy(null);
    } catch (error) {
      setBusy(`Could not open the prompt: ${errorMessage(error)}`);
    }
  }

  async function reset() {
    if (fallback === null || current === null) return;
    setBusy("Resetting…");
    try {
      await saveFile(ctx.bridge, uuidv7(), ROOT, path, fallback, current.revision);
      setLoaded(await load(id));
      setBusy(null);
    } catch (error) {
      setBusy(`Could not reset the prompt: ${errorMessage(error)}`);
    }
  }

  async function reload() {
    setLoaded(await load(id));
  }

  return (
    <>
      <SettingField label="Task matching" detail={STRATEGY_HELP[id]}>
        {(fieldId, describedBy) => (
          <Select id={fieldId} aria-describedby={describedBy} aria-label="Task matching strategy" value={id} disabled={props.disabled}
            onChange={(e) => { if (isStrategyId(e.target.value)) ctx.change({ "placement.strategy": e.target.value }); }}>
            {MATCH_STRATEGIES.map((s) => <option key={s.id} value={s.id} title={s.description}>{s.label}</option>)}
          </Select>
        )}
      </SettingField>
      {id !== "off" ? <JoinAtRow value={confidence} disabled={props.disabled} onChange={(next) => ctx.change({ "placement.match_confidence": next })} /> : null}
      {fallback !== null && ctx.otherDevice === undefined ? (
        <div className="settings-matching" role="region" aria-label={`${strategy.label} prompt`}>
          <div className="settings-matching-head">
            <span className="settings-mono">All › {path}</span>
            <span className={`settings-matching-state${edited ? " edited" : ""}`}>{mobile ? "Built-in" : current === null ? "Loading…" : current.error !== null ? "Unreadable" : current.missing ? "Default (not written yet)" : edited ? "Edited" : "Default"}</span>
          </div>
          {parsed !== null ? <p className="settings-matching-rule">{ruleSentence(parsed.rule, confidence)}</p> : null}
          {parsed !== null && parsed.problems.length > 0 ? <SettingCaption tone="warning">Ignored in the front matter: {parsed.problems.join("; ")}.</SettingCaption> : null}
          {current?.error != null ? <SettingCaption tone="warning">The file did not load ({current.error}); the built-in prompt is shown.</SettingCaption> : null}
          <pre className="settings-matching-prompt">{parsed?.instructions ?? strategy.instructions}</pre>
          {mobile ? null : <div className="settings-actions">
            <Button size="sm" disabled={busy === "Opening…"} onClick={() => void editInReview()} title="Open this strategy's prompt in Review's editor">Edit in Review</Button>
            <Button size="sm" onClick={() => void reload()} title="Read the file again after editing it">Reload</Button>
            {edited ? <Button size="sm" disabled={busy === "Resetting…"} onClick={() => void reset()} title="Save the built-in prompt and rule over your edits">Reset to default</Button> : null}
          </div>}
          {busy !== null && !busy.endsWith("…") ? <SettingCaption tone="warning">{busy}</SettingCaption> : null}
          <SettingCaption>In the file, the lines between --- set how many times to ask and which answers join; the rest is the prompt.</SettingCaption>
        </div>
      ) : null}
    </>
  );
}
