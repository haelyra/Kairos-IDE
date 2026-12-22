// KAI-338: a line of an agent's text with its file names as links. Agent Chat and QChat share it.
import { Fragment, type ReactNode } from "react";
import { TextLink } from "../ui/index.js";
import { chatFileLinkTitle, splitChatLinks, type ChatFileLink } from "./file-links.js";

export type OpenFileLink = (link: ChatFileLink) => void;

/** Without `onOpen` the text stays plain. */
export function FileLinkText(props: { text: string; onOpen: OpenFileLink | undefined }): ReactNode {
  const { text, onOpen } = props;
  if (onOpen === undefined) return text;
  return splitChatLinks(text).map((part, i) => (part.kind === "text"
    ? <Fragment key={i}>{part.text}</Fragment>
    : <TextLink key={i} className="chat-file-link" title={chatFileLinkTitle(part.link)} onOpen={() => onOpen(part.link)}>{part.label}</TextLink>));
}
