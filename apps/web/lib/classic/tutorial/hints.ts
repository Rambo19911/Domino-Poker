import { fives } from "@domino-poker/core/classic";

import { bestPoints } from "../../fives/choices";
import { isFives, type FivesScene } from "../../fives/scene";
import type { TableScene } from "../scene";

/**
 * The first game's hints: which one the table shows now, decided from what the
 * table already draws (`TableScene`) and the hints already shown. Pure: the
 * single-player table and a room's table are told the same thing by it.
 *
 * A hint belongs to a moment of the match. It is shown once, when its moment
 * comes and no other hint is on the table, and it goes when the moment is over
 * (the player played, the round's result closed) or its time is up, whichever
 * comes first. Shown means drawn: the table says when it has drawn a hint, and
 * a hint whose moment passed before that is offered again at its next moment.
 * The table draws a hint a moment after it is due: its own code comes after the
 * first one, and a moment has to stand (`HINT_SETTLE_MS`) to be a moment at all.
 */

/** The table of either game. */
export type AnyScene = TableScene | FivesScene;

/** Every hint of Classic, in the order they are offered when the moments of several have come at once. */
export const HINTS = ["chooseEnd", "play", "clock", "pass", "roundWon", "blocked", "target"] as const;

/** The same of All Fives: how to play is told there with the points, not by Classic's `play`. */
export const FIVES_HINTS = ["chooseEnd", "points", "ends", "spinner", "clock", "pass", "roundWon", "blocked", "target"] as const;

export type HintId = (typeof HINTS)[number];

/** A hint of either game. */
export type TutorialHint = HintId | (typeof FIVES_HINTS)[number];

/** How long a hint stays when its moment does not end sooner. */
export const HINT_MS = 8_000;

/**
 * How long a hint's moment has to stand before the hint is drawn. A moment that
 * only flickers by draws nothing and uses no hint up: a tile tapped and put back
 * at once, or a room's table, which between two ticks of its clock shows a
 * round's result for an instant before the round's last passes. Longer than
 * such a tick (`TICK_MS`).
 */
export const HINT_SETTLE_MS = 400;

/**
 * What is known of the player's past games: `asking` while the account's
 * statistics are on their way, `played` for an account that has Classic games,
 * `new` otherwise.
 */
export type Experience = "asking" | "new" | "played";

/**
 * The tutorial of one table. `idle`: it may run, and no match of the player's
 * has been on the table yet. `running`: the player's first match is on; `seen`
 * are the hints the table has drawn, `current` the one of this moment (among
 * `seen` once it is drawn). `over`: it has run, was skipped, or was never due;
 * it holds no hint and never runs again.
 */
export type Tutorial =
  | { readonly status: "idle" }
  | { readonly status: "running"; readonly seen: readonly TutorialHint[]; readonly current: TutorialHint | null }
  | { readonly status: "over" };

export type TutorialEvent =
  /** What the table shows now: the match (`null` before one and once its result is shown), and what is known of the player. */
  | { readonly type: "table"; readonly scene: AnyScene | null; readonly experience: Experience }
  /** The table has drawn a hint: the player has it before their eyes. */
  | { readonly type: "drawn"; readonly hint: TutorialHint }
  /** A hint's time is up. */
  | { readonly type: "expire"; readonly hint: TutorialHint }
  /** The player pressed "Skip tutorial". */
  | { readonly type: "skip" };

type Running = Extract<Tutorial, { status: "running" }>;

const OVER: Tutorial = { status: "over" };

/** A table's tutorial as it opens: over at once in a browser that has been through a first match. */
export function openTutorial(used: boolean): Tutorial {
  return used ? OVER : { status: "idle" };
}

/** A hint's moment: when it `starts`, and how long it `lasts` once the hint is on the table. */
interface Moment {
  readonly starts: (scene: AnyScene) => boolean;
  readonly lasts: (scene: AnyScene) => boolean;
}

/** A moment that lasts as long as what started it. */
const whilst = (on: (scene: AnyScene) => boolean): Moment => ({ starts: on, lasts: on });

const roundOn = (scene: AnyScene): boolean => scene.verdict === null;
const myTurn = (scene: AnyScene): boolean => scene.hand.myTurn;
/** The player's turn, with no tile picked. */
const toPlay = (scene: AnyScene): boolean => myTurn(scene) && scene.hand.picked === null;

/** The most points a tile of the player's hand can give now; 0 when none scores. */
export function mostPoints({ hand, view }: FivesScene): number {
  return Math.max(0, ...hand.playable.map((tile) => bestPoints(tile, view.laid)));
}

const MOMENTS: { readonly [Hint in TutorialHint]: Moment } = {
  /** A picked tile fits several ends, and the table asks which. */
  chooseEnd: whilst((scene) => myTurn(scene) && scene.hand.picked !== null),
  /** The player's turn with a line to play on: the tiles that fit are lit. */
  play: whilst((scene) => toPlay(scene) && !isFives(scene) && scene.view.ends !== null),
  /** The player's turn, and a tile of the hand can score: its points stand at it. */
  points: whilst((scene) => toPlay(scene) && isFives(scene) && mostPoints(scene) > 0),
  /** The player's turn with tiles on the table, whose open ends are added up. */
  ends: whilst((scene) => toPlay(scene) && isFives(scene) && scene.view.laid.length > 0),
  /** The round's first double has a tile on both sides, so its two other ends are open. */
  spinner: whilst((scene) => roundOn(scene) && isFives(scene) && fives.openEnds(scene.view.laid).up !== undefined),
  /** The turn's clock runs on the player's seat: a room's table. */
  clock: whilst((scene) => myTurn(scene) && scene.clock?.seat === 0),
  /** "Pass" over the player. It is shown too briefly to read a hint by, so the hint stays until the player's next turn or the round's end. */
  pass: { starts: (scene) => scene.view.passing === 0, lasts: (scene) => roundOn(scene) && !myTurn(scene) },
  /** Someone went out: the round's result with its addition. */
  roundWon: whilst((scene) => scene.verdict?.kind === "out"),
  /** The round was blocked, with a winner or without one. */
  blocked: whilst((scene) => scene.verdict?.kind === "blocked" || scene.verdict?.kind === "blockedTie"),
  /** A later round, while the player waits: the points add up to the target. It stays for the round. */
  target: { starts: (scene) => scene.round > 1 && roundOn(scene) && !myTurn(scene), lasts: roundOn }
};

export function tutorialStep(tutorial: Tutorial, event: TutorialEvent): Tutorial {
  if (tutorial.status === "over") return tutorial;
  switch (event.type) {
    case "skip":
      return OVER;
    case "drawn":
      return isCurrent(tutorial, event.hint) && !tutorial.seen.includes(event.hint) ? { ...tutorial, seen: [...tutorial.seen, event.hint] } : tutorial;
    case "expire":
      return isCurrent(tutorial, event.hint) ? closed(tutorial) : tutorial;
    case "table":
      return onTable(tutorial, event.scene, event.experience);
  }
}

function onTable(tutorial: Exclude<Tutorial, { status: "over" }>, scene: AnyScene | null, experience: Experience): Tutorial {
  if (experience === "played") return OVER;
  if (experience === "asking") return tutorial;
  // A match the player only watches is none of the player's own.
  if (scene === null || !scene.self) return tutorial.status === "idle" ? tutorial : OVER;
  return advanced(tutorial.status === "idle" ? { status: "running", seen: [], current: null } : tutorial, scene);
}

function isCurrent(tutorial: Tutorial, hint: TutorialHint): tutorial is Running {
  return tutorial.status === "running" && tutorial.current === hint;
}

/** The tutorial with its hint gone from the table. */
function closed(tutorial: Running): Running {
  return tutorial.current === null ? tutorial : { ...tutorial, current: null };
}

/** The tutorial at this moment of the match: its hint kept while its moment lasts, and the table, once free, given the first hint due. */
function advanced(tutorial: Running, scene: AnyScene): Running {
  const now = tutorial.current !== null && MOMENTS[tutorial.current].lasts(scene) ? tutorial : closed(tutorial);
  if (now.current !== null) return now;
  const hints: readonly TutorialHint[] = isFives(scene) ? FIVES_HINTS : HINTS;
  const due = hints.find((hint) => !now.seen.includes(hint) && MOMENTS[hint].starts(scene));
  return due === undefined ? now : { ...now, current: due };
}

/** Where on the table a hint stands (`TablePlaces.hint`): beside the round's result while one is shown, beside the hand otherwise. */
export function hintPlace(scene: Pick<AnyScene, "verdict">): "play" | "result" {
  return scene.verdict === null ? "play" : "result";
}
