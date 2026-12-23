// @vitest-environment happy-dom
import type { MatchReview } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ReviewButton } from "../../components/review/ReviewButton";
import { getAppStrings, type Locale } from "../../lib/i18n";
import type { ReviewSource } from "../../lib/review/openReview";
import { skipReason, type MistakeKind, type ReviewOutcome } from "../../lib/review/reviewedMove";
import type { ReviewAsk } from "../../lib/review/reviewRun";
import { OBVIOUS_MISTAKES, reviewOf } from "./obviousMistakes";

/** The page's worker, held by the test: it answers when told to. */
class HeldWorker {
  static all: HeldWorker[] = [];
  onmessage: ((event: MessageEvent<ReviewOutcome>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;
  ask: ReviewAsk | null = null;
  constructor() {
    HeldWorker.all.push(this);
  }
  postMessage(ask: ReviewAsk): void {
    this.ask = ask;
  }
  terminate(): void {
    this.terminated = true;
  }
}
const running = () => HeldWorker.all.filter(({ terminated }) => !terminated);
const answer = (...outcomes: ReviewOutcome[]): void =>
  act(() => {
    for (const outcome of outcomes) running()[0]!.onmessage?.({ data: outcome } as MessageEvent<ReviewOutcome>);
  });

const OWNER = ["bot.sage.4"];
let nth = 0;
/** Another game each time: what was found in one is kept for the visit. */
const gameOf = (kind: MistakeKind = "plain", more: Partial<MatchReview> = {}): MatchReview => ({
  ...reviewOf(OBVIOUS_MISTAKES.filter((one) => one.kind === kind).at(-1)!, { matchId: `game-${(nth += 1)}` }),
  names: ["Marta", "Janis", null, "Cids"],
  ...more
});
const skipped = (index: number): ReviewOutcome => ({ index, skipped: "forced" });
/** A mistake in the decision `index`, whose better tile is another of the hand. */
function mistake(review: MatchReview, index: number, gap: number, kind: MistakeKind = "plain"): ReviewOutcome {
  const { played, hand } = review.decisions[index]!;
  const tile = hand.find((one) => one.side1 !== played.tile.side1 || one.side2 !== played.tile.side2) ?? hand[0]!;
  return { index, played, best: { tile }, before: 0.3, after: 0.3 + gap, gap, mistake: kind, sureness: 3 };
}

let phone = false;
let hidden = false;

beforeEach(() => {
  HeldWorker.all = [];
  phone = false;
  hidden = false;
  vi.useFakeTimers();
  vi.stubGlobal("Worker", HeldWorker);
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

async function open(source: ReviewSource, { owned = OWNER, locale = "en" }: { readonly owned?: readonly string[]; readonly locale?: Locale } = {}): Promise<HTMLElement> {
  render(
    <StrictMode>
      <ReviewButton source={source} owned={owned} getToken={() => "token-1"} labels={getAppStrings(locale)} />
    </StrictMode>
  );
  fireEvent.click(screen.getByRole("button"));
  await settle();
  return screen.getByRole("dialog");
}
const press = (name: string): void => void act(() => void fireEvent.click(screen.getByRole("button", { name })));
const tabs = () => screen.queryAllByRole("tab").map(({ textContent }) => textContent);
const said = () => screen.getByRole("dialog").textContent;

describe("the review of a game", () => {
  it("shows each mistake as soon as it is found, the biggest first, and keeps the one looked at", async () => {
    const review = gameOf("plain");
    const last = review.decisions.length - 1;
    await open({ from: "table", review });
    expect(running()).toHaveLength(1);
    expect(running()[0]!.ask).toMatchObject({ review, from: 0 });
    expect(said()).toMatch(/Looking at move 1 of \d+/u);
    expect(tabs()).toEqual([]);

    answer(mistake(review, 0, 0.2));
    expect(tabs()).toEqual(["1 · Round 1"]);
    expect(screen.getByRole("tabpanel").textContent).toContain("50% instead of 30%.");
    answer(...review.decisions.slice(1, last).map((_one, index) => skipped(index + 1)), mistake(review, last, 0.4));
    expect(tabs()).toEqual(["1 · Round 1", "2 · Round 1"]);
    // The bigger one came first, and the one being read stays.
    expect(screen.getAllByRole("tab").map((tab) => tab.getAttribute("aria-selected"))).toEqual(["false", "true"]);
    expect(running()).toEqual([]);
    expect(said()).not.toContain("Looking at move");
    press("Next mistake");
    expect(screen.getByRole("tabpanel").textContent).toContain("70% instead of 30%.");
    expect(said()).toContain("The Sage looks at how often you make your bid, not at points.");
  });

  it("goes from one mistake to another with the arrows", async () => {
    const review = gameOf();
    await open({ from: "table", review });
    answer(mistake(review, 0, 0.5), mistake(review, 1, 0.3));
    fireEvent.keyDown(screen.getAllByRole("tab")[0]!, { key: "ArrowRight" });
    expect(screen.getAllByRole("tab").map((tab) => tab.getAttribute("aria-selected"))).toEqual(["false", "true"]);
  });

  it.each<[MistakeKind, RegExp]>([
    ["plain", /^With \S+ you would make your bid of \d more often: 70% instead of 30%\.$/u],
    ["trump", /^\S+ was a trump you needed later\. With \S+ you would make your bid of \d more often: 70% instead of 30%\.$/u],
    ["lead", /^Leading \S+ gave the others control\. With \S+ you would make your bid of \d more often: 70% instead of 30%\.$/u]
  ])("says in a sentence why: %s", async (kind, sentence) => {
    const review = gameOf(kind);
    const last = review.decisions.length - 1;
    await open({ from: "table", review });
    answer(...review.decisions.slice(0, last).map((_one, index) => skipped(index)), mistake(review, last, 0.4, kind));
    expect(screen.getByRole("tabpanel").querySelector(".reviewWhy")!.textContent).toMatch(sentence);
  });

  it("never says that anything is certain", async () => {
    const review = gameOf();
    await open({ from: "table", review });
    answer({ ...mistake(review, 0, 0.5), before: 0, after: 1 } as ReviewOutcome);
    expect(said()).toContain(">99% instead of <1%.");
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
    answer(...review.decisions.map((_one, index) => skipped(index)));
    expect(said()).toContain("Clean game. The Sage found no big mistakes.");
  });

  it("says so at once of a game with nothing in it to look at", async () => {
    const { decisions, ...review } = gameOf();
    await open({ from: "table", review: { ...review, decisions: decisions.filter((decision) => skipReason(decision, 0) !== null) } });
    expect(said()).toContain("Clean game.");
    expect(said()).not.toContain("Looking at move");
  });
});

describe("the work behind it", () => {
  it.each([[[]], [["bot.supportHuman"]], [["bot.sage.1", "bot.sage.2", "bot.sage.3"]]])("never begins for who has not bought it: %j", async (owned) => {
    const worker = vi.fn();
    vi.stubGlobal("Worker", worker);
    await open({ from: "table", review: gameOf() }, { owned });
    expect(said()).toContain("Example. Buy Match Analyst to review your own games.");
    expect(tabs()).toHaveLength(3);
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
    answer(mistake(review, 0, 0.5), ...review.decisions.slice(1).map((_one, index) => skipped(index + 1)));
    const begun = HeldWorker.all.length;
    press("Close");
    fireEvent.click(screen.getByRole("button"));
    await settle();
    expect(tabs()).toEqual(["1 · Round 1"]);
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
      answer({ ...mistake(review, index, 0), mistake: null } as ReviewOutcome);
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
