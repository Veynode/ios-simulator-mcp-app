import { afterEach, expect, spyOn, test } from "bun:test";

import { EDGE, type FromPage, type Heard, UNIT } from "../messages";
import { Screens } from "./screens";
import { type Smaller, SmallerError } from "./smaller";

const PICTURES = 20;
const picture = (data: number) => [0, 0, 0, 2, 3, data];

const SHOWN = { id: "one", name: "iPhone", folds: false };

const closing: (() => void)[] = [];
afterEach(() => {
  for (const close of closing.splice(0)) close();
});

/** The stand-in below gives no real video. */
const notSmaller = (): Smaller => ({
  longest: () => {},
  more: () => {},
  units: { [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(new SmallerError("Not here")) }) },
});

/** Stands in for serve-sim: so many pictures at once, and it keeps the touches. */
function setup(makeSmaller: () => Smaller = notSmaller) {
  const touches: { type: string; x: number; edge?: number }[] = [];
  let touched = () => {};
  const engine = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(request, server) {
      if (server.upgrade(request)) return undefined;
      // Xcode has no drawing of it.
      if (new URL(request.url).pathname === "/grid/api") return Response.json({ devices: [] });
      const pictures = Array.from({ length: PICTURES }, (_, i) => picture(i)).flat();
      const body = new ReadableStream({ start: (stream) => stream.enqueue(Uint8Array.from(pictures)) });
      return new Response(body);
    },
    websocket: {
      message(_, message) {
        touches.push(JSON.parse((message as Buffer).toString("utf8", 1)) as (typeof touches)[number]);
        touched();
      },
    },
  });
  const at = `http://127.0.0.1:${engine.port}`;
  let watching = 0;
  const watch = () => {
    watching++;
    return Promise.resolve({
      engine: { root: at, helper: `${at}/helper` },
      leave: () => {
        watching--;
      },
    });
  };
  const screens = new Screens({ watch }, makeSmaller);
  closing.push(
    () => screens.close(),
    () => void engine.stop(true),
  );
  return {
    screens,
    touches,
    watching: () => watching,
    /** Once so many touches have come. */
    touchesAre: (count: number) =>
      new Promise<void>((resolve) => {
        touched = () => touches.length >= count && resolve();
        touched();
      }),
  };
}

function open(address: string) {
  const socket = new WebSocket(address);
  socket.binaryType = "arraybuffer";
  const pictures: number[] = [];
  let came = () => {};
  socket.onmessage = ({ data }) => {
    if (typeof data === "string") return;
    pictures.push(new Uint8Array(data as ArrayBuffer)[1]!);
    came();
  };
  return {
    socket,
    pictures,
    send: (message: FromPage) => socket.send(JSON.stringify(message)),
    picturesAre: (count: number) =>
      new Promise<void>((resolve) => {
        came = () => pictures.length >= count && resolve();
        came();
      }),
    /** Everything that was sent before is there by then. */
    settled: () =>
      new Promise<void>((resolve) => {
        // Bun's own: a browser's has no pings.
        const pinged = socket as WebSocket & { ping: () => void };
        pinged.addEventListener("pong" as "message", () => resolve(), { once: true });
        pinged.ping();
      }),
  };
}

test("a ticket is good for one connection", async () => {
  const { screens } = setup();
  const address = (await screens.ticket(SHOWN)).address;
  const first = open(address);
  await first.picturesAre(1);
  const refused = Promise.withResolvers<void>();
  const second = new WebSocket(address);
  second.onopen = () => refused.reject(new Error("It was let in"));
  second.onerror = () => refused.resolve();
  await refused.promise;
});

test("holds back the pictures a page has not caught up with, and loses none", async () => {
  const { screens } = setup();
  const page = open((await screens.ticket(SHOWN)).address);
  await page.picturesAre(8);
  await page.settled();
  expect(page.pictures.length).toBe(8);
  page.send({ seen: 3 });
  await page.picturesAre(11);
  await page.settled();
  expect(page.pictures.length).toBe(11);
  page.send({ seen: 8 });
  await page.picturesAre(19);
  page.send({ seen: 8 });
  await page.picturesAre(PICTURES);
  expect(page.pictures).toEqual(Array.from({ length: PICTURES }, (_, i) => i));
});

test("lifts the finger of a page that goes, and does not watch any more", async () => {
  const { screens, touches, touchesAre, watching } = setup();
  const page = open((await screens.ticket(SHOWN)).address);
  await page.picturesAre(1);
  // The way to serve-sim may open a moment later than the pictures come: until then touches are left out.
  while (touches.length === 0) {
    page.send({ touch: "begin", x: 0.25, y: 0.99, edge: EDGE.bottom });
    await page.settled();
  }
  const begun = touches.length;
  page.socket.close();
  await touchesAre(begun + 1);
  expect(touches.at(-1)).toMatchObject({ type: "end", x: 0.25, edge: 3 });
  expect(watching()).toBe(0);
});

test("goes on after a message that makes no sense, and after a simulator that does not start", async () => {
  const { screens, touches, touchesAre } = setup();
  const page = open((await screens.ticket(SHOWN)).address);
  await page.picturesAre(1);
  for (const wrong of ["{", "null", '{"do":"constructor"}']) page.socket.send(wrong);
  while (touches.length === 0) {
    page.send({ touch: "begin", x: 0.5, y: 0.5, edge: EDGE.none });
    await page.settled();
  }
  await touchesAre(1);

  const told = spyOn(console, "error").mockImplementation(() => {});
  closing.push(() => told.mockRestore());
  const none = new Screens({ watch: () => Promise.reject(new Error("It does not start")) });
  closing.push(() => none.close());
  const closed = Promise.withResolvers<string>();
  new WebSocket((await none.ticket(SHOWN)).address).addEventListener("close", ({ reason }) => closed.resolve(reason));
  expect(await closed.promise).toBe("It does not start");
});

test("a page that cannot connect here gets the same by way of its host", async () => {
  const { screens, touches, touchesAre, watching } = setup();
  const told = spyOn(console, "error").mockImplementation(() => {});
  closing.push(() => told.mockRestore());
  const { ticket } = await screens.ticket(SHOWN);
  const pictures: number[] = [];
  const numbers: number[] = [];
  const take = ({ number, units }: Heard) => {
    numbers.push(number);
    for (const unit of units) pictures.push(Buffer.from(unit, "base64")[1]!);
  };
  // Two questions are open at once, as a page has them, and each says what was seen of the answers before. Neither waits
  // for the other: after the last picture one stays open until there is other news, which a slow Mac takes long for.
  let seen = 0;
  const ask = async () => {
    while (pictures.length < PICTURES) {
      const more = pictures.length - seen;
      seen = pictures.length;
      take(await screens.hear(ticket, more));
      expect(pictures.length - seen).toBeLessThanOrEqual(13);
    }
  };
  await Promise.race([ask(), ask()]);
  expect(pictures).toEqual(Array.from({ length: PICTURES }, (_, i) => i));
  expect(numbers).toEqual(numbers.map((_, i) => i + 1));

  await screens.say({
    ticket,
    number: 1,
    said: [{ at: 0, said: { touch: "begin", x: 0.5, y: 0.5, edge: EDGE.none } }],
  });
  await touchesAre(1);
  screens.leave(ticket);
  await touchesAre(2);
  expect(touches.at(-1)).toMatchObject({ type: "end" });
  expect(watching()).toBe(0);
  expect(() => screens.hear(ticket, 0)).toThrow("has left");
});

test("what makes the pictures smaller is begun again when it hangs, and only then left out", async () => {
  const told = spyOn(console, "error").mockImplementation(() => {});
  closing.push(() => told.mockRestore());
  let begun = 0;
  const units = async function* () {
    begun++;
    yield Uint8Array.of(UNIT.key, 100 + begun);
    throw new SmallerError("It hangs");
  };
  const { screens } = setup(() => ({ longest: () => {}, more: () => {}, units: units() }));
  const { ticket } = await screens.ticket(SHOWN);
  const got: number[] = [];
  while (!got.includes(0))
    for (const unit of (await screens.hear(ticket, 0)).units) got.push(Buffer.from(unit, "base64")[1]!);
  expect(got.slice(0, 4)).toEqual([101, 102, 103, 0]);
  expect(begun).toBe(3);
  screens.leave(ticket);
});

test("a page that is somewhere else has the pictures made smaller, and says how large it needs them", async () => {
  const asked: string[] = [];
  const units = async function* () {
    yield Uint8Array.of(UNIT.key, 1);
    await new Promise(() => {});
  };
  const { screens } = setup(() => ({
    longest: (pixels) => asked.push(`longest ${pixels}`),
    more: (pictures) => asked.push(`more ${pictures}`),
    units: units(),
  }));
  const { ticket } = await screens.ticket(SHOWN);
  const got: string[] = [];
  while (got.length === 0) got.push(...(await screens.hear(ticket, 0)).units);
  expect(got).toEqual([Buffer.of(UNIT.key, 1).toString("base64")]);
  void screens.hear(ticket, 1);
  await screens.say({ ticket, number: 1, said: [{ at: 0, said: { longest: 960 } }] });
  await Bun.sleep(1);
  expect(asked).toEqual(["more 1", "longest 960"]);
  screens.leave(ticket);
});
