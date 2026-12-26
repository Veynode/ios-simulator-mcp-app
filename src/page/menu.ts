import { icon } from "./icons";

export type Item =
  | "line"
  | {
      label: string;
      /** The keys that do the same, or something else that is said beside it. */
      hint?: string | undefined;
      /** It is on, or the one that was chosen. Undefined: that is nothing it can be. */
      checked?: boolean | undefined;
      disabled?: boolean | undefined;
      run: () => void;
    };

/** Opens a menu under a button. What is in it is asked each time. */
export function menu(button: HTMLButtonElement, items: () => Item[]): void {
  const list = document.createElement("div");
  list.popover = "auto";
  list.role = "menu";
  list.ariaLabel = button.ariaLabel ?? button.textContent;
  button.ariaHasPopup = "menu";
  button.ariaExpanded = "false";
  button.popoverTargetElement = list;
  document.body.append(list);

  const rows = () => [...list.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
  list.addEventListener("beforetoggle", ({ newState }) => {
    button.ariaExpanded = String(newState === "open");
    if (newState !== "open") return;
    list.replaceChildren(...rowsOf(items(), () => list.hidePopover()));
    // Before it is seen, and so without its width: from the edge of the button that leaves it more room.
    const { left, right, bottom } = button.getBoundingClientRect();
    const isLeft = innerWidth - left >= right;
    Object.assign(list.style, {
      top: `${bottom + 4}px`,
      left: isLeft ? `${left}px` : "auto",
      right: isLeft ? "auto" : `${innerWidth - right}px`,
      maxWidth: `${(isLeft ? innerWidth - left : right) - 8}px`,
      transformOrigin: isLeft ? "top left" : "top right",
    });
  });
  list.addEventListener("toggle", ({ newState }) => {
    if (newState === "open") rows()[0]?.focus({ focusVisible: false });
  });
  list.addEventListener("keydown", (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const all = rows();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    all.at((at + step) % all.length)?.focus();
  });
}

function rowsOf(items: Item[], close: () => void): HTMLElement[] {
  const canBeChecked = items.some((item) => item !== "line" && item.checked !== undefined);
  return items.map((item) => {
    if (item === "line") return document.createElement("hr");
    const row = document.createElement("button");
    row.type = "button";
    row.role = item.checked === undefined ? "menuitem" : "menuitemradio";
    if (item.checked !== undefined) row.ariaChecked = String(item.checked);
    row.disabled = item.disabled ?? false;
    if (canBeChecked) row.append(icon("check", item.checked ? "" : "off"));
    row.append(item.label);
    if (item.hint !== undefined) {
      const hint = document.createElement("small");
      hint.textContent = item.hint;
      row.append(hint);
    }
    row.addEventListener("click", () => {
      close();
      item.run();
    });
    return row;
  });
}
