// KAI-338: resolves clicked chat file links through `file.resolve` and opens them in
// Review (keeping workspace HTML in Review when possible). Files outside known Kairos
// roots or missing/refused paths show an inline notice/prompt — never window.confirm,
// which is a no-op in WKWebView (AgentPane.tsx).
import { useCallback, useState, type ReactNode } from "react";
import { errorCode, errorDetails, errorMessage, openFile, resolveFile, type FileResolveContext, type FileResolveResult } from "../api/files.js";
import type { KairosBridge } from "../bridge.js";
import { CopyButton } from "../CopyButton.js";
import { Banner, Button } from "../ui/index.js";
import { uuidv7 } from "../uuid.js";
import { isMissingService } from "../service-version.js";
import type { WorkbenchIntents } from "../workbench/intents.js";
import type { ChatFileLink } from "./file-links.js";

export type ChatLinkNotice =
  | { kind: "outside"; absPath: string; name: string; openable: boolean; isDir: boolean; busy: boolean; error: string | null }
  | { kind: "missing"; path: string; message: string };

function missingMessage(path: string, reason: Extract<FileResolveResult, { status: "missing" }>["reason"]): string {
  switch (reason) {
    case "git": return `.git paths cannot be opened from chat: ${path}`;
    case "symlink": return `Link points through a broken or unsafe symlink: ${path}`;
    case "invalid": return `Not a valid file path: ${path}`;
    case "not_found": return `File not found: ${path}`;
  }
}

export function ChatFileLinkNotice(props: {
  notice: ChatLinkNotice | null;
  onAction: (action: "open" | "reveal") => void;
  onDismiss: () => void;
}): ReactNode {
  const { notice } = props;
  if (notice === null) return null;
  if (notice.kind === "missing") {
    return (
      <Banner className="chat-file-notice" role="status" actions={<>
        <CopyButton size="sm" text={notice.path} label="Copy path" />
        <Button size="sm" variant="ghost" onClick={props.onDismiss}>Dismiss</Button>
      </>}>{notice.message}</Banner>
    );
  }
  return (
    <Banner className="chat-file-notice" role="alert" actions={<>
      {!notice.isDir && notice.openable ? <Button size="sm" disabled={notice.busy} onClick={() => props.onAction("open")}>Open in default app</Button> : null}
      <Button size="sm" disabled={notice.busy} onClick={() => props.onAction("reveal")}>Reveal in Finder</Button>
      <CopyButton size="sm" variant="ghost" text={notice.absPath} label="Copy path" />
      <Button size="sm" variant="ghost" onClick={props.onDismiss}>Cancel</Button>
    </>}>
      Outside Kairos folders: <span className="mono">{notice.absPath}</span>
      {notice.error !== null ? <div className="chat-file-notice-error" role="alert">{notice.error}</div> : null}
    </Banner>
  );
}

/**
 * Shared click handler for Agent Chat and QChat file links.
 * `context` scopes relative paths and overlapping realpaths to the chat's agent/task/project.
 */
export function useChatFileLinkOpener(
  bridge: Pick<KairosBridge, "ksp">,
  intents: Pick<WorkbenchIntents, "openDocument" | "openFiles">,
  context: FileResolveContext,
): { onOpenFileLink: (link: ChatFileLink) => void; fileLinkNotice: ReactNode } {
  const [notice, setNotice] = useState<ChatLinkNotice | null>(null);
  const { agent_id, task_id, project_id } = context;

  const onOpenFileLink = useCallback((link: ChatFileLink) => {
    setNotice(null);
    const ctx: FileResolveContext = {
      ...(agent_id !== undefined ? { agent_id } : {}),
      ...(task_id !== undefined ? { task_id } : {}),
      ...(project_id !== undefined ? { project_id } : {}),
    };
    void resolveFile(bridge, link.path, ctx).then(
      (result) => {
        if (result.status === "root") {
          intents.openDocument(result.root, result.path, result.name, { keepReview: true });
          return;
        }
        if (result.status === "root_dir") {
          intents.openFiles(result.root);
          return;
        }
        if (result.status === "outside" || result.status === "outside_dir") {
          setNotice({
            kind: "outside",
            absPath: result.abs_path,
            name: result.name,
            openable: result.status === "outside" && result.openable,
            isDir: result.status === "outside_dir",
            busy: false,
            error: null,
          });
          return;
        }
        setNotice({ kind: "missing", path: link.path, message: missingMessage(link.path, result.reason) });
      },
      (error: unknown) => {
        setNotice({
          kind: "missing",
          path: link.path,
          message: isMissingService(error) ? "Opening chat file links needs the updated Kairos service." : `Could not resolve ${link.path}: ${errorMessage(error)}`,
        });
      },
    );
  }, [bridge, intents, agent_id, task_id, project_id]);

  const onAction = useCallback((action: "open" | "reveal") => {
    if (notice === null || notice.kind !== "outside") return;
    const absPath = notice.absPath;
    setNotice({ ...notice, busy: true, error: null });
    void openFile(bridge, uuidv7(), { abs_path: absPath }, action).then(
      () => setNotice(null),
      (error: unknown) => {
        if (action === "open" && errorCode(error) === "E_INVALID_ARGUMENT" && errorDetails(error)["reason"] === "not_openable") {
          setNotice((curr) => (curr?.kind === "outside" ? { ...curr, busy: false, openable: false, error: "This file type is not auto-opened; use Reveal in Finder instead." } : curr));
          return;
        }
        setNotice((curr) => (curr?.kind === "outside" ? { ...curr, busy: false, error: isMissingService(error) ? "Reveal and open need the updated Kairos service." : errorMessage(error) } : curr));
      },
    );
  }, [bridge, notice]);

  const fileLinkNotice = (
    <ChatFileLinkNotice notice={notice} onAction={onAction} onDismiss={() => setNotice(null)} />
  );
  return { onOpenFileLink, fileLinkNotice };
}
