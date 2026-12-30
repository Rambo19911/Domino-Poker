import type { HitTile, ReachedTile } from "./effects/slamFx";
import { about, after, apply, NO_MOTION, undo, type Motion, type Point } from "./geometry";
import { halo } from "./halo";
import type { SlamReach } from "./moment";
import { Mover } from "./mover";
import type { Pen } from "./particles";
import { atRest, isSteady, isStill, pushCamera, steady, stepBody, stepCamera, viewOf, type Body, type Spring } from "./springs";
import { isOpenTile, stagePlaces, tilesOn, type Place, type TableTiles } from "./tableTiles";
import type { Pose, Start } from "./throw";
import { TurnedTile } from "./turnedTile";

/** How much of a push the tiles of each place take. The player's own hand moves less than the others. */
interface Shares {
  readonly trick: number;
  readonly hand: number;
  readonly others: number;
}
const REACH: Readonly<Record<SlamReach | "all", Shares>> = {
  trick: { trick: 1, hand: 0, others: 0 },
  trickAndHand: { trick: 1, hand: 0.6, others: 0 },
  table: { trick: 1, hand: 0.6, others: 1 },
  beside: { trick: 1, hand: 0, others: 0 },
  line: { trick: 1, hand: 0, others: 0 },
  all: { trick: 1, hand: 1, others: 1 }
};
/** Tiles of a line that are no farther from the slammed one than this, going from tile to tile, are beside it. */
const BESIDE = 2;
/** Two tiles of a line with less than this part of a tile's width between them touch. Any others lie at least half a width apart. */
const TOUCHING = 0.4;
/** Along a line a push goes from tile to tile, and each counts as this far from the one before: so it gets to the end of a long one. */
const LINK = 30;
const PHONE_SHAKE = 0.6;
/** While it flies, the slammed tile is over everything a table shows, but under its buttons. */
const OVER_THE_TABLE = "9";
/** What an effect's sizes are counted by. */
const TILE_WIDTH = 80;
/** How strongly a portal draws a tile in. */
const PULL = 15_000;
const UNLIT = 0.02;
/** A tile this far from its place may lie under the slammed one. */
const UNDER = 8;
/** The darkness round a slammed tile: what is written there can still be read. */
const DARKEST = 0.62;
/** What the slammed tile throws on the stones it stands on: they are lit from under it, so it falls to all sides. */
const SHADOW = { color: "#03000c", seen: 0.7 };

interface Tile {
  readonly mover: Mover;
  readonly body: Body;
  place: Place;
  readonly inHand: boolean;
  /** No stones hide it. */
  readonly isRead: boolean;
  /** How much of a push it takes. */
  readonly takes: number;
  /** How many tiles on it is from the slammed one in the line they lie in; 0: they lie in none. */
  readonly steps: number;
  light: { readonly color: string; readonly seen: number } | null;
  frozen: boolean;
}

/** A tile as a push finds it. */
export interface PushedTile extends ReachedTile {
  readonly x: number;
  readonly y: number;
  /** How far the push has to go to it. */
  readonly way: number;
  readonly takes: number;
  readonly inHand: boolean;
}

/**
 * The tiles of one table and the view of it, measured once as they lie and moved
 * from there. Everything given to it is in 1/80 of a tile's width: a phone's tiles
 * are larger on their stage, and so are the effects.
 */
export class Board {
  private readonly slammed: Tile;
  /** All the tiles the slam may move, the slammed one first. */
  private tiles: readonly Tile[];
  /** The one of them that is turned up; null until the table shows it. */
  private turned: { readonly tile: Tile; readonly face: TurnedTile } | null = null;
  /** The tiles it leaves alone; measured only once the table gets dark, which they do not. */
  private spared: readonly Place[] | null = null;
  /** The tiles that lay there as the slammed one was thrown. */
  private readonly before: ReadonlySet<HTMLElement>;
  /** What stones must not hide of the tiles that it does not move; measured only once there are stones. */
  private read: readonly Place[] | null = null;
  private readonly camera = steady();
  private readonly stage: Mover;
  private pressable: readonly Mover[];
  /** What the slammed tile lies in: it is over the table only if they are, and over the next tile of its trick too. */
  private readonly raised: readonly Mover[];
  /** What stands beside the slammed tile, such as its player's name: it comes with the tile. */
  private readonly beside: readonly Mover[];
  /** One unit in the stage's pixels, and one of those on the screen. */
  private readonly unit: number;
  private readonly zoom: number;
  private readonly middle: Point;
  private readonly placeOf: (element: HTMLElement) => Place;
  /** How round the corners of its tiles are, in the stage's pixels. */
  private readonly corner: number;
  /** The standard trumps and aces are clear: in the air, and while others are drawn in under them, everything there would show through. */
  private clear: boolean;
  private shaken = false;
  private inAir = false;
  /** How large the slammed tile is drawn in its throw. */
  private size = 1;
  /** How strongly the tiles are drawn in to the middle, 0 to 1. */
  private pulled = 0;
  /** How much larger than it is the slammed tile is held. */
  private carried = 0;

  constructor(
    private table: TableTiles,
    landing: HTMLElement,
    reach: SlamReach | "all" | null,
    /** The tile that will be turned up (`tileKey`); missing: none is, or it is not waited for any more. */
    private awaited?: string
  ) {
    arrive(landing, table.stage);
    this.before = new Set(table.trick);
    const { box, zoom, placeOf } = stagePlaces(table.stage);
    this.zoom = zoom;
    this.placeOf = placeOf;
    this.slammed = tileAt(landing, placeOf(landing), 0);
    this.tiles = [this.slammed, ...(reach === null ? [] : reached(table, landing, reach, placeOf).map(({ element, takes, ...more }) => tileAt(element, placeOf(element), takes, more)))];
    const { backgroundImage, borderTopLeftRadius } = getComputedStyle(landing);
    this.clear = backgroundImage !== "none";
    this.corner = Number.parseFloat(borderTopLeftRadius) || 0;
    this.unit = shortSide(this.slammed.place) / TILE_WIDTH || 1;
    this.middle = { x: table.stage.offsetWidth / 2, y: table.stage.offsetHeight / 2 };
    this.stage = new Mover(table.stage, { x: box.left + box.width / 2, y: box.top + box.height / 2 });
    const moverOf = (element: HTMLElement): Mover => new Mover(element, placeOf(element).centre);
    this.pressable = (reach === null ? [] : table.pressable).map(moverOf);
    // A tile that is not thrown needs none of this.
    const layers = reach === null ? [] : layersOf(landing, table.stage);
    this.raised = layers.map(moverOf);
    this.beside = layers.length > 1 ? besides(landing).map(moverOf) : [];
  }

  /** The slammed tile lies on its side. */
  get lying(): boolean {
    return isLying(this.slammed.place);
  }

  /** What `from` is, seen from the slammed tile's place and in the effect's units. A tile of a line lies there otherwise than it did in the hand. */
  startAt(from: Place | null): Start {
    if (from === null) return { x: 0, y: 0, turn: 0, size: 1 };
    const { place } = this.slammed;
    const at = this.fromLanding(from.centre);
    if (this.slammed.mover.element.closest(".classicLine") === null) return { ...at, turn: 0, size: 1 };
    return { ...at, turn: isLying(from) === isLying(place) ? 0 : 90, size: shortSide(from) / shortSide(place) };
  }

  /**
   * The table was drawn anew: whatever was laid elsewhere is moved from there now.
   * Tells how far the slammed tile's own place has slid, in the effect's units; null
   * when nothing can be drawn about it any more: it is gone, or has another size or turn.
   */
  follow(): Point | null {
    const { mover } = this.slammed;
    const slid = mover.follow();
    if (slid === null) return null;
    this.slammed.place = { ...this.slammed.place, centre: mover.centre };
    let moved = slid.x !== 0 || slid.y !== 0;
    if (moved) arrive(mover.element, this.table.stage);
    for (const tile of this.tiles.slice(1)) {
      const by = tile.mover.follow();
      if (by === null || (by.x === 0 && by.y === 0)) continue;
      moved = true;
      arrive(tile.mover.element, this.table.stage);
      tile.place = { ...tile.place, centre: tile.mover.centre };
    }
    for (const button of this.pressable) button.follow();
    this.cover();
    this.lookAgain(moved);
    return { x: slid.x / this.unit, y: slid.y / this.unit };
  }

  /** Holds the slammed tile in its throw. */
  hold({ x, y, turn, lift, size }: Pose): void {
    this.inAir = true;
    this.size = size;
    for (const mover of this.raised) mover.set("z-index", OVER_THE_TABLE);
    this.slammed.mover.set("z-index", OVER_THE_TABLE);
    for (const mover of this.beside) mover.set("opacity", "0");
    if (this.clear) this.slammed.mover.set("background-color", "var(--felt)");
    Object.assign(this.slammed.body, { ...atRest(), x, y, turn, lift });
    this.draw(this.slammed, NO_MOTION);
  }

  /** The slammed tile is down, with what is left of its fall. */
  land(): void {
    this.inAir = false;
    this.pulled = 0;
    for (const mover of this.beside) mover.putBack();
    Object.assign(this.slammed.body, { ...atRest(), vLift: -3.2 });
  }

  /** The other tiles the slam reaches, with how far each is. */
  around(): readonly PushedTile[] {
    return this.tiles.slice(1).map((tile) => this.pushed(tile));
  }

  /** The tile that is turned up. One that the table does not show by now is not turned any more when it does. */
  hit(): HitTile | null {
    if (this.turned === null) this.awaited = undefined;
    return this.turned && { ...this.pushed(this.turned.tile), turn: () => this.turned?.face.turn() };
  }

  shake(strength: number, aside = 0): void {
    this.shaken ||= strength > 0;
    pushCamera(this.camera, strength, aside, 1);
  }

  tremble(strength: number): void {
    this.shaken ||= strength > 0;
    this.camera.trauma = Math.max(this.camera.trauma, strength);
  }

  pull(strength: number): void {
    this.pulled = strength;
  }

  /** What stands beside the tile, such as its player's name, would lie over it: it comes back as the tile is let down. */
  carry(part: number): void {
    this.carried = part;
    for (const mover of this.beside) {
      if (part > 0) mover.set("opacity", "0");
      else mover.putBack();
    }
  }

  /** Every tile lies this many of the stage's pixels lower. */
  sink(by: number): void {
    for (const { body } of this.tiles) Object.assign(body, { ...atRest(), y: by / this.unit });
  }

  /** `dt` in seconds. */
  step(dt: number, spring?: Spring): void {
    for (const tile of this.tiles) if (tile !== this.slammed || !this.inAir) this.stepTile(tile, dt, spring);
    this.turned?.face.step(dt * 1000);
    stepCamera(this.camera, dt);
  }

  get still(): boolean {
    return isSteady(this.camera) && this.turned?.face.isTurning !== true && this.tiles.every(({ body, light, frozen }) => isStill(body) && light === null && !frozen);
  }

  /** Puts every tile where it is `at` ms into the effect, and the view of the table with it. */
  show(at: number): void {
    this.lookAgain();
    const view = this.view(at);
    for (const tile of this.tiles) this.draw(tile, view);
    this.turned?.face.draw();
    if (this.clear && !this.inAir && !this.tiles.some(({ body }) => Math.hypot(body.x, body.y) > UNDER)) {
      this.clear = false;
      this.slammed.mover.set("background-color", "");
    }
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
    const landing = this.landingOnScreen;
    pen.translate(landing.x, landing.y);
    pen.scale(this.unit * this.zoom, this.unit * this.zoom);
  }

  /** What is on the screen, from the slammed tile's place and in the effect's units. */
  edges({ left, top, right, bottom }: DOMRect): { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number } {
    const [landing, size] = [this.landingOnScreen, this.unit * this.zoom];
    return { left: (left - landing.x) / size, top: (top - landing.y) / size, right: (right - landing.x) / size, bottom: (bottom - landing.y) / size };
  }

  /** Darkens the table round the slammed tile, by `seen` of the darkest. No tile gets dark: they lie over it. */
  shade(pen: Pen, seen: number, screen: DOMRect): void {
    const { left, top, right, bottom } = this.edges(screen);
    const corner = Math.hypot(Math.max(-left, right), Math.max(-top, bottom));
    const dark = pen.createRadialGradient(0, 0, 0, 0, 0, corner);
    dark.addColorStop(0.08, "rgb(5 2 12 / 0)");
    dark.addColorStop(0.62, "rgb(5 2 12 / 1)");
    pen.globalCompositeOperation = "source-over";
    pen.globalAlpha = seen * DARKEST;
    pen.fillStyle = dark;
    pen.fillRect(-corner, -corner, 2 * corner, 2 * corner);
    this.spared ??= this.measureSpared();
    pen.save();
    pen.globalCompositeOperation = "destination-out";
    pen.globalAlpha = 1;
    pen.fillStyle = "#000000";
    pen.beginPath();
    for (const { place, body } of this.tiles) this.outline(pen, place, body);
    for (const place of this.spared) this.outline(pen, place);
    pen.fill();
    pen.restore();
  }

  /** The light of the tiles that are lit up. */
  lights(pen: Pen): void {
    pen.save();
    pen.globalCompositeOperation = "source-over";
    pen.lineJoin = "round";
    for (const { place, body, light } of this.tiles) {
      if (light === null) continue;
      pen.beginPath();
      this.outline(pen, place, body);
      pen.fillStyle = pen.strokeStyle = light.color;
      for (const [width, seen] of [[26, 0.12], [14, 0.2], [5, 0.5]] as const) {
        pen.globalAlpha = light.seen * seen;
        pen.lineWidth = width;
        pen.stroke();
      }
      pen.globalAlpha = light.seen * 0.42;
      pen.fill();
    }
    pen.restore();
  }

  /** Takes what is drawn off the slammed tile: the lights come out from under it, and its pips are always read. `stones`: how much of them stands on the table: what the player has to read lies over them too. */
  uncover(pen: Pen, stones: number): void {
    const { body, mover, place } = this.slammed;
    pen.save();
    this.throwShadow(pen, stones);
    pen.beginPath();
    if (mover.element.isConnected) this.outline(pen, place, body, this.size);
    if (stones > 0) {
      for (const tile of this.tiles) if (tile.isRead && tile.mover.element.isConnected) this.outline(pen, tile.place, tile.body);
      this.read ??= this.measureRead();
      for (const each of this.read) this.outline(pen, each);
    }
    pen.globalCompositeOperation = "destination-out";
    pen.globalAlpha = 1;
    pen.fillStyle = "#000000";
    pen.fill();
    pen.restore();
  }

  /** Of the slammed tile, on the stones it stands on. */
  private throwShadow(pen: Pen, stones: number): void {
    const { body, mover, place } = this.slammed;
    if (stones <= 0 || !mover.element.isConnected) return;
    pen.save();
    pen.globalCompositeOperation = "source-over";
    this.stand(pen, place.centre, body, this.size);
    halo(pen, this.lying, SHADOW.color, SHADOW.seen * stones);
    pen.restore();
  }

  /** Lets something be drawn on the slammed tile: from its middle, turned and sized with it, and its edge is the pen's path. */
  onSlammed(pen: Pen, draw: () => void): void {
    const { body, mover, place } = this.slammed;
    if (!mover.element.isConnected) return;
    const [width, height] = [place.width / this.unit, place.height / this.unit];
    pen.save();
    this.stand(pen, place.centre, body, this.size);
    pen.beginPath();
    pen.roundRect(-width / 2, -height / 2, width, height, this.corner / this.unit);
    draw();
    pen.restore();
  }

  /** The slammed tile alone, sized about its middle. */
  sizeOf(scale: number): void {
    const { mover } = this.slammed;
    mover.move(about(mover.centre, { ...NO_MOTION, scale }));
  }

  /** A light around the slammed tile, and none on its face. */
  light(color: string): void {
    this.slammed.mover.set("filter", `drop-shadow(0 0 26px ${color})`);
  }

  /** The slammed tile is gone, and the board with it, but for the place that what is drawn is counted from. False: it still lies there. */
  letGo(): boolean {
    if (this.slammed.mover.element.isConnected) return false;
    this.putBack();
    this.shaken = false;
    this.spared = null;
    this.turned = null;
    this.tiles = this.tiles.filter(({ mover }) => mover.element.isConnected).map((tile) => ({ ...tile, body: atRest(), light: null }));
    return true;
  }

  /** Another slam has begun, and moves the tiles from now on. Whatever is still drawn here is drawn about the slammed tile as the table lays it now. False: that is gone. */
  handOver(): boolean {
    const { slammed, table } = this;
    if (!slammed.mover.element.isConnected) return false;
    this.table = tilesOn(table.stage);
    slammed.place = this.placeOf(slammed.mover.element);
    Object.assign(slammed.body, atRest());
    this.shaken = false;
    this.tiles = [slammed];
    // The new tile is not laid open under the stones: it is still in the air.
    this.read = this.unmoved([...this.table.hand, ...this.table.others.filter(isOpenTile)]);
    return true;
  }

  /** Everything is as the table drew it. */
  putBack(): void {
    for (const { mover } of this.tiles) mover.putBack();
    this.turned?.face.putBack();
    for (const mover of [this.stage, ...this.pressable, ...this.beside, ...this.raised]) mover.putBack();
  }

  private pushed(tile: Tile): PushedTile {
    const { body, place, takes, inHand, steps } = tile;
    const { x, y } = this.fromLanding(place.centre);
    const far = Math.hypot(x, y);
    return {
      x, y, far, takes, inHand,
      way: steps === 0 ? far : steps * LINK,
      at: () => {
        const now = this.fromLanding(tile.place.centre);
        return { x: now.x + body.x, y: now.y + body.y - body.lift * 46 };
      },
      kick: (vx, vy, vTurn, vLift) => {
        body.vx += vx;
        body.vy += vy;
        body.vTurn += vTurn;
        body.vLift += vLift;
      },
      charge: (color, seen) => void (tile.light = { color, seen }),
      freeze: () => void (tile.frozen = true),
      thaw: () => void (tile.frozen = false)
    };
  }

  /** The table has just turned a tile up, and nobody has seen it yet: it shows its back until the arc is there. */
  private cover(): void {
    const { stage } = this.table;
    const element = this.awaited === undefined || this.turned !== null ? null : stage.querySelector<HTMLElement>(`[data-revealed="${this.awaited}"]`);
    if (element === null) return;
    const picture = element.querySelector<HTMLElement>(":scope > :is(.dominoTile, .classicTile)") ?? element;
    // It is measured as it lies, and not as the table shakes.
    this.stage.putBack();
    arrive(picture, stage);
    const known = this.tiles.find(({ mover }) => mover.element === picture);
    const tile = known ?? tileAt(picture, this.placeOf(picture), 1);
    if (known === undefined) this.tiles = [...this.tiles, tile];
    this.turned = { tile, face: new TurnedTile(element) };
    this.turned.face.draw();
  }

  /** `at`, of the stage, from the slammed tile's place and in the effect's units. */
  private fromLanding(at: Point): Point {
    const { centre } = this.slammed.place;
    return { x: (at.x - centre.x) / this.unit, y: (at.y - centre.y) / this.unit };
  }

  private stepTile(tile: Tile, dt: number, spring?: Spring): void {
    if (tile.frozen) {
      Object.assign(tile.body, { vx: 0, vy: 0, vTurn: 0, vLift: 0 });
      return;
    }
    if (this.pulled > 0 && tile !== this.slammed) this.drawIn(tile, dt);
    stepBody(tile.body, dt, spring, tile === this.slammed ? this.carried : 0);
    if (tile.light !== null) tile.light = tile.light.seen < UNLIT ? null : { ...tile.light, seen: tile.light.seen * Math.exp(-dt * 3.2) };
  }

  /** To the middle, and round it. */
  private drawIn({ body, place, takes }: Tile, dt: number): void {
    const at = this.fromLanding(place.centre);
    const [x, y] = [-at.x - body.x, -at.y - body.y];
    const far = Math.hypot(x, y);
    // One that is there already is left alone.
    if (far <= 90) return;
    const force = PULL * takes * this.pulled * Math.exp(-far / 420) * dt;
    body.vx += (x / far - (y / far) * 0.55) * force;
    body.vy += (y / far + (x / far) * 0.55) * force;
    body.vTurn += 900 * this.pulled * takes * Math.exp(-far / 400) * dt;
    body.vLift += 5 * takes * Math.exp(-far / 400) * dt;
  }

  /** Adds a tile's shape to the pen's path, in the effect's units. */
  private outline(pen: Pen, { centre, width, height }: Place, body: Body = atRest(), size = 1): void {
    pen.save();
    this.stand(pen, centre, body, size / this.unit);
    pen.roundRect(-width / 2, -height / 2, width, height, this.corner);
    pen.restore();
  }

  /** Moves the pen to a tile: to its middle, turned with it, and sized by `size` and by how high it is. */
  private stand(pen: Pen, centre: Point, body: Body, size: number): void {
    const { x, y, turn, lift } = body;
    const at = this.fromLanding(centre);
    const scale = sizeAt(body) * size;
    pen.translate(at.x + x, at.y + y - lift * 46);
    pen.rotate((turn * Math.PI) / 180);
    pen.scale(scale, scale);
  }

  /** Something new can come on the table: the next tile, a round's result with its button, and the hands laid open. `moved`: what was there lies elsewhere. */
  lookAgain(moved = false): void {
    const { stage } = this.table;
    const { trick, pressable, others } = tilesOn(stage);
    const known = new Set([...this.table.trick, ...this.table.pressable, ...this.table.others]);
    const isNew = (element: HTMLElement): boolean => !known.has(element);
    if (!moved && ![...trick, ...pressable, ...others].some(isNew)) return;
    // They are measured as they lie, and not as the table shakes.
    this.stage.putBack();
    this.pressable = [...this.pressable, ...pressable.filter(isNew).map((element) => new Mover(element, this.placeOf(element).centre))];
    for (const tile of trick.filter(isNew)) arrive(tile, stage);
    this.table = { ...this.table, trick, pressable, others };
    if (this.spared !== null) this.spared = this.measureSpared();
    if (this.read !== null) this.read = this.measureRead();
  }

  private measureRead(): readonly Place[] {
    const { trick, hand, others } = this.table;
    return this.unmoved([...trick.filter((tile) => !this.before.has(tile)), ...hand, ...others.filter(isOpenTile)]);
  }

  private measureSpared(): readonly Place[] {
    return this.unmoved([...this.table.trick, ...this.table.hand, ...this.table.others]);
  }

  /** Where those of `tiles` lie that the slam leaves alone. */
  private unmoved(tiles: readonly HTMLElement[]): readonly Place[] {
    const moved = new Set(this.tiles.map(({ mover }) => mover.element));
    return tiles.filter((element) => !moved.has(element) && element.isConnected).map(this.placeOf);
  }

  private draw(tile: Tile, view: Motion): void {
    const { mover, body, inHand } = tile;
    const { x, y, turn, lift } = body;
    const size = tile === this.slammed && this.inAir ? this.size : 1;
    const moved = about(mover.centre, { scale: sizeAt(body) * size, turn, x: x * this.unit, y: (y - lift * 46) * this.unit });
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

  private get landingOnScreen(): Point {
    return this.screenPoint(this.slammed.place.centre);
  }

  private screenPoint({ x, y }: Point): Point {
    const { centre } = this.stage;
    return { x: centre.x + (x - this.middle.x) * this.zoom, y: centre.y + (y - this.middle.y) * this.zoom };
  }
}

/** The other tiles that a slam with this reach moves. */
function reached(table: TableTiles, landing: HTMLElement, reach: SlamReach | "all", placeOf: (element: HTMLElement) => Place): readonly ({ readonly element: HTMLElement } & Pick<Tile, "takes" | "inHand" | "isRead" | "steps">)[] {
  const { trick } = table;
  const shares = REACH[reach];
  const steps = landing.matches(".classicLineTile") ? stepsFrom(trick.indexOf(landing), trick.map(placeOf)) : null;
  const farthest = reach === "beside" ? BESIDE : trick.length;
  const row = trick.map((element, nth) => ({ element, takes: shares.trick, inHand: false, isRead: false, steps: steps?.[nth] ?? 0 })).filter((tile) => tile.element !== landing && tile.steps <= farthest);
  const hand = table.hand.map((element) => ({ element, takes: shares.hand, inHand: true, isRead: true, steps: 0 }));
  const others = table.others.map((element) => ({ element, takes: shares.others, inHand: false, isRead: isOpenTile(element), steps: 0 }));
  return [...row, ...hand, ...others].filter(({ takes }) => takes > 0);
}

/** How many tiles on from the `first` each one lies, going from tile to tile where they touch: a table may have four arms, and its tiles come in any order. */
function stepsFrom(first: number, places: readonly Place[]): readonly number[] {
  const steps = places.map((_, nth) => (nth === first ? 0 : Infinity));
  const found = [first];
  // The list grows as it is gone through.
  for (const from of found) {
    places.forEach((place, nth) => {
      if (steps[nth] !== Infinity || !isTouching(places[from]!, place)) return;
      steps[nth] = steps[from]! + 1;
      found.push(nth);
    });
  }
  return steps;
}

function isTouching(a: Place, b: Place): boolean {
  const between = Math.max(Math.abs(a.centre.x - b.centre.x) - (a.width + b.width) / 2, Math.abs(a.centre.y - b.centre.y) - (a.height + b.height) / 2);
  return between < TOUCHING * shortSide(a);
}

/** What stands beside a tile in its own place on the table. */
function besides(tile: HTMLElement): readonly HTMLElement[] {
  return [...(tile.parentElement?.children ?? [])].filter((each): each is HTMLElement => each !== tile && each instanceof HTMLElement);
}

/** The higher a tile is, the larger it is seen. */
const sizeAt = ({ lift, held }: Body): number => 1 + lift * 0.55 + held;
const shortSide = ({ width, height }: Place): number => Math.min(width, height);
const isLying = ({ width, height }: Place): boolean => width > height;

function tileAt(element: HTMLElement, place: Place, takes: number, more: Partial<Tile> = {}): Tile {
  return { mover: new Mover(element, place.centre), body: atRest(), place, inHand: false, isRead: false, takes, steps: 0, light: null, frozen: false, ...more };
}

/** The tile is in its place now: what the table lets it come in with is over. */
export function arrive(tile: HTMLElement, stage: HTMLElement): void {
  for (let element: HTMLElement | null = tile; element !== null && element !== stage; element = element.parentElement) {
    for (const animation of element.getAnimations?.() ?? []) {
      if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish();
    }
  }
}

/** The parts of the stage that `tile` lies in, from the inside out. */
function layersOf(tile: HTMLElement, stage: HTMLElement): readonly HTMLElement[] {
  const layers: HTMLElement[] = [];
  for (let layer = tile.parentElement; layer !== null && layer !== stage; layer = layer.parentElement) layers.push(layer);
  return layers;
}
