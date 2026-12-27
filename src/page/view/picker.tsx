import { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox";
import { ChevronsUpDown, Search, Smartphone, Tablet } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
} from "@/components/ui/combobox";
import { InputGroupAddon } from "@/components/ui/input-group";
import type { Simulator } from "../../messages";
import { type Actions, set, useStore } from "../store";
import { isTouched } from "./touched";

type Group = { value: string; items: Simulator[] };

const isTablet = ({ name }: Simulator) => name.startsWith("iPad");

function groupsOf(simulators: Simulator[]): Group[] {
  const off = simulators.filter(({ running }) => !running);
  return [
    { value: "Running", items: simulators.filter(({ running }) => running) },
    { value: "iPhone", items: off.filter((one) => !isTablet(one)) },
    { value: "iPad", items: off.filter(isTablet) },
  ].filter(({ items }) => items.length > 0);
}

/** Which simulator is shown, with those there are behind it. */
export function Picker({ actions: { choose, refresh } }: { actions: Actions }) {
  const { simulators, chosen, isChoosing, isSeen } = useStore();
  const Kind = chosen && isTablet(chosen) ? Tablet : Smartphone;
  return (
    <Combobox
      items={groupsOf(simulators)}
      value={chosen ?? null}
      // A letter on the closed button chooses too, and one that was meant for the device would start another.
      onValueChange={(next: Simulator | null, { reason }) => next && reason === "item-press" && choose(next)}
      isItemEqualToValue={(one: Simulator, other: Simulator) => one.id === other.id}
      itemToStringLabel={({ name, system }: Simulator) => `${name} ${system}`}
      open={isChoosing}
      onOpenChange={(open) => {
        set({ isChoosing: open });
        if (open) refresh();
      }}
      autoHighlight
    >
      <ComboboxPrimitive.Trigger
        aria-label="Device"
        disabled={simulators.length === 0}
        render={<Button variant="ghost" className="min-w-0 shrink justify-start px-2 pointer-coarse:h-10" />}
      >
        <span className="relative">
          <Kind />
          {isSeen && (
            <span className="absolute -right-0.5 -bottom-0.5 size-1.5 rounded-full bg-emerald-500 ring-2 ring-background" />
          )}
        </span>
        <span className="truncate">{chosen?.name ?? "Choose a simulator"}</span>
        {chosen && <span className="shrink-[100] truncate font-normal text-muted-foreground">{chosen.system}</span>}
        <ChevronsUpDown className="text-muted-foreground" />
      </ComboboxPrimitive.Trigger>
      <ComboboxContent initialFocus={isTouched ? false : undefined} className="w-72">
        <ComboboxInput showTrigger={false} placeholder="Search simulators" className="ring-0! pointer-coarse:h-10!">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
        </ComboboxInput>
        <ComboboxEmpty>No simulator has this name</ComboboxEmpty>
        <ComboboxList>
          {({ value, items }: Group) => (
            <ComboboxGroup key={value} items={items}>
              <ComboboxLabel>{value}</ComboboxLabel>
              <ComboboxCollection>
                {(one: Simulator) => (
                  <ComboboxItem key={one.id} value={one}>
                    {isTablet(one) ? <Tablet /> : <Smartphone />}
                    <span className="truncate">{one.name}</span>
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">{one.system}</span>
                  </ComboboxItem>
                )}
              </ComboboxCollection>
            </ComboboxGroup>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
