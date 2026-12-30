"use client";

import type { PublicLoadout } from "@domino-poker/shared";
import { useLayoutEffect, useRef, useState } from "react";

import { TILE } from "../../lib/crystal/frozenCrest";
import { crystalMoves, once, quiet } from "../../lib/crystal/motion";
import { arrive } from "../../lib/slam/board";
import { onDeal } from "../../lib/slam/dealt";
import { stageOf, stagePlaces, tilesOn } from "../../lib/slam/tableTiles";
import { isFrozenCrest } from "../../lib/store/shopArt";
import { useWornCrest } from "../../lib/teams/useWornCrest";
import { FrozenSlab } from "./FrozenTile";
import { Rime } from "./Rime";

/** When a tile begins to turn over, how long after it the next, and how long its back and its face take: 600 ms for seven. */
const TURN = { first: 200, next: 41, back: 76, face: 78 } as const;
/** The rime of one's own hand is quicker, and goes with the back it grew on. */
const RIME = { next: 18, melts: 60 } as const;
const IS_OVER_MS = 640;

/**
 * The player's own hand as it is dealt, for who wears Frozen Crest: it lies as backs, which only its owner sees here, and
 * turns over. Nobody waits for it: the tiles under it can be pressed all the time. It stands beside the buttons of the hand.
 */
export function FrozenDeal(hand: Hand) {
  return isFrozenCrest(hand.look?.back) ? <Deal {...hand} /> : null;
}

interface Hand {
  readonly look: PublicLoadout | undefined;
  /** So many tiles it has. */
  readonly count: number;
}

interface Dealt {
  readonly face: HTMLElement;
  /** From the point the table makes the face larger from, a phone from its corner, to its middle: about that it turns. */
  readonly toMiddle: number;
  readonly style: { readonly left: number; readonly top: number; readonly scale: number };
}

const NOTHING: readonly Dealt[] = [];

function Deal({ look, count }: Hand) {
  const crest = useWornCrest(look)?.code;
  const root = useRef<HTMLSpanElement>(null);
  const [dealt, setDealt] = useState(NOTHING);

  // One of its tiles is played already: the others move up, and are seen at once. Before the next deal is told of.
  useLayoutEffect(() => setDealt(NOTHING), [count]);
  useLayoutEffect(() => onDeal(() => setDealt(crystalMoves() ? handOf(root.current!) : NOTHING)), []);

  useLayoutEffect(() => {
    if (dealt.length === 0) return undefined;
    const backs = root.current!;
    const over = (): void => setDealt(NOTHING);
    const faces = dealt.map(({ face, toMiddle }, nth) => {
      const at = TURN.first + nth * TURN.next;
      once(backs.children[nth]!, [{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], TURN.back, { delay: at, fill: "forwards", easing: "ease-in" });
      return once(face, [{ scale: "0 1", translate: `${toMiddle}px` }, { scale: "1 1", translate: "0px" }], TURN.face, { delay: at + TURN.back, fill: "backwards", easing: "ease-out" });
    });
    const end = setTimeout(over, IS_OVER_MS);
    document.addEventListener("visibilitychange", over);
    return () => {
      clearTimeout(end);
      document.removeEventListener("visibilitychange", over);
      quiet(backs);
      for (const face of faces) face?.cancel();
    };
  }, [dealt]);

  return (
    <span ref={root} className="frozenDeal">
      {dealt.map(({ style }, piece) => (
        <span key={piece} className="frozenDealt" style={style}>
          <FrozenSlab piece={piece} crest={crest} />
          <Rime delay={piece * RIME.next} melts={RIME.melts} />
        </span>
      ))}
    </span>
  );
}

/** The player's own tiles as they lie on the table, from the left: a back is as wide as its tile, and lies on its middle. */
function handOf(root: HTMLElement): readonly Dealt[] {
  const stage = stageOf(root);
  if (stage === null) return NOTHING;
  const { hand } = tilesOn(stage);
  for (const tile of hand) arrive(tile, stage);
  const { placeOf } = stagePlaces(stage);
  const corner = placeOf(root).centre;
  return hand.map((face) => {
    const { centre, width } = placeOf(face);
    const toMiddle = width / 2 - (Number.parseFloat(getComputedStyle(face).transformOrigin) || 0);
    return { face, toMiddle, style: { left: centre.x - corner.x - TILE.width / 2, top: centre.y - corner.y - TILE.height / 2, scale: width / TILE.width } };
  });
}
