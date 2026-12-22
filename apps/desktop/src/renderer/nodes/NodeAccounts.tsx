// KAI-306 (M12 section 13): which agent CLIs a cluster node has and whether each is signed in, with Sign
// in and Refresh. Sign in opens a terminal window here that runs the CLI's own login on the node; only
// the user completes it, and Kairos never sees what it shows.
import { useCallback, useEffect, useRef, useState } from "react";
import { ACCOUNT_LABEL, type NodeAccountProvider } from "@kairos/domain/provider-accounts";
import type { KairosBridge } from "../bridge.js";
import { SettingCaption, SettingsSection } from "../settings/primitives.js";
import { Banner, Button, Spinner, StatusDot } from "../ui/index.js";
import { MARK_LABEL, MARK_TONE } from "../walkthrough/accounts.js";
import { NODE_POLL_MS, NODE_SIGN_IN_EXPIRED, NODE_SIGN_IN_WAIT_MS, mergeAccount, nodeAccountRow, readNodeAccounts, replaceAccounts, signInDone, type NodeAccountsState } from "./node-accounts.js";

export function NodeAccountsView(props: {
  node: string; state: NodeAccountsState; checking: boolean; canSignIn: boolean;
  waiting: ReadonlySet<NodeAccountProvider>; problems: ReadonlyMap<NodeAccountProvider, string>;
  onSignIn(provider: NodeAccountProvider): void; onRefresh(): void;
}) {
  const { node, state } = props;
  return (
    <SettingsSection title={`Agent sign-ins on ${node}`}
      detail={`Sign in opens a terminal window here. The sign-in is stored on ${node}, where whoever administers that computer could use it.`}>
      <div className="tour-accounts">
        {state.phase === "loading" ? <SettingCaption>Checking {node}…</SettingCaption>
          : state.phase === "failed" ? <Banner tone="warning" role="alert">{state.note}</Banner>
          : state.accounts.map((account) => {
            const row = nodeAccountRow(node, account, { waiting: props.waiting.has(account.provider), canSignIn: props.canSignIn, problem: props.problems.get(account.provider) });
            const label = ACCOUNT_LABEL[account.provider];
            return (
              <div className={`tour-account ${row.mark}`} key={account.provider}>
                <StatusDot tone={MARK_TONE[row.mark]} label={row.label ?? MARK_LABEL[row.mark]} />
                <div className="tour-account-text"><b>{label}{account.version === null ? "" : ` ${account.version}`}</b><span>{row.detail}</span></div>
                {row.action === "sign-in" ? <Button size="sm" aria-label={`${row.button ?? "Sign in"}: ${label} on ${node}`} onClick={() => props.onSignIn(account.provider)}>{row.button ?? "Sign in"}</Button> : null}
                {row.action === "waiting" ? <Button size="sm" icon={<Spinner />} disabled>Waiting…</Button> : null}
              </div>
            );
          })}
        <div className="tour-accounts-foot">
          <Button variant="ghost" size="sm" onClick={props.onRefresh} disabled={props.checking}>{props.checking ? "Checking…" : "Check again"}</Button>
        </div>
      </div>
    </SettingsSection>
  );
}

/** Give it a `key` per node, so one node's sign-ins never show under another's name. */
export function NodeAccounts(props: { bridge: KairosBridge; node: string }) {
  const { bridge, node } = props;
  const signInOn = bridge.accounts?.nodeSignIn;
  const [state, setState] = useState<NodeAccountsState>({ phase: "loading" });
  const [checking, setChecking] = useState(true);
  /** Open sign-in windows, with when each was opened. */
  const [waiting, setWaiting] = useState<ReadonlyMap<NodeAccountProvider, number>>(new Map());
  const [problems, setProblems] = useState<ReadonlyMap<NodeAccountProvider, string>>(new Map());
  const [rounds, setRounds] = useState(0);
  const live = useRef(true);
  /** Counts readings as they arrive, and which one each provider's own last reading was. */
  const arrived = useRef(0);
  const readAt = useRef(new Map<NodeAccountProvider, number>());
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const close = useCallback((provider: NodeAccountProvider, problem?: string) => {
    setWaiting((old) => { const next = new Map(old); next.delete(provider); return next; });
    if (problem !== undefined) setProblems((old) => new Map(old).set(provider, problem));
  }, []);
  const read = useCallback(async () => {
    const asked = arrived.current;
    const next = await readNodeAccounts(bridge, node);
    if (!live.current) return;
    const newer = new Set([...readAt.current].filter(([, at]) => at > asked).map(([provider]) => provider));
    setState((old) => replaceAccounts(old, next, (provider) => newer.has(provider)));
    setProblems(new Map());
    setChecking(false);
  }, [bridge, node]);
  useEffect(() => { void read(); }, [read]);
  const refresh = () => { setChecking(true); void read(); };

  // One provider per round, and only while its window is open: nothing is read from an idle page.
  useEffect(() => {
    if (waiting.size === 0) return;
    const timer = setTimeout(() => {
      void Promise.all([...waiting].map(async ([provider, since]) => {
        const next = await readNodeAccounts(bridge, node, provider);
        if (!live.current) return;
        if (next.phase === "ready") readAt.current.set(provider, ++arrived.current);
        setState((old) => mergeAccount(old, next));
        if (next.phase === "ready" && signInDone(next.accounts[0])) close(provider);
        else if (Date.now() - since > NODE_SIGN_IN_WAIT_MS) close(provider, NODE_SIGN_IN_EXPIRED);
      })).then(() => { if (live.current) setRounds((n) => n + 1); });
    }, NODE_POLL_MS);
    return () => clearTimeout(timer);
  }, [bridge, node, waiting, rounds, close]);

  const signIn = (provider: NodeAccountProvider) => {
    if (signInOn === undefined) return;
    setProblems((old) => { const next = new Map(old); next.delete(provider); return next; });
    setWaiting((old) => new Map(old).set(provider, Date.now()));
    signInOn(node, provider).catch((error: unknown) => { if (live.current) close(provider, `Could not open a terminal: ${(error as Error).message}`); });
  };
  return (
    <NodeAccountsView node={node} state={state} checking={checking} canSignIn={signInOn !== undefined}
      waiting={new Set(waiting.keys())} problems={problems} onSignIn={signIn} onRefresh={refresh} />
  );
}
