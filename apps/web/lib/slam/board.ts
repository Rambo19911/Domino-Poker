import { about, after, apply, NO_MOTION, undo, type Motion, type Point } from "./geometry";
import type { SlamReach } from "./moment";
import { Mover } from "./mover";
import type { Pen } from "./particles";
import { atRest, isSteady, isStill, pushCamera, steady, stepBody, stepCamera, viewOf, type Body } from "./springs";
import { stagePlaces, type TableTiles } from "./tableTiles";
import type { Pose } from "./throw";

/** How much of a push the tiles of each place take. The player's own hand moves less than the others. */
const REACH: Readonly<Record<SlamReach, { readonly trick: number; readonly hand: number; readonly others: number }>> = {
  trick: { trick: 1, hand: 0, others: 0 },
  trickAndHand: { trick: 1, hand: 0.6, others: 0 },
  table: { trick: 1, hand: 0.6, others: 1 }
};
const PHONE_SHAKE = 0.6;
/** While it flies, the slammed tile is over everything a table shows, but under its buttons. */
const OVER_THE_TABLE = "9";
const TILE = { width: 80, height: 144, corner: 8 };

interface Tile {
  readonly mover: Mover;
  readonly body: Body;
  readonly inHand: boolean;
  /** How much of a push it takes. */
  readonly takes: number;
}

/**
 * The tiles of one table and the view of it, measured once as they lie and moved
 * from there. Everything given to it is in 1/80 of a tile's width: a phone's tiles
 * are larger on their stage, and so are the effects.
 */
export class Board {
  private readonly slammed: Tile;
  /** All the tiles the slam may move, the slammed one first. */
  private readonly tiles: readonly Tile[];
  private readonly camera = steady();
  private readonly stage: Mover;
  private readonly pressable: readonly Mover[];
  private readonly raised: Mover | null;
  /** What stands beside the slammed tile, such as its player's name: it comes with the tile. */
  private readonly beside: readonly Mover[];
  /** One unit in the stage's pixels, and one of those on the screen. */
  private readonly unit: number;
  private readonly zoom: number;
  private readonly middle: Point;
  /** The standard trumps and aces are clear: in the air, everything under them would show through. */
  private readonly clear: boolean;
  private shaken = false;

  constructor(
    private readonly table: TableTiles,
    landing: HTMLElement,
    reach: SlamReach | null
  ) {
    arrive(landing, table.stage);
    const { box, zoom, centreOf } = stagePlaces(table.stage);
    this.zoom = zoom;
    const tilesOf = (elements: readonly HTMLElement[], takes: number, inHand = false): Tile[] =>
      takes === 0 ? [] : elements.filter((element) => element !== landing).map((element) => ({ mover: new Mover(element, centreOf(element)), body: atRest(), inHand, takes }));
    const share = reach === null ? { trick: 0, hand: 0, others: 0 } : REACH[reach];
    this.slammed = { mover: new Mover(landing, centreOf(landing)), body: atRest(), inHand: false, takes: 0 };
    this.tiles = [this.slammed, ...tilesOf(table.trick, share.trick), ...tilesOf(table.hand, share.hand, true), ...tilesOf(table.others, share.others)];
    this.clear = getComputedStyle(landing).backgroundImage !== "none";
    this.unit = landing.getBoundingClientRect().width / this.zoom / TILE.width || 1;
    this.middle = { x: table.stage.offsetWidth / 2, y: table.stage.offsetHeight / 2 };
    this.stage = new Mover(table.stage, { x: box.left + box.width / 2, y: box.top + box.height / 2 });
    this.pressable = (reach === null ? [] : table.pressable).map((element) => new Mover(element, centreOf(element)));
    // A tile that is not thrown needs none of this.
    const layer = reach === null ? null : layerOf(landing, table.stage);
    this.raised = layer === null ? null : new Mover(layer, centreOf(layer));
    this.beside = layer === null || layer === landing ? [] : [...(landing.parentElement?.children ?? [])].filter((each): each is HTMLElement => each !== landing && each instanceof HTMLElement).map((each) => new Mover(each, centreOf(each)));
  }

  /** `at`, of the stage, from the slammed tile's place and in the effect's units. */
  fromLanding(at: Point): Point {
    const { centre } = this.slammed.mover;
    return { x: (at.x - centre.x) / this.unit, y: (at.y - centre.y) / this.unit };
  }

  /** Holds the slammed tile in its throw. */
  hold({ x, y, turn, lift }: Pose): void {
    this.raised?.set("z-index", OVER_THE_TABLE);
    for (const mover of this.beside) mover.set("opacity", "0");
    if (this.clear) this.slammed.mover.set("background-color", "var(--felt)");
    Object.assign(this.slammed.body, { ...atRest(), x, y, turn, lift });
    this.draw(this.slammed, NO_MOTION);
  }

  /** The slammed tile is down, with what is left of its fall. */
  land(): void {
    for (const mover of this.beside) mover.putBack();
    if (this.clear) this.slammed.mover.set("background-color", "");
    Object.assign(this.slammed.body, { ...atRest(), vLift: -3.2 });
  }

  /** The other tiles the slam reaches, with how far each is. */
  around(): readonly { readonly push: (x: number, y: number, turn: number, lift: number) => void; readonly x: number; readonly y: number; readonly far: number; readonly takes: number }[] {
    return this.tiles.slice(1).map(({ mover, body, takes }) => {
      const { x, y } = this.fromLanding(mover.centre);
      const push = (vx: number, vy: number, vTurn: number, vLift: number): void => {
        body.vx += vx;
        body.vy += vy;
        body.vTurn += vTurn;
        body.vLift += vLift;
      };
      return { push, x, y, far: Math.hypot(x, y), takes };
    });
  }

  shake(strength: number): void {
    this.shaken ||= strength > 0;
    pushCamera(this.camera, strength, 0, 1);
  }

  /** `dt` in seconds. */
  step(dt: number): void {
    for (const { body } of this.tiles) stepBody(body, dt);
    stepCamera(this.camera, dt);
  }

  get still(): boolean {
    return isSteady(this.camera) && this.tiles.every(({ body }) => isStill(body));
  }

  /** Puts every tile where it is `at` ms into the effect, and the view of the table with it. */
  show(at: number): void {
    const view = this.view(at);
    for (const tile of this.tiles) this.draw(tile, view);
    if (!this.shaken) return;
    this.stage.move(this.onScreen(view));
    // The whole stage moves, so what can be pressed is moved back.
    const back = undo(view);
    for (const mover of this.pressable) mover.move(back);
  }

  /** The pen draws in the effect's units from the middle of the slammed tile's place, and shakes with the table. `density`: the canvas's pixels for one of the screen's. */
  aim(pen: Pen, at: number, canvas: Point, density: number): void {
    const { scale, turn, x, y } = this.shaken ? this.onScreen(this.view(at)) : NO_MOTION;
    const angle = (turn * Math.PI) / 180;
    const [cos, sin] = [Math.cos(angle) * scale * density, Math.sin(angle) * scale * density];
    pen.setTransform(cos, sin, -sin, cos, (x - canvas.x) * density, (y - canvas.y) * density);
    const landing = this.screenPoint(this.slammed.mover.centre);
    pen.translate(landing.x, landing.y);
    pen.scale(this.unit * this.zoom, this.unit * this.zoom);
  }

  /** Takes what is drawn off the slammed tile: the lights come out from under it, and its pips are always read. */
  uncover(pen: Pen): void {
    const { body, mover } = this.slammed;
    if (!mover.element.isConnected) return;
    pen.save();
    pen.translate(body.x, body.y - body.lift * 46);
    pen.rotate((body.turn * Math.PI) / 180);
    pen.scale(1 + body.lift * 0.55, 1 + body.lift * 0.55);
    pen.globalCompositeOperation = "destination-out";
    pen.globalAlpha = 1;
    pen.lineJoin = "round";
    pen.lineWidth = 2 * TILE.corner;
    const [width, height] = [TILE.width - 2 * TILE.corner, TILE.height - 2 * TILE.corner];
    pen.beginPath();
    pen.rect(-width / 2, -height / 2, width, height);
    pen.fill();
    pen.stroke();
    pen.restore();
  }

  /** The slammed tile alone, sized about its middle. */
  size(scale: number): void {
    const { mover } = this.slammed;
    mover.move(about(mover.centre, { ...NO_MOTION, scale }));
  }

  /** A light around the slammed tile, and none on its face. */
  light(color: string): void {
    this.slammed.mover.set("filter", `drop-shadow(0 0 26px ${color})`);
  }

  /** Everything is as the table drew it. */
  putBack(): void {
    for (const { mover } of this.tiles) mover.putBack();
    for (const mover of [this.stage, ...this.pressable, ...this.beside, ...(this.raised === null ? [] : [this.raised])]) mover.putBack();
  }

  private draw({ mover, body, inHand }: Tile, view: Motion): void {
    const { x, y, turn, lift } = body;
    const moved = about(mover.centre, { scale: 1 + lift * 0.55, turn, x: x * this.unit, y: (y - lift * 46) * this.unit });
    mover.move(inHand ? after(moved, view) : moved);
    // The higher the tile, the farther and the softer its shadow.
    if (lift > 0.02) mover.set("filter", `drop-shadow(${(lift * 10).toFixed(1)}px ${(lift * 52).toFixed(1)}px ${(lift * 46).toFixed(1)}px rgb(0 0 0 / ${(0.42 - Math.min(1, lift) * 0.14).toFixed(3)}))`);
    else mover.set("filter", "");
  }

  /** The view of the table, in the stage's pixels. */
  private view(at: number): Motion {
    if (!this.shaken) return NO_MOTION;
    const { x, y, turn, scale } = viewOf(this.camera, at);
    const part = this.table.phone ? PHONE_SHAKE : 1;
    return about(this.middle, { scale: 1 + (scale - 1) * part, turn: turn * part, x: x * part * this.unit, y: y * part * this.unit });
  }

  /** The same motion in the pixels of the screen. */
  private onScreen({ scale, turn, x, y }: Motion): Motion {
    const corner = this.screenPoint({ x: 0, y: 0 });
    const moved = this.screenPoint({ x, y });
    const turned = apply({ scale, turn, x: 0, y: 0 }, corner);
    return { scale, turn, x: moved.x - turned.x, y: moved.y - turned.y };
  }

  private screenPoint({ x, y }: Point): Point {
    const { centre } = this.stage;
    return { x: centre.x + (x - this.middle.x) * this.zoom, y: centre.y + (y - this.middle.y) * this.zoom };
  }
}

/** The tile is in its place now: what the table lets it come in with is over. */
function arrive(tile: HTMLElement, stage: HTMLElement): void {
  for (let element: HTMLElement | null = tile; element !== null && element !== stage; element = element.parentElement) {
    for (const animation of element.getAnimations?.() ?? []) {
      if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish();
    }
  }
}

/** The part of the stage that holds `tile`. */
function layerOf(tile: HTMLElement, stage: HTMLElement): HTMLElement | null {
  let layer: HTMLElement | null = tile;
  while (layer !== null && layer.parentElement !== stage) layer = layer.parentElement;
  return layer;
}
