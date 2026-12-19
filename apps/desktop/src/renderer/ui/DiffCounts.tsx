// Lines added and removed, as Review and the phone's Review show them: "+4 −2" in the diff colors,
// in the code font. A side that is zero is left out ("+4", "−5"): a "−0" is a number to read that
// says nothing. A binary file says "binary"; a file with no line changes (a rename, a mode change)
// shows nothing. Screen readers hear words ("4 added, 2 removed"), not signs.
import { cx } from "./cx.js";
import { VisuallyHidden } from "./Badge.js";

export type DiffCountsProps = { additions: number; deletions: number; binary?: boolean; className?: string };

/** Whether DiffCounts draws anything for these numbers, for a separator placed before it. */
export function hasDiffCounts(props: { additions: number; deletions: number; binary?: boolean | undefined }): boolean {
  return props.binary === true || props.additions > 0 || props.deletions > 0;
}

export function DiffCounts({ additions, deletions, binary, className }: DiffCountsProps) {
  if (!hasDiffCounts({ additions, deletions, binary })) return null;
  if (binary === true) return <span data-slot="diff-counts" className={cx("ui-diff-counts", "ui-diff-binary", className)}>binary</span>;
  const words = [...(additions > 0 ? [`${additions} added`] : []), ...(deletions > 0 ? [`${deletions} removed`] : [])].join(", ");
  return (
    <span data-slot="diff-counts" className={cx("ui-diff-counts", className)}>
      <span aria-hidden="true" className="ui-diff-signs">
        {additions > 0 ? <span className="ui-diff-add">+{additions}</span> : null}
        {deletions > 0 ? <span className="ui-diff-del">−{deletions}</span> : null}
      </span>
      <VisuallyHidden>{words}</VisuallyHidden>
    </span>
  );
}
