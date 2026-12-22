import { cup } from "@domino-poker/shared";

import type { LiveState } from "./liveState";

/** Which topics the client follows, and which stage its list of tables shows. */
export interface Following {
  readonly signedIn: boolean;
  /** The arena is open: its grid shows every stage, and its lists the race. */
  readonly arenaOpen: boolean;
  /** How many stages the cup that is played has. One not drawn yet is followed too: its draw is what everyone waits for. */
  readonly stages: number;
  /** The stage of the account's own seat: the bar tells of its table. */
  readonly myStage: number | null;
}

export function cupTopics(following: Following): cup.LiveTopic[] {
  const topics: cup.LiveTopic[] = ["summary"];
  if (following.signedIn) topics.push("me");
  if (following.arenaOpen) topics.push("race");
  const stages = new Set(Array.from({ length: following.arenaOpen ? following.stages : 0 }, (_, index) => index));
  if (following.myStage !== null) stages.add(following.myStage);
  for (const stage of stages) {
    if (stage < cup.MAX_STAGE_TOPICS) topics.push(`stage:${stage}`);
  }
  return topics;
}

/**
 * The stage the tables show. One the viewer picked, while the cup has it;
 * else the last one begun: the one being played, or between stages and after
 * the last, the one before; else the first. Null while nothing is played.
 */
export function shownStage(played: cup.PlayedCup | null, picked: number | null): number | null {
  if (played === null || played.stages.length === 0) return null;
  if (picked !== null && picked < played.stages.length) return picked;
  const begun = played.stages.filter((stage) => stage.state !== "pending");
  return begun.at(-1)?.index ?? 0;
}

/** The cup whose stages are shown: from the live summary, while it has one. */
export function playedOf(state: LiveState): cup.PlayedCup | null {
  return state.summary?.data.played ?? null;
}
