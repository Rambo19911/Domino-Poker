"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

import { along, cornerOf, fromLeft, piecesLeft, piecesOf, RIME_MS, TILE, type Spot, type Turn } from "../../lib/crystal/frozenCrest";
import { crystalMoves, forever, once, quiet } from "../../lib/crystal/motion";
import { useClosing } from "../../lib/crystal/useClosing";
import { onDeal } from "../../lib/slam/dealt";
import { FrozenSlab, FrozenTile } from "./FrozenTile";
import { Rime } from "./Rime";

/** The light: how often it goes over the stone, for how long, and how wide it is. */
const LIGHT = { every: 6000, lasts: 1900, wide: 300 } as const;
/** As far as a whole hand lies: the light keeps its pace over a shorter one. */
const LONG = 6 * 90 + TILE.width;
const RIME_IS_GONE_MS = 6 * RIME_MS.next + RIME_MS.grows + RIME_MS.melts;

interface Stone {
  /** From its left end. */
  readonly pieces: readonly number[];
  /** Where its first tile lay as it was dealt: what goes over the stone stands there. */
  readonly start: Spot | undefined;
}

const stoneOf = (spots: readonly Spot[]): Stone => ({ pieces: piecesOf(spots.length), start: spots[0] });

/** The same stone with as many pieces as the hand has tiles now; another one if it has grown. */
function useStone(spots: readonly Spot[]): Stone {
  const [stone, setStone] = useState(() => stoneOf(spots));
  if (spots.length === stone.pieces.length) return stone;
  // While the hand is drawn, not after it: a tile that is gone must not be seen for one picture more.
  const next = spots.length > stone.pieces.length ? stoneOf(spots) : { ...stone, pieces: piecesLeft(stone.pieces, spots.length) };
  setStone(next);
  return next;
}

/**
 * The hand of a player who wears Frozen Crest, and is not the viewer. Its tiles are the pieces of one stone: one light goes
 * over all of them, and when a tile leaves, the others close into one again.
 */
export function FrozenHand({ spots: anyhow, turn, crest, isTurn }: {
  /** Where its tiles lie, in any order. */
  readonly spots: readonly Spot[];
  readonly turn: Turn;
  readonly crest: string | undefined;
  /** Its player is to play. */
  readonly isTurn: boolean;
}) {
  const spots = fromLeft(turn, anyhow);
  const { pieces, start } = useStone(spots);
  const from = start === undefined ? 0 : along(turn, start);
  const root = useRef<HTMLSpanElement>(null);
  const isFrosted = useFrost();
  const moves = crystalMoves();

  useLight(root, moves && start !== undefined);
  useGlow(root, moves && isTurn, pieces);
  useClosing(root, { pieces, spots, turn, from });
  useLayoutEffect(() => {
    const hand = root.current!;
    return () => quiet(hand);
  }, []);

  const placeOf = (nth: number): CSSProperties => ({ left: along(turn, spots[nth]!) - from });
  return (
    <span ref={root} className="frozenHand" data-lit={isTurn || undefined}>
      {pieces.map((piece, nth) => (
        <FrozenTile key={piece} turn={turn} piece={piece} crest={crest} style={{ ...spots[nth]! }} />
      ))}
      {start === undefined ? null : (
        <span className="frozenAlong" data-turn={turn === 0 ? undefined : turn} style={{ ...cornerOf(turn, start) }}>
          {moves ? (
            <span className="frozenLight">
              <span className="frozenLit">
                {pieces.map((piece, nth) => (
                  <span key={piece} className="frozenPlace" data-piece={piece} style={placeOf(nth)}>
                    <FrozenSlab piece={piece} crest={crest} turn={turn} isLight />
                  </span>
                ))}
              </span>
            </span>
          ) : null}
          {isFrosted ? pieces.map((piece, nth) => <Rime key={piece} delay={nth * RIME_MS.next} melts={RIME_MS.melts} style={placeOf(nth)} />) : null}
          <span className="frozenSeams" />
        </span>
      )}
      <span className="frozenAir" />
    </span>
  );
}

/** There is rime on the hand: from a deal until it has melted. */
function useFrost(): boolean {
  const [deal, setDeal] = useState(0);
  useLayoutEffect(() => onDeal(() => setDeal((last) => last + 1)), []);
  useLayoutEffect(() => {
    if (deal === 0) return undefined;
    const melted = setTimeout(() => setDeal(0), RIME_IS_GONE_MS);
    return () => clearTimeout(melted);
  }, [deal]);
  return deal > 0 && crystalMoves();
}

/** Sets something in the hand in motion while `isOn`. */
function useMotion(root: RefObject<HTMLElement | null>, isOn: boolean, start: (hand: HTMLElement) => readonly (Animation | undefined)[], pieces?: readonly number[]): void {
  const begin = useRef(start);
  begin.current = start;
  useLayoutEffect(() => {
    if (!isOn) return undefined;
    const motions = begin.current(root.current!);
    return () => motions.forEach((motion) => motion?.cancel());
  }, [root, isOn, pieces]);
}

/** A window goes over the stone, and what is lit in it goes the other way, and so stands still. */
function useLight(root: RefObject<HTMLElement | null>, isOn: boolean): void {
  useMotion(root, isOn, (hand) => {
    const passed = LIGHT.lasts / LIGHT.every;
    const at = (x: number, offset: number, opacity: number): Keyframe => ({ transform: `translateX(${x}px)`, offset, opacity });
    return [
      forever(hand.querySelector(".frozenLight")!, [at(-LIGHT.wide, 0, 1), at(LONG, passed, 1), at(LONG, passed + 0.001, 0), at(LONG, 1, 0)], LIGHT.every),
      forever(hand.querySelector(".frozenLit")!, [at(LIGHT.wide, 0, 1), at(-LONG, passed, 1), at(-LONG, 1, 1)], LIGHT.every)
    ];
  });
}

/** The stone lights up behind the crests, and then breathes. One after the other: of two motions of one thing the graphics card takes neither, and the page works in every frame. */
function useGlow(root: RefObject<HTMLElement | null>, isOn: boolean, pieces: readonly number[]): void {
  useMotion(
    root,
    isOn,
    (hand) => {
      const cores = [...hand.querySelectorAll(".frozenTile .frozenCore")];
      const motions = cores.map((core) => once(core, [{ opacity: 0 }, { opacity: 0.95 }, { opacity: 0.3 }], 900, { easing: "ease-in-out" }));
      const breathe = (): void => cores.forEach((core) => motions.push(forever(core, [{ opacity: 0.3 }, { opacity: 0.85 }], 1300, { direction: "alternate", easing: "ease-in-out" })));
      // Called off, they never end.
      motions[0]?.finished.then(breathe, () => undefined);
      return motions;
    },
    pieces
  );
}
