/** The page's side of an MCP App (spec 2026-01-26): JSON-RPC with whoever shows it, over `postMessage`. */

type Json = Record<string, unknown>;
type ToolResult = { content?: { type: string; text?: string }[]; structuredContent?: unknown; isError?: boolean };

export type HostListener = {
  /** What the host says of itself: at first all of it, later what has changed. */
  onContext: (context: Json) => void;
  /** What it has kept of this tab for the page, once at the beginning. */
  onKept: (state: unknown) => void;
  /** The call that brought the page has ended. */
  onResult: (result: unknown) => void;
  /** It takes the page away. */
  onEnd: () => void;
};

/** With no answer for so long there will be none: a phone may lose one on the way, and nobody says so. */
const ANSWER_MS = 30_000;
export class LateError extends Error {}

let last = 0;
let isTakingPictures = false;
let isTakingFiles = false;
const waiting = new Map<number, { resolve: (result: unknown) => void; reject: (error: Error) => void }>();

// Whoever holds the frame gets it. Nothing here is a secret from them: they carry the tools' answers too.
const post = (message: Json) => parent.postMessage({ jsonrpc: "2.0", ...message }, "*");

const request = (method: string, params: Json) =>
  new Promise<unknown>((resolve, reject) => {
    waiting.set(++last, { resolve, reject });
    post({ id: last, method, params });
  });

export const notify = (method: string, params: Json) => post({ method, params });

/** Calls a tool of the App's own server. What went wrong is for the person to read. `ms`: so long it may take. */
export async function call<Result>(name: string, args: Json = {}, ms = ANSWER_MS): Promise<Result> {
  let late: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<never>((_, reject) => {
    late = setTimeout(() => reject(new LateError("The computer does not answer. It may be very busy")), ms);
  });
  const asked = request("tools/call", { name, arguments: args });
  const result = (await Promise.race([asked, tooLate]).finally(() => clearTimeout(late))) as ToolResult;
  const words = (result.content ?? []).map(({ text = "" }) => text).join("\n");
  if (result.isError) throw new Error(words || "It did not work");
  return result.structuredContent as Result;
}

export async function connect({ onContext, onKept, onResult, onEnd }: HostListener): Promise<void> {
  addEventListener("message", ({ source, data }: MessageEvent<Json>) => {
    if (source !== parent || data?.jsonrpc !== "2.0") return;
    if (data.method === undefined) {
      const one = waiting.get(data.id as number);
      waiting.delete(data.id as number);
      if (data.error) one?.reject(new Error(String((data.error as Json).message)));
      else one?.resolve(data.result);
      return;
    }
    if (data.method === "ui/notifications/host-context-changed") onContext((data.params ?? {}) as Json);
    if (data.method === "ui/notifications/tool-result") onResult(data.params);
    if (data.method === "ui/resource-teardown") onEnd();
    if (data.id !== undefined) post({ id: data.id, result: {} });
  });
  const {
    hostContext = {},
    hostCapabilities,
    hostInfo,
  } = (await request("ui/initialize", {
    protocolVersion: "2026-01-26",
    appInfo: { name: "iOS simulator", version: "0.0.0" },
    appCapabilities: { availableDisplayModes: ["inline", "fullscreen"] },
  })) as { hostContext?: Json; hostCapabilities?: { message?: Json }; hostInfo?: { name?: string } };
  // Others send a message at once, and the person only wants to add something to theirs.
  const isVeynode = hostInfo?.name === "Veynode";
  isTakingPictures = isVeynode && hostCapabilities?.message?.image !== undefined;
  isTakingFiles = isVeynode && hostCapabilities?.message?.resourceLink !== undefined;
  onKept((hostContext as { viewState?: unknown }).viewState);
  onContext(hostContext);
  notify("ui/notifications/initialized", {});
}

/** Kept for this tab, where the host keeps anything. */
export const keep = (state: Json): void => void request("ui/set-view-state", { state }).catch(() => {});

/** The agent hears this with the person's next words. Each one takes the place of the last. */
export const note = (text: string): Promise<unknown> =>
  request("ui/update-model-context", { content: [{ type: "text", text }] });

/** Whether `addPicture` works here. */
export const takesPictures = (): boolean => isTakingPictures;

/** Puts a picture beside what the person writes, for them to send with it. */
export async function addPicture(picture: Blob): Promise<void> {
  const address = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("The picture could not be read"));
    reader.readAsDataURL(picture);
  });
  const content = [{ type: "image", data: address.slice(address.indexOf(",") + 1), mimeType: picture.type }];
  const { isError } = ((await request("ui/message", { role: "user", content })) ?? {}) as ToolResult;
  if (isError) throw new Error("The picture was not taken");
}

/** Whether `addFilm` works here. */
export const takesFilms = (): boolean => isTakingFiles;

/** Puts a film on the computer's disk beside what the person writes. Only its address goes there. */
export async function addFilm(path: string): Promise<void> {
  const content = [
    { type: "resource_link", uri: addressOf(path), name: path.split(/[\\/]/).at(-1), mimeType: "video/mp4" },
  ];
  const { isError } = ((await request("ui/message", { role: "user", content })) ?? {}) as ToolResult;
  if (isError) throw new Error("The recording was not taken");
}

/** The `file:` address of a path from the root on, of Windows too. */
export function addressOf(path: string): string {
  const [first = "", ...rest] = (/^[a-z]:\\/i.test(path) ? `/${path.replaceAll("\\", "/")}` : path).split("/").slice(1);
  // The letter of a disk keeps its colon.
  const names = [/^[a-z]:$/i.test(first) ? first : encodeURIComponent(first), ...rest.map(encodeURIComponent)];
  return `file:///${names.join("/")}`;
}

/** Puts a text of the person's into the chat, or else on the clipboard. Answers what has become of it. */
export async function putInChat(text: string): Promise<string> {
  try {
    const { isError } = ((await request("ui/message", { role: "user", content: [{ type: "text", text }] })) ??
      {}) as ToolResult;
    if (isError) throw new Error("It was not taken");
    return "It is in the chat";
  } catch {
    // Not every program takes one. A frame may not use `navigator.clipboard`, but this works after a press.
    const field = document.createElement("textarea");
    field.value = text;
    document.body.append(field);
    field.select();
    // oxlint-disable-next-line typescript/no-deprecated
    const isCopied = document.execCommand("copy");
    field.remove();
    if (!isCopied) throw new Error("This program takes no text from here. Tell the agent what is missing");
    return "Copied. Paste it into the chat";
  }
}
