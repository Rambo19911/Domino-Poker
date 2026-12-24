import type { Hand, Seat } from "@domino-poker/core/classic";
import { fives } from "@domino-poker/core/classic";
import { describe, expect, it } from "vitest";

import golden from "../../../../packages/core/test/classic/fives/golden.json";
import type { SeatNames } from "../../lib/classic/tableWords";
import { classicTexts } from "../../lib/classic/texts";
import { fivesVerdictOf } from "../../lib/fives/scene";
import { fivesVerdictWords, reachedWords } from "../../lib/fives/words";
import type { Locale } from "../../lib/i18n";
import { tile } from "../classic/fixtures";

/** How a round of All Fives ended, in the words the player reads, for the rounds of the golden file. */

const you: SeatNames = { names: ["Marta", "AI 1", "AI 2", "AI 3"], self: true };
const watched: SeatNames = { names: ["Anna", "Ben", "AI 3", "Cleo"], self: false };

const tileOf = (text: string) => tile(...(text.split("-").map(Number) as [number, number]));
const handsOf = (hands: readonly (readonly string[])[]) => hands.map((hand) => hand.map(tileOf)) as unknown as readonly [Hand, Hand, Hand, Hand];

/** How a round of the golden file ended, as the engine tells it. */
function roundEnd(id: string): fives.FivesRoundResult {
  const { how, hands: texts, winner, gain } = golden.rounds.find((one) => one.id === id)!;
  const table = { hands: handsOf(texts), laid: [] };
  return winner === undefined ? { ...table, kind: "blockedTie" } : { ...table, kind: how as "out" | "blocked", winner: winner as Seat, gain: gain! };
}

/** The end that a play of the golden file brings to its round. */
function endByPlay(id: string): fives.FivesRoundResult {
  const { hands: texts, line, play, target, totals, turn, lead } = golden.moves.find((one) => one.id === id)!;
  const laid = (line as [string, fives.Arm | null][]).reduce<readonly fives.LaidTile[]>((all, [text, arm]) => fives.lay(all, { tile: tileOf(text), end: arm ?? "left" }, 0), []);
  const started = fives.startFivesMatch({ seed: "golden", target });
  if (!started.ok || started.state.phase.kind !== "playing") throw new Error("no match");
  const state: fives.FivesState = { ...started.state, totals: totals as unknown as fives.FivesState["totals"], phase: { ...started.state.phase, hands: handsOf(texts), laid, turn: turn as Seat, lead: lead as Seat } };
  const [text, end] = play as [string, fives.Arm];
  const { phase } = fives.applyFivesCommand(state, { type: "PLAY", seat: turn, turnId: state.turnId, tile: tileOf(text), end }).state;
  if (phase.kind === "playing") throw new Error("the round goes on");
  return phase.result;
}

const words = (result: fives.FivesRoundResult, who = you, locale: Locale = "en") => fivesVerdictWords(fivesVerdictOf(result), 150, classicTexts(locale), locale, who);

describe("the words of a round's end", () => {
  it("add up the hands left when somebody goes out, and round the sum once", () => {
    expect(words(roundEnd("round-up-from-3"))).toEqual({ title: "AI 1 went out", reason: null, sum: "12 + 5 + 1 = 18, rounded to 20" });
    expect(words(roundEnd("round-down-from-2"))).toEqual({ title: "You went out", reason: null, sum: "12 + 5 + 0 = 17, rounded to 15" });
  });

  it("say nothing of rounding where there is none", () => {
    expect(words(roundEnd("round-exact")).sum).toBe("10 + 5 + 0 = 15");
  });

  it("say whose lowest hand won a blocked round", () => {
    expect(words(roundEnd("blocked-lowest-wins-own-pips-stay"))).toEqual({
      title: "Blocked",
      reason: "Nobody can play. Lowest hand wins: AI 1 with 1.",
      sum: "11 + 4 + 7 = 22, rounded to 20"
    });
    expect(words(roundEnd("blocked-blank-is-lowest")).reason).toBe("Nobody can play. Lowest hand wins: you, with 0.");
    expect(words(roundEnd("blocked-blank-is-lowest"), watched).reason).toBe("Nobody can play. Lowest hand wins: Anna with 0.");
  });

  it("say who shared the lowest hand, and that only the hands give nothing", () => {
    expect(words(roundEnd("blocked-two-share-the-lowest"))).toEqual({
      title: "Blocked",
      reason: "Nobody can play. The lowest hand is shared: Marta and AI 2 with 5. No points for the hands.",
      sum: null
    });
  });

  it("say who reached the target, with the ends that gave the last points and not the hands", () => {
    const reached = endByPlay("target-reached-in-mid-round");
    expect(words(reached)).toEqual({ title: "You reached 150", reason: "The match ends at once. The tiles left in hands do not count.", sum: "3 + 2 = 5" });
    expect(words(reached, watched).title).toBe("Anna reached 150");
    expect(fivesVerdictOf(reached)).toMatchObject({ kind: "target", winner: 0, gain: 5, pips: [7, 19, 3, 5] });
  });

  it("are in the player's language", () => {
    expect(words(roundEnd("round-up-from-3"), you, "lv").sum).toBe("12 + 5 + 1 = 18, noapaļots līdz 20");
    expect(words(endByPlay("target-reached-in-mid-round"), you, "de").title).toBe("Du hast 150 erreicht");
  });
});

it("the match's end says who reached the target", () => {
  expect(reachedWords(0, 150, "en", you)).toBe("You reached 150");
  expect(reachedWords(2, 200, "en", you)).toBe("AI 2 reached 200");
  expect(reachedWords(0, 150, "en", watched)).toBe("Anna reached 150");
});
