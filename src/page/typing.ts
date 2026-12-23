import type { FromPage } from "../messages";
import { notify } from "./host";

/** Some soft keyboards tell nothing of a delete in an empty field. */
const FILLED = "  ";

/** Where the middle of a field has to be as it takes focus, in px below the top of the page, if the host says so. */
let middle: number | undefined;
export const holdAt = (next: number) => void (middle = next);

/** What is written with the keyboard of a phone goes to the simulator. The field is there to bring it up. */
export function typing(field: HTMLTextAreaElement, send: (message: FromPage) => void, onChange: () => void): void {
  const fill = () => {
    field.value = FILLED;
    field.setSelectionRange(1, 1);
  };
  const write = (text: string) => text && send({ text });
  field.addEventListener("beforeinput", (event) => {
    // An input method makes a word first, which comes when it is done.
    if (event.isComposing) return;
    event.preventDefault();
    if (event.inputType === "deleteContentBackward") write("\b");
    else if (event.inputType === "insertLineBreak" || event.inputType === "insertParagraph") write("\n");
    else if (event.inputType.startsWith("insert")) write(event.data ?? event.dataTransfer?.getData("text/plain") ?? "");
  });
  field.addEventListener("compositionend", ({ data }) => {
    write(data);
    fill();
  });
  // Veynode makes room for the keyboard once it hears of this. It is not of the spec: another host takes no notice.
  field.addEventListener("focus", () => {
    fill();
    hold(field);
    notify("veynode/notifications/typing", { typing: true });
    onChange();
  });
  field.addEventListener("blur", () => {
    notify("veynode/notifications/typing", { typing: false });
    onChange();
  });
}

/** iOS moves the window to a field that takes focus. For that moment the field is where Veynode wants it. */
function hold(field: HTMLElement): void {
  if (middle === undefined) return;
  const { top, height } = field.getBoundingClientRect();
  field.style.translate = `0 ${Math.round(middle - top - height / 2)}px`;
  const release = () => (field.style.translate = "");
  // Whichever is first.
  setTimeout(release);
  requestAnimationFrame(release);
}
