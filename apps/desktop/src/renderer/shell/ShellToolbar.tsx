// The window toolbar. Left, where the user is: the queue toggle, the task badge (KAI-122, TaskBadge.tsx;
// switching tasks is one click from it) or Supervise's back button and task (KAI-123). Right of the
// spacer, what is going on: the pills that come and go, the app-wide status (what needs the user,
// what works), then the View menu (KAI-124). The mode switch follows at the right edge, so the View
// menu and the mode switch never move when a pill appears.
import { PanelLeftIcon } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { IconButton } from "../ui/index.js";

export function ShellToolbar({ sidebarToggle, ...props }: {
  badge?: ReactNode;
  detail?: ReactNode;
  pills?: ReactNode;
  status?: ReactNode;
  viewMenu?: ReactNode;
  sidebarVisible?: boolean;
  onToggleSidebar?: () => void;
  sidebarToggle?: Ref<HTMLButtonElement>;
}) {
  const sidebar = props.sidebarVisible ?? true;
  return (
    <>
      {props.onToggleSidebar !== undefined ? (
        <IconButton label="Task queue" tooltip={sidebar ? "Hide the task queue" : "Show the task queue"} pressed={sidebar} icon={<PanelLeftIcon />} onClick={props.onToggleSidebar} ref={sidebarToggle} />
      ) : null}
      {props.badge}
      {props.detail}
      <span className="spacer" />
      {props.pills}
      {props.status}
      {props.viewMenu}
    </>
  );
}
