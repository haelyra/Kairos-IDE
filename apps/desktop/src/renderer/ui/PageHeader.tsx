// The header of a page that opens over the workbench (Settings and its Token analytics, Schedule,
// the task map, Remote access): one way back, at the left edge, and one title style, so every page
// leaves the same way. Escape closes the page as well; the page handles that key itself.
//
// Order: back chevron, title (with one muted line under it), the page's own controls (`children`),
// then the controls kept at the right edge (`actions`). On a small window the row wraps rather than
// cutting a control. The page's CSS sets where the header's text starts with --page-header-inset
// (Settings lines it up with its centered column) and draws any rule under it.
import { ChevronLeftIcon } from "lucide-react";
import type { ReactNode } from "react";
import { IconButton } from "./Button.js";
import { cx } from "./cx.js";

export type PageHeaderProps = {
  title: ReactNode;
  /** One muted line under the title: a count, a state. */
  subtitle?: ReactNode;
  /** Where the back button goes, as its label: "Back to the workbench" (the default), "Back to settings". */
  backLabel?: string;
  /** Without it the page has no way back of its own (the phone's screens use their navigation). */
  onBack?: () => void;
  /** Controls that belong to the title: view switches, filters. */
  children?: ReactNode;
  /** Controls at the right edge: search, reload, a save state. */
  actions?: ReactNode;
  className?: string;
};

export function PageHeader({ title, subtitle, backLabel = "Back to the workbench", onBack, children, actions, className }: PageHeaderProps) {
  return (
    <header data-slot="page-header" className={cx("ui-page-header", className)}>
      {onBack !== undefined ? (
        <IconButton className="ui-page-back" label={backLabel} tooltip={`${backLabel} (Esc)`} icon={<ChevronLeftIcon />} onClick={onBack} />
      ) : null}
      <div className="ui-page-heading">
        <h1 className="ui-page-title">{title}</h1>
        {subtitle !== undefined && subtitle !== null && subtitle !== "" ? <span className="ui-page-subtitle">{subtitle}</span> : null}
      </div>
      {children}
      {actions !== undefined ? <><span className="ui-page-spacer" />{actions}</> : null}
    </header>
  );
}
