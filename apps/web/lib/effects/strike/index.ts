import type { CrestDesign } from "@domino-poker/shared";

import { crestLayers, drawnCrest } from "../../teams/crestDrawing";
import { loadPicture } from "../../slam/picture";
import { ScenePlayer, type SceneEnd } from "../scenePlayer";
import { Card } from "./card";
import { castMetal, toneOf, type Metal } from "./metal";
import { MOMENTS, seenAt, shakeAt } from "./moments";
import { Scene } from "./scene";
import { SHEET_PICTURE } from "./sheet";
import { glideAt, glided, stageOf, type Glide, type Measured } from "./stage";

/** Sharper than this nobody sees what glows and flies, and it takes the card so much longer. */
const MOST_RATIO = 1.5;
/** On a very large screen it is drawn with so many points, and shown larger. */
const MOST_POINTS = 2_560 * 1_440;
/** One moment of each layer. The first time the card draws a layer it takes long: that is done before anybody looks. */
const REHEARSED = [0.1, 0.6, 1.2, 1.5, 2.1, 2.7] as const;

export interface Watched {
  /** `moved`: how far what stands in the hall is from its place; `shaken`: how far all of it is. */
  readonly onFrame: (time: number, moved: Glide, shaken: readonly [across: number, down: number]) => void;
  readonly onEnd: (end: SceneEnd) => void;
}

/** Its one large picture. */
export const loadAhead = (): Promise<unknown> => loadPicture(SHEET_PICTURE);

const nextTurn = (): Promise<void> => new Promise((go) => setTimeout(go));

/** The scene of a team that is founded, for one crest: ready on the graphics card, and on a canvas of its own. */
export class Strike {
  private player: ScenePlayer | null = null;

  private constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly card: Card,
    private readonly scene: Scene,
    private readonly metal: Metal
  ) {}

  /**
   * Made ready ahead, in steps between which the page goes on. `hall`: the address of its picture; `measured`: where it
   * will be played, as far as that is known by now. `null`: this browser can not draw it, or `isOver` said meanwhile that
   * nobody waits for it.
   */
  static async of(design: CrestDesign, hall: string, measured: Measured, isOver: () => boolean): Promise<Strike | null> {
    const canvas = document.createElement("canvas");
    const card = Card.of(canvas);
    if (card === null) return null;
    let strike: Strike | null = null;
    try {
      const [sheet, room, metal, whole] = await Promise.all([
        loadPicture(SHEET_PICTURE),
        loadPicture(hall),
        crestLayers(design).then((layers) => castMetal(layers, design, isOver)),
        drawnCrest(design, { size: "large" }, isOver)
      ]);
      if (metal !== null && whole !== null) {
        fit(canvas, measured);
        strike = new Strike(canvas, card, new Scene(card, { sheet, hall: room, metal, whole, tone: toneOf(design) }, canvas.width, canvas.height), metal);
        await strike.rehearse(measured, isOver);
      }
      return isOver() ? null : strike;
    } finally {
      if (strike === null || isOver()) shut(card, canvas);
    }
  }

  private async rehearse(measured: Measured, isOver: () => boolean): Promise<void> {
    const stage = stageOf(measured, this.metal);
    for (const time of REHEARSED) {
      await nextTurn();
      if (isOver()) return;
      this.scene.draw(stage, time);
    }
  }

  /** Once at a time. What it is given back ends it at once. */
  play(measured: Measured, { onFrame, onEnd }: Watched): () => void {
    const { canvas, scene } = this;
    if (fit(canvas, measured)) scene.fit(canvas.width, canvas.height);
    const stage = stageOf(measured, this.metal);
    const player = new ScenePlayer(
      (time) => {
        const moved = glideAt(measured, time);
        scene.draw(glided(stage, moved), time);
        canvas.style.opacity = String(seenAt(time));
        const [across, down] = shakeAt(time);
        onFrame(time, moved, [(across * stage.crest.side) / 1_000, (down * stage.crest.side) / 1_000]);
      },
      MOMENTS.end,
      (end) => {
        canvas.removeEventListener("webglcontextlost", player.end);
        onEnd(end);
      }
    );
    this.player = player;
    canvas.addEventListener("webglcontextlost", player.end);
    player.play();
    return player.end;
  }

  /** Gives back all it took of the card. */
  close(): void {
    this.player?.end();
    shut(this.card, this.canvas);
  }
}

/** The canvas is as large as the page it lies over. Whether it was not before. */
function fit(canvas: HTMLCanvasElement, { width, height }: Pick<Measured, "width" | "height">): boolean {
  const ratio = Math.min(window.devicePixelRatio, MOST_RATIO, Math.sqrt(MOST_POINTS / (width * height)));
  const [wide, high] = [Math.round(width * ratio), Math.round(height * ratio)];
  if (canvas.width === wide && canvas.height === high) return false;
  Object.assign(canvas, { width: wide, height: high });
  return true;
}

function shut(card: Card, canvas: HTMLCanvasElement): void {
  card.close();
  Object.assign(canvas, { width: 0, height: 0 });
}
