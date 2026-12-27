import { CirclePower, RefreshCw, Sparkles, TriangleAlert, Wrench } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { type Actions, set, useStore } from "../store";

const ICONS = { busy: Spinner, off: CirclePower, missing: Wrench, failed: TriangleAlert };

/** What there is to say in place of the device. */
export function Words({ actions: { look, refresh, ask: tell } }: { actions: Actions }) {
  const { words, simulators, isInline } = useStore();
  if (!words) return null;
  const { kind, title, text, action, ask } = words;
  const Kind = ICONS[kind];
  const openList = () => {
    refresh();
    set({ isChoosing: true });
  };
  const canChoose = kind === "off" && simulators.length > 0 && !isInline;
  return (
    <Empty className="w-auto max-w-sm flex-none animate-in bg-background duration-200 fade-in-0">
      <EmptyHeader>
        <EmptyMedia variant="icon" className="size-10">
          <Kind className="size-5" />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {text && <EmptyDescription className="wrap-anywhere">{text}</EmptyDescription>}
      </EmptyHeader>
      {(action ?? ask ?? canChoose) && (
        <EmptyContent className="flex-row flex-wrap justify-center">
          {ask && (
            <Button className="pointer-coarse:h-11 pointer-coarse:px-4" onClick={() => tell(ask)}>
              <Sparkles /> Ask the agent to set it up
            </Button>
          )}
          {canChoose && (
            <Button className="pointer-coarse:h-11 pointer-coarse:px-4" onClick={openList}>
              Choose a simulator
            </Button>
          )}
          {action && (
            <Button variant="outline" className="pointer-coarse:h-11 pointer-coarse:px-4" onClick={look}>
              <RefreshCw /> {action}
            </Button>
          )}
        </EmptyContent>
      )}
    </Empty>
  );
}
