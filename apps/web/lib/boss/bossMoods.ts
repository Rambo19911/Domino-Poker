import { completeTrick, determineTrickWinner, getWinner, type GameState, type Player } from "@domino-poker/core";

import { HUMAN_SEAT } from "../sp/spTable";

export const BOSS_MOODS = ["laugh", "suspicious", "shock", "rage", "triumph", "defeat"] as const;
export type BossMood = (typeof BOSS_MOODS)[number];

type Mood = BossMood | null;
/** Of the bosses at seats 1, 2 and 3; null: at rest. */
export type BossMoods = readonly [Mood, Mood, Mood];

export interface MoodMoment {
  /**
   * What moment of the game it is: a mood is shown once for each, as it begins. A trick's begins
   * with its last tile; once it is counted, who had it before the player can no longer be told.
   */
  readonly moment: string;
  readonly moods: BossMoods;
}

const WARDEN_SEAT = 2;
const TRICKS_IN_ROUND = 7;
/** The Warden, who plays to break the player's bid, looks up at this one; at the high one all three do. */
const WARDEN_WATCHES_FROM = 3;
const ALL_WATCH_FROM = 5;

const ofEach = (mood: (seat: number) => Mood): BossMoods => [mood(1), mood(2), mood(3)];

/**
 * What the bosses' faces show now. Only from what everyone at the table sees, the bids and the
 * tricks taken: a face must never tell what a boss holds.
 */
export function bossMoods(game: GameState): MoodMoment {
  if (game.phase === "gameEnd") {
    const winner = getWinner(game)?.id;
    return { moment: "end", moods: ofEach((seat) => (game.players[seat]?.id === winner ? "triumph" : "defeat")) };
  }
  // The table shows a whole trick for a while before it is counted.
  const counted = completeTrick(game);
  const tricks = counted.completedTricks.length;
  const moment = `${game.currentRound}.${tricks}`;
  if (tricks === 0) {
    const bid = game.players[HUMAN_SEAT]?.bid ?? -1;
    return { moment: `${moment}.${bid}`, moods: ofEach((seat) => atBid(bid, seat)) };
  }
  if (tricks === TRICKS_IN_ROUND) return { moment, moods: ofEach((seat) => atRoundEnd(counted.players[seat])) };
  return { moment, moods: ofEach((seat) => afterTrick(counted, robbedSeat(game), seat)) };
}

const atBid = (bid: number, seat: number): Mood => (bid >= (seat === WARDEN_SEAT ? WARDEN_WATCHES_FROM : ALL_WATCH_FROM) ? "suspicious" : null);

/** A bid of none that was kept brings nothing, and one that was passed still brings points: neither shows. */
function atRoundEnd(boss: Player | undefined): Mood {
  if (boss === undefined) return null;
  if (boss.tricksWon < boss.bid) return "defeat";
  return boss.tricksWon === boss.bid && boss.bid > 0 ? "triumph" : null;
}

/** Who had the trick when the player's tile took it; undefined: the player led, or has not taken it. */
function robbedSeat(game: GameState): number | undefined {
  const at = game.currentTrick.findIndex(({ playerIndex }) => playerIndex === HUMAN_SEAT);
  if (at <= 0 || determineTrickWinner(game) !== HUMAN_SEAT) return undefined;
  return determineTrickWinner({ ...game, currentTrick: game.currentTrick.slice(0, at) });
}

function afterTrick(counted: GameState, robbed: number | undefined, seat: number): Mood {
  const taker = counted.trickWinners.at(-1);
  /** The bid has just gone out of reach: one trick more is wanted than are left. */
  const lost = (at: number): boolean => {
    const player = counted.players[at];
    return at !== taker && player !== undefined && player.bid - player.tricksWon === TRICKS_IN_ROUND - counted.completedTricks.length + 1;
  };
  if (lost(seat)) return "rage";
  if (taker === seat) return lost(HUMAN_SEAT) ? "laugh" : null;
  if (robbed === seat) return "shock";
  // Over a bid of none there is nothing to laugh at: the trick brings the player points.
  const player = counted.players[HUMAN_SEAT];
  return seat === WARDEN_SEAT && taker === HUMAN_SEAT && player !== undefined && player.bid > 0 && player.tricksWon === player.bid + 1 ? "laugh" : null;
}
