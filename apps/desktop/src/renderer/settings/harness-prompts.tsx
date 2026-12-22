// Read-only build-owned prompts. Runtime and Settings share Kairos's domain exports, so this
// reader needs no project selection, daemon request, writable document, or legacy FQ files.
import { useState } from "react";
import { BUILT_IN_PROMPTS, builtInPlanningGuideline, builtInPromptDocument, type BuiltInPrompt } from "@kairos/domain/builtin-prompts";
import { MarkdownView } from "../viewers/MarkdownView.js";
import { Button, Disclosure } from "../ui/index.js";
import { SettingCaption, SettingRow, SettingsSection } from "./primitives.js";

export const BUILT_IN_PROMPTS_DETAIL = "The instructions Kairos's own agents run with, read-only; open one to see when it runs.";

export function BuiltInPromptReader(props: { prompt: BuiltInPrompt }) {
  const { prompt } = props;
  const guideline = builtInPlanningGuideline(prompt.id);
  return (
    <div className="settings-prompt-reader" role="region" aria-label={prompt.title}>
      <MarkdownView source={builtInPromptDocument(prompt)} documentPath={prompt.fileName} />
      {guideline !== null ? (
        <Disclosure className="settings-prompt-guideline" summary="Full planning guideline">
          <MarkdownView source={guideline} documentPath={prompt.fileName} />
        </Disclosure>
      ) : null}
    </div>
  );
}

export function BuiltInPromptsSection() {
  const [opened, setOpened] = useState<string | null>(null);
  return (
    <SettingsSection title="Built-in agent prompts" detail={BUILT_IN_PROMPTS_DETAIL}>
      {BUILT_IN_PROMPTS.map((prompt) => (
        <div key={prompt.id}>
          <SettingRow label={prompt.title} detail={<>{prompt.delivery}{!prompt.available ? <strong> Not available in Kairos.</strong> : null}</>}>
            <Button size="sm" variant="ghost" aria-label={`${opened === prompt.id ? "Close" : "Open"} ${prompt.title.toLowerCase()}`}
              aria-expanded={opened === prompt.id} aria-controls={`builtin-${prompt.id}`}
              onClick={() => setOpened(opened === prompt.id ? null : prompt.id)}>{opened === prompt.id ? "Close" : "Open"}</Button>
          </SettingRow>
          <div id={`builtin-${prompt.id}`}>
            {opened === prompt.id ? <BuiltInPromptReader prompt={prompt} /> : null}
          </div>
        </div>
      ))}
      <SettingCaption>Project contracts above belong to the selected Kairos project. Built-in prompts come from this Kairos build and are read-only.</SettingCaption>
    </SettingsSection>
  );
}
