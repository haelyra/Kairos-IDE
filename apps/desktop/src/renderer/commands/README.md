# Kairos commands and keyboard contract

KAI-091 lane 10 implements the [master plan](../../../../../docs/technical-design-master-plan.md) M14 focus rules (decision B). A command registry owns the keyboard. A focused terminal receives every key except a small reserved set. Agent output and attention never move focus; only user actions do.

## Reserved shortcuts

These ten are the whole set. `CommandRegistry.register` throws on any other shortcut, so the set cannot grow without editing `keyboard.ts` and this table.

| Shortcut (macOS) | Command id | Does | Enabled when |
|---|---|---|---|
| ⌘K | `palette.toggle` | Opens or closes the command palette | No sheet (New Task, New Project) is open |
| ⌘1 | `mode.supervise` | Supervise work mode | No sheet and no palette is open |
| ⌘2 | `mode.review` | Review work mode | Same |
| ⌘3 | `mode.prototype` | Prototype work mode | Same |
| ⇧⌘N | `task.new` | New Task sheet for the selected project | Same, and a project is selected |
| ⌘J | `attention.next` | Shows the next agent that needs the user (then the next ready for review) in Supervise, alone and focused | No sheet and no palette is open |
| ⌘B | `rail.toggle` | Shows or hides the queue rail | No sheet and no palette is open |
| ⇧⌘D | `process.open` | Opens the Process page (KAI-325: task tree, board, grid, schedule, devices, dev plan) on its last tab, or closes it | No sheet and no palette is open |
| ⌘, | `settings.open` | Opens the Settings page over the workbench, the macOS convention (KAI-127). The palette lists it as "Settings…" | No sheet and no palette is open |
| ⌘W | `panel.close` | Closes the active panel (detaches; the agent keeps running) | A panel is active outside Supervise (its agents grid is the mode, not a pane), no sheet or palette is open, and keyboard focus is not in a terminal that holds the input lease. Always swallowed, even when disabled (see below) |

How routing works (`CommandHost.tsx`):

1. One `keydown` listener runs in the capture phase, before xterm, CodeMirror, or any input.
2. If the key is a reserved shortcut and its command is enabled, the command runs, and the event is stopped.
3. A reserved key whose command is disabled reaches the focused element, except ⌘W.
4. ⌘N is not reserved: it reaches the macOS menu, where File › New Window has it (`src-tauri/src/menu.rs`, KAI-330).
5. ⌘W is always stopped, and does nothing when disabled. A terminal never uses ⌘W, because xterm sends no Meta chords.
6. Any other key is never touched. Examples: Ctrl+C, Ctrl+W, Ctrl+K and ⌘V reach a focused terminal.
7. Keys during IME composition are never shortcuts. WKWebView sends the committing Enter with keyCode 229 and `isComposing` false, so both are checked. A key another handler already claimed (`defaultPrevented`) is left alone.

The ⌘W lease check reads what the frozen `TerminalView.tsx` renders (`focus.ts`). Focus inside a `.terminal-wrap` means a terminal has focus. Any `.notice` in it means the view does not plainly hold input: another client holds or took the lease, keystrokes were dropped, the session ended, or the stream has a gap or an error. Only a terminal with no notice holds the lease, and then ⌘W closes nothing.

On macOS a menu key equivalent acts before the webview sees the key, so Tauri's default Close Window (⌘W) closed the workbench, and with the last one the app. The menu bar (`src-tauri/src/menu.rs`) has Close Window only while a window that is not a workbench, such as the compact queue, is in front; there ⌘W closes that window. Once ⌘W has closed every pane, the current mode's button builds the mode's layout again.

## Component-local keys (not global, unchanged)

| Key | Where | Owner |
|---|---|---|
| ⌘S | Editor panel with focus: save | Lane 5 `files/EditorPanel.tsx` |
| ⇧⌘S | Agent pane with focus: "Status wrong?" marker | Frozen `AgentPane.tsx` (M15 section 6.2) |
| ⌘Enter | Task card summary editor: save | Lane 3 `queue/TaskCard.tsx` |
| ⌘F | Anywhere but a field or an editor: opens the task queue's search (an editor keeps ⌘F as its find) | `queue/QueueRail.tsx` |
| J / K, ↓ / ↑ | A task title in the rail has focus: select the next or previous task | `queue/QueueRail.tsx` |
| Return | A task title in the rail has focus: open its agents | `queue/QueueRail.tsx` |
| ⌘Return | New Task and New Agent prompts: launch. Return adds a line; an input method's Return never launches | `queue/Sheets.tsx` `sendsPrompt` |
| Escape | Closes the open sheet, menu, or palette | Each component |

## The palette

- ⌘K opens it over everything. The field takes focus only because the user asked. Closing returns focus to the element that had it, such as the terminal.
- It searches four kinds of rows. Commands run. Open panels come to the front. Agents open their terminal and are shown by title, falling back to the short ID. Tasks open their `plan.md`.
- Keys: type to filter (fuzzy, `fuzzy.ts`), ↑ and ↓ (or Ctrl+P and Ctrl+N) to move, Enter to run, Escape to close. Tab stays inside. Keys that belong to an IME composition are left to it (`paletteKey`).
- Rows: an empty query lists commands, open panels, agents, tasks, with disabled rows last in their own group.
- Rows are a snapshot taken when it opens, so the list never reshuffles under the cursor. Its commands act on the panel and focus the user left.

## Other platforms

Windows and Linux are deferred (project data: Mac first). There the primary modifier is Ctrl. Ctrl+K, Ctrl+W and Ctrl+B are also readline keys in a terminal, so those bindings need a decision before that port. Ctrl+J, a terminal's newline, already goes to a focused terminal there.
