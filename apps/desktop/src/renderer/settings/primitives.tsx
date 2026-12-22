// KAI-127: the building blocks every Settings tab builds its sections from, so the tabs read as one
// page. They are thin layouts over the design system (../ui): a section is a heading, one line of
// detail and its controls; a row puts a label on the left and its control on the right.
import type { ReactNode } from "react";
import { Badge, Field, Switch } from "../ui/index.js";

/**
 * One section: a title with an optional badge, a detail line, then its controls. Give a detail only
 * when it says something the title and controls do not.
 */
export function SettingsSection(props: { title: string; badge?: string | undefined; detail?: ReactNode; id?: string | undefined; children?: ReactNode }) {
  return (
    <section className="settings-card" id={props.id} aria-label={props.title}>
      <div className="settings-card-title">
        <h3>{props.title}</h3>
        {props.badge !== undefined ? <Badge>{props.badge}</Badge> : null}
      </div>
      {props.detail !== undefined ? <p className="settings-card-detail">{props.detail}</p> : null}
      {props.children !== undefined ? <div className="settings-card-body">{props.children}</div> : null}
    </section>
  );
}

/** A heading that groups the sections under it, such as "Core agents". */
export function GroupHeading(props: { title: string }) {
  return <h2 className="settings-group-heading">{props.title}</h2>;
}

/** A small caption under a control. Warning tone for problems the user should act on. */
export function SettingCaption(props: { children: ReactNode; tone?: "muted" | "warning" | undefined }) {
  return <small className={props.tone === "warning" ? "settings-caption warning" : "settings-caption"}>{props.children}</small>;
}

/**
 * A switch with its explanation underneath; a setting that applies at once. The visible label (and
 * badge) names the switch and the detail describes it; `ariaLabel` replaces the name only when the
 * visible label is not enough on its own.
 */
export function SettingToggle(props: { label: string; badge?: string | undefined; detail?: ReactNode; checked: boolean; disabled?: boolean | undefined;
  /** Only to add context after the visible label (WCAG 2.5.3): the name must start with what the label says. */
  ariaLabel?: string | undefined; onChange(next: boolean): void }) {
  return (
    <Switch checked={props.checked} onCheckedChange={props.onChange} disabled={props.disabled === true} {...(props.ariaLabel !== undefined ? { ariaLabel: props.ariaLabel } : {})}
      label={props.badge !== undefined ? <>{props.label} <Badge>{props.badge}</Badge></> : props.label}
      {...(props.detail !== undefined ? { description: props.detail } : {})} />
  );
}

/** A label on the left and anything on the right (a button, a shortcut, a segmented control). */
export function SettingRow(props: { label: ReactNode; detail?: ReactNode; children: ReactNode }) {
  return (
    <div className="settings-row">
      <div className="settings-row-label">
        <span>{props.label}</span>
        {props.detail !== undefined ? <SettingCaption>{props.detail}</SettingCaption> : null}
      </div>
      <div className="settings-row-control">{props.children}</div>
    </div>
  );
}

/**
 * A form control in a row: a Field whose label and hint sit on the left and whose control sits on
 * the right. `children` receives the id the label points at and the hint's id for aria-describedby.
 */
export function SettingField(props: { label: ReactNode; detail?: ReactNode; children: (id: string, describedBy: string | undefined) => ReactNode }) {
  return <Field className="settings-field" label={props.label} {...(props.detail !== undefined ? { hint: props.detail } : {})}>{props.children}</Field>;
}
