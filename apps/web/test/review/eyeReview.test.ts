import { EFFORT, judgeBid, judgeMove } from "@domino-poker/analyst/reviewEngine";
import { isTrump, tileKey, trumpPriority, TRUMPS, type DominoTile } from "@domino-poker/core";
import { matchReviewSchema, type MatchReview, type ReviewDecision } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { justOpened, type BidAnalysis } from "../../lib/review/gameAnalysis";
import { isFault } from "../../lib/review/gameView";
import { packedReviewSchema, packReview, unpackReview } from "../../lib/review/packedReview";
import { openEye, spEye, type EyePress, type SpTable } from "../../lib/sp/spTable";
import { playBotGame, SIMPLE } from "./botGames";

/** What the review of a game against the computer knows of a tile the player opened with Crystal Eye: from that moment on, and nothing else. */

interface Opened {
  readonly round: number;
  /** How many tiles the player had chosen in the game by then. */
  readonly before: number;
  readonly name: string;
  /** How many tiles had been played in the round by then; `null`: the player had yet to bid. */
  readonly after: number | null;
}

const ROUNDS = 3;
const seeds = (count: number): string[] => Array.from({ length: count }, (_none, nth) => `eye-${nth}`);
/** In every other game before the bid, else with the first tile, the second, or the third to be chosen. */
const pressIn = (nth: number, table: SpTable): EyePress | null => {
  const { phase, completedTricks, currentRound } = table.game;
  const isTime = nth % 2 === 0 ? phase === "bidding" : phase === "playing" && completedTricks.length >= (nth + currentRound) % 3;
  return isTime ? { seat: ([1, 2, 3] as const)[nth % 3]!, back: currentRound } : null;
};

const nameOf = ({ seat, tile }: ReviewDecision["revealed"][number]): string => `${seat} ${tileKey(tile)}`;
const seenIn = ({ revealed }: ReviewDecision): string[] => revealed.map(nameOf).sort();

/** The same game twice: as it is played without a press, and with one in every round. */
function twice(seed: string, nth: number): { readonly plain: MatchReview; readonly eyed: MatchReview; readonly opened: readonly Opened[] } {
  const opened: Opened[] = [];
  const game = { seed, rounds: ROUNDS, player: SIMPLE, opponents: SIMPLE, lightning: nth % 3 === 0 };
  const eyed = playBotGame({
    ...game,
    eye(table) {
      const press = pressIn(nth, table);
      const after = press === null ? table : openEye(table, press);
      const { currentRound: round, phase, completedTricks, currentTrick } = table.game;
      const played = phase === "bidding" ? null : completedTricks.length * 4 + currentTrick.length;
      if (after !== table) opened.push({ round, before: table.decisions.length, name: nameOf(spEye(after).eyeTiles![0]!), after: played });
      return press;
    }
  });
  return { plain: playBotGame({ ...game, eye: () => null }), eyed, opened };
}

const GAMES = seeds(30).map((seed, nth) => twice(seed, nth));

describe("the review of a game with Crystal Eye", () => {
  it("lists an opened tile with every choice after it until it is played, and is the same game in all else", () => {
    let listed = 0;
    for (const { plain, eyed, opened } of GAMES) {
      expect(opened.map(({ round }) => round)).toEqual([1, 2, 3]);
      const without = (review: MatchReview) => ({
        ...review,
        decisions: review.decisions.map((one) => ({ ...one, revealed: [] })),
        playedRounds: review.playedRounds!.map(({ eyeTiles: _eyeTiles, ...round }) => round)
      });
      expect(without(eyed)).toEqual(without(plain));
      eyed.decisions.forEach((decision, index) => {
        const { name } = opened.find(({ round, before }) => round === decision.round && before <= index) ?? {};
        const isPlayed = decision.table.some((play) => nameOf({ seat: play.seat, tile: play.tile }) === name);
        const known = new Set(seenIn(plain.decisions[index]!));
        if (name !== undefined && !isPlayed) {
          known.add(name);
          listed += 1;
        }
        expect(seenIn(decision)).toEqual([...known].sort());
      });
    }
    expect(listed).toBeGreaterThan(100);
  });

  it("names the tile in its round, with the moment the player first saw it: before the bid, or in which turn", () => {
    for (const { plain, eyed, opened } of GAMES) {
      const told = eyed.playedRounds!.map(({ round, eyeTiles }) => eyeTiles!.map((one) => ({ round, name: nameOf(one), after: one.after })));
      expect(told).toEqual(opened.map(({ round, name, after }) => [{ round, name, after }]));
      expect(JSON.stringify(plain)).not.toContain("eyeTiles");
      // It belongs to the bid, or to the very tile it was opened for, and to no other choice.
      const isNews = (choice: Parameters<typeof justOpened>[1]) => justOpened(eyed, choice).length > 0;
      expect(opened.filter(({ round }) => isNews({ kind: "bid", round }))).toEqual(opened.filter(({ after }) => after === null));
      expect(eyed.decisions.flatMap((_one, index) => (isNews({ kind: "move", index }) ? [index] : []))).toEqual(opened.flatMap(({ before, after }) => (after === null ? [] : [before])));
    }
  });

  it("is the same when it is opened again from the browser's storage", () => {
    for (const { eyed } of GAMES) {
      expect(matchReviewSchema.parse(eyed)).toEqual(eyed);
      const stored = packedReviewSchema.parse(JSON.parse(JSON.stringify(packReview(eyed))));
      // The simple player bids -0, which no text can say.
      expect(matchReviewSchema.parse(unpackReview(stored))).toEqual(JSON.parse(JSON.stringify(eyed)));
    }
  });

  it("judges a bid by the tile the player had opened before it: a good bid is not called a mistake", () => {
    const judged = { goodOnlyWithIt: 0, same: 0 };
    for (const { plain, eyed, opened } of GAMES) {
      const reopened = [plain, eyed].map((review) => matchReviewSchema.parse(unpackReview(packReview(review))));
      for (const { round, after } of opened) {
        const judge = (quick: number) => reopened.map((review) => judgeBid(review, round, "quick", { ...EFFORT, quick })) as [BidAnalysis, BidAnalysis];
        if (after !== null) {
          // Opened later, it tells nothing of the bid. However short the look is, the same is known, so the same comes out.
          const [blind, seeing] = judge(20);
          expect(seeing).toEqual(blind);
          judged.same += 1;
        } else if (judged.goodOnlyWithIt === 0) {
          // One such bid is enough, and each look takes a while.
          const [blind, seeing] = judge(400);
          if (isFault(blind.grade) && !isFault(seeing.grade)) judged.goodOnlyWithIt += 1;
        }
      }
    }
    expect(judged.same).toBe(45);
    expect(judged.goodOnlyWithIt).toBe(1);
  });

  it("lets the Match Analyst go by it: who holds the one trump that is higher than the player's own, once they know", () => {
    let uncertain = 0;
    for (const seed of seeds(150)) {
      const asked: { readonly index: number; readonly own: DominoTile; readonly takes: 0 | 1 }[] = [];
      /** A trump was led, only one that is still out beats the player's best, and the Eye finds out where it is. */
      const pressOfHigher = (table: SpTable): EyePress | null => {
        const { phase, currentPlayerIndex, currentTrick, completedTricks, players } = table.game;
        if (phase !== "playing" || currentPlayerIndex !== 0 || ![1, 2].includes(currentTrick.length) || !isTrump(currentTrick[0]!.tile)) return null;
        const own = [...players[0]!.hand].sort((one, other) => trumpPriority(one) - trumpPriority(other))[0]!;
        const played = [...completedTricks.flat(), ...currentTrick].map(({ tile }) => tileKey(tile));
        const higher = TRUMPS.filter((tile) => trumpPriority(tile) < trumpPriority(own));
        const out = higher.filter((tile) => !played.includes(tileKey(tile)));
        if (!isTrump(own) || out.length !== 1 || currentTrick.some(({ tile }) => trumpPriority(tile) < trumpPriority(own))) return null;
        for (const seat of [1, 2, 3] as const) {
          for (let back = 0; back < 7; back += 1) {
            if (nameOf(spEye(openEye(table, { seat, back })).eyeTiles?.[0] ?? { seat: 0, tile: own }) !== `${seat} ${tileKey(out[0]!)}`) continue;
            asked.push({ index: table.decisions.length, own, takes: currentTrick.some(({ playerIndex }) => playerIndex === seat) ? 1 : 0 });
            return { seat, back };
          }
        }
        return null;
      };
      const game = { seed, rounds: ROUNDS, player: SIMPLE, opponents: SIMPLE };
      const [plain, eyed] = [playBotGame({ ...game, eye: () => null }), playBotGame({ ...game, eye: pressOfHigher })];
      for (const { index, own, takes } of asked) {
        const { legal } = eyed.decisions[index]!;
        if (legal.length < 2) continue;
        const nth = legal.findIndex(({ tile }) => tileKey(tile) === tileKey(own));
        const [blind, seeing] = [plain, eyed].map((review) => judgeMove(review, index, "quick", { ...EFFORT, quick: 400 }).options[nth]!.takesTrick) as [number, number];
        expect(seeing).toBe(takes);
        if (blind > 0 && blind < 1) uncertain += 1;
      }
    }
    expect(uncertain).toBeGreaterThan(5);
  });
});
