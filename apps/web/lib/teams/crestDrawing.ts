import { composeCrest, crestFiles, parseCrest, type CrestDesign, type CrestLayers, type Enamel, type Picture } from "@domino-poker/shared";

import { loadPicture } from "../slam/picture";

/**
 * Crests drawn by the page: put together from the same parts and by the same `composeCrest` as the server's picture. It is
 * all numbers and no blending of the browser's, or the crest that is founded would not be the one that was chosen.
 */

/** The address of a part, by the name `crestFiles` has for it. */
export const partAddress = (file: string): string => `/assets/teams/crest/${file}.webp`;

/** In the place of a part that is left out. */
const NOTHING: Picture = { width: 1, height: 1, data: new Uint8ClampedArray(4) };

/** The parts, read at one size, each `side` points wide. */
class Shelf {
  private readonly pictures = new Map<string, Promise<Picture>>();

  /** `most`: so many are kept, those that were asked for last. */
  constructor(
    private readonly side: number,
    private readonly most: number
  ) {}

  get(file: string): Promise<Picture> {
    const picture = this.pictures.get(file) ?? this.read(file);
    this.pictures.delete(file);
    this.pictures.set(file, picture);
    const [oldest] = this.pictures.keys();
    if (this.pictures.size > this.most) this.pictures.delete(oldest!);
    return picture;
  }

  private read(file: string): Promise<Picture> {
    const picture = loadPicture(partAddress(file)).then((image) => pointsOf(image, this.side));
    // The next one may have better luck.
    picture.catch(() => this.pictures.delete(file));
    return picture;
  }
}

function pointsOf(image: HTMLImageElement, side: number): Picture {
  const pen = penOf(document.createElement("canvas"), side, true);
  pen.imageSmoothingQuality = "high";
  pen.drawImage(image, 0, 0, side, side);
  // The browser's own object has its width and height where a copy (`{ ...picture }`) does not take them along.
  const { width, height, data } = pen.getImageData(0, 0, side, side);
  return { width, height, data };
}

/** An empty square of that size to draw on. */
function penOf(canvas: HTMLCanvasElement, side: number, willReadFrequently = false): CanvasRenderingContext2D {
  Object.assign(canvas, { width: side, height: side });
  const pen = canvas.getContext("2d", { willReadFrequently });
  if (pen === null) throw new Error("A canvas cannot be drawn on");
  return pen;
}

/** `large`: as sharp as the parts the page has. Each takes a megabyte: those of the last few crests are enough. `small`: to choose from. */
const SHELVES = { large: new Shelf(512, 24), small: new Shelf(160, Infinity) } as const;

export interface HowToDraw {
  readonly size: keyof typeof SHELVES;
  /** What of the crest is left out. */
  readonly without?: "figure" | undefined;
}

/** The parts of a crest, all read at one size. */
export const crestLayers = (design: CrestDesign): Promise<CrestLayers<Picture>> => layersOf(design, { size: "large" });

/** The parts of the crest a player wears (`useWornCrest`), for an effect that draws each by itself. The whole crest on a canvas is its picture (`wornCrestAddress`). */
export const wornCrestLayers = (code: string): Promise<CrestLayers<Picture>> => crestLayers(parseCrest(code)!);

/** The addresses of the parts of that crest; none for one that this page cannot read. */
export function wornCrestParts(code: string): readonly string[] {
  const design = parseCrest(code);
  if (design === undefined) return [];
  const { shield, pattern, figure, frame, laurel } = crestFiles(design, true);
  return [shield.light, shield.gloss, pattern?.light, pattern?.gloss, figure, frame, laurel].flatMap((file) => (file ? partAddress(file) : []));
}

async function layersOf(design: CrestDesign, { size, without }: HowToDraw): Promise<CrestLayers<Picture>> {
  const files = crestFiles(design, true);
  const read = (file: string): Promise<Picture> => SHELVES[size].get(file);
  const both = async ({ light, gloss }: Enamel<string>): Promise<Enamel<Picture>> => {
    const [ofLight, ofGloss] = await Promise.all([read(light), read(gloss)]);
    return { light: ofLight, gloss: ofGloss };
  };
  const [shield, pattern, figure, frame, laurel] = await Promise.all([
    both(files.shield),
    files.pattern && both(files.pattern),
    without === undefined ? read(files.figure) : NOTHING,
    read(files.frame),
    files.laurel === null ? null : read(files.laurel)
  ]);
  return { shield, pattern, figure, frame, laurel };
}

/** Ends with the last crest that waits to be drawn. */
let last: Promise<unknown> = Promise.resolve();

/** One after another, and between two of them the page goes on: a colour that is picked changes two dozen of them. */
function inTurn<Made>(make: () => Made): Promise<Made> {
  const made = last.then(() => new Promise<void>((go) => setTimeout(go))).then(make);
  last = made.catch(() => undefined);
  return made;
}

/** The crest as a picture of points. `null`: `isOver` said meanwhile that nobody wants it any more. */
export async function drawnCrest(design: CrestDesign, how: HowToDraw, isOver: () => boolean): Promise<ImageData | null> {
  const layers = await layersOf(design, how);
  return inTurn(() => {
    if (isOver()) return null;
    const { data, width, height } = composeCrest(layers, design);
    return new ImageData(new Uint8ClampedArray(data), width, height);
  });
}

export const paint = (canvas: HTMLCanvasElement, image: ImageData): void => penOf(canvas, image.width).putImageData(image, 0, 0);
