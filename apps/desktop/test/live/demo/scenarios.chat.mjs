// KAI-299: the Chat view of an agent pane and Settings › Appearance › Agent view (run with
// `--scenarios`, next to scenarios.mjs). `?providers=1` makes the approval agent a Claude agent, so
// its pane offers Chat and shows Claude's permission prompt as a banner. The working agent (Codex)
// gets a finished reply with a list and a code line, a second message, and its working line,
// written into its demo session (demo-terminal.mjs keeps the sessions in __kairosDemoSessions).

/** Waits until the session holding `text` has replayed its transcript, then writes `lines` to it. */
const writeTo = (text, lines) => ({ eval: `(async () => {
  const find = () => [...(globalThis.__kairosDemoSessions?.values() ?? [])].find((s) => s.history.includes(${JSON.stringify(text)}));
  for (let i = 0; i < 100; i += 1) { const s = find(); if (s !== undefined && s.pending.length === 0 && !s.replaying) break; await new Promise((r) => setTimeout(r, 50)); }
  const session = find();
  if (session === undefined) throw new Error(${JSON.stringify(`no demo session holds "${text}"`)});
  session.write(${JSON.stringify(lines.map((line) => `${line}\r\n`).join(""))});
})()` });

// Codex's markers (terminal-chat.ts): "•" starts a reply, "›" a message; colored text inside plain text is code.
const sgr = (code) => (t) => `\u001b[${code}m${t}\u001b[0m`;
const green = sgr(32);
const cyan = sgr(36);
const bold = sgr(1);
const CODEX_REPLY = [
  "",
  `${green("•")} I built the task cards from the lane contract. Each card now shows:`,
  "",
  `  - the priority as a label beside the title, from ${cyan("PRIORITY_LABEL")}`,
  "  - the status in the footer instead of a badge",
  `  - the agent count when ${bold("more than one")} agent runs`,
  "",
  `  The order comes from ${cyan("order_key")}, so a dragged card keeps its place:`,
  "",
  "      const sorted = tasks.toSorted((a, b) => compareKeys(a.order_key, b.order_key));",
  "",
  "  All 18 queue tests pass. Should I add the drag handle next?",
  "",
  `${cyan("›")} Yes, and keep the card height the same.`,
  "",
  `${green("•")} Working (8s • esc to interrupt)`,
];

// Claude Code's screen: "❯" a message, "⏺" a reply or a tool call, "⎿" its output; the rule starts the permission prompt.
// The demo's own Claude transcript has no rule above its prompt, so the chat could not tell the prompt from the talk.
const CLEAR = "\u001b[2J\u001b[3J\u001b[H";
const CLAUDE_SCREEN = [
  `${CLEAR}${bold("Claude Code")}`,
  "",
  `${cyan("❯")} Wire the Dockview workbench into App.tsx.`,
  "",
  `${green("⏺")} I added the panel registry and the Supervise template. The workbench restores its layout from the saved state, and a panel that no longer exists falls back to the ${cyan("default")} layout.`,
  "",
  `${green("⏺")} ${bold("Update")}(apps/desktop/src/renderer/App.tsx)`,
  "  ⎿  Added 36 lines, removed 21 lines",
  "",
  `${green("⏺")} Before I commit, I'll run the lane gate.`,
  "",
  "─".repeat(64),
  ` ${bold("Bash command")}`,
  "",
  "   pnpm run ci:quick",
  "   Run the lane gate before committing",
  "",
  " Do you want to proceed?",
  ` ${cyan("❯ 1. Yes")}`,
  "   2. Yes, and don't ask again for pnpm run commands",
  "   3. No, and tell Claude what to do differently",
];

// Claude's own menu, which is no permission prompt: it takes a number, or Esc.
const CLAUDE_MENU = [
  `${CLEAR}${bold("Claude Code")}`,
  "",
  "─".repeat(64),
  "This session is 3d 1h old and 333.6k tokens.",
  "",
  "Resuming the full session uses a lot of your usage limits. Resuming from a summary uses less.",
  "",
  cyan("❯ 1. Resume from summary (instant, recommended)"),
  "  2. Resume full session as-is",
  "  3. Don't ask again",
  "",
  "enter to confirm · esc to cancel",
];
// Text in no form Chat knows, after the person's message.
const CLAUDE_UNKNOWN = [
  `${CLEAR}${bold("Claude Code")}`,
  "",
  `${cyan("❯")} Wire the Dockview workbench into App.tsx.`,
  "",
  "error: the workspace file is locked by another process",
  "",
];

const wait = (ms) => ({ eval: `new Promise((r) => setTimeout(r, ${ms}))` });
/** Review mode shows the selected agent's pane (AgentPane.tsx); the View section of its ⋯ Agent options menu switches it to Chat.
 *  Radix menus open on pointerdown, which a scripted click() does not send. */
const paneChat = [{ clickText: "Review" }, { waitFor: ".header button[aria-label='Agent options']" },
  { eval: `document.querySelector(".header button[aria-label='Agent options']").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }))` },
  { clickText: "Chat" }, { waitFor: ".chat-composer" }];
/** Chat as the default (Settings › Appearance › Agent view), as another window would save it: every Supervise tile shows Chat. */
const defaultChat = { eval: `(() => { localStorage.setItem("kairos.agent-view.prefs", JSON.stringify({ view: "chat" })); dispatchEvent(new StorageEvent("storage", { key: "kairos.agent-view.prefs" })); })()` };
const working = [{ agent: "working" }, { waitFor: ".xterm-screen" }, writeTo("Build the queue rail", CODEX_REPLY), ...paneChat, wait(400)];
// No wait for the banner: at 640 x 400 the pane is about 20 columns wide, the demo's fixed-width prompt
// wraps, and the prompt reader (approval-dialog.ts) rightly does not recognise it.
const claudeShows = (screen) => [{ agent: "approval" }, { waitFor: ".xterm-screen" }, writeTo("Wire the Dockview", screen), ...paneChat, wait(600)];
const approval = claudeShows(CLAUDE_SCREEN);
const supervise = [{ agent: "working" }, { waitFor: ".xterm-screen" }, writeTo("Build the queue rail", CODEX_REPLY), writeTo("Wire the Dockview", CLAUDE_SCREEN), defaultChat, { waitFor: ".chat.compact .chat-ask" }, wait(400)];
const typed = [{ eval: "document.querySelector('.chat-composer textarea').focus()" }, { type: "Also run the lint before you commit. It takes a minute, so start it now and tell me when it passes." }, wait(200)];

const skipTour = { clickAll: ".tour-skip" };
const openSettings = [skipTour, { click: "[aria-label='Settings']" }, { clickText: "Appearance" }, { waitFor: "[aria-label='Agent view']" },
  { eval: "document.querySelector(\"[aria-label='Agent view']\").scrollIntoView({ block: 'start' })" }];
/** Settings › Appearance › Agent view with Chat as the default: the sample and the text settings show. */
const settingsChat = [...openSettings, { click: "[aria-label='Default agent view'] [role=radio]:nth-child(2)" }, { waitFor: ".agent-view-sample" },
  { eval: "document.querySelector(\"[aria-label='Agent view']\").scrollIntoView({ block: 'start' })" }];

const q = { providers: "1", tour: "0", fresh: "1" };
export const SCENARIOS = [
  { name: "chat-working-dark", query: q, steps: working },
  { name: "chat-working-light", query: q, colorScheme: "light", steps: working },
  { name: "chat-typed", query: q, steps: [...working, ...typed] },
  { name: "chat-approval-dark", query: q, steps: approval },
  { name: "chat-approval-light", query: q, colorScheme: "light", steps: approval },
  { name: "chat-menu-dark", query: q, steps: claudeShows(CLAUDE_MENU) },
  { name: "chat-menu-light", query: q, colorScheme: "light", steps: claudeShows(CLAUDE_MENU) },
  { name: "chat-unknown-dark", query: q, steps: claudeShows(CLAUDE_UNKNOWN) },
  { name: "chat-supervise-dark", query: q, steps: supervise },
  { name: "chat-supervise-light", query: q, colorScheme: "light", steps: supervise },
  { name: "chat-settings-dark", query: q, steps: openSettings },
  { name: "chat-settings-chat-dark", query: q, steps: settingsChat },
  { name: "chat-settings-chat-light", query: q, colorScheme: "light", steps: settingsChat },
];
