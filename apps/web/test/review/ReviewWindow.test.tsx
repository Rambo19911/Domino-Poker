// @vitest-environment happy-dom
import type { DominoTile } from "@domino-poker/core";
import type { MatchReview } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ReviewButton } from "../../components/review/ReviewButton";
import { getAppStrings, type Locale } from "../../lib/i18n";
import type { ReviewSource } from "../../lib/review/openReview";
import type { PlayedGame } from "../../lib/review/playedGame";
import { choicesOf, type MoveAnalysis, type MoveReason } from "../../lib/review/gameAnalysis";
import type { MistakeKind } from "../../lib/review/reviewedMove";
import type { ReviewAnswer, ReviewAsk } from "../../lib/review/reviewRun";
import { foundBid, foundMove } from "./findings";
import { OBVIOUS_MISTAKES, reviewOf } from "./obviousMistakes";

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
const answer = (...moves: MoveAnalysis[]): void =>
  act(() => {
    for (const found of moves) running()[0]!.onmessage?.({ data: { kind: "move", found } } as MessageEvent<ReviewAnswer>);
  });
/** All the choices not in `besides` turn out to be the best there were. */
const answerTheRest = (review: MatchReview, ...besides: MoveAnalysis[]): void =>
  act(() => {
    for (const one of choicesOf(review)) {
      if (one.kind === "move" && besides.some(({ index }) => index === one.index)) continue;
      const data: ReviewAnswer = one.kind === "bid" ? { kind: "bid", found: foundBid(one.round) } : { kind: "move", found: foundMove(review, one.index) };
      running()[0]?.onmessage?.({ data } as MessageEvent<ReviewAnswer>);
    }
  });

const OWNER = ["bot.sage.4"];
let nth = 0;
/** Another game each time: what was found in one is kept for the visit. */
function gameOf(kind: MistakeKind = "plain", more: Partial<MatchReview> = {}): MatchReview {
  const why = { plain: "the last tile, one trick too many by the wrong number", trump: "needs two tricks and spends 0-0 where 1-2 was enough", lead: "needs one trick and does not lead the tile that cannot lose" }[kind];
  const review = reviewOf(OBVIOUS_MISTAKES.find((one) => one.why === why)!, { matchId: `game-${(nth += 1)}` });
  // Any tile could have been played in place of any other: there is always a better one to tell of.
  const decisions = review.decisions.map((decision) => ({ ...decision, legal: [decision.played, ...[...decision.hand, { side1: 6, side2: 6 }].filter((tile) => !isSame(tile, decision.played.tile)).map((tile) => ({ tile }))] }));
  return { ...review, decisions, names: ["Marta", "Janis", null, "Cids"], ...more };
}
const isSame = (one: DominoTile, other: DominoTile): boolean => one.side1 === other.side1 && one.side2 === other.side2;
const REASONS: Readonly<Record<MistakeKind, readonly MoveReason[]>> = {
  plain: [],
  trump: [{ kind: "trumpWasted", trump: { side1: 0, side2: 0 }, lower: { side1: 1, side2: 2 }, took: true }],
  lead: [{ kind: "easyToBeat", beaters: 5, better: 1 }]
};
/** A mistake in the decision `index`, whose better tile is another of the hand. */
const mistake = (review: MatchReview, index: number, gap: number, kind: MistakeKind = "plain"): MoveAnalysis => foundMove(review, index, { before: 0.3, after: 0.3 + gap, why: REASONS[kind] });

let phone = false;
let hidden = false;

beforeEach(() => {
  HeldWorker.all = [];
  phone = false;
  hidden = false;
  vi.useFakeTimers();
  localStorage.clear();
  vi.stubGlobal("Worker", HeldWorker);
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
const press = (name: string): void => void act(() => void fireEvent.click(screen.getByRole("button", { name })));
/** Which mistake is shown, and when in the game it was; null: none. */
const moment = () => document.querySelector(".reviewMoment")?.textContent.trim() ?? null;
const story = () => screen.getByRole("region").textContent;
/** The game the window says it goes over. */
const game = () => document.querySelector(".reviewGame")?.textContent;
const said = () => screen.getByRole("dialog").textContent;

describe("the review of a game", () => {
  it("shows each mistake as soon as it is found, in the order they were made, and keeps the one looked at", async () => {
    const review = gameOf("plain");
    const last = review.decisions.length - 1;
    await open({ from: "table", review });
    expect(running()).toHaveLength(1);
    expect(running()[0]!.asked[0]).toEqual({ review });
    expect(said()).toMatch(/Looking at move 1 of \d+/u);
    expect(moment()).toBeNull();

    answer(mistake(review, 0, 0.2));
    expect(moment()).toBe("Round 1 of 1, trick 1");
    expect(story()).toMatch(/You played.*30%.*chance to make your bid.*Better.*50%.*chance to make your bid/u);
    // There is no other to go to.
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    answer(mistake(review, last, 0.4));
    answerTheRest(review, mistake(review, 0, 0.2), mistake(review, last, 0.4));
    // The bigger one was made later: it comes after, and the one being read stays.
    expect(moment()).toBe("Mistake 1 of 2 Round 1 of 1, trick 1");
    expect(running()).toEqual([]);
    expect(said()).not.toContain("Looking at move");
    press("Next");
    expect(moment()).toBe(`Mistake 2 of 2 Round 1 of 1, trick ${review.decisions[last]!.trick}`);
    expect(story()).toContain("70%");
    expect(said()).toContain("The Sage played the rest of the round many times");
  });

  it("goes to the next mistake and back, and no further than there are", async () => {
    const review = gameOf();
    await open({ from: "table", review });
    answer(mistake(review, 0, 0.5), mistake(review, 1, 0.3));
    const at = () => /Mistake \d of \d/u.exec(moment()!)![0];
    press("Previous");
    expect(at()).toBe("Mistake 1 of 2");
    press("Next");
    press("Next");
    expect(at()).toBe("Mistake 2 of 2");
    expect(screen.getByRole("button", { name: "Next" }).getAttribute("aria-disabled")).toBe("true");
    press("Previous");
    expect(at()).toBe("Mistake 1 of 2");
  });

  it("tells of the moment as a person would: what was bid and taken, and what was on the table", async () => {
    const review = gameOf("plain");
    const last = review.decisions.length - 1;
    const { bids, tricksWon } = review.decisions[last]!;
    await open({ from: "table", review });
    answer(mistake(review, last, 0.4));
    expect(story()).toContain(`You bid ${bids[0]} and had ${tricksWon[0]}. You needed no more.`);
    expect(story()).toContain(`Janis bid ${bids[1]}, has ${tricksWon[1]}`);
    press("Close");
    cleanup();
    const followed = gameOf("trump");
    await open({ from: "table", review: followed });
    answer(mistake(followed, followed.decisions.length - 1, 0.4));
    expect(story()).toContain("On the table");
    press("Close");
    cleanup();
    const led = gameOf("lead");
    await open({ from: "table", review: led });
    answer(mistake(led, led.decisions.length - 1, 0.4));
    expect(story()).toContain("The table was empty: you started the trick.");
    expect(story()).toMatch(/You bid \d and had \d\. You needed [1-7] more\./u);
  });

  it.each<[MistakeKind, RegExp]>([
    ["plain", /^You needed no more tricks: one more would break your bid\. With \S+ you would make your bid of \d more often\.$/u],
    ["trump", /^\S+ is a trump\. You still needed tricks, so it was worth keeping for later\. With \S+ you would make your bid of \d more often\.$/u],
    ["lead", /^You still needed tricks, but \S+ is easier to beat than \S+\. With \S+ you would make your bid of \d more often\.$/u]
  ])("says in a sentence why: %s", async (kind, sentence) => {
    const review = gameOf(kind);
    const last = review.decisions.length - 1;
    await open({ from: "table", review });
    answer(mistake(review, last, 0.4, kind));
    expect(screen.getByRole("region").querySelector(".reviewWhy")!.textContent).toMatch(sentence);
  });

  it("never says that anything is certain", async () => {
    const review = gameOf();
    await open({ from: "table", review });
    answer(foundMove(review, 0, { before: 0, after: 1 }));
    expect(story()).toMatch(/<1%.*>99%/u);
  });

  it("marks the tile played and the better one with a sign too, not with a colour alone", async () => {
    const review = gameOf();
    await open({ from: "table", review });
    answer(mistake(review, 0, 0.5));
    const hand = within(screen.getByRole("list", { name: "Your hand" }));
    expect(hand.getAllByRole("listitem")).toHaveLength(review.decisions[0]!.hand.length);
    expect(hand.getAllByRole("listitem").flatMap((tile) => /You played|Better/u.exec(tile.textContent)?.[0] ?? [])).toEqual(expect.arrayContaining(["You played", "Better"]));
  });

  it("says of a game without mistakes that it is clean", async () => {
    const review = gameOf();
    await open({ from: "table", review });
    answerTheRest(review);
    expect(said()).toContain("Clean game. The Sage found no big mistakes.");
  });

  it("says so at once of a game with nothing in it to look at", async () => {
    await open({ from: "table", review: gameOf("plain", { decisions: [] }) });
    expect(said()).toContain("Clean game.");
    expect(said()).not.toContain("Looking at move");
  });
});

describe("which game it is", () => {
  const NOON = new Date(2026, 11, 23, 12, 0).getTime();
  const HOUR = 3_600_000;
  const played = (hoursAgo: number, more: Partial<PlayedGame> = {}): PlayedGame => ({ finishedAt: NOON - hoursAgo * HOUR, placement: 2, isLast: false, ...more });
  beforeEach(() => void vi.setSystemTime(NOON));

  it("says the game, whom it was against, when, how long it was and the place", async () => {
    await open({ from: "table", review: gameOf("plain", { rounds: 7 }) }, { played: played(1, { isLast: true }) });
    expect(game()).toBe("Domino Poker · Against the computer · Last game · Today, 11:00 · Rounds: 7 · Place: 2 of 4");
  });

  it("says of a game with others that it was one, and yesterday, the day or the year", async () => {
    const review = gameOf("plain", { rounds: 7 });
    vi.stubGlobal("fetch", async () => Response.json(review));
    for (const [hours, when] of [[20, "Yesterday, 16:00"], [24 * 5, "18 Dec, 12:00"], [24 * 365, "23 Dec 2025, 12:00"]] as const) {
      await open({ from: "server", matchId: review.matchId }, { played: played(hours) });
      await settle();
      expect(game()).toBe(`Domino Poker · Multiplayer · ${when} · Rounds: 7 · Place: 2 of 4`);
      cleanup();
    }
  });

  it("does not make up what it is not told", async () => {
    await open({ from: "table", review: gameOf("plain", { rounds: 7 }) });
    expect(game()).toBe("Domino Poker · Against the computer · Rounds: 7");
  });

  it("does not call the example the player's own game", async () => {
    await open({ from: "table", review: gameOf() }, { owned: [], played: played(1, { isLast: true }) });
    expect(game()).toBe("Domino Poker");
  });
});

describe("the work behind it", () => {
  it.each([[[]], [["bot.supportHuman"]], [["bot.sage.1", "bot.sage.2", "bot.sage.3"]]])("never begins for who has not bought it: %j", async (owned) => {
    const worker = vi.fn();
    vi.stubGlobal("Worker", worker);
    await open({ from: "table", review: gameOf() }, { owned });
    expect(said()).toContain("This is an example game, not yours. Buy Match Analyst to review your own games.");
    expect(moment()).toMatch(/^Mistake 1 of 3 Round 4 of 7, trick 4$/u);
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

  it("stands still while it is paused, and Cancel leaves it", async () => {
    await open({ from: "table", review: gameOf() });
    press("Pause");
    expect(running()).toEqual([]);
    press("Resume");
    expect(running()).toHaveLength(1);
    press("Cancel");
    expect(running()).toEqual([]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is done once for a game: opened again, it is there", async () => {
    const review = gameOf();
    await open({ from: "table", review });
    answer(mistake(review, 0, 0.5));
    answerTheRest(review, mistake(review, 0, 0.5));
    const begun = HeldWorker.all.length;
    press("Close");
    fireEvent.click(screen.getByRole("button"));
    await settle();
    expect(moment()).toBe("Round 1 of 1, trick 1");
    expect(HeldWorker.all).toHaveLength(begun);
  });

  it("asks before a long game on a phone, and only there", async () => {
    phone = true;
    await open({ from: "table", review: gameOf("plain", { rounds: 20 }) });
    expect(said()).toContain("This game has 20 rounds. It can take a few minutes.");
    expect(HeldWorker.all).toEqual([]);
    press("Start");
    expect(running()).toHaveLength(1);
    cleanup();
    await open({ from: "table", review: gameOf("plain", { rounds: 19 }) });
    expect(running()).toHaveLength(1);
    cleanup();
    phone = false;
    await open({ from: "table", review: gameOf("plain", { rounds: 50 }) });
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
    vi.stubGlobal("fetch", async () => (up ? Response.json(review) : Response.json({ error: "down" }, { status: 503 })));
    await open({ from: "server", matchId: review.matchId });
    await settle();
    up = true;
    press("Try again");
    await settle();
    await settle();
    expect(running()).toHaveLength(1);
  });
});
