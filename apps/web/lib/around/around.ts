import type { cup, league, ListLook } from "@domino-poker/shared";

import type { LiveState } from "../cup/live/liveState";
import { playedOf } from "../cup/live/topics";

/** What the panel under the table of points says of everybody else, worked out of what the page is told. */
export interface Around<Is extends string> {
  /** How many are at each, in the order they are drawn; null: there is nobody else. */
  readonly counts: readonly Count<Is>[] | null;
  /** The best first, three at the most. */
  readonly best: readonly BestOne[];
}

export interface Count<Is extends string> {
  readonly is: Is;
  readonly count: number;
}

export interface BestOne {
  readonly key: string;
  readonly name: string;
  readonly avatar: string;
  readonly loadout?: ListLook | undefined;
  /** How long the bar is: 1 for the first of them. */
  readonly length: number;
  /** Written beside the bar, where it is a number that has a name. */
  readonly points?: number;
}

const BEST = 3;

/** The tables of the stage, and who plays best in the whole cup. Null: not told yet, or told of another cup. */
export function aroundCup(live: LiveState, { cupId, stage }: Pick<cup.TableKey, "cupId" | "stage">): Around<cup.TableState> | null {
  const topic = live.stages[stage]?.data;
  if (topic?.cupId !== cupId) return null;
  const played = playedOf(live);
  return {
    counts: topic.tables.length > 1 ? countsOf(["play", "done", "wait"], topic.tables.map(({ st }) => st)) : null,
    best: bestOfCup(played?.cupId === cupId ? played.best : undefined)
  };
}

/** What they gave away is no number for a player to read: the less it is, the longer the bar. */
function bestOfCup(players: readonly cup.BestPlayer[] = []): readonly BestOne[] {
  const least = players[0]?.lost ?? 0;
  return players.slice(0, BEST).map(({ u, n, a, lost }) => ({ key: u, name: n, avatar: a, length: (1 + least) / (1 + lost) }));
}

export type DayIs = "played" | "notPlayed";
type Person = Extract<league.LeagueRow, { readonly kind: "person" }>;

/**
 * The others of the player's group today, and the first of the week up to yesterday. What a day has brought is taken off
 * again once the server tells it, so nothing of today is in it before the own game is over, and nobody moves when it is.
 */
export function aroundLeague({ rows }: league.LeagueGroupTable): Around<DayIs> | null {
  const people = rows.filter((row) => row.kind === "person");
  if (people.length === 0) return null;
  const others = people.filter(({ isMe }) => !isMe);
  return {
    counts: others.length > 0 ? countsOf(["played", "notPlayed"], others.map(({ today }) => (today.state === "notPlayed" ? "notPlayed" : "played"))) : null,
    best: bestOfWeek(people)
  };
}

function bestOfWeek(people: readonly Person[]): readonly BestOne[] {
  const before = people
    .map(({ player, loadout, today, points }) => ({ player, loadout, points: points - (today.state === "counted" ? today.points : 0) }))
    .filter(({ points }) => points > 0)
    .sort((one, other) => other.points - one.points)
    .slice(0, BEST);
  return before.map(({ player, loadout, points }) => ({ key: player.u, name: player.name, avatar: player.avatar, loadout, length: points / before[0]!.points, points }));
}

const countsOf = <Is extends string>(order: readonly Is[], all: readonly Is[]): readonly Count<Is>[] => order.map((is) => ({ is, count: all.filter((one) => one === is).length }));
