import type { Frame } from "../messages";
import { bytesOf } from "./bytes";

/** Draws it, and does not keep it: they are large, so there is only one at a time. */
async function withPicture(src: string, use: (picture: ImageBitmap) => void): Promise<void> {
  const picture = await createImageBitmap(new Blob([bytesOf(src.split(",")[1]!)], { type: "image/png" }));
  use(picture);
  picture.close();
}

/** The picture lies this far under the case at its corners, of their radius. Without that it would look out behind them. */
const UNDER = 0.8;

/** The radius for each corner of the screen, from the upper left one on: a Duo is round on one side only. */
function cornersOf(hole: ImageBitmap, { width, height }: { width: number; height: number }): number[] {
  const canvas = new OffscreenCanvas(Math.round(width), Math.round(height));
  const pen = canvas.getContext("2d", { willReadFrequently: true })!;
  pen.drawImage(hole, 0, 0, canvas.width, canvas.height);
  const size = Math.floor(Math.min(canvas.width, canvas.height) / 4);
  const corners = [
    [false, false],
    [true, false],
    [true, true],
    [false, true],
  ] as const;
  return corners.map(([isRight, isLow]) => {
    const { data } = pen.getImageData(isRight ? canvas.width - size : 0, isLow ? canvas.height - size : 0, size, size);
    const isSeen = (i: number) =>
      data[4 * ((isLow ? size - 1 - i : i) * size + (isRight ? size - 1 - i : i)) + 3]! >= 128;
    let i = 0;
    while (i < size && !isSeen(i)) i++;
    // So far a round corner reaches inwards on the way to its middle.
    return Math.round((i / (1 - Math.SQRT1_2)) * UNDER);
  });
}

/**
 * The device around the screen, with a hole where that is seen. One small picture instead of three large ones, and
 * nothing that has to be cut out of the video each time that changes. `sharp`: so many pixels for a point.
 */
export async function drawCase(
  { width, height, body, screen, mask, bar }: Frame,
  sharp: number,
): Promise<{ picture: HTMLCanvasElement; corners: number[] | undefined }> {
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width: Math.round(width * sharp), height: Math.round(height * sharp) });
  const pen = canvas.getContext("2d")!;
  pen.imageSmoothingQuality = "high";
  pen.scale(canvas.width / width, canvas.height / height);
  await withPicture(body.image, (whole) => pen.drawImage(whole, body.x, body.y, body.width, body.height));
  let corners: number[] | undefined;
  pen.globalCompositeOperation = "destination-out";
  if (mask !== undefined)
    await withPicture(mask, (hole) => {
      pen.drawImage(hole, screen.x, screen.y, screen.width, screen.height);
      corners = cornersOf(hole, screen);
    });
  else {
    pen.roundRect(screen.x, screen.y, screen.width, screen.height, Math.round(screen.width / 9));
    pen.fill();
  }
  pen.globalCompositeOperation = "source-over";
  if (bar)
    await withPicture(bar.image, (over) =>
      pen.drawImage(over, screen.x + bar.x, screen.y + bar.y, bar.width, bar.height),
    );
  return { picture: canvas, corners };
}
