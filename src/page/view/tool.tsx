import { createLucideIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** Lucide has none of a device that is turned. */
export const TurnIcon = createLucideIcon("turn", [
  ["rect", { x: 3, y: 8, width: 11, height: 14, rx: 2, key: "device" }],
  ["path", { d: "M7.5 11.5h2", key: "top" }],
  ["path", { d: "M12 3.5h3a5 5 0 0 1 5 5V10", key: "way" }],
  ["path", { d: "m17.5 8 2.5 2.5L22.5 8", key: "tip" }],
]);

type Props = ComponentProps<typeof Button> & { label: string; side?: "top" | "bottom"; children: ReactNode };

/** A button that is an icon, and says under the pointer what it does. */
export function Tool({ label, side = "top", ...button }: Props) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon" aria-label={label} {...button} />} />
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  );
}
