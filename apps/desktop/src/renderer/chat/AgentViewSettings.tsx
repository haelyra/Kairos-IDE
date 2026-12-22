// KAI-299: Settings › Appearance › Agent view. Terminal or Chat for every agent pane and Supervise
// tile (a pane's own Chat | Terminal switch overrides it for that pane), and the Chat view's font,
// text size, and line height, under a sample that restyles as they change. The text settings show
// when Chat is the default; with Terminal they fold under "Chat text", since a pane can still switch.
// KAI-158: on the phone the same card sets that phone's agent screen and Sessions grid; each
// device keeps its own choice.

import { useEffect } from "react";
import { remoteHost } from "@kairos/domain/host";
import { SettingRow, SettingsSection } from "../settings/primitives.js";
import { Disclosure, Field, SegmentedControl, Select } from "../ui/index.js";
import { CHAT_FONTS, CHAT_LEADINGS, CHAT_SIZES, chatPrefs, chatStyle, useChatPrefs, type AgentView, type ChatFont, type ChatPrefs } from "./chat-prefs.js";

const VIEW_CHOICES: readonly { value: AgentView; label: string; title: string }[] = [
  { value: "terminal", label: "Terminal", title: "The agent's terminal as the CLI draws it: commands, output, and all" },
  { value: "chat", label: "Chat", title: "Only what you and the agent say, in a reading font, with a message box" },
];
const FONTS = Object.keys(CHAT_FONTS) as ChatFont[];

/** The choices, with a stored value that is not among them (from an older build) kept, so the select shows it. */
const withCurrent = (choices: readonly number[], current: number): number[] => (choices.includes(current) ? [...choices] : [...choices, current].sort((a, b) => a - b));

function ChatText(props: { prefs: ChatPrefs }) {
  const { prefs } = props;
  return (
    <>
      <div className="chat agent-view-sample" style={chatStyle(prefs)} role="img" aria-label="Chat view sample">
        <div className="chat-user">Can you check why the build fails?</div>
        <div className="chat-agent"><p>The build fails because <code>tsconfig.json</code> points at a folder that moved. I&apos;ve updated the path, and the build passes now.</p></div>
      </div>
      <div className="appearance-terminal-grid">
        <Field className="appearance-field" label="Font">
          {(id) => <Select id={id} aria-label="Chat font" value={prefs.font} onChange={(e) => chatPrefs.update({ font: e.target.value as ChatFont })}>
            {FONTS.map((font) => <option key={font} value={font}>{CHAT_FONTS[font].label}</option>)}
          </Select>}
        </Field>
        <Field className="appearance-field" label="Size">
          {(id) => <Select id={id} aria-label="Chat text size" value={String(prefs.size)} onChange={(e) => chatPrefs.update({ size: Number(e.target.value) })}>
            {withCurrent(CHAT_SIZES, prefs.size).map((n) => <option key={n} value={String(n)}>{n}</option>)}
          </Select>}
        </Field>
        <Field className="appearance-field" label="Line height">
          {(id) => <Select id={id} aria-label="Chat line height" value={String(prefs.leading)} onChange={(e) => chatPrefs.update({ leading: Number(e.target.value) })}>
            {withCurrent(CHAT_LEADINGS, prefs.leading).map((n) => <option key={n} value={String(n)}>{n}</option>)}
          </Select>}
        </Field>
      </div>
    </>
  );
}

export function AgentViewSection(props: { mobile?: boolean }) {
  const prefs = useChatPrefs();
  useEffect(() => { chatPrefs.refresh(); }, []);
  const chat = prefs.view === "chat";
  return (
    <SettingsSection title="Agent view"
      detail={`Chat shows only what you and the agent say; its commands and their output stay in Terminal. A Shell agent always shows its terminal.${props.mobile === true ? ` This phone keeps its own choice, apart from your ${remoteHost()}.` : ""}`}>
      <SettingRow label="Default view">
        <SegmentedControl<AgentView> ariaLabel="Default agent view" value={prefs.view} options={VIEW_CHOICES} onValueChange={(view) => chatPrefs.update({ view })} />
      </SettingRow>
      {chat ? <ChatText prefs={prefs} /> : (
        <Disclosure summary="Chat text">
          <div className="agent-view-text"><ChatText prefs={prefs} /></div>
        </Disclosure>
      )}

    </SettingsSection>
  );
}
