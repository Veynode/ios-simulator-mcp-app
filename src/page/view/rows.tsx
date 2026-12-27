import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { type Actions, useStore } from "../store";
import { Foot } from "./foot";
import { Menus } from "./menus";
import { Picker } from "./picker";
import { Words } from "./words";

const one = (selector: string) => document.querySelector(selector)!;

function Rows({ actions }: { actions: Actions }) {
  const { theme, isInline } = useStore();
  // A message takes no touch and no key that is meant for the device.
  return (
    <TooltipProvider delay={400}>
      {createPortal(
        <>
          <Picker actions={actions} />
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <Menus actions={actions} />
          </div>
        </>,
        one("header"),
      )}
      {createPortal(<Words actions={actions} />, one("#words"))}
      {createPortal(<Foot actions={actions} />, one("footer"))}
      <Toaster
        hotkey={[]}
        className="pointer-events-none"
        visibleToasts={1}
        theme={theme}
        position="top-center"
        offset={isInline ? 12 : 60}
        mobileOffset={isInline ? 12 : 60}
      />
    </TooltipProvider>
  );
}

/** Draws all that is around the device. The device itself is not React's: it is a video that is touched. */
export function drawRows(actions: Actions): void {
  createRoot(one("#rows")).render(<Rows actions={actions} />);
}
