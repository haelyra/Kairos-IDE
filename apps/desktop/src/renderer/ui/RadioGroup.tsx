// A single choice whose options show more than a word: a device with its status, a color.
// On Radix RadioGroup: the group is one Tab stop, arrow keys move and choose, Space chooses.
// Short words are a SegmentedControl (2 to 4) or a Select; choices in a menu are radio MenuItems.
//
// Item variants:
//   card    a bordered box with any content (a name, facts, a note); the chosen one is outlined
//           in the accent. Its accessible name is its text.
//   swatch  a round color sample; pass the color as `style={{ background }}` and a name as
//           `aria-label` and `title`. The chosen one is ringed in the text color.
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cx } from "./cx.js";

export type RadioGroupProps = ComponentProps<typeof RadioGroupPrimitive.Root>;

export function RadioGroup({ className, ...props }: RadioGroupProps) {
  return <RadioGroupPrimitive.Root data-slot="radio-group" className={cx("ui-radio-group", className)} {...props} />;
}

export type RadioItemProps = ComponentProps<typeof RadioGroupPrimitive.Item> & { variant?: "card" | "swatch" };

export function RadioItem({ variant = "card", className, ...props }: RadioItemProps) {
  return <RadioGroupPrimitive.Item data-slot="radio-item" data-variant={variant} className={cx("ui-radio-item", className)} {...props} />;
}
