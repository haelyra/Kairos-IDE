// The screenshot scenarios (KAI-091 lane 7). `query` goes to the demo page
// (README.md lists the parameters). Steps run in order; each waits a few seconds
// for its target. A scenario with `needs: "step"` is skipped, not failed, when
// its first step finds nothing: that view does not exist on the branch yet.
//
// Step forms:
//   { agent: "working" }            click that fixture agent's row
//   { click: "css selector" }       click the first match
//   { clickAll: "css selector" }    click every match (none is fine)
//   { clickText: "Files" }   click the first button, tab, menu or tree item with that text
//   { type: "ls" }                  type into the focused element
//   { press: "Enter" }              press Enter, Escape, or Tab
//   { waitFor: "css selector" }     wait for a visible match (larger than 1 px)
//   { eval: "js expression" }       run in the page; window.__kairosDemo is available

/** Lane 3 folds each card's agents under a toggle; open the closed ones first. */
// Agents always show under their task now; kept as a no-op step so scenarios read the same.
const showAgents = { eval: "true" };
/** The task plan, switched from the rendered view to the editor. */
const editPlan = [{ click: ".fq-card .task-title" }, { clickText: "Files" }, { clickText: "plan.md" }, { clickText: "Source" }, { waitFor: ".cm-content" }];
/** An agent changes the same file the editor holds with unsaved text. */
const changeOnDisk = `window.__kairosDemo.daemon.writeExternal({ kind: "task", task_id: window.__kairosDemo.ids.tasks.workbench }, "plan.md", "# Rewritten by an agent\\n")`;

/** Lane 9: open the working agent, then Review mode, which leads with its Changes panel. */
const reviewWorking = [showAgents, { agent: "working" }, { waitFor: ".xterm-screen" }, { clickText: "Review" }, { waitFor: ".review-row" }];
const reviewRow = (path) => `.review-row[title='${path}']`;
/** A click as a pointer sends it: pointerdown first, which a scripted click() leaves out. */
const pointerClick = (selector) => ({ eval: `(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" })); el.click(); })()` });
const wait = (ms) => ({ eval: `new Promise((r) => setTimeout(r, ${ms}))` });
const reviewRail = [showAgents, { agent: "done" }, { clickText: "Review" }, pointerClick("[aria-label='Task queue']"), { waitFor: ".shell-sidebar .fq-card" }, wait(400)]; // the rail scrolls to the selected task
/** Throws in the page, which fails the scenario, unless a narrow window's floating rail closed. */
const railClosedWhenNarrow = { eval: `(() => { if (window.innerWidth < 1000 && document.querySelector(".shell-sidebar")) throw new Error("the floating rail stayed open"); })()` };
/** KAI-091 lane 10: Cmd+K (Ctrl+K off macOS, as in the Linux container) through the app's one capture-phase keydown listener. */
const openPalette = [{ eval: "(() => { const mac = /Mac/.test(navigator.platform); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', metaKey: mac, ctrlKey: !mac, bubbles: true, cancelable: true })); })()" }, { waitFor: ".cmd-palette" }];

/** ⌘F (Ctrl+F off macOS) from the page body: the rail's search opens, and the rail first when Review hid it. */
const findInRail = [{ eval: "(() => { const mac = /Mac/.test(navigator.platform); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', metaKey: mac, ctrlKey: !mac, bubbles: true, cancelable: true })); })()" }, { waitFor: ".fq-search input:focus" }];

/** KAI-130 QChat port: the rail's QChat tab, the side panel, and the selected task's chat. */
// Screenshots start with the tour dismissed (`tour=0`); this closes it if a scenario shows it anyway.
const skipTour = { clickAll: ".tour-skip" };
const openSettings = { click: "[aria-label='Settings']" };
/** Queue chat is an experimental feature: turn it on in Settings › General, then open it from the rail's List options menu. */
const experimental = [openSettings, { clickText: "General" }, { eval: "[...document.querySelectorAll('label')].find((l) => l.textContent.trim() === 'Show experimental features').click()" }, { click: ".ui-page-back" }];
/** Radix menus open on pointerdown, which a scripted click() does not send. */
const openMenu = (label) => ({ eval: `document.querySelector("[aria-label='${label}']").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }))` });
const openMenuAt = (selector) => ({ eval: `document.querySelector(${JSON.stringify(selector)}).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }))` });
/** In New task: opens the agent menu, or picks a provider there, or opens one of its submenus. */
const agentMenu = [openMenuAt("[aria-label^='Agent: ']"), { waitFor: "[role=menu]" }];
const agentSubmenu = (label) => [{ clickText: label }, { waitFor: "[role=menuitemradio]" }];
const pickProvider = (label) => [...agentMenu, ...agentSubmenu("Agent"), { clickText: label }, { eval: "new Promise((r) => setTimeout(r, 300))" }];
/** The first task's details, through its ⋯ menu. */
const openDetails = [openMenuAt("[aria-label^='Task options for']"), { clickText: "View details" }, { waitFor: ".fq-detail-agent" }];
const openQChat = [openMenu("List options"), { clickText: "Queue chat" }];
const qchatTab = [skipTour, ...experimental, ...openQChat, { waitFor: ".qchat-msg" }];
/** KAI-231: dock Queue chat on the right in Settings, then open it beside the queue from the List options menu. */
const qchatSide = [skipTour, ...experimental, openSettings, { clickText: "Automation" }, { click: "[aria-label='Queue chat position'] [role=radio]:nth-child(2)" }, { click: ".ui-page-back" },
  ...openQChat, { waitFor: ".qchat-side .qchat-msg" }];
/** KAI-295: Settings › Automation › Clean up tasks, then the report in view. */
const cleanerRun = [skipTour, openSettings, { clickText: "Automation" }, { clickText: "Clean up tasks" }, { waitFor: "[aria-label='Archive KAI-094']" }, { eval: "document.querySelector(\"[aria-label='Task cleaner']\").scrollIntoView({ block: 'center' })" }, { eval: "document.activeElement?.blur()" }];
/** KAI-295: a task's key and title in the cleaner's report show it in the sidebar. */
const openRow = (key) => ({ eval: `[...document.querySelectorAll(".settings-cleaner-open")].find((b) => b.querySelector("strong")?.textContent === ${JSON.stringify(key)}).click()` });
/** Fails the scenario unless the sidebar shows this task's card while Settings stays open. */
const shownInRail = (alias) => ({ eval: `(() => { const id = window.__kairosDemo.ids.tasks.${alias}; const card = document.querySelector('.queue-rail [data-task-id="' + id + '"]'); const box = card?.getBoundingClientRect();
  if (!box || box.height < 1 || box.top < 0 || box.top > innerHeight) throw new Error("${alias} is not shown in the sidebar"); if (!document.querySelector(".settings-page")) throw new Error("Settings closed"); })()` });
/** KAI-295: the order the Provider order card shows, checked. */
const orderIs = (...names) => ({ eval: `(() => { const shown = [...document.querySelectorAll(".settings-provider-order li:not(.off) .ui-check-label")].map((s) => s.textContent).join(" "); if (shown !== ${JSON.stringify(names.map((n, i) => `${i + 1}. ${n}`).join(" "))}) throw new Error("order is " + shown); })()` });
const providerCard = [skipTour, openSettings, { clickText: "Automation" }, { waitFor: ".settings-provider-order" }, { eval: "document.querySelector('.settings-provider-order').scrollIntoView({ block: 'center' })" }, { eval: "document.activeElement?.blur()" }, orderIs("Claude", "Codex", "Copilot")];
const row = (provider) => `.settings-provider-order [data-provider=${provider}]`;

/** KAI-154: QChat opens on the Orchestrator; the App assistant's tabs are one switch away. */
const assistantMode = [{ click: ".qchat-mode.assistant" }, { waitFor: ".qchat-tabs" }];
const taskChat = [skipTour, ...experimental, showAgents, { agent: "working" }, openMenu("View options"), { clickText: "Task details" }, { waitFor: ".inspector-tabs" }, { click: ".inspector-tabs [role=radio]:nth-child(2)" }, { waitFor: ".inspector-chat .qchat-msg" }];

/** KAI-241: Review with no task picked: the project's main branch, worktree and docs, and the title's search. */
const pressTab = (title) => ({ eval: `(() => { const tab = [...document.querySelectorAll(".dv-tab")].find((el) => el.textContent.trim() === ${JSON.stringify(title)}); for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) tab.dispatchEvent(new (type.startsWith("pointer") ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, button: 0 })); })()` });
const projectView = [skipTour, { clickText: "Review" }, { waitFor: "[aria-label='To pull']" }];

/** KAI-240: fill the demo project's and tasks' data.md past the demo's limit, so the full notice shows. */
const fillData = { eval: `(() => { const { daemon, ids } = window.__kairosDemo; const text = "# data\\n\\n" + Array.from({ length: 125 }, (_, i) => "- Demo entry " + i + ": heavy jobs run one at a time through the queue.").join("\\n") + "\\n";
  for (const id of Object.values(ids.projects)) daemon.writeExternal({ kind: "project", project_id: id }, "data.md", text);
  for (const id of Object.values(ids.tasks)) daemon.writeExternal({ kind: "task", task_id: id }, "data.md", text); })()` };

export const SCENARIOS = [
  { name: "data-full-project", query: { fresh: 1 }, steps: [fillData, ...projectView, pressTab("Docs"), { waitFor: ".files-docs .data-full-notice" }, { clickText: "data.md" }, { waitFor: ".files-editor .data-full-notice" }] },
  { name: "data-full-task", query: { fresh: 1 }, steps: [fillData, skipTour, { click: ".fq-card .task-title" }, { clickText: "Files" }, { clickText: "data.md" }, { waitFor: ".files-editor .data-full-notice" }] },
  { name: "data-full-settings", query: { fresh: 1 }, steps: [fillData, skipTour, openSettings, { waitFor: ".data-full-notice" }] },
  { name: "review-project", query: { fresh: 1 }, needs: "step", steps: projectView },
  { name: "review-project-worktree", query: { fresh: 1 }, needs: "step", steps: [...projectView, pressTab("Worktree"), { waitFor: ".files-tree-row" }] },
  { name: "review-project-docs", query: { fresh: 1 }, needs: "step", steps: [...projectView, pressTab("Docs"), { waitFor: ".files-docs .files-tree-row" }, { click: ".files-docs .files-tree-row" }, { eval: "new Promise((r) => setTimeout(r, 800))" }] },
  { name: "review-search", query: { fresh: 1 }, needs: "step", steps: [...projectView, { click: ".task-badge" }, { waitFor: ".scope-option" }, { type: "kai" }] },
  { name: "review-search-light", query: { fresh: 1 }, colorScheme: "light", needs: "step", steps: [...projectView, { click: ".task-badge" }, { waitFor: ".scope-option" }] },
  { name: "supervise", query: {} },
  // KAI-231: Settings › Appearance › Task appearance › Style.
  { name: "appearance", query: {}, needs: "step", steps: [skipTour, openSettings, { clickText: "Appearance" }, { waitFor: "[aria-label='Theme']" }] },
  { name: "agent-working", query: { agent: "working" }, steps: [showAgents, { agent: "working" }, { waitFor: ".xterm-screen" }] },
  { name: "agent-approval", query: {}, steps: [showAgents, { agent: "approval" }, { waitFor: ".xterm-screen" }] },
  { name: "agent-blocked", query: {}, steps: [showAgents, { agent: "blocked" }, { waitFor: ".xterm-screen" }] },
  { name: "agent-done", query: {}, steps: [showAgents, { agent: "done" }, { waitFor: ".xterm-screen" }] },
  { name: "terminal-typing", query: {}, steps: [showAgents, { agent: "idle" }, { waitFor: ".xterm-screen" }, { eval: "new Promise((r) => setTimeout(r, 400))" },
    { click: ".xterm-helper-textarea" }, { eval: "document.querySelector('.xterm-helper-textarea').focus()" }, { type: "git status" }, { press: "Enter" }] },
  { name: "supervise-light", query: {}, colorScheme: "light" },
  { name: "agent-light", query: { agent: "working" }, colorScheme: "light", steps: [showAgents, { agent: "working" }, { waitFor: ".xterm-screen" }] },
  { name: "task-plan", query: {}, needs: "step", steps: [{ click: ".fq-card .task-title" }, { clickText: "Files" }, { clickText: "plan.md" }] },
  { name: "plan-and-terminal", query: {}, needs: "step", steps: [{ agent: "working" }, { clickText: "Files" }, { clickText: "plan.md" }] },
  { name: "task-context-files", query: {}, needs: "step", steps: [{ click: ".fq-card .task-title" }, { clickText: "Files" }] },
  { name: "new-task", query: {}, needs: "step", steps: [{ click: ".fq-tab-add" }, { waitFor: "[aria-label='Task prompt']" }] },
  { name: "new-task-agent-menu", query: {}, needs: "step", steps: [{ click: ".fq-tab-add" }, { waitFor: "[aria-label='Task prompt']" }, ...pickProvider("OpenRouter"), ...agentMenu] },
  { name: "new-task-models", query: {}, needs: "step", colorScheme: "light", steps: [{ click: ".fq-tab-add" }, { waitFor: "[aria-label='Task prompt']" }, ...pickProvider("OpenCode"), ...agentMenu, ...agentSubmenu("Model")] },
  { name: "new-task-permissions", query: {}, needs: "step", steps: [{ click: ".fq-tab-add" }, { waitFor: "[aria-label='Task prompt']" }, ...agentMenu, ...agentSubmenu("Permissions")] },
  { name: "new-project", query: {}, needs: "step", steps: [openMenuAt(".fq-project-name"), { clickText: "New project…" }, { waitFor: "[role=dialog]" }] },
  { name: "completed-tab", query: {}, needs: "step", steps: [openMenu("List options"), { clickText: "Completed" }] },
  { name: "file-source", query: {}, needs: "step", steps: [{ click: ".fq-card .task-title" }, { clickText: "Files" }, { clickText: "context.json" }, { waitFor: ".cm-content" }] },
  { name: "editor", query: {}, needs: "step", steps: editPlan },
  { name: "editor-conflict", query: {}, needs: "step", steps: [...editPlan, { click: ".cm-content" }, { eval: "document.querySelector('.cm-content').focus()" },
    { type: "Unsaved note. " }, { eval: changeOnDisk }, { waitFor: "[role=alert]" }] },
  { name: "review-mode", query: {}, needs: "step", steps: [showAgents, { agent: "done" }, { clickText: "Review" }] }, // KAI-122: Review hides the rail, so select first.
  // Review's rail, opened from the toolbar: beside the work on a wide window, over it on a narrow one,
  // where a pointer pick or Escape closes it again (rail-visibility.ts railFloatsIn).
  { name: "review-rail", query: {}, needs: "step", steps: reviewRail },
  { name: "review-rail-light", query: {}, colorScheme: "light", needs: "step", steps: reviewRail },
  // A floating rail takes no width, so opening it leaves the task details open beside the work.
  { name: "review-rail-details", query: {}, needs: "step", steps: [showAgents, { agent: "done" }, { clickText: "Review" }, openMenu("View options"), { clickText: "Task details" }, { waitFor: ".inspector" },
    pointerClick("[aria-label='Task queue']"), { waitFor: ".shell-sidebar .fq-card" }, wait(400),
    { eval: `(() => { if (window.innerWidth < 1000 && !document.querySelector(".inspector")) throw new Error("opening the floating rail closed the task details"); })()` }] },
  { name: "review-rail-pick", query: {}, needs: "step", steps: [...reviewRail, pointerClick(".shell-sidebar .fq-card:last-of-type:not(.selected) .fq-card-head"), wait(300), railClosedWhenNarrow] },
  // A control in a card (its ⋯ menu, New agent) is not a pick: the floating rail stays open under it.
  { name: "review-rail-menu", query: {}, needs: "step", steps: [...reviewRail, pointerClick(".shell-sidebar .fq-card.selected .fq-more"), wait(300), { waitFor: "[role=menu]" },
    { eval: `(() => { if (window.innerWidth < 1000 && !document.querySelector(".shell-sidebar.floating")) throw new Error("the floating rail closed under its menu"); })()` }] },
  { name: "review-rail-escape", query: {}, needs: "step", steps: [...reviewRail, { eval: `window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))` }, wait(300), railClosedWhenNarrow] },
  // The Prototype tab shows only with a canvas, and the demo has none, so the scenario uses ⌘3 / Ctrl+3.
  { name: "prototype-mode", query: {}, needs: "step", steps: [{ eval: "{ const mac = /Mac/.test(navigator.platform); document.dispatchEvent(new KeyboardEvent('keydown', { key: '3', code: 'Digit3', metaKey: mac, ctrlKey: !mac, bubbles: true })); }" }, { clickText: "Prototype" }] },
  // KAI-091 lane 9: Review mode on the working agent's worktree (demo-fixtures WORKING_REVIEW_CHANGES).
  { name: "review-changes", query: {}, needs: "step", steps: reviewWorking },
  { name: "review-diff", query: {}, needs: "step", steps: [...reviewWorking, { click: reviewRow("apps/desktop/src/renderer/queue/TaskCard.tsx") }, { waitFor: ".review-diff .cm-content" }] },
  { name: "review-diff-unified", query: {}, needs: "step", steps: [{ eval: `localStorage.setItem("kairos.review.diffLayout", "unified")` }, ...reviewWorking, { click: reviewRow("apps/desktop/src/renderer/queue/TaskCard.tsx") }, { waitFor: ".review-merge-unified .cm-content" }] },
  { name: "review-rename", query: {}, needs: "step", steps: [...reviewWorking, { click: ".review-row.status-renamed" }, { waitFor: ".review-diff .cm-content" }] },
  { name: "rail-search-key", query: {}, needs: "step", steps: findInRail },
  { name: "rail-search-review", query: {}, needs: "step", steps: [...reviewWorking, { eval: "document.activeElement?.blur()" }, ...findInRail] },
  { name: "review-binary", query: {}, needs: "step", steps: [...reviewWorking, { click: reviewRow("apps/desktop/assets/icon.png") }, { waitFor: ".review-diff .review-notice" }] },
  { name: "review-light", query: {}, needs: "step", colorScheme: "light", steps: [...reviewWorking, { click: reviewRow("apps/desktop/src/renderer/queue/TaskCard.tsx") }, { waitFor: ".review-diff .cm-content" }] },
  { name: "review-entry", query: {}, needs: "step", steps: [...openDetails, { eval: "document.querySelector('.fq-detail-agent:last-of-type').scrollIntoView({ block: 'center' })" }] },
  { name: "review-from-details", query: {}, needs: "step", steps: [...openDetails, { clickText: "Review changes" }, { waitFor: ".review-row" }] },
  { name: "agent-names", query: {}, steps: [showAgents, { waitFor: ".fq-agent" }] },
  { name: "command-palette", query: {}, needs: "step", steps: openPalette },
  { name: "palette-search", query: {}, needs: "step", steps: [...openPalette, { type: "rev" }, { waitFor: ".cmd-item.selected" }] },
  { name: "palette-agents", query: {}, needs: "step", steps: [...openPalette, { type: "queue" }, { waitFor: ".cmd-agent" }] },
  { name: "palette-over-terminal", query: {}, needs: "step", steps: [showAgents, { agent: "working" }, { waitFor: ".xterm-screen" }, { eval: "document.querySelector('.xterm-helper-textarea').focus()" }, ...openPalette, { type: "plan" }] },
  { name: "qchat-tab", query: {}, needs: "step", steps: qchatTab },
  // Opened from the menu, the chat's composer takes the keyboard; Back gives it to the queue.
  { name: "qchat-focus", query: {}, needs: "step", steps: [...qchatTab, { eval: `(async () => {
      const pause = () => new Promise((r) => setTimeout(r, 600));
      await pause();
      if (!document.activeElement?.matches(".qchat-composer textarea")) throw new Error("the composer has no focus: " + document.activeElement?.tagName);
      document.querySelector(".fq-back").click();
      await pause();
      if (!document.querySelector(".queue-rail").contains(document.activeElement)) throw new Error("Back lost the focus"); })()` }] },
  { name: "qchat-orchestrator", query: {}, needs: "step", steps: [...qchatTab, { waitFor: ".qchat-live-lines" }, { waitFor: ".qchat-needs-line" }] },
  { name: "qchat-all", query: { allproject: "1" }, needs: "step", steps: [...qchatTab, { waitFor: ".qchat-projects" }] },
  { name: "qchat-project", query: { allproject: "1" }, needs: "step", steps: [...qchatTab, { waitFor: ".qchat-projects" }, { click: ".qchat-project" }, { waitFor: ".qchat-scope.covers .fq-link" }, { waitFor: ".qchat-live-lines" }] },
  { name: "qchat-other-project", query: { allproject: "1" }, needs: "step", steps: [...qchatTab, { waitFor: ".qchat-projects" }, { click: ".qchat-project:nth-child(2)" }, { waitFor: ".qchat-empty" }] },
  { name: "qchat-orchestrator-light", query: {}, needs: "step", colorScheme: "light", steps: [...qchatTab, { waitFor: ".qchat-live-lines" }] },
  { name: "qchat-responding", query: {}, needs: "step", steps: [...qchatTab, ...assistantMode, { click: ".qchat-composer textarea" }, { eval: "document.querySelector('.qchat-composer textarea').focus()" }, { type: "What goes first now?" }, { press: "Enter" }, { waitFor: ".qchat-live" }] },
  { name: "qchat-new-tab", query: {}, needs: "step", steps: [...qchatTab, ...assistantMode, { click: ".qchat-tab-add" }, { waitFor: ".qchat-empty" }] },
  { name: "qchat-side", query: {}, needs: "step", steps: qchatSide },
  // KAI-165: with the Orchestrator's chat open beside Supervise, the pane its running turn looks at wears its color.
  { name: "supervise-orchestrator-looking", query: {}, needs: "step", steps: [...qchatSide, { waitFor: ".sv-tile:has(.sv-orchestrator)" }] },
  { name: "qchat-task", query: {}, needs: "step", steps: taskChat },
  { name: "qchat-light", query: {}, needs: "step", colorScheme: "light", steps: qchatSide },
  // KAI-295: Settings › Task cleaner: the report after a run, then after one Archive and one Undo.
  { name: "task-cleaner-report", query: {}, steps: cleanerRun },
  { name: "task-cleaner-decided", query: {}, steps: [...cleanerRun, { click: "[aria-label='Archive KAI-094']" }, { eval: "document.querySelector('.settings-cleaner-group summary').click()" },
    { waitFor: "[aria-label='Undo archiving KAI-094']" }, { click: "[aria-label='Undo archiving KAI-210']" }, { click: "[aria-label='Keep FOC-164']" }] },
  // Complete closes the task; its name shows it under Completed, Undo gives the old status back.
  { name: "task-cleaner-completed", query: {}, steps: [...cleanerRun, { click: "[aria-label='Complete KAI-094']" }, { clickText: "Completed (1)" }, { waitFor: "[aria-label='Undo completing KAI-094']" }, openRow("KAI-094"), shownInRail("release")] },
  { name: "task-cleaner-reopened", query: {}, steps: [...cleanerRun, { click: "[aria-label='Complete KAI-094']" }, { clickText: "Completed (1)" }, { click: "[aria-label='Undo completing KAI-094']" }, { waitFor: "[aria-label='Complete KAI-094']" }] },
  { name: "task-cleaner-other-project", query: {}, steps: [...cleanerRun, openRow("FOC-164"), shownInRail("network")] },
  { name: "provider-order-dragging", query: {}, steps: [...providerCard, { drag: row("copilot"), by: -92, hold: true }, { waitFor: ".settings-provider-order .held" }] },
  { name: "provider-order-dropped", query: {}, steps: [...providerCard, { drag: row("copilot"), by: -92 }, orderIs("Copilot", "Claude", "Codex"),
    // A drag back to its place and a plain click on a row's name: the first saves nothing, the second unticks.
    { drag: row("claude"), by: 8 }, orderIs("Copilot", "Claude", "Codex"), { click: `${row("codex")} .ui-check-label` }, orderIs("Copilot", "Claude")] },
  { name: "agent-settings", query: {}, needs: "step", steps: [skipTour, openSettings, { eval: "[...document.querySelectorAll('.settings-page [role=tab]')].find((t) => t.textContent.trim() === 'Agents').click()" }, { waitFor: ".settings-field > output" }, { eval: "document.querySelector('.settings-field > output').scrollIntoView({ block: 'center' })" }] },
  { name: "qchat-settings", query: {}, needs: "step", steps: [skipTour, ...experimental, openSettings, { clickText: "Automation" }, { waitFor: ".settings-qchat-clear" }, { eval: "document.querySelector('[aria-label=\"Queue chat\"]').scrollIntoView({ block: 'start' })" },
    // A scripted click leaves the tab with a keyboard focus ring that a mouse click would not.
    { eval: "document.activeElement?.blur()" }] },
  /** Settings › Automation with Experimental off: no Queue chat, steward, or contracts. */
  { name: "automation", query: {}, needs: "step", steps: [skipTour, openSettings, { clickText: "Automation" }, { waitFor: "[aria-label='Agent status']" }] },

  { name: "host-attention", query: { host: "1" } },
  { name: "empty", query: { empty: "1" } },
  { name: "start-work", query: { idle: "1" }, steps: [skipTour] },
  // A lost connection reloads the list; the half-written task stays in the composer, with the keyboard in it.
  { name: "start-work-reconnect", query: { idle: "1" }, steps: [skipTour, { waitFor: "[aria-label='Task prompt']" }, { eval: "document.querySelector(\"[aria-label='Task prompt']\").focus()" }, { type: "Fix the flaky login test." },
    { eval: `(async () => { const box = document.querySelector("[aria-label='Task prompt']"); window.__kairosDemo.daemon.dropControlConnections(); await new Promise((r) => setTimeout(r, 3000));
      const now = document.querySelector("[aria-label='Task prompt']"); if (now !== box) throw new Error("the composer was replaced"); if (now.value !== "Fix the flaky login test.") throw new Error("the prompt is " + now.value);
      if (document.activeElement !== now) throw new Error("the composer lost the keyboard"); })()` }] },
  { name: "task-card-menu", query: {}, steps: [skipTour, { eval: `(() => { const head = document.querySelector(".fq-card-head .task-title"); const at = head.getBoundingClientRect();
      head.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: at.left + 8, clientY: at.top + 8 })); })()` }, { waitFor: "[data-slot=menu]" }] },
  { name: "agent-scope-edit", query: {}, steps: [skipTour, { agent: "working" }, { eval: `(() => { const row = document.querySelector(".fq-agent.selected .agent-title"); const at = row.getBoundingClientRect();
      row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: at.left + 8, clientY: at.top + 8 })); })()` }, { clickText: "Edit scope…" }, { waitFor: "[aria-label='Agent scope']" }] },
  { name: "daemon-failed", query: { daemon: "failed" } },
  // KAI-203: a status-bar provider's usage details, rising from the bar.
  { name: "usage-details", query: { providers: "1" }, needs: "step", steps: [skipTour, { click: ".usage-meters > .usage-meters-inner .usage-provider[data-provider=kimi]" }, { waitFor: ".usage-details" }] },
  { name: "usage-details-light", query: { providers: "1" }, needs: "step", colorScheme: "light", steps: [skipTour, { click: ".usage-meters > .usage-meters-inner .usage-provider[data-provider=claude]" }, { waitFor: ".usage-details" }] },
  { name: "usage-copilot", query: { providers: "1", allUsage: "1" }, needs: "step", steps: [skipTour, { click: ".usage-meters > .usage-meters-inner .usage-provider[data-provider=copilot]" }, { waitFor: ".usage-details" }] },
  // No agents, so every signed-in provider shows, Antigravity included.
  { name: "usage-antigravity", query: { empty: "1", allUsage: "1" }, needs: "step", steps: [skipTour, { click: ".usage-meters > .usage-meters-inner .usage-provider[data-provider=antigravity]" }, { waitFor: ".usage-details" }] },
  // KAI-195: Settings › Updates says whether a drain is needed; the pill opens it, and Drain now asks first.
  { name: "updates-none", query: {}, needs: "step", steps: [skipTour, openSettings, { waitFor: ".updates-state.none" }] },
  { name: "updates-pill", query: { drain: "1" }, needs: "step", steps: [skipTour, { waitFor: ".updates-pill" }] },
  { name: "updates-needed", query: { drain: "1" }, needs: "step", steps: [skipTour, { click: ".updates-pill" }, { waitFor: ".updates-state.needed" }] },
  { name: "updates-needed-light", query: { drain: "1" }, needs: "step", colorScheme: "light", steps: [skipTour, { click: ".updates-pill" }, { waitFor: ".updates-state.needed" }] },
  { name: "updates-confirm", query: { drain: "1" }, needs: "step", steps: [skipTour, { click: ".updates-pill" }, { click: ".updates-drain" }, { waitFor: ".updates-confirm" }] },
  { name: "updates-waiting", query: { drain: "1", builds: "1" }, needs: "step", steps: [skipTour, { click: ".updates-pill" }, { click: ".updates-drain" }, { click: ".updates-confirm [data-variant=danger]" }, { waitFor: ".updates-state.waiting" }] },
  { name: "updates-running", query: { drain: "1" }, needs: "step", steps: [skipTour, { click: ".updates-pill" }, { click: ".updates-drain" }, { click: ".updates-confirm [data-variant=danger]" }, { waitFor: ".updates-state.running" }] },
];

/** The phone build (mobile/MobileShell.tsx) at an iPhone's width: Tasks, an agent, its sessions and Orchestrator, Review, Plans, Schedule, Settings. */
// The working screens draw as a phone paired with Operate access; Settings, which says whether the
// phone is paired, draws as the demo is: not paired.
const phone = { layout: "mobile", paired: "1" };
const phoneSettings = { layout: "mobile" };
const PHONE_WIDTH = 390;
const phoneAgent = [{ agent: "approval" }, { waitFor: ".m-agent-screen" }];
SCENARIOS.push(
  { name: "phone-tasks", query: phone, width: PHONE_WIDTH, needs: "step", steps: [{ waitFor: ".m-shell" }] },
  { name: "phone-tasks-light", query: phone, width: PHONE_WIDTH, colorScheme: "light", needs: "step", steps: [{ waitFor: ".m-shell" }] },
  { name: "phone-agent", query: phone, width: PHONE_WIDTH, needs: "step", steps: phoneAgent },
  { name: "phone-agent-light", query: phone, width: PHONE_WIDTH, colorScheme: "light", needs: "step", steps: phoneAgent },
  { name: "phone-sessions", query: phone, width: PHONE_WIDTH, needs: "step", steps: [...phoneAgent, { click: "[aria-label='All sessions of this task']" }, { waitFor: "[data-testid=session-grid]" }] },
  { name: "phone-orchestrator", query: phone, width: PHONE_WIDTH, needs: "step", steps: [...phoneAgent, { click: "[aria-label='All sessions of this task']" }, { click: "[data-testid=grid-orchestrator]" }, { waitFor: "[data-testid=orchestrator-view]" }] },
  { name: "phone-review", query: phone, width: PHONE_WIDTH, needs: "step", steps: [{ waitFor: ".m-tabs" }, { clickText: "Review" }, { waitFor: ".m-review" }] },
  { name: "phone-plans", query: phone, width: PHONE_WIDTH, needs: "step", steps: [{ waitFor: ".m-tabs" }, { clickText: "Docs" }, { waitFor: "[aria-label='Library or outputs']" }] },
  { name: "phone-schedule", query: phone, width: PHONE_WIDTH, needs: "step", steps: [{ click: "[aria-label^='Schedule']" }, { waitFor: ".m-schedule" }] },
  // Too narrow for two menus side by side: the submenu opens under its row, inside the same menu.
  { name: "phone-new-task-permissions", query: phone, width: PHONE_WIDTH, needs: "step", steps: [{ clickText: "New task" }, { waitFor: "[aria-label='Task prompt']" }, ...agentMenu, ...agentSubmenu("Permissions"),
    { eval: "(() => { if (document.querySelectorAll('[role=menu]').length !== 1) throw new Error('the submenu opened beside its menu'); })()" }] },
  { name: "phone-settings", query: phoneSettings, width: PHONE_WIDTH, needs: "step", steps: [{ click: "[aria-label='Settings']" }, { waitFor: ".m-settings" }] },
  { name: "phone-settings-light", query: phoneSettings, width: PHONE_WIDTH, colorScheme: "light", needs: "step", steps: [{ click: "[aria-label='Settings']" }, { waitFor: ".m-settings" }] },
  // KAI-161: the Mac's other Settings tabs on the phone.
  ...["General", "Agents", "Appearance", "Automation"].map((tab) => ({ name: `phone-settings-${tab.toLowerCase()}`, query: phoneSettings, width: PHONE_WIDTH, needs: "step",
    steps: [{ click: "[aria-label='Settings']" }, { waitFor: ".m-settings" }, { clickText: tab }, { waitFor: `.m-settings [role=tab][data-state=active]` }, { eval: `(() => {
      const [strip, tab] = [".m-settings-tabs", ".m-settings [role=tab][data-state=active]"].map((at) => document.querySelector(at).getBoundingClientRect());
      if (tab.left < strip.left || tab.right > strip.right) throw new Error("the chosen tab is cut off");
      document.activeElement?.blur(); })()` }] })),
  { name: "phone-settings-analytics", query: phoneSettings, width: PHONE_WIDTH, needs: "step",
    steps: [{ click: "[aria-label='Settings']" }, { waitFor: ".m-settings" }, { clickText: "General" }, { clickText: "Token analytics" }, { waitFor: ".analytics-page" }] },
);

/** The task map's views, opened with the toolbar's Process button (KAI-325); the capacity panel, turned on in Settings › Appearance. */
const openTaskMap = (view) => [skipTour, { click: ".toolbar-process" }, { waitFor: ".taskmap-page" }, { clickText: view }];
SCENARIOS.push(
  { name: "taskmap-tree", query: {}, needs: "step", steps: openTaskMap("Tree") },
  { name: "taskmap-board", query: {}, needs: "step", steps: [...openTaskMap("Board"), { waitFor: ".tm-card" }] },
  { name: "taskmap-board-light", query: {}, colorScheme: "light", needs: "step", steps: [...openTaskMap("Board"), { waitFor: ".tm-card" }] },
  { name: "taskmap-grid", query: {}, needs: "step", steps: [...openTaskMap("Grid"), { waitFor: ".tm-card" }] },
  { name: "capacity-panel", query: {}, needs: "step", steps: [skipTour, openSettings, { clickText: "Appearance" }, { eval: "[...document.querySelectorAll('label')].find((l) => l.textContent.trim() === 'Capacity panel').click()" }, { click: ".ui-page-back" }, { waitFor: ".capacity-panel" }] },
);

/**
 * Settings › Devices (KAI-193 L4) and Remote access (KAI-094). The demo daemon has no sync or
 * remote rows, so these answer them from test/devices-sync-fixtures.mjs and a healthy
 * remote.status before the screen reads them.
 */
const syncFixtures = await import("../../devices-sync-fixtures.mjs");
const remoteChecks = ["tailscale_installed", "daemon_running", "logged_in", "node_online", "magicdns", "https_certs", "not_tagged", "port_available", "funnel_off", "gateway_listening", "route_published", "route_reachable"];
const remoteStatus = (over = {}) => ({
  enabled: true, phase: "on", url: "https://mac.example-tailnet.ts.net:8443/", https_port: 8443, owner_only: true, keep_awake: false, ack_ct_notice: true,
  owner_login: "octo@example.com", checks: remoteChecks.map((id) => ({ id, state: "ok", summary: `${id.replaceAll("_", " ")} ok`, fix: null })),
  active_connections: 1, checked_at: new Date().toISOString(), ...over,
});
const devicesAnswers = (over = {}) => ({
  "sync.status": syncFixtures.STATUS, "sync.catalog": syncFixtures.CATALOG, "peer.list": syncFixtures.PEERS_REQUEST, "peer.github": { github: syncFixtures.GITHUB_IN },
  "device.list": syncFixtures.DEVICES, "sync.files.conflicts": syncFixtures.CONFLICTS, "remote.status": remoteStatus(), ...over,
});
const answerRows = (answers) => ({ eval: `(() => { const ksp = window.__kairosDemo.bridge.ksp; const rows = ${JSON.stringify(answers)}; const call = ksp.call; ksp.call = (type, body) => type in rows ? Promise.resolve(structuredClone(rows[type])) : call(type, body); })()` });
const openDevices = (answers) => [skipTour, answerRows(answers), openSettings, { clickText: "Devices" }, { waitFor: ".ds-matrix" }];
// KAI-343: another device's updates, answered through owner.request.
const owedRestart = { available: true, note: null, repository: "/r", target: "f".repeat(40), last_drain: { commit: "a".repeat(40), finished: "2026-12-15T02:38:42.847Z" }, drain_owed: true,
  commits: [{ sha: "b".repeat(40), subject: "Keep a project's archive in cold storage", tasks: [], reasons: ["migrations"] }, { sha: "c".repeat(40), subject: "Flush terminal output before a restart", tasks: [], reasons: ["services/kairos-pty"] }], job: { running: false, log: null }, checked_at: "2026-12-21T22:03:52.796Z" };
const openUpdates = [...openDevices(devicesAnswers({ "owner.request": owedRestart })), { eval: "[...document.querySelectorAll('.ds-actions button')].filter((b) => b.textContent === 'Updates…').at(-1).click()" }, { waitFor: ".updates-device .updates-commits" }];
const openRemote = (answers) => [...openDevices(answers), { clickText: "Open Remote access" }, { waitFor: ".remote-header" }];
const failedCheck = remoteChecks.map((id, i) => ({ id, state: i < 5 ? "ok" : i === 5 ? "fail" : "skipped", summary: i === 5 ? "HTTPS certificates are off for this tailnet" : `${id.replaceAll("_", " ")}`,
  fix: i === 5 ? { kind: "open_url", label: "Open DNS settings", value: "https://login.tailscale.com/admin/dns" } : null }));
SCENARIOS.push(
  { name: "devices-sync", query: { fresh: 1 }, needs: "step", steps: openDevices(devicesAnswers()) },
  { name: "devices-sync-light", query: { fresh: 1 }, colorScheme: "light", needs: "step", steps: openDevices(devicesAnswers()) },
  { name: "devices-sync-detail", query: { fresh: 1 }, needs: "step", steps: [...openDevices(devicesAnswers()), { clickText: "Thesis" }, { waitFor: ".ds-detail" }, { eval: "document.querySelector('.ds-detail').scrollIntoView({ block: 'start' })" }] },
  { name: "devices-sync-approve", query: { fresh: 1 }, needs: "step", steps: [...openDevices(devicesAnswers()), { click: ".ds-join [data-slot=button]" }, { waitFor: ".ds-code" }] },
  { name: "devices-sync-updates", query: { fresh: 1 }, needs: "step", steps: openUpdates },
  { name: "devices-sync-updates-confirm", query: { fresh: 1 }, colorScheme: "light", needs: "step", steps: [...openUpdates, { clickText: "Restart Kairos…" }, { waitFor: ".updates-confirm" }] },
  { name: "remote-panel", query: { fresh: 1 }, needs: "step", steps: openRemote(devicesAnswers()) },
  { name: "remote-panel-attention", query: { fresh: 1 }, needs: "step", steps: [...openRemote(devicesAnswers({ "remote.status": remoteStatus({ phase: "degraded", url: null, checks: failedCheck }) })), { click: ".remote-advanced > summary" }] },
  { name: "remote-pair", query: { fresh: 1 }, needs: "step", steps: [...openRemote(devicesAnswers()), { clickText: "Pair a device" }, { waitFor: "[aria-label='Access']" }] },
  { name: "remote-pair-light", query: { fresh: 1 }, colorScheme: "light", needs: "step", steps: [...openRemote(devicesAnswers()), { clickText: "Pair a device" }, { waitFor: "[aria-label='Access']" }] },
);

/**
 * Process › Dev plan (KAI-110 lane 4, KAI-325), opened with the Process shortcut. The demo daemon has no development
 * rows, so these answer development.* with a Planning-phase process: one reviewed document, one
 * written, one missing, two linked tasks and one unlinked, and contracts in two states.
 */
const { defaultDevelopmentProcess } = await import("@kairos/domain/development");
const processAt = (over = {}) => {
  const now = new Date().toISOString();
  const process = { ...defaultDevelopmentProcess(now), enabled: true, planningGuidelines: true,
    steps: { concept: { status: "accepted", updatedAt: now, source: "human", checkedArtifacts: ["concept.md"] }, research: { status: "inProgress", updatedAt: now, source: "tasks", checkedArtifacts: [], note: "Linked from KAI-2" } },
    links: { "KAI-1": { phase: "planning", step: "concept", source: "human", updatedAt: now }, "KAI-2": { phase: "planning", step: "research", source: "human", updatedAt: now } },
    dependencies: { "KAI-2": ["KAI-1"] }, ...over };
  return {
    process, project_dir: "/projects/kairos", module_files: [],
    artifacts: [
      { artifact: "concept.md", file: "concept.md", step_id: "concept", exists: true, checked: true },
      { artifact: "research.md", file: "research.md", step_id: "research", exists: true, checked: false },
      { artifact: "design.md", file: "design.md", step_id: "research", exists: false, checked: false },
    ],
    tickets: [
      { id: "KAI-1", title: "Write the concept", summary: "", status: "resolved", isOpen: false },
      { id: "KAI-2", title: "Survey terminal multiplexers", summary: "", status: "in-progress", isOpen: true },
      { id: "KAI-3", title: "Pick the license", summary: "", status: "backlog", isOpen: true },
    ],
  };
};
const contractsAnswer = { contracts: [
  { role: "engineering", file: "/projects/kairos/agent-contract.md", draft_file: "/projects/kairos/agent-contract.draft.md", has_draft: false, file_exists: true, state: "live", lint: [], signoff: { at: new Date().toISOString() } },
  { role: "orchestrator", file: "/projects/kairos/orchestration.md", draft_file: "/projects/kairos/orchestration.draft.md", has_draft: true, file_exists: false, state: "missing", lint: [] },
] };
const answerDevelopment = (get) => ({ eval: `(() => { const ksp = window.__kairosDemo.bridge.ksp; const get = ${JSON.stringify(get)}; const rows = { "development.contracts": ${JSON.stringify(contractsAnswer)}, "development.steward_state": { running: false }, "development.fq_projects": { projects: [] } }; const call = ksp.call; ksp.call = (type, body) => type === "development.get" ? Promise.resolve({ ...structuredClone(get), project_id: body.project_id }) : type in rows ? Promise.resolve(structuredClone(rows[type])) : call(type, body); })()` });
// The rail read development.get before the answers were in place, so Check again reads it again.
const openProcessView = [{ eval: "(() => { const mac = /Mac/.test(navigator.platform); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'D', code: 'KeyD', shiftKey: true, metaKey: mac, ctrlKey: !mac, bubbles: true, cancelable: true })); })()" },
  { waitFor: ".taskmap-page" }, { clickText: "Dev plan" }, { waitFor: ".dev-off-card" }, { clickText: "Check again" }];
SCENARIOS.push(
  { name: "process-view", query: {}, needs: "step", steps: [skipTour, ...experimental, answerDevelopment(processAt()), ...openProcessView, { waitFor: ".dev-timeline" }] },
  { name: "process-view-light", query: {}, colorScheme: "light", needs: "step", steps: [skipTour, ...experimental, answerDevelopment(processAt()), ...openProcessView, { waitFor: ".dev-timeline" }] },
  { name: "process-view-off", query: {}, needs: "step", steps: [skipTour, ...experimental, answerDevelopment(processAt({ enabled: false })), ...openProcessView, { waitFor: ".dev-off-card .dev-caption" }] },
  { name: "process-modules", query: {}, needs: "step", steps: [skipTour, ...experimental, answerDevelopment(processAt({ currentPhase: "implementation", moduleReviewOrder: "sequential",
    modules: [{ id: "m1", name: "Coordinator", file: "modules/m1.md", criteriaAccepted: false, implemented: true, qaAccepted: false }, { id: "m2", name: "PTY host", criteriaAccepted: false, implemented: false, qaAccepted: false }],
    links: { "KAI-2": { phase: "implementation", step: "build", moduleID: "m1", source: "human", updatedAt: new Date().toISOString() } } })), ...openProcessView, { waitFor: ".dev-modules-phase" }] },
);
