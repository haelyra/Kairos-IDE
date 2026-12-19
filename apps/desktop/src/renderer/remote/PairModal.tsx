// Pair a device (KAI-094 strategy section 4.2): choose access and projects,
// then show the QR code, the code in large type, the URL, and a 10:00
// countdown until the phone pairs, the code expires, or the dialog closes.
// Closing cancels an offer still open (PairFlow.close). The dialog renders in a
// portal; PairBody holds its contents and PairFooter its buttons, so tests render every state.
//
// The QR code opens the native Kairos app (`kairos://pair?gateway=…#c=…`,
// KAI-094 lane D; the maintainer chose "Native app, QR opens it", 2026-11-30). The
// gateway's https link stays below as "Pair in Safari instead" for a phone
// without the app.
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { appLinkForPairUrl } from "@kairos/remote-web/client";
import { useNow } from "../hooks.js";
import { Button, Checkbox, Dialog, SegmentedControl } from "../ui/index.js";
import { ACCESS_LABEL, ACCESS_SUMMARY, countdown, scopeLabel } from "./format.js";
import { encodeQr, qrSvgPath } from "./qr.js";
import { CopyButton } from "../CopyButton.js";
import type { ProjectRef } from "./RemotePanel.js";
import { PairFlow, type PairState, type RemoteStore } from "./store.js";
import type { Access, ProjectScope } from "./types.js";

export const PAIR_HINT = "Scan with your iPhone's camera to open the Kairos app. Your phone must be signed in to the same Tailscale account.";
export const SAFARI_HINT = "Pair in Safari instead";

/** What the QR code encodes: the app link, or the https link when kairosd's URL cannot make one. */
export function qrPayload(pairUrl: string): string {
  return appLinkForPairUrl(pairUrl) ?? pairUrl;
}

const QR_MARGIN = 4;

export function QrSvg(props: { text: string; className?: string }) {
  const svg = useMemo(() => {
    const code = encodeQr(props.text);
    const side = code.size + 2 * QR_MARGIN;
    return { side, path: qrSvgPath(code, QR_MARGIN), version: code.version };
  }, [props.text]);
  return (
    <svg
      className={props.className ?? "remote-qr"}
      viewBox={`0 0 ${svg.side} ${svg.side}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="QR code for the pairing link"
      data-qr-version={svg.version}
    >
      <rect width={svg.side} height={svg.side} fill="#fff" />
      <path d={svg.path} fill="#000" />
    </svg>
  );
}

/** What the user picks before the code: access and projects. PairModal holds it, since the footer's Show code reads it. */
export type PairChoice = { access: Access; allProjects: boolean; picked: ReadonlySet<string> };
// the maintainer 2026-12-07 (KAI-159): a phone pairs at operate unless the user picks less
export const DEFAULT_CHOICE: PairChoice = { access: "operate", allProjects: true, picked: new Set() };

const choiceScope = (choice: PairChoice): ProjectScope => (choice.allProjects ? "all" : [...choice.picked]);

function Choose(props: { state: PairState & { phase: "choose" | "starting" }; projects: ReadonlyArray<ProjectRef>; choice: PairChoice; onChoice: (choice: PairChoice) => void }) {
  const { access, allProjects, picked } = props.choice;
  const set = (patch: Partial<PairChoice>) => props.onChoice({ ...props.choice, ...patch });
  const setAccess = (value: Access) => set({ access: value });
  const setAllProjects = (value: boolean) => set({ allProjects: value });
  const starting = props.state.phase === "starting";
  return (
    <>
      <div className="remote-choice-group">
        <span className="remote-choice-label">Access</span>
        <SegmentedControl ariaLabel="Access" value={access} onValueChange={setAccess}
          options={(["observe", "respond", "operate"] as const).map((a) => ({ value: a, label: ACCESS_LABEL[a], title: ACCESS_SUMMARY[a], disabled: starting }))} />
        <p className="remote-choice-hint">{ACCESS_SUMMARY[access]}</p>
      </div>
      <div className="remote-choice-group">
        <span className="remote-choice-label">Projects</span>
        <SegmentedControl ariaLabel="Projects" value={allProjects ? "all" : "some"} onValueChange={(v) => setAllProjects(v === "all")}
          options={[{ value: "all", label: "All projects", disabled: starting }, { value: "some", label: "Only these projects", disabled: starting || props.projects.length === 0 }]} />
        {!allProjects ? (
          <div className="remote-project-list">
            {props.projects.map((p) => (
              <Checkbox key={p.project_id} label={p.name} checked={picked.has(p.project_id)}
                onCheckedChange={(on) => { const next = new Set(picked); if (on) next.add(p.project_id); else next.delete(p.project_id); set({ picked: next }); }} />
            ))}
          </div>
        ) : null}
      </div>
      {props.state.phase === "choose" && props.state.error !== null ? <div className="remote-error" role="alert">{props.state.error}</div> : null}
    </>
  );
}

/** The dialog's buttons for one flow state, in its footer; pure, like PairBody. */
export function PairFooter(props: {
  state: PairState;
  choice: PairChoice;
  onBegin: (access: Access, scope: ProjectScope) => void;
  onAgain: () => void;
  onClose: () => void;
}): ReactNode {
  const { state, choice } = props;
  switch (state.phase) {
    case "choose":
    case "starting": {
      const starting = state.phase === "starting";
      return (
        <>
          <Button variant="ghost" onClick={props.onClose}>Cancel</Button>
          <Button variant="primary" disabled={starting || (!choice.allProjects && choice.picked.size === 0)} onClick={() => props.onBegin(choice.access, choiceScope(choice))}>
            {starting ? "Making a code…" : "Show code"}
          </Button>
        </>
      );
    }
    case "waiting":
      return <Button variant="ghost" onClick={props.onClose}>Cancel</Button>;
    case "success":
      return <Button variant="primary" onClick={props.onClose}>Done</Button>;
    case "expired":
    case "cancelled":
      return <><Button variant="ghost" onClick={props.onClose}>Close</Button><Button variant="primary" onClick={props.onAgain}>New code</Button></>;
  }
}

/** The modal's body for one flow state; pure, so tests render every state from fixtures. */
export function PairBody(props: {
  state: PairState;
  remainingMs: number | null;
  projects: ReadonlyArray<ProjectRef>;
  choice: PairChoice;
  onChoice: (choice: PairChoice) => void;
}) {
  const { state } = props;
  switch (state.phase) {
    case "choose":
    case "starting":
      return <Choose state={state} projects={props.projects} choice={props.choice} onChoice={props.onChoice} />;
    case "waiting":
      return (
        <div data-pair="waiting">
          <div className="remote-qr-wrap">
            <QrSvg text={qrPayload(state.offer.pair_url)} />
            <div>
              <div className="remote-code">{state.offer.code}</div>
              <div className="remote-countdown" aria-live="off">{countdown(props.remainingMs ?? 0)}</div>
              <div className="muted remote-waiting">Waiting for your device…</div>
              <div className="muted">{ACCESS_LABEL[state.access]} · {scopeLabel(state.projectScope, props.projects)}</div>
            </div>
          </div>
          <p className="muted">{PAIR_HINT}</p>
          <div className="remote-safari">{SAFARI_HINT}</div>
          <div className="remote-url-row">
            <code>{state.offer.pair_url}</code>
            <CopyButton size="sm" text={state.offer.pair_url} />
          </div>
        </div>
      );
    case "success":
      return (
        <div data-pair="success">
          <div className="remote-result ok">
            <div className="big">Paired {state.label}</div>
            <div className="muted">{ACCESS_LABEL[state.access]} · {scopeLabel(state.projectScope, props.projects)}</div>
          </div>
        </div>
      );
    case "expired":
      return (
        <div data-pair="expired">
          <div className="remote-result expired">
            <div className="big">Code expired</div>
            <div className="muted">{state.burned ? "Too many wrong tries used up this code." : "Codes last 10 minutes and work once."}</div>
          </div>
        </div>
      );
    case "cancelled":
      return (
        <div data-pair="cancelled">
          <div className="remote-result expired">
            <div className="big">Code cancelled</div>
            <div className="muted">This code no longer works.</div>
          </div>
        </div>
      );
  }
}

export function PairModal(props: { store: RemoteStore; projects: ReadonlyArray<ProjectRef>; onClose: () => void; flow?: PairFlow }) {
  const flow = useMemo(() => props.flow ?? new PairFlow(props.store), [props.flow, props.store]);
  const state = useSyncExternalStore((notify) => flow.subscribe(notify), () => flow.current, () => flow.current);
  const now = useNow(1_000);
  const [choice, setChoice] = useState<PairChoice>(DEFAULT_CHOICE);
  useEffect(() => {
    flow.open();
    return () => void flow.close();
  }, [flow]);
  const close = () => {
    void flow.close();
    props.onClose();
  };
  return (
    <Dialog onClose={close} title="Pair a device" size="sm"
      footer={<PairFooter state={state} choice={choice} onBegin={(access, scope) => void flow.begin(access, scope)} onAgain={() => flow.again()} onClose={close} />}>
      <PairBody state={state} remainingMs={flow.remainingMs(now)} projects={props.projects} choice={choice} onChoice={setChoice} />
    </Dialog>
  );
}
