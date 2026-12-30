"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";

import type { MpGameTableView, MpTrickPlay } from "./gameTableView";

/** Cik ilgi klients aiztur pabeigto triku (≤ servera `trickPauseMs`, lai nelēkā). */
const TRICK_FREEZE_MS = 1500;

type TrickFreezeInput = Pick<MpGameTableView, "completedTrickCount" | "lastCompletedTrick" | "phase" | "trick">;

export interface TrickFreeze {
  /** Vai pašlaik rādām aizturēto (iesaldēto) pabeigto triku. */
  readonly frozen: boolean;
  /** Triks, ko rādīt: aizturē pēdējo pabeigto, citādi dzīvo `table.trick`. */
  readonly displayTrick: readonly MpTrickPlay[];
}

/** The trick that is whole since the table had finished `count` of them; null if none is. */
const completedSince = (count: number, { completedTrickCount, lastCompletedTrick }: Pick<TrickFreezeInput, "completedTrickCount" | "lastCompletedTrick">): readonly MpTrickPlay[] | null =>
  (completedTrickCount > count && lastCompletedTrick) || null;

/**
 * Triku-pabeigšanas aizture: serveris pacē gājienus pa vienam, bet pabeidzot
 * triku snapshot uzreiz notīra galdu (core `completeTrick`). Tāpēc klients
 * īslaicīgi aiztur pēdējo pabeigto triku, lai paspēj redzēt visus 4 kauliņus
 * (servera `trickPauseMs` ≥ šai aizturei, lai nākamais gājiens neielaužas).
 *
 * Uzvedība identiska iepriekšējam inline efektam `MpGameTable`: nesaldē uz
 * pirmo renderi (ref inicializēts ar tekošo skaitli); saldē tikai tad, kad
 * `completedTrickCount` pieaug; cleanup notīra taimeri unmount laikā.
 *
 * The last trick of a match stays until a new match begins: no other comes that needs its place, and the winner is
 * shown over a table that does not change under them.
 */
export function useTrickFreeze(table: TrickFreezeInput): TrickFreeze {
  const { completedTrickCount, lastCompletedTrick } = table;
  const [frozenTrick, setFrozenTrick] = useState<readonly MpTrickPlay[] | null>(null);
  const prevCompletedRef = useRef(table.completedTrickCount);
  const freezeTimerRef = useRef<number | undefined>(undefined);

  // SINHRONS iesaldējums JAU triku-pabeidzošajā renderī. Tajā renderī
  // `completedTrickCount` jau pieaudzis, BET `frozenTrick` (state) vēl null (to uzstāda
  // layout-efekts PĒC rendera). Bez šī atvasinājuma šis renderis rādītu `table.trick=[]`
  // → `.playedWrap` uz vienu commit pazustu → nākamajā renderī (no setFrozenTrick) VISI
  // kauliņi montētos no jauna un atkārtotu `playedTileEnter` ("pārlādes" efekts MP galdā).
  // Atvasinot iesaldēto triku jau šeit, pirmie 3 kauliņi paliek mountēti un tikai 4.
  // animējas. (prevCompletedRef tiek atjaunināts layout-efektā, NE renderī.)
  const justCompleted = completedSince(prevCompletedRef.current, table);

  const isMatchOver = table.phase === "gameEnd";
  const letGo = useEffectEvent(() => {
    if (!isMatchOver) setFrozenTrick(null);
  });
  useLayoutEffect(() => (isMatchOver ? () => setFrozenTrick(null) : undefined), [isMatchOver]);

  // useLayoutEffect (NEVIS useEffect): nostiprina `frozenTrick` state + palaiž 1500ms
  // taimeri PIRMS paint (vizuālo pabeigtā trika rādīšanu jau garantē `justCompleted`
  // augšā; šis tikai notur to pēc nākamajiem snapshotiem un sakārto skaņas secību).
  useLayoutEffect(() => {
    const completed = completedSince(prevCompletedRef.current, { completedTrickCount, lastCompletedTrick });
    if (completed !== null) {
      setFrozenTrick(completed);
      if (freezeTimerRef.current !== undefined) window.clearTimeout(freezeTimerRef.current);
      freezeTimerRef.current = window.setTimeout(letGo, TRICK_FREEZE_MS);
    }
    prevCompletedRef.current = completedTrickCount;
  }, [completedTrickCount, lastCompletedTrick]);

  useEffect(() => {
    return () => {
      if (freezeTimerRef.current !== undefined) window.clearTimeout(freezeTimerRef.current);
    };
  }, []);

  const frozen = frozenTrick !== null || justCompleted !== null;
  const displayTrick = frozenTrick ?? justCompleted ?? table.trick;
  return { frozen, displayTrick };
}
