"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import type { TableScene } from "../scene";
import { fetchClassicStats } from "../standingsApi";
import { ASK_MS, experienceOf, playedBefore, type AccountAnswer, type TutorialPlayer } from "./experience";
import { markTutorialUsed, tutorialUsed } from "./firstMatch";
import { openTutorial, tutorialStep, type Experience, type HintId, type Tutorial } from "./hints";

/** The first game's tutorial as a table draws it, while it runs. */
export interface TableTutorial {
  /** The hint on the table now; none between hints. */
  readonly hint: HintId | null;
  readonly onSkip: () => void;
  /** The table has drawn the hint. */
  readonly onShown: (hint: HintId) => void;
  /** The hint's time is up. */
  readonly onExpire: (hint: HintId) => void;
}

/**
 * The first game's tutorial at a table (`hints.ts` decides it; this holds it and
 * remembers). `scene` is the match on the table, `null` before one and once its
 * result is shown. `null` comes back when there is nothing to draw: almost
 * always, since the browser's note is read once when the table opens and, with
 * it there, nothing else of the tutorial runs.
 *
 * Without the note, an account is asked for its Classic statistics: one that has
 * games sees no hint on a new device either. While the answer is on its way no
 * hint is shown; if it has not come in `ASK_MS` the hints go on by the browser's
 * note alone, and are taken away if the late answer tells of games played.
 *
 * The note is left as soon as the player's first match is on the table, so a
 * match left, or a page closed, in the middle is still the first and the last
 * with a tutorial.
 */
export function useTutorial(scene: TableScene | null, player: TutorialPlayer): TableTutorial | null {
  // The one look at the browser's note: with it there, the table's tutorial is over before it starts.
  const [fresh] = useState(() => !tutorialUsed());
  const [tutorial, setTutorial] = useState<Tutorial>(() => openTutorial(!fresh));
  const open = tutorial.status !== "over";
  const experience = useExperience(open ? player : null);
  const next = open ? tutorialStep(tutorial, { type: "table", scene, experience }) : tutorial;
  if (next !== tutorial) setTutorial(next);

  // Begun, or found to be not due: either way this browser's first match is behind it.
  const spent = fresh && tutorial.status !== "idle";
  useEffect(() => {
    if (spent) markTutorialUsed();
  }, [spent]);

  const onSkip = useCallback(() => setTutorial((now) => tutorialStep(now, { type: "skip" })), []);
  const onShown = useCallback((hint: HintId) => setTutorial((now) => tutorialStep(now, { type: "drawn", hint })), []);
  const onExpire = useCallback((hint: HintId) => setTutorial((now) => tutorialStep(now, { type: "expire", hint })), []);
  const hint = tutorial.status === "running" ? tutorial.current : undefined;
  return useMemo(() => (hint === undefined ? null : { hint, onSkip, onShown, onExpire }), [hint, onSkip, onShown, onExpire]);
}

/** What is known of the player's past games; nothing is asked for `null` (the tutorial is over). */
function useExperience(player: TutorialPlayer | null): Experience {
  const [answer, setAnswer] = useState<AccountAnswer | null>(null);
  const [waited, setWaited] = useState(false);
  const asked = player !== null && player.kind !== "guest";
  const account = player?.kind === "account" ? player.id : null;
  const token = player?.kind === "account" ? player.token : null;

  useEffect(() => {
    if (!asked) return undefined;
    const wait = setTimeout(() => setWaited(true), ASK_MS);
    return () => clearTimeout(wait);
  }, [asked]);

  // An answer is kept with the account it is of, so one that comes after the account has changed tells nothing of the new one.
  useEffect(() => {
    if (account === null) return;
    void fetchClassicStats(token ?? undefined).then((read) => setAnswer({ of: account, played: playedBefore(read) }));
  }, [account, token]);

  return player === null ? "new" : experienceOf(player, answer, waited);
}
