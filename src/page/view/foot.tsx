import {
  Camera,
  Check,
  FolderDown,
  House,
  Keyboard,
  MessageSquarePlus,
  MousePointerClick,
  Pencil,
  Square,
  Trash2,
  TriangleAlert,
  Undo2,
  Video,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { type Actions, type Captured, type State, useStore } from "../store";
import { Tool, TurnIcon } from "./tool";
import { isTouched } from "./touched";

type Props = { actions: Actions };

/** On a narrow phone they share the room there is. */
const TOOL = "size-9 min-w-0 shrink rounded-lg aria-pressed:bg-muted pointer-coarse:h-10 pointer-coarse:w-10";
const WORDY = "h-9 pointer-coarse:h-10";

const Line = () => <Separator orientation="vertical" className="mx-1 my-1.5 max-[359px]:mx-0" />;

/** How long something has been going on. */
function Clock({ since }: { since: number }) {
  const [at, setAt] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setAt(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.round((at - since) / 1000));
  return (
    <span className="tabular-nums">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </span>
  );
}

function RecordTool({ actions: { record } }: Props) {
  const { isSeen, recording, since } = useStore();
  const isOn = "w-auto min-w-9 gap-1.5 px-2.5 text-destructive hover:text-destructive pointer-coarse:w-auto";
  return (
    <Tool
      label={recording ? "Stop recording" : "Record the screen"}
      className={recording ? `${TOOL} ${isOn}` : TOOL}
      disabled={!isSeen}
      onClick={record}
    >
      {recording ? <Square className="size-3.5 animate-pulse fill-current" /> : <Video />}
      {recording && since !== undefined && <Clock since={since} />}
    </Tool>
  );
}

function UseTools({ actions }: Props) {
  const { act, type, rotate, mode } = actions;
  const { isSeen, isTyping } = useStore();
  const isOff = !isSeen;
  return (
    <>
      <Tool label="Home" className={TOOL} disabled={isOff} onClick={() => act("home")}>
        <House />
      </Tool>
      {isTouched && (
        <Tool
          label="Type"
          className={TOOL}
          disabled={isOff}
          aria-pressed={isTyping}
          // Else the press would take the focus first.
          onMouseDown={(event) => event.preventDefault()}
          onClick={type}
        >
          <Keyboard />
        </Tool>
      )}
      <Tool label="Rotate" className={TOOL} disabled={isOff} onClick={() => rotate(1)}>
        <TurnIcon />
      </Tool>
      <Line />
      <Tool label="Take a screenshot" className={TOOL} disabled={isOff} onClick={() => act("screenshot")}>
        <Camera />
      </Tool>
      <RecordTool actions={actions} />
      <Line />
      <Tool
        label="Choose something on the screen for the chat"
        className={TOOL}
        disabled={isOff}
        onClick={() => mode("pick")}
        data-opens="pick"
      >
        <MousePointerClick />
      </Tool>
      <Tool
        label="Draw on the screen for the chat"
        className={TOOL}
        disabled={isOff}
        onClick={() => mode("draw")}
        data-opens="draw"
      >
        <Pencil />
      </Tool>
    </>
  );
}

function PickTools({ actions: { mode } }: Props) {
  const { canPick } = useStore();
  return (
    <>
      <span className="flex min-w-0 items-center gap-2 px-2.5 text-sm text-muted-foreground" role="status">
        {canPick ? <MousePointerClick className="size-4 shrink-0" /> : <Spinner className="shrink-0" />}
        <span className="truncate">{canPick ? "Choose something for the chat" : "Looking at the screen…"}</span>
      </span>
      <Button variant="secondary" className={WORDY} onClick={() => mode("use")} data-leads-back>
        Cancel
      </Button>
    </>
  );
}

function DrawTools({ actions: { undo, clear, mode, giveDrawing } }: Props) {
  return (
    <>
      <Tool label="Undo" className={TOOL} onClick={undo}>
        <Undo2 />
      </Tool>
      <Tool label="Clear" className={TOOL} onClick={clear}>
        <Trash2 />
      </Tool>
      <Line />
      <Button variant="ghost" className={WORDY} onClick={() => mode("use")} data-leads-back>
        Cancel
      </Button>
      <Button className={WORDY} onClick={giveDrawing}>
        <Check /> Add to the chat
      </Button>
    </>
  );
}

function Deaf({ actions: { reconnect } }: Props) {
  return (
    <Alert className="pointer-events-auto max-w-lg animate-in shadow-lg duration-200 fade-in-0 slide-in-from-bottom-2">
      <TriangleAlert />
      <AlertTitle>Touches do not reach this simulator</AlertTitle>
      <AlertDescription>To reconnect, its Home Screen restarts and its open apps close.</AlertDescription>
      <Button size="sm" className="col-start-2 mt-1.5 w-fit pointer-coarse:h-10" onClick={reconnect}>
        Reconnect touch
      </Button>
    </Alert>
  );
}

function CapturedCard({ captured, actions: { give, keep, drop } }: Props & { captured: Captured }) {
  return (
    <Item
      variant="outline"
      role="group"
      aria-label="What was captured"
      className="pointer-events-auto w-auto max-w-full animate-in bg-popover text-popover-foreground shadow-lg duration-200 fade-in-0 slide-in-from-bottom-2"
    >
      <ItemMedia>
        <img src={captured.small} alt="" className="max-h-12 max-w-16 rounded-sm ring-1 ring-foreground/10" />
      </ItemMedia>
      <ItemContent className="min-w-24">
        <ItemTitle>{captured.kind === "screenshot" ? "Screenshot" : "Recording"}</ItemTitle>
        <ItemDescription>Where is it to go?</ItemDescription>
      </ItemContent>
      <ItemActions className="max-sm:order-last max-sm:basis-full max-[359px]:[&_svg]:hidden">
        <Button className="max-sm:flex-1 pointer-coarse:h-10" onClick={give}>
          <MessageSquarePlus /> Add to the chat
        </Button>
        <Button variant="outline" className="max-sm:flex-1 pointer-coarse:h-10" onClick={keep}>
          <FolderDown /> Save to the Mac
        </Button>
      </ItemActions>
      <Button variant="ghost" size="icon" aria-label="Close" className="pointer-coarse:size-10" onClick={drop}>
        <X />
      </Button>
    </Item>
  );
}

/** The button that was pressed goes with its row. Whoever uses the keyboard goes on from the one that leads back. */
function useFocusKept(mode: State["mode"]) {
  const tools = useRef<HTMLDivElement>(null);
  const last = useRef(mode);
  useEffect(() => {
    const from = last.current;
    last.current = mode;
    // Somebody who writes in the chat meanwhile keeps the focus there.
    if (from === mode || !document.hasFocus() || document.activeElement !== document.body) return;
    const next = mode === "use" ? `[data-opens="${from}"]` : "[data-leads-back]";
    tools.current?.querySelector<HTMLElement>(next)?.focus({ preventScroll: true });
  }, [mode]);
  return tools;
}

export function Foot({ actions }: Props) {
  const { mode, recording, isDeaf, captured, isInline } = useStore();
  const tools = useFocusKept(mode);
  const those: Record<typeof mode, ReactNode> = {
    use: <UseTools actions={actions} />,
    pick: <PickTools actions={actions} />,
    draw: <DrawTools actions={actions} />,
  };
  return (
    <>
      {/* The device stays where it is when they come and go. */}
      <div className="pointer-events-none absolute bottom-full flex max-w-full flex-col items-center gap-2 px-3 pb-1">
        {isDeaf && <Deaf actions={actions} />}
        {captured && <CapturedCard key={captured.path} captured={captured} actions={actions} />}
      </div>
      {!isInline && (
        <div
          ref={tools}
          role="toolbar"
          aria-label="Tools"
          className="flex max-w-full items-center gap-1 rounded-xl max-[429px]:gap-0.5 border bg-background p-1 shadow-sm"
        >
          {mode !== "use" && recording && <RecordTool actions={actions} />}
          {those[mode]}
        </div>
      )}
    </>
  );
}
