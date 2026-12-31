// @vitest-environment happy-dom
import { tileEquals, tileLabel } from "@domino-poker/core";
import type { MatchReview } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ReviewButton } from "../../components/review/ReviewButton";
import { getAppStrings, type Locale } from "../../lib/i18n";
import type { ReviewSource } from "../../lib/review/openReview";
import type { PlayedGame } from "../../lib/review/playedGame";
import { choicesOf, REVIEW_ENGINE_VERSION, type BidAnalysis, type Findings, type MoveAnalysis } from "../../lib/review/gameAnalysis";
import { keepAnalysis } from "../../lib/review/keptAnalyses";
import { keepSpReview, readSpReview } from "../../lib/review/spReviews";
import type { ReviewAnswer, ReviewAsk } from "../../lib/review/reviewRun";
import { foundBid, foundMove } from "./findings";
import { playBoth } from "./randomGames";
import { keyOf } from "../publicKey";

/** The page's worker, held by the test: it answers when told to. */
class HeldWorker {
  static all: HeldWorker[] = [];
  onmessage: ((event: MessageEvent<ReviewAnswer>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;
  readonly asked: ReviewAsk[] = [];
  constructor() {
    HeldWorker.all.push(this);
  }
  postMessage(ask: ReviewAsk): void {
    this.asked.push(ask);
  }
  terminate(): void {
    this.terminated = true;
  }
}
const running = () => HeldWorker.all.filter(({ terminated }) => !terminated);
type Found = MoveAnalysis | BidAnalysis;
const isBid = (found: Found): found is BidAnalysis => "bid" in found;
const send = (found: Found): void => {
  const data: ReviewAnswer = isBid(found) ? { kind: "bid", found } : { kind: "move", found };
  running()[0]?.onmessage?.({ data } as MessageEvent<ReviewAnswer>);
};
const answer = (...all: Found[]): void => act(() => all.forEach(send));
/** Every choice is looked at, and those not in `besides` turn out to be the best there were. */
const answerAll = (review: MatchReview, ...besides: Found[]): void =>
  act(() => {
    for (const one of choicesOf(review)) {
      const known = besides.find((found) => (isBid(found) ? one.kind === "bid" && one.round === found.round : one.kind === "move" && one.index === found.index));
      send(known ?? (one.kind === "bid" ? foundBid(one.round, 0, USUAL) : foundMove(review, one.index)));
    }
  });
const USUAL = { hand: { worth: 6, usual: 6 } } as const;

const OWNER = ["bot.sage.match-analyst"];
let nth = 0;
/** One of several rounds, each with something to choose. */
const PLAYED = Array.from({ length: 30 }, (_none, index) => playBoth(index)).find(({ single, rounds }) => rounds > 2 && [1, 2].every((round) => single.decisions.filter((one) => one.round === round && one.legal.length > 1).length > 2))!;
/** Another game each time: what was found in one is kept for the visit. Of random players, with names. */
function gameOf(more: Partial<MatchReview> = {}): MatchReview {
  const { single, rounds } = PLAYED;
  return { matchId: `game-${(nth += 1)}`, rounds, seat: 0, names: ["Marta", "Janis", null, "Cids"], decisions: [...single.decisions], playedRounds: [...single.playedRounds], ...more };
}
/** Decisions of `round` in which there was something to choose. */
const choicesIn = (review: MatchReview, round: number): number[] => review.decisions.flatMap((one, index) => (one.round === round && one.legal.length > 1 ? [index] : []));
/** A tile that cost so many points. */
const slip = (review: MatchReview, index: number, points: number, more: Partial<MoveAnalysis> = {}): MoveAnalysis => foundMove(review, index, { before: 0, after: points / 10, ...more });

const DOWN = () => Response.json({ error: "down" }, { status: 503 });
/** A server that has this game and answers nothing else. */
const served = (url: string, review: MatchReview) => (new URL(url).pathname.startsWith("/review/") ? Response.json(review) : DOWN());

let phone = false;
let hidden = false;

beforeEach(() => {
  HeldWorker.all = [];
  phone = false;
  hidden = false;
  vi.useFakeTimers();
  localStorage.clear();
  vi.stubGlobal("Worker", HeldWorker);
  // Nobody tells of the player's other games but where a test does.
  vi.stubGlobal("fetch", async () => DOWN());
  // Leaves the review one worker.
  vi.spyOn(navigator, "hardwareConcurrency", "get").mockReturnValue(2);
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: phone && query.includes("max-width: 480px"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

async function open(source: ReviewSource, { owned = OWNER, locale = "en", played }: { readonly owned?: readonly string[]; readonly locale?: Locale; readonly played?: PlayedGame } = {}): Promise<HTMLElement> {
  render(
    <StrictMode>
      <ReviewButton source={source} owned={owned} getToken={() => "token-1"} labels={getAppStrings(locale)} played={played} />
    </StrictMode>
  );
  fireEvent.click(screen.getByRole("button"));
  await settle();
  return screen.getByRole("dialog");
}
const press = (name: string | RegExp): void => void act(() => void fireEvent.click(screen.getByRole("button", { name })));
/** The game the window says it goes over. */
const game = () => document.querySelector(".reviewGame")?.textContent;
const said = () => screen.getByRole("dialog").textContent;
const part = (name: string) => screen.getByRole("region", { name }).textContent;
const tabs = () => screen.getAllByRole("tab");
const chosen = () => tabs().findIndex((tab) => tab.getAttribute("aria-selected") === "true");
const panel = () => screen.getByRole("tabpanel").textContent;

describe("the verdict of a game", () => {
  it("comes once every choice was looked at, and says how much was lost and where", async () => {
    const review = gameOf();
    const [first] = choicesIn(review, 1) as [number];
    await open({ from: "table", review });
    expect(running()).toHaveLength(1);
    expect(running()[0]!.asked[0]).toEqual({ review });
    expect(said()).toContain("Looking at your game");
    answer(slip(review, first, 20));
    expect(said()).not.toContain("Points lost");
    answerAll(review, slip(review, first, 20), foundBid(2, 6, USUAL));
    expect(running()).toEqual([]);
    expect(said()).toContain("The tiles you played cost you more than your bids.");
    expect(said()).toMatch(/Points lost to the best play.*about 26.*Bids.*6.*Tiles played.*20/u);
    expect(said()).toContain("Your tiles were about as good as usual.");
    expect(said()).toMatch(/Good choices: \d+ of \d+/u);
    expect(said()).toContain("Match Analyst plays every choice on thousands of times");
    expect(said()).not.toContain("The Sage");
  });

  it("shows the costliest moment, and leads into its round", async () => {
    const review = gameOf();
    const [first] = choicesIn(review, 1) as [number];
    const { round, trick } = review.decisions[first]!;
    await open({ from: "table", review });
    answerAll(review, slip(review, first, 20, { reasons: [{ kind: "opponentHelped", seat: 1, needed: 2, withTrick: true, makes: 0.6, bestMakes: 0.4 }] }), foundBid(2, 6, USUAL));
    expect(part("The costliest moment")).toContain(`Round ${round}, trick ${trick}`);
    expect(part("The costliest moment")).toMatch(/You played.*Better.*about 20 points lost.*gave the trick to Janis, who still needed 2 more/u);
    press("See the round");
    expect(chosen()).toBe(trick);
    expect(panel()).toContain("Mistake, about 20 points lost");
    expect(panel()).toContain("The costliest moment of the round.");
  });

  it("does not call a game clean when points were lost, whatever the place", async () => {
    const review = gameOf();
    await open({ from: "table", review });
    answerAll(review, foundBid(1, 2, { ...USUAL, grade: "inaccurate" }));
    expect(said()).toContain("Your bids cost you more than the tiles you played.");
    expect(said()).not.toMatch(/nearly nothing/u);
  });

  it("says of a clean one how little was lost", async () => {
    const review = gameOf();
    await open({ from: "table", review });
    answerAll(review, foundBid(1, 1.6, { ...USUAL, grade: "good" }), foundBid(2, 1.4, { ...USUAL, grade: "good" }));
    expect(said()).toContain("You gave away nearly nothing: about 3 points in the whole game.");
    expect(screen.queryByRole("region", { name: "The costliest moment" })).toBeNull();
  });

  it("does not blame the player for weak tiles", async () => {
    const review = gameOf();
    await open({ from: "table", review });
    act(() => choicesOf(review).forEach((one) => send(one.kind === "bid" ? foundBid(one.round, 0, { hand: { worth: -6, usual: 6 } }) : foundMove(review, one.index))));
    expect(said()).toContain("Weak tiles cost you more than your own play did.");
    expect(said()).toContain("You were dealt weaker tiles than usual: about 12 points less a round.");
  });

  it("says once that the bids of an older game are not judged", async () => {
    const { playedRounds: _none, ...older } = gameOf();
    await open({ from: "table", review: older });
    act(() => choicesOf(older).forEach((one) => send(one.kind === "bid" ? foundBid(one.round, 0, { ...USUAL, grade: null }) : foundMove(older, one.index))));
    expect(said().match(/saved before bids were judged/gu)).toHaveLength(1);
  });

  it("says so of a game in which the player chose nothing", async () => {
    await open({ from: "table", review: gameOf({ decisions: [] }) });
    expect(said()).toContain("There is nothing to look at in this game");
    expect(said()).not.toContain("nearly nothing");
  });

  it("holds its numbers still for a while as it looks closer, and has the last word at the end", async () => {
    const review = gameOf();
    const quick = (found: Found): Found => ({ ...found, depth: "quick" });
    await open({ from: "table", review });
    answerAll(review, quick(foundBid(1, 9, USUAL)), quick(foundBid(2, 3, USUAL)), ...choicesOf(review).flatMap((one) => (one.kind === "move" ? [quick(foundMove(review, one.index))] : [])));
    expect(said()).toContain("The numbers may still change a little.");
    expect(said()).toContain("about 12");
    await wait(2_600);
    answer(foundBid(1, 7, USUAL));
    expect(said()).toContain("about 12");
    await wait(2_600);
    expect(said()).toContain("about 10");
    answerAll(review, foundBid(1, 7, USUAL), foundBid(2, 0, USUAL));
    expect(said()).toContain("about 7");
    expect(said()).not.toContain("may still change");
  });
});

describe("the rounds", () => {
  it("are one line each, and open at what cost the most in them", async () => {
    const review = gameOf();
    const [, second] = choicesIn(review, 1) as [number, number];
    await open({ from: "table", review });
    answerAll(review, slip(review, second, 9), foundBid(1, 4, USUAL));
    const rows = within(screen.getByRole("region", { name: "Rounds" })).getAllByRole("listitem");
    expect(rows).toHaveLength(review.rounds);
    expect(rows[0]!.textContent).toMatch(/Round 1\. You bid \d and took \d\. Points: \S+\. Lost to the best play: about 13\./u);
    expect(rows[1]!.textContent).toContain("Well played");
    press(/^Round 1\./u);
    expect(screen.getByRole("heading", { name: /^Round 1 of/u })).toBe(document.activeElement);
    expect(chosen()).toBe(review.decisions[second]!.trick);
    expect(tabs()).toHaveLength(8);
    press("All rounds");
    expect(document.activeElement?.textContent).toMatch(/^Round 1\./u);
  });

  it("follow one another, and end at the last", async () => {
    const review = gameOf();
    await open({ from: "table", review });
    answerAll(review);
    press(/^Round 1\./u);
    press("Previous round");
    expect(screen.getByRole("heading", { name: /^Round 1 of/u })).toBeTruthy();
    act(() => tabs()[3]!.click());
    const next = screen.getByRole("button", { name: "Next round" });
    act(() => next.focus());
    press("Next round");
    expect(screen.getByRole("heading", { name: /^Round 2 of/u })).toBeTruthy();
    // The next one begins at its own beginning, and the key can be pressed again.
    expect(chosen()).toBe(0);
    expect(document.activeElement).toBe(next);
  });

  it("come with the costliest first in a long game, or in order", async () => {
    const short = gameOf();
    const [round] = [short.decisions.filter((one) => one.round === 1)];
    const review = { ...short, rounds: 12, playedRounds: [], decisions: Array.from({ length: 12 }, (_none, at) => round!.map((one) => ({ ...one, round: at + 1 }))).flat() };
    await open({ from: "table", review });
    answerAll(review, foundBid(7, 5, USUAL), foundBid(9, 30, USUAL));
    const order = () => within(screen.getByRole("region", { name: "Rounds" })).getAllByRole("listitem").map(({ textContent }) => Number(/Round (\d+)/u.exec(textContent)![1]));
    expect(order().slice(0, 3)).toEqual([9, 7, 1]);
    press("In order");
    expect(order()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });
});

describe("a round", () => {
  const openRound = async (review: MatchReview, ...found: Found[]): Promise<void> => {
    await open({ from: "table", review });
    answerAll(review, ...found);
    press(/^Round 1\./u);
  };

  it("tells what the bid cost, why, and what every other bid would have brought", async () => {
    const review = gameOf();
    const options = Array.from({ length: 8 }, (_none, bid) => ({ points: 10 - bid, ahead: 10 - bid, makesBid: bid === 1 ? 0.72 : 0.31 }));
    await openRound(review, foundBid(1, 6.2, { ...USUAL, bid: 3, best: 1, options }));
    expect(chosen()).toBe(0);
    expect(panel()).toMatch(/You bid.*Better.*With this hand a bid of 1 brings about 6 points more\./u);
    expect(panel()).toContain("You make a bid of 3 about 30% of the time, and a bid of 1 about 70%.");
    const bids = within(screen.getByRole("list", { name: /^Average points for each bid/u })).getAllByRole("listitem");
    expect(bids).toHaveLength(8);
    expect(bids[1]!.textContent).toContain("Bid 1: about 9 points, made 70% of the time");
  });

  it("names the four in the order they bid, the one who leads the last", async () => {
    const review = gameOf();
    const lead = review.playedRounds!.find(({ round }) => round === 1)!.plays[0]!.seat;
    await openRound(review);
    const order = [...document.querySelectorAll(".reviewOrder li")].map(({ textContent }) => textContent);
    expect(order).toHaveLength(4);
    expect(order[3]).toContain(["You", "Janis", "AI 3", "Cids"][lead]);
    expect(order[3]).toContain("leads the first trick");
  });

  it("does not blame the player for a bid of the clock", async () => {
    const review = gameOf();
    const playedRounds = review.playedRounds!.map((one) => ({ ...one, ownBid: one.round !== 1 }));
    await openRound({ ...review, playedRounds }, foundBid(1, 0, { ...USUAL, bid: 3, best: 1, grade: null }));
    expect(panel()).toContain("The clock or a bot made this bid, so it is not judged.");
    expect(panel()).not.toMatch(/Mistake|points more/u);
  });

  it("does not say that the clock made a bid of which nobody wrote down who made it", async () => {
    const { playedRounds: _none, ...older } = gameOf();
    await openRound(older, foundBid(1, 0, { ...USUAL, bid: 3, best: 1, grade: null }));
    expect(panel()).toContain("This game was saved before bids were judged, so only the tiles are.");
    expect(panel()).not.toMatch(/clock or a bot|Mistake|points more/u);
  });

  it("goes from one trick to the next with the arrow keys", async () => {
    await openRound(gameOf());
    act(() => tabs()[0]!.focus());
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect([chosen(), document.activeElement]).toEqual([1, tabs()[1]]);
    expect(panel()).toContain("Trick 1");
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(chosen()).toBe(7);
    // The last tile is the only one there is.
    expect(panel()).toContain("This was the only tile you were allowed to play.");
  });

  it("lays out the trick with who played what, and points under every tile that was allowed", async () => {
    const review = gameOf();
    const [first] = choicesIn(review, 1) as [number];
    const { trick, legal } = review.decisions[first]!;
    await openRound(review, slip(review, first, 9));
    expect(chosen()).toBe(trick);
    expect(document.querySelectorAll(".reviewTrick > li")).toHaveLength(4);
    expect(panel()).toMatch(/Janis\s*bid \d, has \d/u);
    expect(panel()).toMatch(/Trick taken by: (You|Janis|AI 3|Cids)/u);
    const tiles = new Set(legal.map(({ tile }) => `${tile.side1}-${tile.side2}`));
    expect([...document.querySelectorAll(".reviewHand > li")].filter((tile) => tile.querySelector(".reviewChoice") !== null)).toHaveLength(tiles.size);
    // Not by a colour alone.
    expect(document.querySelector('.reviewHand .reviewSign[data-grade="mistake"]')!.textContent).toBe("✕");
    expect(document.querySelector('.reviewHand .reviewSign[data-grade="best"]')!.textContent).toBe("✓");
  });

  it("says what a further trick was worth: nothing once a bid of 7 is lost", async () => {
    const lost = (bid: number) => {
      const review = gameOf();
      return { ...review, decisions: review.decisions.map((one) => ({ ...one, bids: [bid, 2, 2, 2] as typeof one.bids, tricksWon: [0, one.trick - 1, 0, 0] as typeof one.tricksWon })) };
    };
    await openRound(lost(7));
    act(() => tabs()[2]!.click());
    expect(panel()).toContain("You bid 7 and had 0. Further tricks were worth no points.");
    cleanup();
    await openRound(lost(6));
    act(() => tabs()[3]!.click());
    expect(panel()).toContain("You bid 6 and had 0. Every further trick was worth 5 points.");
  });

  it("does not call a good choice a mistake", async () => {
    const review = gameOf();
    const [first] = choicesIn(review, 1) as [number];
    await openRound(review, slip(review, first, 1.5, { grade: "good", reasons: [{ kind: "extraTrickTaken", holds: 0.6 }] }));
    act(() => void fireEvent.click(tabs()[review.decisions[first]!.trick]!));
    expect(panel()).toContain("A good choice");
    expect(panel()).not.toMatch(/Mistake|points lost|one too many/u);
  });

  it("stays at the moment that is read while the numbers settle", async () => {
    const review = gameOf();
    const [first] = choicesIn(review, 1) as [number];
    const quick = choicesOf(review).map((one): Found => ({ ...(one.kind === "bid" ? foundBid(one.round, 0, USUAL) : one.index === first ? slip(review, first, 9) : foundMove(review, one.index)), depth: "quick" }));
    await open({ from: "table", review });
    answerAll(review, ...quick);
    press(/^Round 1\./u);
    const { trick } = review.decisions[first]!;
    expect(chosen()).toBe(trick);
    answerAll(review, foundBid(1, 30, USUAL));
    expect(chosen()).toBe(trick);
    expect(panel()).toContain("The best choice");
  });
});

describe("a tile opened with Crystal Eye", () => {
  const SEEN = { seat: 1, tile: { side1: 6, side2: 6 } };
  const EVERYBODY = { seat: 2, tile: { side1: 5, side2: 6 } };
  /** At the first choice of round 1 the player knew a tile by Lightning and one by the Eye. */
  function eyed(isEyeKnown = true): { readonly review: MatchReview; readonly index: number } {
    const review = gameOf();
    const [index] = choicesIn(review, 1) as [number];
    const decisions = review.decisions.map((one, nth) => (nth === index ? { ...one, revealed: [EVERYBODY, SEEN] } : one));
    const playedRounds = review.playedRounds!.map((one) => (one.round === 1 && isEyeKnown ? { ...one, eyeTiles: [{ ...SEEN, after: 0 }] } : one));
    return { review: { ...review, decisions, playedRounds }, index };
  }
  const openAt = async (review: MatchReview, step: number, found: readonly Found[], locale: Locale = "en"): Promise<void> => {
    await open({ from: "table", review }, { locale });
    answerAll(review, ...found);
    act(() => void fireEvent.click(document.querySelector('[data-opens="1"]')!));
    act(() => tabs()[step]!.click());
    await act(async () => void (await vi.dynamicImportSettled()));
  };
  const lineOf = (words: string) => [...document.querySelectorAll(".reviewJudged p")].filter(({ textContent }) => textContent!.startsWith(words)).map(({ textContent }) => textContent);
  /** What a screen reader says beside each tile that lies open. */
  const told = () => [...document.querySelectorAll(".reviewRevealed > .srOnly")].map(({ textContent }) => textContent);

  /** What is said beside each tile that bears the sign of the Eye. */
  const withSign = () => [...document.querySelectorAll(".reviewRevealed:has(.eyeSign) > .srOnly")].map(({ textContent }) => textContent);

  it("that made another tile the best is told in one line, also of a good choice", async () => {
    const { review, index } = eyed();
    const { legal, played, trick } = review.decisions[index]!;
    const other = legal.findIndex(({ tile }) => !tileEquals(tile, played.tile));
    await openAt(review, trick, [foundMove(review, index, { withoutEye: other })]);
    expect(lineOf("With the Eye")).toEqual([expect.stringMatching(new RegExp(`^With the Eye: .*${tileLabel(played.tile)}.* instead of .*${tileLabel(legal[other]!.tile)}`, "u"))]);
    expect(panel()).toContain("The best choice");
  });

  it("that made another bid the best is told beside the bid, in the player's language", async () => {
    const { review } = eyed();
    await openAt(review, 0, [foundBid(1, 0, { ...USUAL, bid: 3, best: 3, withoutEye: 2 })], "lv");
    expect(lineOf("Ar Aci")).toEqual(["Ar Aci: solīt 3, nevis 2"]);
  });

  it("is not spoken of where it changed nothing", async () => {
    const { review, index } = eyed();
    await openAt(review, review.decisions[index]!.trick, []);
    expect(lineOf("With the Eye")).toEqual([]);
    act(() => tabs()[0]!.click());
    expect(lineOf("With the Eye")).toEqual([]);
  });

  it("is not called seen by everyone, as one of Lightning's is", async () => {
    const { review, index } = eyed();
    const { trick } = review.decisions[index]!;
    await openAt(review, trick, []);
    expect(told().sort()).toEqual(["5-6, seen by everyone", "Janis has 6-6"]);
    expect(withSign()).toEqual(["Janis has 6-6"]);
    cleanup();
    const { review: before, index: same } = eyed(false);
    await openAt(before, before.decisions[same]!.trick, []);
    expect(told().sort()).toEqual(["5-6, seen by everyone", "6-6, seen by everyone"]);
  });

  it("is told in the same way of a game against the computer that the browser kept", async () => {
    const { single, rounds } = playBoth(3, undefined, true);
    const { matchId, ...played } = gameOf({ rounds, decisions: [...single.decisions], playedRounds: [...single.playedRounds] });
    keepSpReview({ finishedAt: 1, placement: 1, review: { matchId, ...played } });
    const review = readSpReview(matchId, null)!;
    const [first] = review.decisions;
    const { tile } = review.playedRounds![0]!.eyeTiles![0]!;
    await openAt(review, 1, [foundMove(review, 0, { withoutEye: first!.legal.findIndex((move) => !tileEquals(move.tile, first!.played.tile)) })]);
    expect(told()).toEqual([`Janis has ${tileLabel(tile)}`]);
    expect(lineOf("With the Eye")).toHaveLength(1);
  });
});

describe("what repeats", () => {
  const twice = (review: MatchReview): Found[] => choicesIn(review, 1).slice(0, 2).map((index) => slip(review, index, 6, { reasons: [{ kind: "neededTrickMissed", needed: 1, holds: 0.8 }] }));

  it("is told with one piece of advice, and only when something does", async () => {
    const review = gameOf();
    await open({ from: "table", review });
    answerAll(review, ...twice(review));
    expect(part("What repeats In this game")).toMatch(/Tricks you needed and did not take.*2×, about 12 points.*Advice:.*While you still need tricks/u);
    cleanup();
    const once = gameOf();
    await open({ from: "table", review: once });
    answerAll(once, twice(once)[0]!);
    expect(said()).not.toContain("What repeats");
  });

  it("is looked for in the account's other last games too, and in nobody else's", async () => {
    const [review, before, foreign] = [gameOf(), gameOf(), gameOf()];
    keepAnalysis(before.matchId, { bids: [], moves: twice(before) as MoveAnalysis[] });
    keepAnalysis(foreign.matchId, { bids: [], moves: twice(foreign) as MoveAnalysis[] });
    keepSpReview({ finishedAt: 1, placement: 2, review: before }, keyOf("marta"));
    vi.stubGlobal("fetch", async (url: string) => (new URL(url).pathname === "/auth/me" ? Response.json({ user: { publicKey: keyOf("marta") } }) : Response.json({ games: [] })));
    await open({ from: "table", review });
    await settle();
    answerAll(review, ...twice(review));
    expect(part("What repeats In your last games looked at: 2")).toContain("4×, about 24 points");
  });
});

describe("which game it is", () => {
  const NOON = new Date(2026, 11, 23, 12, 0).getTime();
  const HOUR = 3_600_000;
  const played = (hoursAgo: number, more: Partial<PlayedGame> = {}): PlayedGame => ({ finishedAt: NOON - hoursAgo * HOUR, placement: 2, isLast: false, ...more });
  beforeEach(() => void vi.setSystemTime(NOON));

  it("says the game, whom it was against, when, how long it was and the place", async () => {
    await open({ from: "table", review: gameOf({ rounds: 7 }) }, { played: played(1, { isLast: true }) });
    expect(game()).toBe("Domino Poker · Against the computer · Last game · Today, 11:00 · Rounds: 7 · Place: 2 of 4");
  });

  it("says of a game with others that it was one, and yesterday, the day or the year", async () => {
    const review = gameOf({ rounds: 7 });
    vi.stubGlobal("fetch", async (url: string) => served(url, review));
    for (const [hours, when] of [[20, "Yesterday, 16:00"], [24 * 5, "18 Dec, 12:00"], [24 * 365, "23 Dec 2025, 12:00"]] as const) {
      await open({ from: "server", matchId: review.matchId }, { played: played(hours) });
      await settle();
      expect(game()).toBe(`Domino Poker · Multiplayer · ${when} · Rounds: 7 · Place: 2 of 4`);
      cleanup();
    }
  });

  it("does not make up what it is not told", async () => {
    await open({ from: "table", review: gameOf({ rounds: 7 }) });
    expect(game()).toBe("Domino Poker · Against the computer · Rounds: 7");
  });

  it("does not call the example the player's own game", async () => {
    await open({ from: "table", review: gameOf() }, { owned: [], played: played(1, { isLast: true }) });
    expect(game()).toBe("Domino Poker");
  });
});

describe("the work behind it", () => {
  const slips = (review: MatchReview): Findings => ({
    bids: choicesOf(review).flatMap((one) => (one.kind === "bid" ? [foundBid(one.round, one.round === 2 ? 6 : 0, USUAL)] : [])),
    moves: choicesOf(review).flatMap((one) => (one.kind === "move" ? [foundMove(review, one.index)] : []))
  });
  const servedWith = (review: MatchReview, found: object) => async (url: string) => (new URL(url).pathname.endsWith("/findings") ? Response.json(found) : served(url, review));

  // A phone is asked first before so long a game.
  it.each([["a computer", false], ["a phone", true]])("does not begin where the server has done it: the verdict is there as the game opens, on %s", async (_what, isPhone) => {
    const review = gameOf({ rounds: 50 });
    phone = isPhone;
    vi.stubGlobal("fetch", servedWith(review, { engine: REVIEW_ENGINE_VERSION, findings: slips(review) }));
    await open({ from: "server", matchId: review.matchId });
    expect(HeldWorker.all).toEqual([]);
    expect(document.querySelector(".reviewWork")).toBeNull();
    expect(said()).toMatch(/Points lost to the best play.*about 6/u);
  });

  it("is the browser's where another version of the engine did it", async () => {
    const review = gameOf();
    vi.stubGlobal("fetch", servedWith(review, { engine: REVIEW_ENGINE_VERSION - 1, findings: slips(review) }));
    await open({ from: "server", matchId: review.matchId });
    expect(running()).toHaveLength(1);
    expect(said()).toContain("Looking at your game");
  });

  it.each([[[]], [["bot.supportHuman"]], [["bot.sage.apprentice", "bot.sage.tactician", "bot.sage.the-sage"]]])("never begins for who has not bought it: %j", async (owned) => {
    const worker = vi.fn();
    vi.stubGlobal("Worker", worker);
    await open({ from: "table", review: gameOf() }, { owned });
    expect(said()).toContain("This is an example game, not yours. Buy Match Analyst to review your own games.");
    expect(part("The costliest moment")).toContain("Round 5, trick 1");
    expect(said()).toMatch(/Points lost to the best play.*about 77/u);
    await wait(60_000);
    expect(worker).not.toHaveBeenCalled();
  });

  it("ends when the window is closed, by its button and by Escape", async () => {
    await open({ from: "table", review: gameOf() });
    press("Close");
    expect(running()).toEqual([]);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button"));
    await settle();
    expect(running()).toHaveLength(1);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(running()).toEqual([]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("stands still while it is paused", async () => {
    await open({ from: "table", review: gameOf() });
    press("Pause");
    expect(running()).toEqual([]);
    press("Resume");
    expect(running()).toHaveLength(1);
  });

  it("is done once for a game: opened again, it is there", async () => {
    const review = gameOf();
    await open({ from: "table", review });
    answerAll(review, foundBid(1, 6, USUAL));
    const begun = HeldWorker.all.length;
    press("Close");
    fireEvent.click(screen.getByRole("button"));
    await settle();
    expect(part("The costliest moment")).toContain("Round 1, the bid");
    expect(HeldWorker.all).toHaveLength(begun);
  });

  it("asks before a long game on a phone, and only there", async () => {
    phone = true;
    await open({ from: "table", review: gameOf({ rounds: 20 }) });
    expect(said()).toContain("This game has 20 rounds. It can take a few minutes.");
    expect(HeldWorker.all).toEqual([]);
    press("Start");
    expect(running()).toHaveLength(1);
    cleanup();
    await open({ from: "table", review: gameOf({ rounds: 19 }) });
    expect(running()).toHaveLength(1);
    cleanup();
    phone = false;
    await open({ from: "table", review: gameOf({ rounds: 50 }) });
    expect(running()).toHaveLength(1);
  });

  it("goes on for half a minute on a page nobody sees, and again when it is seen", async () => {
    const look = (now: boolean) => act(() => ((hidden = !now), void document.dispatchEvent(new Event("visibilitychange"))));
    await open({ from: "table", review: gameOf() });
    look(false);
    await wait(29_000);
    expect(running()).toHaveLength(1);
    await wait(2_000);
    expect(running()).toEqual([]);
    look(true);
    expect(running()).toHaveLength(1);
    // What the player has paused stays so.
    press("Pause");
    look(false);
    await wait(31_000);
    look(true);
    expect(running()).toEqual([]);
  });

  it("tells a screen reader how far it is no more often than every five seconds", async () => {
    const review = gameOf();
    await open({ from: "table", review });
    const told = screen.getByRole("status");
    const first = told.textContent;
    const seen = new Set([first]);
    for (let index = 0; index < 3; index += 1) {
      answer(foundMove(review, index));
      await wait(1_000);
      seen.add(told.textContent);
    }
    expect([...seen]).toEqual([first]);
    await wait(2_500);
    expect(told.textContent).not.toBe(first);
  });

  it("can be tried again when it breaks", async () => {
    await open({ from: "table", review: gameOf() });
    act(() => running()[0]!.onerror?.(new ErrorEvent("error")));
    expect(running()).toEqual([]);
    press("Try again");
    expect(running()).toHaveLength(1);
  });
});

describe("a game that does not open", () => {
  it("is no longer saved", async () => {
    localStorage.clear();
    await open({ from: "browser", matchId: "gone", account: null });
    expect(said()).toContain("This game is no longer saved.");
    expect(HeldWorker.all).toEqual([]);
  });

  it("can be asked for again when nobody answered", async () => {
    const review = gameOf();
    let up = false;
    vi.stubGlobal("fetch", async (url: string) => (up ? served(url, review) : DOWN()));
    await open({ from: "server", matchId: review.matchId });
    await settle();
    up = true;
    press("Try again");
    await settle();
    await settle();
    expect(running()).toHaveLength(1);
  });
});
