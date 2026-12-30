"use client";

import { useContext, useEffect, useEffectEvent, useLayoutEffect, useRef, type RefObject } from "react";

import { crystalMoves } from "../../lib/crystal/motion";
import { effectsAllowed } from "../../lib/effects/motion";
import { playersOn, tableTiles } from "../../lib/slam/tableTiles";
import { screenShake } from "../../lib/tableEffects";
import { useWornCrest } from "../../lib/teams/useWornCrest";
import type { BuiltFx, BuiltScene, BuiltStage } from "../../lib/victory/effects/victoryFx";
import { hearVictory } from "../../lib/victory/heard";
import type { VictoryWinner } from "../../lib/victory/winner";
import { BotMark } from "../cup/BotMark";
import { FacePicture } from "../live/LiveFaces";
import { PresenceContext } from "../usePresence";
import { VictoryWords, type WordsProps } from "../VictoryWords";

/** The winner's picture in the gold of the crown, in the effect's units. */
const FACE = 87;

interface Shown {
  readonly fx: BuiltFx;
  readonly winner: VictoryWinner;
  /** The table under it freezes with it. */
  readonly isAtTable: boolean;
}

/** The table on the same page, and the winner's picture at it. */
function tableOf(scene: HTMLElement, { nth = -1 }: VictoryWinner): BuiltStage["table"] {
  const stage = tableTiles(scene.closest("main") ?? document)?.stage;
  return stage === undefined ? null : { stage, winner: playersOn(stage)[nth] };
}

const motionNow = (): BuiltStage["motion"] => (!crystalMoves() ? "none" : screenShake.on() ? "full" : "steady");

/** Builds the scene in what `root` holds, for as long as that is on the page, and lets it be heard. */
function useScene(root: RefObject<HTMLElement | null>, { fx, winner, isAtTable }: Shown): void {
  const crest = useWornCrest(winner.loadout)?.code;
  const build = useEffectEvent((over: AbortController): BuiltScene => {
    const scene = root.current!;
    const built = fx.build({ scene, table: isAtTable ? tableOf(scene, winner) : null, motion: motionNow() });
    if (effectsAllowed()) hearVictory(fx, over);
    if (crest !== undefined) void fx.crest(crest).then((address) => {
      if (address !== null && !over.signal.aborted) built.showCrest(address);
    });
    return built;
  });
  /** The winner goes, and the scene with them. */
  const leave = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    const over = new AbortController();
    const built = build(over);
    leave.current = () => {
      over.abort();
      built.leave();
    };
    window.addEventListener("resize", built.fit);
    return () => {
      window.removeEventListener("resize", built.fit);
      over.abort();
      built.end();
    };
  }, []);

  // At a press its picture still takes a moment to go, and the table is seen again behind it.
  const isLeaving = useContext(PresenceContext) === "closing";
  useEffect(() => {
    if (isLeaving) leave.current?.();
  }, [isLeaving]);
}

/**
 * A winner whose victory is built of parts: the page puts their picture and their name into it, and all else is built round
 * those by hand (`lib/crystal/victoryScene.ts`). Its pictures have come.
 */
export function CrystalVictory({ fx, isAtTable, ...words }: WordsProps & Shown) {
  const { avatarSrc } = words.winner;
  const root = useRef<HTMLDivElement>(null);
  useScene(root, { fx, isAtTable, winner: words.winner });
  return (
    <div className="victoryPicture">
      <div ref={root} className="victoryScene icyScene">
        <div className="icyStage">
          <span className="icyFace">{avatarSrc === null ? <BotMark /> : <FacePicture className={undefined} src={avatarSrc} shownPx={FACE} />}</span>
        </div>
        <VictoryWords {...words} />
      </div>
    </div>
  );
}
