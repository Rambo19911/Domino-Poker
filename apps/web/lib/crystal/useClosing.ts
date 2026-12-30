"use client";

import { useContext, useLayoutEffect, useRef, type RefObject } from "react";

import { arrive } from "../slam/board";
import { stageOf, stagePlaces, tilesOn } from "../slam/tableTiles";
import { TileDown } from "../slam/useLanding";
import { tableEffects } from "../tableEffects";
import { fly } from "./flight";
import { along, TILE, type Spot, type Turn } from "./frozenCrest";
import { crystalMoves, goesWith, once } from "./motion";

/** A hand as it is drawn: where each piece of its stone lies on the table. */
export interface Laid {
  /** From the stone's left end, as their `spots` are. */
  readonly pieces: readonly number[];
  readonly spots: readonly Spot[];
  readonly turn: Turn;
  /** What lies over the stone is counted from here, along it. */
  readonly from: number;
}

interface Seen {
  readonly laid: Laid;
  readonly tiles: ReadonlyMap<number, HTMLElement>;
  readonly trick: readonly HTMLElement[];
}

const spotOf = ({ pieces, spots }: Laid, piece: number): Spot => spots[pieces.indexOf(piece)]!;

/**
 * A tile leaves the hand: the edges beside its place glow, the stone closes over it, and the tile flies to the table. `root`
 * holds the hand (`FrozenHand`).
 */
export function useClosing(root: RefObject<HTMLElement | null>, laid: Laid): void {
  const seen = useRef<Seen | null>(null);
  const takeOff = useRef<(() => void) | null>(null);
  const isDown = useContext(TileDown);

  // At every drawing: a hand that lies as it lay has nothing to do.
  useLayoutEffect(() => {
    const hand = root.current!;
    const before = seen.current;
    const now = look(hand, laid);
    seen.current = now;
    const gone = before === null || !crystalMoves() ? undefined : pieceGone(before.laid, laid);
    if (before !== null && gone !== undefined) {
      close(hand, before.laid, laid, gone);
      const face = now.trick.find((tile) => !before.trick.includes(tile));
      if (face !== undefined) takeOff.current = () => sendOff(hand, before.tiles.get(gone)!, face, before.laid, gone);
      // A tile that is slammed is not down yet as this page is seen: the slam throws it, and has it all the way.
      queueMicrotask(() => void (takeOff.current = null));
    }
    if (!isDown) return;
    takeOff.current?.();
    takeOff.current = null;
  });
}

function look(hand: HTMLElement, laid: Laid): Seen {
  const stage = stageOf(hand);
  const tiles = [...hand.querySelectorAll<HTMLElement>(".frozenTile")].map((tile) => [Number(tile.dataset.piece), tile] as const);
  return { laid, tiles: new Map(tiles), trick: stage === null ? [] : tilesOn(stage).trick };
}

/** The one piece that has left the stone; undefined for the same hand, for another one, and where the page has missed a tile. */
function pieceGone(before: Laid, now: Laid): number | undefined {
  return now.pieces.length === before.pieces.length - 1 ? before.pieces.find((piece) => !now.pieces.includes(piece)) : undefined;
}

/** What lies elsewhere now moves there. */
function close(hand: HTMLElement, before: Laid, now: Laid, gone: number): void {
  /** To the left and to the right: a row that lies about its middle closes from both sides. */
  const ways = { left: false, right: false };
  for (const piece of now.pieces) {
    const [was, is] = [spotOf(before, piece), spotOf(now, piece)];
    const by = along(now.turn, was) - along(now.turn, is);
    if (by === 0) continue;
    ways[by > 0 ? "left" : "right"] = true;
    slide(hand.querySelector(`.frozenTile[data-piece="${piece}"]`), `translate(${was.left - is.left}px, ${was.top - is.top}px)`);
    slide(hand.querySelector(`.frozenPlace[data-piece="${piece}"]`), `translate(${by}px, 0px)`);
    // The crest stands deeper in the stone than its bands: it goes a little too far, and comes back.
    const crest = hand.querySelector(`.frozenTile[data-piece="${piece}"] .frozenCrest`);
    if (crest !== null) once(crest, [{ translate: "0px" }, { translate: "0px", offset: 0.4 }, { translate: `${by * -0.02}px`, offset: 0.7 }, { translate: "0px" }], CLOSING_MS + 160, { easing: "ease-out" });
  }
  glowInGap(hand, along(now.turn, spotOf(before, gone)) - before.from, ways);
}

const CLOSING_MS = 460;
/** First the gap is seen. */
function slide(element: Element | null, from: string): void {
  if (element !== null) once(element, [{ transform: from }, { transform: from, offset: 0.28 }, { transform: "none", offset: 0.82 }, { transform: "none" }], CLOSING_MS, { easing: "cubic-bezier(.2,.75,.25,1)" });
}

/** From the middle of a tile to that of the seam beside it. */
const TO_SEAM = TILE.width / 2 + 5;

/** The two edges glow, and the light goes to where they meet. `at`: the gap's left edge; `ways`: where the tiles go that close it. */
function glowInGap(hand: HTMLElement, at: number, ways: { readonly left: boolean; readonly right: boolean }): void {
  const gap = document.createElement("span");
  gap.className = "frozenGap";
  hand.querySelector(".frozenSeams")!.append(gap);
  const middle = at + TILE.width / 2;
  const seam = middle + (ways.right ? TO_SEAM : 0) - (ways.left ? TO_SEAM : 0);
  const light = (x: number, wide: number, opacity: number, offset: number): Keyframe => ({ transform: `translateX(${x}px) scaleX(${wide})`, opacity, offset });
  const frames = [light(middle, 2.4, 0.95, 0), light(middle, 2, 0.85, 0.2), light(seam, 0.6, ways.left || ways.right ? 1 : 0.4, 0.6), light(seam, 0.35, 0, 1)];
  goesWith(gap, once(gap, frames, 760, { fill: "forwards", easing: "ease-out" }));
}

/** `tile`: as it lay in the hand; it has left the page already. */
function sendOff(hand: HTMLElement, tile: HTMLElement, face: HTMLElement, laid: Laid, gone: number): void {
  const stage = stageOf(hand);
  if (stage === null || !tableEffects.on()) return;
  // The way the table lets every tile in gives way to this one.
  arrive(face, stage);
  const back = document.createElement("span");
  back.className = "frozenFlying";
  const slab = tile.querySelector<HTMLElement>(".frozenSlab")!;
  delete slab.dataset.turn;
  back.append(slab);
  const { turn } = laid;
  const { left, top } = spotOf(laid, gone);
  const [width, height] = turn === 0 ? [TILE.width, TILE.height] : [TILE.height, TILE.width];
  const from = { centre: { x: left + width / 2, y: top + height / 2 }, turn };
  fly(hand.querySelector<HTMLElement>(".frozenAir")!, back, face, { from, to: stagePlaces(stage).placeOf(face) });
}
