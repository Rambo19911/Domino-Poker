import { fileURLToPath } from "node:url";
import { parentPort, Worker, workerData } from "node:worker_threads";

import { composeCrest, CREST_SIZES, crestCode, crestFiles, parseCrest, PLAIN_CREST, smallCrest, type CrestDesign, type CrestLayers, type CrestSize, type Enamel, type Picture } from "@domino-poker/shared";
import sharp from "sharp";

/** A crest as it is kept: WebP in each width. */
export type CrestPictures = Readonly<Record<CrestSize, Uint8Array>>;

export interface FoundCrest {
  /** Null: it is not drawn. */
  readonly bytes: Uint8Array | null;
  /** A team has it, or has had it. */
  readonly isWorn: boolean;
}

/** The pictures of crests (migration 0044). A code never has another picture, so none is ever changed or taken away. */
export interface CrestStore {
  /** `standsFor`: a crest in whose place this one is shown, so that it is worn when that one is. */
  findTeamCrest(code: string, size: CrestSize, standsFor?: string): Promise<FoundCrest>;
  /** What is kept already stays: another server may have drawn it at the same time. */
  keepTeamCrest(code: string, pictures: CrestPictures, now: number): Promise<void>;
}

/** The parts of the crest lie once in the release: the page puts crests together from the same files. `src/teams/` and `dist/teams/` are equally deep. */
const PARTS = new URL("../../../web/public/assets/teams/crest/", import.meta.url);
/** Of the finished picture. */
const WEBP_QUALITY = 88;

/** The parts, read. */
async function layersOf(design: CrestDesign): Promise<CrestLayers<Picture>> {
  const { shield, pattern, figure, frame, laurel } = crestFiles(design);
  const [ofShield, ofPattern, ofFigure, ofFrame, ofLaurel] = await Promise.all([bothOf(shield), pattern && bothOf(pattern), read(figure), read(frame), laurel === null ? null : read(laurel)]);
  return { shield: ofShield, pattern: ofPattern, figure: ofFigure, frame: ofFrame, laurel: ofLaurel };
}

async function bothOf(enamel: Enamel<string>): Promise<Enamel<Picture>> {
  const [light, gloss] = await Promise.all([read(enamel.light), read(enamel.gloss)]);
  return { light, gloss };
}

async function read(file: string): Promise<Picture> {
  const { data, info } = await sharp(fileURLToPath(new URL(`${file}.webp`, PARTS))).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
}

interface Composition {
  readonly layers: CrestLayers<Picture>;
  readonly design: CrestDesign;
}

/** Some hundred milliseconds of nothing but numbers: in a thread of its own, or every table would stand still for them. */
function composed(composition: Composition): Promise<Picture> {
  return new Promise((resolve, reject) => {
    const thread = new Worker(new URL(import.meta.url), { workerData: { composition } });
    thread.once("message", resolve).once("error", reject);
    // After an answer this says nothing any more.
    thread.once("exit", () => reject(new Error("The thread ended without a crest.")));
  });
}

// That thread runs this same file. In a test Node runs it unbuilt and only leaves the types out: so it loads nothing but packages, and has no `constructor(private …)`.
const { composition } = (workerData ?? {}) as { readonly composition?: Composition };
if (composition !== undefined) parentPort!.postMessage(composeCrest(composition.layers, composition.design));

export async function drawCrest(design: CrestDesign): Promise<CrestPictures> {
  const { width, height, data } = await composed({ layers: await layersOf(design), design });
  const drawn = sharp(data, { raw: { width, height, channels: 4 } });
  const [at96, at256, at1024] = await Promise.all(CREST_SIZES.map((size) => drawn.clone().resize(size, size).webp({ quality: WEBP_QUALITY }).toBuffer()));
  return { 96: at96!, 256: at256!, 1024: at1024! };
}

export interface CrestsOptions {
  readonly store: CrestStore;
  readonly draw: typeof drawCrest;
  readonly clock: () => number;
  /** A crest could not be drawn. It is drawn when it is asked for again. */
  readonly onFailure: (error: unknown) => void;
}

/** The pictures of the teams' crests. Each is drawn once, and only one at a time: a team is founded rarely, and the games need the computer. */
export class Crests {
  private readonly options: CrestsOptions;
  /** Ends with the last crest that was asked for. */
  private last: Promise<void> = Promise.resolve();

  constructor(options: CrestsOptions) {
    this.options = options;
  }

  /** `undefined`: no team has had this crest. */
  async find(code: string, size: CrestSize): Promise<FoundCrest | undefined> {
    const design = parseCrest(code);
    if (design === undefined) return undefined;
    // What `smallCrest` makes of a crest is written in no team's row.
    const standsFor = design.frame === "gold" ? crestCode({ ...design, frame: "laurel" }) : code;
    const found = await this.options.store.findTeamCrest(code, size, standsFor);
    return found.bytes !== null || found.isWorn || code === PLAIN_CREST ? found : undefined;
  }

  /** Draws the crest of a team; after it, without holding anybody up, the one shown for it where there is little room. Nobody hears of a failure. */
  prepare(code: string): Promise<void> {
    const drawing = this.draw(code);
    void this.draw(smallCrest(code));
    return drawing;
  }

  /** Draws a crest, if it is not drawn when its turn comes. Ends when it is kept, or could not be drawn. */
  draw(code: string): Promise<void> {
    this.last = this.last.then(() => this.keep(code)).catch(this.options.onFailure);
    return this.last;
  }

  /** Resolves when all that was to be drawn until now is done. */
  settled(): Promise<void> {
    return this.last;
  }

  private async keep(code: string): Promise<void> {
    const { store, draw, clock } = this.options;
    const design = parseCrest(code);
    if (design === undefined || (await store.findTeamCrest(code, 96)).bytes !== null) return;
    await store.keepTeamCrest(code, await draw(design), clock());
  }
}
