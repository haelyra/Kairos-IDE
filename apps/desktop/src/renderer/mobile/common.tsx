// Small parts every mobile screen shares. Controls come from ../ui; mobile.css (imported by the
// entry modules, so CSS stays out of modules the tests load) only lays screens out.
import { ChevronLeftIcon, FileDiffIcon, FileTextIcon, ListTodoIcon, MonitorIcon, SquareTerminalIcon, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { StatusTone } from "@kairos/domain/format-status";
import { Button, type Tone } from "../ui/index.js";
import { MOBILE_PARITY, type MobileTab } from "./parity.js";

/** Marks a screen (or, on Review, its file browser) whose desktop viewer is unbuilt, so demo data never passes for real data. */
export function DraftBanner(props: { tab: MobileTab }) {
  const row = MOBILE_PARITY.find((r) => r.tab === props.tab && r.status === "draft");
  if (row === undefined) return null;
  return <div className="m-draft" role="note">Draft · {row.module.startsWith("M") ? `${row.module} ` : ""}{row.viewer}: the desktop viewer is not built yet, so this screen shows demo data.</div>;
}

/** A status color (format-status) as the ui tone that StatusDot and Badge read. */
export function uiTone(tone: StatusTone | null): Tone {
  switch (tone) {
    case "working": return "info";
    case "needs-you": return "warning";
    case "review": return "review";
    case "error": return "danger";
    default: return "neutral";
  }
}

/** The phone's back link at the top left of a pushed screen: "‹ Tasks". */
export function BackButton(props: { onClick: () => void; children: string }) {
  return <Button variant="ghost" className="m-back" icon={<ChevronLeftIcon />} onClick={props.onClick}>{props.children}</Button>;
}

export function Empty(props: { children: ReactNode }) {
  return <div className="m-empty">{props.children}</div>;
}

const TAB_ICONS: Record<MobileTab, LucideIcon> = { tasks: ListTodoIcon, agent: SquareTerminalIcon, review: FileDiffIcon, plans: FileTextIcon, prototype: MonitorIcon };

/** A tab bar icon, at the phone's tab bar size. */
export function TabIcon(props: { tab: MobileTab }) {
  const Icon = TAB_ICONS[props.tab];
  return <Icon size={22} />;
}
