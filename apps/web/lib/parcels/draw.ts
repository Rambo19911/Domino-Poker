import type { Pen } from "../slam/particles";
import type { ParcelArt, Parts } from "./art";
import { easeOut, part } from "./curves";
import { coinAt, coinHome, COIN_TURNS, speckAt, type Coin, type FlyingCoin, type Speck } from "./flight";
import { drawRays, drawSpark, drawSpot } from "./lights";
import type { Pose } from "./pose";
import { mouthOf, type Point, type Stage } from "./stage";
import { mouthHalf, PICTURE_SIDE, WRAPPINGS } from "./wrappings";
import type { ParcelKind } from "./parcelKind";

/** Smaller than this its little pictures are drawn. */
const LITTLE_BELOW = 150;
/** The side of a coin's picture. */
const COIN_SIDE = 96;

export interface Standing {
  readonly kind: ParcelKind;
  readonly art: ParcelArt;
  /** Where it stands, and the side of its picture. */
  readonly foot: Point;
  readonly size: number;
  readonly pose: Pose;
  /** 0 to 1. */
  readonly seen: number;
}

const partsOf = ({ art, size }: Standing): Parts => (size < LITTLE_BELOW ? art.little : art.large);
const drawPart = (pen: Pen, picture: CanvasImageSource): void => pen.drawImage(picture, 0, 0, PICTURE_SIDE, PICTURE_SIDE);

/** Twice, for one is too light. It gets smaller and lighter as the parcel leaves the ground. */
function drawShadow(pen: Pen, { foot, size, pose, seen }: Standing): void {
  const half = size * (0.36 + pose.y * 0.3);
  const shown = seen * (1 - Math.min(0.55, -pose.y * 2.6));
  for (let nth = 0; nth < 2; nth++) drawSpot(pen, foot.x, foot.y + size * 0.02, half, size * 0.135, "#000000", shown);
}

/** Draws in the places of its pictures, held as its pose says. */
function held(pen: Pen, standing: Standing, draw: () => void): void {
  const { kind, foot, size, pose, seen } = standing;
  const [footX, footY] = WRAPPINGS[kind].foot;
  pen.save();
  pen.globalAlpha = seen;
  pen.translate(foot.x + pose.x * size, foot.y + pose.y * size);
  pen.rotate(pose.turn);
  pen.scale((pose.wide * size) / PICTURE_SIDE, (pose.tall * size) / PICTURE_SIDE);
  pen.translate(-footX, -footY);
  draw();
  pen.restore();
}

/** `open`, 0 to 1: the lid's way from the mouth up and to its place on the ground beside it. */
function drawLid(pen: Pen, { kind, art, size, pose }: Standing, open = 0, aside = 0): void {
  const { mouth, knot } = WRAPPINGS[kind];
  const { lid, top } = size < LITTLE_BELOW ? art.little : art.large;
  const along = easeOut(open);
  pen.save();
  pen.translate(mouth[0] + along * aside * PICTURE_SIDE, mouth[1] + (-pose.lid - 1.45 * along * (1 - open) + 0.17 * open ** 2) * PICTURE_SIDE);
  pen.rotate(pose.tilt + open * 1.02 + (open === 1 ? 0 : 0.5 * Math.sin(open * Math.PI)));
  pen.translate(-mouth[0], -mouth[1]);
  drawPart(pen, lid);
  pen.translate(...knot);
  pen.rotate(pose.bow);
  pen.translate(-knot[0], -knot[1]);
  drawPart(pen, top);
  pen.restore();
}

/** Adds light to what is there already. */
function inLight(pen: Pen, seen: number, draw: () => void): void {
  pen.globalCompositeOperation = "lighter";
  draw();
  pen.globalCompositeOperation = "source-over";
  pen.globalAlpha = seen;
}

/** A parcel with its lid on; light falls out of the crack. */
export function drawShut(pen: Pen, standing: Standing): void {
  const { kind, pose, seen } = standing;
  const { mouth, light } = WRAPPINGS[kind];
  const half = mouthHalf(WRAPPINGS[kind]);
  const leaks = pose.leak > 0.01;
  drawShadow(pen, standing);
  held(pen, standing, () => {
    drawPart(pen, partsOf(standing).body);
    if (leaks)
      inLight(pen, seen, () => {
        drawSpot(pen, mouth[0], mouth[1] + half * 0.16, half * 1.45, half * 0.6, light, pose.leak * 0.95);
        drawSpot(pen, mouth[0], mouth[1] + half * 0.1, half * 0.8, half * 0.28, "#ffffff", pose.leak * 0.6);
      });
    drawLid(pen, standing);
    if (leaks) inLight(pen, seen, () => drawSpot(pen, mouth[0], mouth[1] + half * 0.3, half * 1.9, half * 0.42, light, pose.leak * 0.55));
  });
}

/** From here on its lid lies behind it. */
const LID_BEHIND = 0.55;

/** An open parcel; `inside` draws what stands and flies in its mouth, between its far and its near side. */
export function drawOpen(pen: Pen, standing: Standing, open: number, aside: number, inside: () => void): void {
  const { kind, pose, seen } = standing;
  const { mouth, light } = WRAPPINGS[kind];
  const { body } = partsOf(standing);
  const half = mouthHalf(WRAPPINGS[kind]);
  drawShadow(pen, standing);
  held(pen, standing, () => {
    if (open >= LID_BEHIND) drawLid(pen, standing, open, aside);
    drawPart(pen, body);
    inLight(pen, seen, () => drawSpot(pen, mouth[0], mouth[1] + half * 0.1, half * 1.05, half * 0.62, light, pose.leak));
  });
  inside();
  held(pen, standing, () => {
    pen.save();
    clipToNear(pen, kind);
    drawPart(pen, body);
    pen.restore();
    if (open < LID_BEHIND) drawLid(pen, standing, open, aside);
  });
}

/** Only what lies before the near edge of its mouth. */
function clipToNear(pen: Pen, kind: ParcelKind): void {
  const { near } = WRAPPINGS[kind];
  pen.beginPath();
  pen.moveTo(0, near[0]![1]);
  for (const [x, y] of near) pen.lineTo(x, y);
  pen.lineTo(PICTURE_SIDE, near[near.length - 1]![1]);
  pen.lineTo(PICTURE_SIDE, PICTURE_SIDE);
  pen.lineTo(0, PICTURE_SIDE);
  pen.clip();
}

/** What came out of it. */
export interface Thrown {
  readonly coins: readonly Coin[];
  readonly specks: readonly Speck[];
}

/** The light that stands in its mouth `ms` after the lid jumped, and the specks in it; `fades`: 1 all of it, 0 none. `now` lets the rays sway. */
export function drawLight(pen: Pen, kind: ParcelKind, stage: Stage, specks: readonly Speck[], ms: number, fades: number, now: number): void {
  const { light, reach } = WRAPPINGS[kind];
  const { size } = stage;
  const { x, y } = mouthOf(kind, stage);
  const flash = Math.exp(-ms / 150);
  const steady = (0.55 + 0.45 * Math.exp(-ms / 700)) * fades * part(ms, 0, 90);
  const high = size * (0.75 + 1.05 * reach) * easeOut(part(ms, 0, 420));
  inLight(pen, 1, () => {
    drawRays(pen, x, y, high, Math.sin(now / 1_900) * 0.05, false, light, 0.55 * steady);
    drawRays(pen, x, y, high, Math.sin(now / 2_600 + 1) * -0.07, true, light, 0.55 * steady);
    drawSpot(pen, x, y, size * (0.4 + 0.5 * reach), size * 0.34, light, 0.75 * steady);
    drawSpot(pen, x, y - size * 0.1, size * (0.9 + reach), size * (0.7 + reach * 0.7), light, 0.85 * flash);
    drawSpot(pen, x, y, size * 0.55, size * 0.4, "#ffffff", flash);
    for (const speck of specks) drawSpeck(pen, speck, ms, fades);
  });
}

function drawSpeck(pen: Pen, speck: Speck, ms: number, fades: number): void {
  const at = speckAt(speck, ms);
  if (at === null) return;
  const seen = at.seen * fades;
  drawSpot(pen, at.x, at.y, speck.size * 1.7, speck.size * 1.7, speck.color, seen);
  if (speck.nth % 4 === 0) drawSpark(pen, at.x, at.y, speck.size * 2.1 * (0.6 + 0.4 * Math.sin(ms / 60 + speck.nth)), seen);
}

/** The coins `ms` after the lid jumped; `leaves`: when after it they start for the purse, null while they lie. */
export function drawCoins(pen: Pen, { coins: pictures }: ParcelArt, kind: ParcelKind, stage: Stage, coins: readonly Coin[], ms: number, leaves: number | null): void {
  pen.globalAlpha = 1;
  for (const coin of coins) {
    const lies = coinAt(coin, leaves === null ? ms : Math.min(ms, leaves));
    if (lies === null) continue;
    const at = leaves === null ? { ...lies, radius: coin.radius } : coinHome(coin, lies, ms - leaves, kind, stage);
    if (at !== null) drawCoin(pen, pictures, at);
  }
}

function drawCoin(pen: Pen, pictures: CanvasImageSource, { x, y, turn, radius }: FlyingCoin): void {
  const nth = Math.floor(((turn % COIN_TURNS) + COIN_TURNS) % COIN_TURNS);
  pen.drawImage(pictures, nth * COIN_SIDE, 0, COIN_SIDE, COIN_SIDE, x - radius, y - radius, 2 * radius, 2 * radius);
}
