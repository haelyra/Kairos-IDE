// KAI-299: the Chat view of an agent (Settings › Appearance › Agent view › Chat). It shows the turns
// terminal-chat.ts reads from the agent's terminal: the person's messages as bubbles, the agent's
// replies as reading text in the chosen font, size, and line spacing (chat-prefs.ts), never the
// commands it ran. Below them, the agent's working line, an open permission prompt as a warning
// Banner whose buttons answer it, and the composer: a TextArea with the Send button inside its
// corner, which becomes Stop while the agent works and nothing is typed. Return sends, Shift+Return
// adds a line. Sending goes through TerminalViewHandle.sendMessage (agent-message.ts), as the
// phone's prompt line. Built from the design system (ui/); chat.css only arranges it.
import { Fragment, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { ApprovalDialog } from "@kairos/domain/approval-dialog";
import { ArrowUpIcon, SquareIcon } from "lucide-react";
import { CopyButton } from "../CopyButton.js";
import type { EarlierState } from "../TerminalView.js";

import { chatText, type ChatEntry, type ChatLine, type ChatRun, type ChatTranscript } from "../terminal-chat.js";
import { composing } from "../commands/keyboard.js";
import { Banner, Button, IconButton, Spinner, TextArea, VisuallyHidden, cx } from "../ui/index.js";

const LIST_ITEM = /^([-*•◦▪‣]|\d{1,3}[.)])\s+/u;
/** The composer grows with its text up to this height, or this share of the view when that is less, then scrolls. */
const COMPOSER_MAX_PX = 200;
const COMPOSER_MAX_SHARE = 0.4;
/** Within this many pixels of the end, the log follows new text. */
const PIN_SLACK = 24;

function Runs(props: { runs: readonly ChatRun[] }): ReactNode {
  return props.runs.map((run, i) => {
    let node: ReactNode = run.text;
    if (run.code) node = <code>{node}</code>;
    if (run.italic) node = <em>{node}</em>;
    if (run.bold) node = <strong>{node}</strong>;
    return <Fragment key={i}>{node}</Fragment>;
  });
}

/** The runs of a list item without its marker. */
function withoutMarker(line: ChatLine, marker: string): ChatRun[] {
  let left = [...marker].length;
  const out: ChatRun[] = [];
  for (const run of line.runs) {
    if (left <= 0) { out.push(run); continue; }
    const cs = [...run.text];
    if (cs.length <= left) { left -= cs.length; continue; }
    out.push({ ...run, text: cs.slice(left).join("") });
    left = 0;
  }
  return out;
}

/** An agent's reply as paragraphs, list items, and monospace blocks (tables, code). */
export function ReplyBody(props: { lines: readonly ChatLine[] }): ReactNode {
  const out: ReactNode[] = [];
  const lines = props.lines;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (line.text.trim() === "") continue;
    if (line.mono) {
      const block: string[] = [];
      while (i < lines.length && lines[i]!.mono) { block.push(lines[i]!.text); i += 1; }
      i -= 1;
      // The block's shared indent is the terminal's layout, not part of the code.
      const lead = Math.min(...block.filter((t) => t.trim() !== "").map((t) => t.length - t.trimStart().length));
      out.push(<pre key={i}>{block.map((t) => t.slice(lead)).join("\n")}</pre>);
      continue;
    }
    const item = LIST_ITEM.exec(line.text);
    if (item !== null) {
      const mark = /^[-*•◦▪‣]$/u.test(item[1]!) ? "•" : item[1]!;
      out.push(
        <div key={i} className="chat-li" style={line.indent > 0 ? { marginLeft: `${line.indent * 0.5}em` } : undefined}>
          <span className="chat-li-mark" aria-hidden={mark === "•" || undefined}>{mark}</span>
          <span><Runs runs={withoutMarker(line, item[0])} /></span>
        </div>,
      );
      continue;
    }
    out.push(<p key={i} style={line.indent > 0 ? { marginLeft: `${line.indent * 0.5}em` } : undefined}><Runs runs={line.runs} /></p>);
  }
  return out;
}

/** An option label longer than this may be cut at a narrow width, so its button gets a tooltip. */
const LONG_OPTION = 28;

function Entry(props: { entry: ChatEntry; agentName: string; showName: boolean }) {
  const { entry } = props;
  if (entry.role === "user") return <div className="chat-user">{chatText(entry)}</div>;
  return (
    <div className="chat-agent">
      {/* The pane already names the agent; screen readers hear who speaks when the speaker changes. */}
      {props.showName ? <VisuallyHidden>{props.agentName}:</VisuallyHidden> : null}
      <ReplyBody lines={entry.lines} />
      <div className="chat-agent-tools"><CopyButton variant="ghost" size="sm" flush iconOnly text={chatText(entry)} /></div>
    </div>
  );
}

/** An open permission prompt: what the agent asks, in its own words, and the provider's answers under it. */
function Permission(props: { dialog: ApprovalDialog; agentName: string; canAnswer: boolean; onOption: (n: number) => void }) {
  const { dialog } = props;
  const detail = dialog.detail.filter((line) => line.trim() !== "");
  return (
    <Banner tone="warning" className="chat-ask" role="group" aria-label="Permission request">
      <div className="chat-ask-title">{props.agentName} is asking for permission</div>
      {detail.length > 0 ? <div className="chat-ask-detail">{detail.join("\n")}</div> : null}
      {/* Under the text rather than in the Banner's actions: the answers can be long sentences. */}
      <div className="chat-ask-options">
        {dialog.options.map((option, i) => (
          // The one-time yes is the default answer; the numbers are the keys the terminal prompt takes.
          <Button key={i} size="sm" variant={i === dialog.once ? "primary" : "secondary"} className="chat-ask-option" disabled={!props.canAnswer} onClick={() => props.onOption(i + 1)}
            {...(option.length > LONG_OPTION ? { tooltip: option } : {})}>
            {i + 1}. {option}
          </Button>
        ))}
      </div>
    </Banner>
  );
}

export type ChatViewProps = {
  transcript: ChatTranscript;
  /** The agent's name ("Claude", "Codex", …): the composer's placeholder, the permission prompt, and screen readers. */
  agentName: string;
  /** An open permission prompt, from the screen (@kairos/domain/approval-dialog). */
  dialog: ApprovalDialog | null;
  /** Whether the agent works now: its spinner, or its status. Shows the working line and offers Stop. */
  working: string | null;
  /** False once the session ended: the composer is off. */
  canSend: boolean;
  /** Sends a message; returns why it was not sent, or null. */
  onSend: (text: string) => string | null;
  /** Answers the permission prompt with option `n` (1-based). */
  onOption: (n: number) => void;
  /** Interrupts the agent (Esc). */
  onStop: () => void;
  /** Shown when nothing has been said yet. */
  empty?: string;
  /** Mounted text in the composer (kept by the host across mode switches). */
  draft: string;
  onDraft: (text: string) => void;
  /** Smaller paddings for Supervise tiles. */
  compact?: boolean;
  style?: Record<string, string>;
  /** False: read only, without a composer, and a permission prompt's options are off (a phone below Operate, a preview tile). */
  composer?: boolean;
  /** The empty composer's hint; "Message the agent" when absent. */
  placeholder?: string | undefined;
  /** The person scrolled the conversation (touch or wheel); the phone expands the view. */
  onUserScroll?: (() => void) | undefined;
  /** An agent on the alternate screen has messages from before this view opened: offered, or loading. */
  earlier?: EarlierState;
  onEarlier?: () => void;
};

export function ChatView(props: ChatViewProps) {
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // Whether the last Stop came from the keyboard (a click's detail counts its presses; a key press sends 0).
  const stopByKey = useRef(false);
  const pinned = useRef(true);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  const { transcript, dialog, working } = props;
  const readOnly = props.composer === false;
  const earlier = props.earlier ?? null;
  // The log's height when earlier messages were asked for: they come in above what the person reads.
  const asked = useRef<number | null>(null);

  // Follow new text while the person is at the end; stay put while they read above it.
  useLayoutEffect(() => {
    const log = logRef.current;
    if (log === null) return;
    if (asked.current !== null) {
      if (earlier === "loading") return;
      log.scrollTop += log.scrollHeight - asked.current;
      asked.current = null;
      pinned.current = log.scrollTop + log.clientHeight >= log.scrollHeight - PIN_SLACK;
    } else if (pinned.current) log.scrollTop = log.scrollHeight;
  });
  const onScroll = () => {
    const log = logRef.current;
    if (log !== null) pinned.current = log.scrollTop + log.clientHeight >= log.scrollHeight - PIN_SLACK;
  };

  // The composer grows with its text. Its height counts the border (box-sizing: border-box), so one
  // line never scrolls. Empty, it is one row: a placeholder that wraps in a narrow pane does not grow it.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (el === null) return;
    el.style.height = "auto";
    if (props.draft === "") return;
    const view = el.closest<HTMLElement>(".chat")?.clientHeight ?? 0;
    const max = view > 0 ? Math.min(COMPOSER_MAX_PX, Math.max(el.offsetHeight, view * COMPOSER_MAX_SHARE)) : COMPOSER_MAX_PX;
    el.style.height = `${Math.min(max, el.scrollHeight + el.offsetHeight - el.clientHeight)}px`;
  }, [props.draft]);

  const text = props.draft.trim();
  const stop = working !== null && text === "" && dialog === null;
  const send = () => {
    if (!props.canSend) return;
    if (stop) {
      // Stop becomes a Send that is off while the field is empty, which would drop a keyboard user's
      // focus: the field takes it. A tap or click leaves focus alone (no keyboard pops up on a phone).
      const keyboard = stopByKey.current;
      stopByKey.current = false;
      props.onStop();
      if (keyboard) inputRef.current?.focus();
      return;
    }
    if (text === "") return;
    const refused = props.onSend(text);
    if (refused !== null) { setError(refused); return; }
    pinned.current = true;
    setError(null);
    props.onDraft("");
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // WebKit reports the Return that commits an input method's text with keyCode 229 and isComposing false.
    if (composing(event.nativeEvent)) return;
    // Escape stops the agent's turn, as the Stop button's tooltip says; the draft stays.
    if (event.key === "Escape" && working !== null && dialog === null && props.canSend) {
      event.preventDefault();
      event.stopPropagation();
      props.onStop();
      return;
    }
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    if (text !== "") send();
  };

  const entries = transcript.entries;
  return (
    <div className={cx("chat", props.compact === true && "compact")} style={props.style}>
      <div ref={logRef} className="chat-log" onScroll={onScroll} onTouchMove={props.onUserScroll} onWheel={props.onUserScroll} role="log" aria-label="Conversation" aria-live="polite">
        <div className="chat-column">
          {/* KAI-158: an agent on the alternate screen keeps its earlier messages in the terminal's scrollback. */}
          {earlier !== null ? (
            <Button size="sm" className="chat-earlier" disabled={earlier === "loading"}
              onClick={() => { asked.current = logRef.current?.scrollHeight ?? null; props.onEarlier?.(); }}>
              {earlier === "loading" ? "Loading earlier messages…" : "Show earlier messages"}
            </Button>
          ) : null}
          {entries.length === 0 && working === null && dialog === null ? <p className="chat-empty">{props.empty ?? "No messages yet. The agent's commands and their output are in Terminal."}</p> : null}
          {entries.map((entry, i) => (
            <Entry key={entry.key} entry={entry} agentName={props.agentName} showName={entry.role === "agent" && entries[i - 1]?.role !== "agent"} />
          ))}
          {dialog !== null ? <Permission dialog={dialog} agentName={props.agentName} canAnswer={props.canSend && !readOnly} onOption={props.onOption} /> : null}
          {/* The CLI's own line ("Cogitating… · 12s") changes every second, so it is hidden from the log's
              announcements; the status below says once that the agent is working. */}

          {working !== null && dialog === null ? (
            <div className="chat-working" aria-hidden="true"><Spinner />{working}</div>
          ) : null}
        </div>
      </div>
      <VisuallyHidden role="status">{working !== null && dialog === null ? `${props.agentName} is working` : ""}</VisuallyHidden>
      {/* KAI-158: below Operate the phone reads the chat and has no composer. */}
      {readOnly ? null : <div className="chat-dock">
        <form className="chat-composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <TextArea ref={inputRef} rows={1} value={props.draft} disabled={!props.canSend} spellCheck enterKeyHint="send"
            placeholder={props.canSend ? props.placeholder ?? `Message ${props.agentName}` : "The session ended"} aria-label={`Message ${props.agentName}`}
            {...(error !== null ? { "aria-invalid": true, "aria-describedby": errorId } : {})}

            onChange={(e) => { setError(null); props.onDraft(e.target.value); }} onKeyDown={onKeyDown} />
          {stop ? (
            <IconButton type="submit" variant="secondary" size="sm" className="chat-send" label="Stop this turn" tooltip="Stop this turn (Esc)" icon={<SquareIcon fill="currentColor" />} disabled={!props.canSend}
              onClick={(e) => { stopByKey.current = e.detail === 0; }} />
          ) : (
            <IconButton type="submit" variant="primary" size="sm" className="chat-send" label="Send" tooltip="Send (Return)" icon={<ArrowUpIcon />} disabled={!props.canSend || text === ""} />
          )}
        </form>
        {error !== null ? <div className="chat-error" id={errorId} role="alert">{error}</div> : null}
      </div>}

    </div>
  );
}
