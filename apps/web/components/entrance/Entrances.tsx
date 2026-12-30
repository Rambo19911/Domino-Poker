"use client";

import type { PublicLoadout } from "@domino-poker/shared";
import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";

import { playGate } from "../../lib/audio/bonusSounds";
import { crystalMoves } from "../../lib/crystal/motion";
import { askForGate, crestHere, isGateHere } from "../../lib/entrance/gatePictures";
import { raiseGate } from "../../lib/entrance/gateScene";
import type { Opening } from "../../lib/entrance/opening";
import { useEntrances, type Gate } from "../../lib/entrance/useEntrances";
import { useIsPhonePortrait } from "../../lib/mobileStage";
import type { VisualSeat } from "../../lib/mp/gameTableView";
import { stageOf, tableTiles } from "../../lib/slam/tableTiles";
import { tableEffects } from "../../lib/tableEffects";
import { useWornCrest } from "../../lib/teams/useWornCrest";

interface EntrancesProps {
  /** What the table is at (`roomOpening` and those beside it): null once its game is on. */
  readonly opening: Opening | null;
  /** The seats in the order in which the table draws their players. */
  readonly seats: readonly VisualSeat[];
}

/**
 * Whoever wears an entrance comes to the table through a gate, seen and heard by all who are there. It stands beside the
 * table on the page and finds the players there by itself; the table draws them as it always does, and never waits.
 */
export function Entrances({ opening, seats }: EntrancesProps) {
  const root = useRef<HTMLSpanElement>(null);
  const { awaited, gates } = useEntrances(opening, isGateHere, ({ isOwn, signal }) => playGate(isOwn, signal));
  const playerAt = (seat: VisualSeat): HTMLElement | undefined => playersOf(root.current!.parentElement!)[seats.indexOf(seat)];
  // Turned upright or to its side, a phone has another table, with other players on it.
  useIsPhonePortrait();

  // At every drawing: whoever is not awaited any more is seen again, whatever has ended it.
  useLayoutEffect(() => {
    const absent = awaited.flatMap((seat) => playerAt(seat) ?? []);
    for (const player of absent) player.dataset.entrance = "awaited";
    return () => {
      for (const player of absent) if (player.dataset.entrance === "awaited") delete player.dataset.entrance;
    };
  });

  return (
    <>
      <span ref={root} hidden />
      {opening?.comers.map(({ who, look }) => <Pictures key={who} look={look} />)}
      {gates.map((gate) => <StandingGate key={`${gate.who} ${gate.at}`} gate={gate} playerAt={playerAt} />)}
    </>
  );
}

/** Every table draws its players in one of these. */
function playersOf(page: HTMLElement): readonly HTMLElement[] {
  const stage = tableTiles(page)?.stage;
  return stage === undefined ? [] : [...stage.querySelectorAll<HTMLElement>(".playerProfileWrap, .mpmProfileWrap")];
}

/** For a room that waits for its players: whoever wears an entrance is there long before their gate, and so are its pictures. */
export function EntrancePictures({ looks }: { readonly looks: readonly (PublicLoadout | undefined)[] }) {
  return looks.map((look, seat) => (look?.entrance === undefined ? null : <Pictures key={seat} look={look} />));
}

/** Asked for as soon as they are known to be needed: they are to be here as the gate is due. */
function Pictures({ look }: { readonly look: PublicLoadout }) {
  const crest = useWornCrest(look)?.code ?? null;
  useEffect(() => {
    if (crystalMoves() && tableEffects.on()) void askForGate(crest);
  }, [crest]);
  return null;
}

/** Drawn by hand on the table itself: under its windows, and over all else. */
function StandingGate({ gate, playerAt }: { readonly gate: Gate; readonly playerAt: (seat: VisualSeat) => HTMLElement | undefined }) {
  const crest = useWornCrest(gate.look)?.code ?? null;
  const raise = useEffectEvent(() => {
    const player = playerAt(gate.seat);
    const stage = player && stageOf(player);
    return player && stage ? raiseGate(stage, player, { name: gate.who, crest: crestHere(crest) }) : undefined;
  });
  const { signal } = gate;
  useLayoutEffect(() => {
    const scene = raise();
    if (scene === undefined) return undefined;
    signal.addEventListener("abort", scene.cut);
    return () => {
      signal.removeEventListener("abort", scene.cut);
      scene.end();
    };
  }, [signal]);
  return null;
}
