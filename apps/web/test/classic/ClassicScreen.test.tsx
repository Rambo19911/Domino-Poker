// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chooseMove, CLASSIC_CONFIG, readRecord, type BotLevel, type Rules } from "@domino-poker/core/classic";
import { createSeededRng } from "@domino-poker/core/multiplayer";
import type { SoloGameStarted } from "@domino-poker/shared";

import { ClassicScreen } from "../../components/classic/ClassicScreen";
import { ClassicSetupDialog } from "../../components/classic/ClassicSetupDialog";
import { botTurn, startSpMatch } from "../../lib/classic/spMatch";
import { classicTexts } from "../../lib/classic/texts";
import { BOT_PAUSE_MS } from "../../lib/classic/useClassicSp";
import { getAppStrings } from "../../lib/i18n";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { visits } from "../../lib/visits/countVisits";

/**
 * Classic Domino's table against bots: the match the player set up over the lobby is
 * on it at once, then goes on in time: a bot's tile after its pause, each "Pass" for
 * its pause, a round's result for its pause, the places at the end. This test
 * environment has no Worker, so the bots think on the page (see botThinker.test.ts).
 */

const audio = { play: () => undefined } as unknown as AudioSettings;

/** The table as the shell opens it once the setup is confirmed: the bots' level and the points are the setup's. */
function open(
  seed: string | null = "screen-1",
  { rules, level = "easy", target = CLASSIC_CONFIG.target.default, ownsLightning = false, dealt = null, token, onExit = () => undefined, onResult }: { rules?: Rules; level?: BotLevel; target?: number; ownsLightning?: boolean; dealt?: SoloGameStarted | null; token?: string; onExit?: () => void; onResult?: (hasResult: boolean) => void } = {}
) {
  const getToken = () => token;
  return render(
    <ClassicScreen
      me={{ name: "Marta", avatarUrl: null, title: null }}
      player={{ kind: "guest" }}
      labels={getAppStrings("en")}
      locale="en"
      audio={audio}
      rules={rules}
      level={level}
      target={target}
      seed={seed}
      dealt={dealt}
      getToken={getToken}
      ownsLightning={ownsLightning}
      onResult={onResult}
      onExit={onExit}
    />
  );
}

const click = (name: string) =>
  act(() => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
const wait = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const lineCount = () => document.querySelectorAll(".classicLine .classicTile").length;

const SEEDS = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n"];
/** A seed whose first round opens with a bot to play, nobody passing. */
const botFirst = SEEDS.find((seed) => botTurn(startSpMatch({ level: "easy", target: 50, seed })) !== null)!;
/** A seed whose first bot plays another tile as an Easy bot than as a Normal one. */
const differing = SEEDS.find((seed) => {
  const asked = botTurn(startSpMatch({ level: "easy", target: 100, seed }));
  if (asked === null) return false;
  const tileOf = (level: BotLevel) => JSON.stringify(chooseMove(asked.view, level, createSeededRng(asked.seed)).tile);
  return tileOf("easy") !== tileOf("normal");
})!;

beforeEach(() => {
  // Each test's first match is the browser's first, whose bots are plain.
  localStorage.clear();
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Plays the match on the table to its last round, and says how many rounds it had: the first one's result goes on by itself. */
async function playToTheEnd(slotOf = (): HTMLElement | null => screen.queryByRole("button", { name: "Place at the left end" })): Promise<number> {
  let rounds = 0;
  for (let step = 0; step < 2000 && screen.queryByRole("dialog") === null; step++) {
    const next = screen.queryByRole("button", { name: /Next round|See the result/ });
    const slot = slotOf();
    const mine = [...document.querySelectorAll<HTMLButtonElement>(".classicHandTile.can")];
    if (next !== null && rounds === 0) {
      rounds += 1;
      const round = screen.getByText(/^Round \d+$/).textContent;
      await wait(CLASSIC_CONFIG.roundPauseMs - 1);
      expect(screen.getByText(round!)).toBeTruthy();
      await wait(1);
      expect(screen.queryByRole("button", { name: "Next round" })).toBeNull();
    } else if (next !== null) {
      rounds += 1;
      act(() => {
        fireEvent.click(next);
      });
      // The last tile is looked at before the winner is shown.
      await wait(1100);
    } else if (slot !== null) {
      act(() => {
        fireEvent.click(slot);
      });
    } else if (mine.length > 0) {
      act(() => {
        fireEvent.click(mine[0]!);
      });
    } else {
      await wait(250);
    }
  }
  return rounds;
}

describe("ClassicScreen: the match the player set up", () => {
  it("is on the table at once: nothing more is asked", () => {
    open("screen-1", { target: 50 });
    expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
    expect(screen.getByText("first to 50")).toBeTruthy();
    expect(screen.getByText("Round 1")).toBeTruthy();
    // Round 1 opens with the 6-6, put down for whoever holds it.
    expect(document.querySelector(".classicLine .classicTile")!.getAttribute("data-tile")).toBe("6-6");
  });

  it("is dealt from the address's seed: the same seed, the same hand", () => {
    const hand = () => [...document.querySelectorAll(".classicHandTile")].map((one) => one.getAttribute("aria-label"));
    const first = open("screen-1");
    const dealt = hand();
    expect(dealt.length).toBeGreaterThanOrEqual(6);
    first.unmount();
    open("screen-1");
    expect(hand()).toEqual(dealt);
  });

  it("plays against bots of the level chosen", async () => {
    // Bots that play the same move at every level would show nothing: this seed's first bot move differs between Easy and Normal.
    const firstMove = async (level: BotLevel) => {
      const view = open(differing, { level });
      await wait(BOT_PAUSE_MS);
      const line = [...document.querySelectorAll(".classicLine .classicTile")].map((one) => one.getAttribute("data-tile"));
      view.unmount();
      return line;
    };
    expect(await firstMove("easy")).not.toEqual(await firstMove("normal"));
  });

  it("draws its bots as every table does: a robot in the circle, over the name", () => {
    open();
    const circles = [...document.querySelectorAll(".classicProfile .playerProfile")];
    expect(circles.map((circle) => circle.querySelector(".profileName")!.textContent)).toEqual(["AI 1", "AI 2", "AI 3", "Marta"]);
    expect(circles.map((circle) => circle.querySelector(".cupSeatBot") !== null)).toEqual([true, true, true, false]);
  });

  it("leaves for the lobby from the table's own way out", () => {
    const onExit = vi.fn();
    open(null, { onExit });
    act(() => {
      fireEvent.click(document.querySelector(".exitButton")!);
    });
    act(() => {
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Exit" }));
    });
    expect(onExit).toHaveBeenCalledTimes(1);
  });
});

describe("ClassicScreen: the match in time", () => {
  it("puts a bot's tile down only after its pause", async () => {
    open(botFirst, { target: 50 });
    expect(lineCount()).toBe(1);
    await wait(BOT_PAUSE_MS - 1);
    expect(lineCount()).toBe(1);
    await wait(1);
    expect(lineCount()).toBe(2);
  });

  it("goes on while the rules are read: a bot plays under them", async () => {
    open(botFirst, { target: 50 });
    click("Game rules");
    await wait(BOT_PAUSE_MS);
    expect(screen.getByRole("dialog", { name: "Classic Domino rules" })).toBeTruthy();
    expect(lineCount()).toBe(2);
  });

  it("shows each seat's 'Pass' for its pause, one after another, then goes on", async () => {
    // Seed "pass-at-start-1": the seats after the 6-6's holder have no 6.
    const start = startSpMatch({ level: "normal", target: 100, seed: "pass-at-start-1" });
    if (start.beat.kind !== "pass") throw new Error("a pass first");
    const passing = () => [...document.querySelectorAll(".classicChip.pass")].map((chip) => chip.closest("[data-seat]")?.getAttribute("data-seat") ?? "0");
    open("pass-at-start-1", { level: "normal" });
    for (const seat of start.beat.seats) {
      expect(passing()).toEqual([String(seat)]);
      await wait(CLASSIC_CONFIG.passPauseMs - 1);
      expect(passing()).toEqual([String(seat)]);
      await wait(1);
    }
    expect(passing()).toEqual([]);
  });

  it("plays a whole match: the first round's result goes on by itself, the last waits for the player", async () => {
    const count = vi.spyOn(visits, "game").mockImplementation(() => undefined);
    const results: boolean[] = [];
    open("screen-1", { ownsLightning: true, onResult: (hasResult) => results.push(hasResult) });
    // The first match in a browser may show the tutorial: it has no charged tile, and the next one has.
    expect(document.querySelectorAll(".chargeMark")).toHaveLength(0);
    expect(results).toEqual([false]);
    const rounds = await playToTheEnd();
    expect(results).toEqual([false, true]);
    // The winner is shown before the result.
    click("Skip");
    const dialog = document.querySelector<HTMLElement>(".classicResult")!;
    expect(rounds).toBeGreaterThan(1);
    const totals = [...dialog.querySelectorAll(".finalScores dd")].map((n) => Number(n.textContent));
    expect(totals).toHaveLength(4);
    expect(totals[0]).toBeGreaterThanOrEqual(100);
    expect([...totals].sort((a, b) => b - a)).toEqual(totals);
    // Play again deals a new match with the same choice, at round 1.
    click("Play again");
    await wait(0);
    expect(screen.getByText("Round 1")).toBeTruthy();
    expect(screen.getByText("first to 100")).toBeTruthy();
    expect(document.querySelectorAll(".classicLine .classicTile")).toHaveLength(1);
    expect(document.querySelectorAll(".chargeMark")).toHaveLength(1);
    expect(count.mock.calls).toEqual([["start", "classic"], ["finish", "classic"], ["start", "classic"]]);
    expect(results).toEqual([false, true, false]);
    count.mockRestore();
  }, 30_000);

  it("leaves nothing running when the player leaves", async () => {
    const view = open(botFirst);
    view.unmount();
    await wait(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("ClassicScreen: the match the server deals", () => {
  const FIRST = { id: "6a1c0f5e-0d0b-4a53-9a55-0a4c86f1b001", seed: "6a1c0f5e-0d0b-4a53-9a55-0a4c86f1b002" };
  const SECOND = { id: "6a1c0f5e-0d0b-4a53-9a55-0a4c86f1b003", seed: "6a1c0f5e-0d0b-4a53-9a55-0a4c86f1b004" };
  const dealtHand = () => [...document.querySelectorAll(".classicHandTile")].map((one) => one.getAttribute("aria-label"));

  /** The game server: what was asked of it, and each answer when the test gives it. */
  function server() {
    const asked: { readonly path: string; readonly body: unknown; readonly answer: (status: number, body: unknown) => void }[] = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) =>
      new Promise<Response>((resolve) =>
        asked.push({ path: new URL(url).pathname, body: JSON.parse(String(init.body)), answer: (status, body) => resolve(new Response(JSON.stringify(body), { status })) })
      )
    );
    return asked;
  }

  it("is played from the server's seed, its plays are sent as it ends, and the next match waits for the server with the result still there", async () => {
    // What the second match shows, whoever deals it.
    const second = open(SECOND.seed, { target: 50 });
    const secondHand = dealtHand();
    second.unmount();

    const asked = server();
    open(null, { target: 50, dealt: FIRST, token: "token-1" });
    await playToTheEnd();
    expect(asked.map(({ path }) => path)).toEqual(["/classic/solo/finish"]);
    const { id, plays } = asked[0]!.body as { id: string; plays: string };
    expect(id).toBe(FIRST.id);
    click("Skip");
    const names = [...document.querySelectorAll(".classicResult .finalScores dt")].map((name) => name.textContent);
    expect(readRecord({ seed: FIRST.seed, target: 50 }, plays)).toMatchObject({ ok: true, place: names.indexOf("Marta") + 1 });

    click("Play again");
    click("Play again");
    await wait(0);
    expect(asked.slice(1).map(({ path, body }) => ({ path, body }))).toEqual([{ path: "/classic/solo/start", body: { rules: "classic", target: 50, level: "easy" } }]);
    expect(document.querySelector(".classicResult")).not.toBeNull();
    // As the setup's button: busy while the server is asked.
    const again = screen.getByRole<HTMLButtonElement>("button", { name: "Play again" });
    expect({ disabled: again.disabled, busy: again.getAttribute("aria-busy") }).toEqual({ disabled: true, busy: "true" });
    asked[1]!.answer(200, SECOND);
    await wait(0);
    expect(document.querySelector(".classicResult")).toBeNull();
    expect(dealtHand()).toEqual(secondHand);

    // The next match has its own record.
    await playToTheEnd();
    expect(asked).toHaveLength(3);
    expect(asked[2]).toMatchObject({ path: "/classic/solo/finish", body: { id: SECOND.id } });

    // Refused, the page deals the match itself, and asks again before the one after it.
    click("Skip");
    click("Play again");
    asked[3]!.answer(429, { error: "rate_limited" });
    await wait(0);
    expect(screen.getByText("Round 1")).toBeTruthy();
    await playToTheEnd();
    expect(asked).toHaveLength(4);
  }, 60_000);

  it("deals the address's match whatever the server gave, and sends no record of it", async () => {
    const seeded = open("screen-1", { target: 50 });
    const hand = dealtHand();
    seeded.unmount();
    const asked = server();
    open("screen-1", { target: 50, dealt: FIRST, token: "token-1" });
    expect(dealtHand()).toEqual(hand);
    await playToTheEnd();
    expect(asked).toEqual([]);
  }, 30_000);
});

describe("ClassicScreen: All Fives", () => {
  const DEALT = { id: "6a1c0f5e-0d0b-4a53-9a55-0a4c86f1b005", seed: "6a1c0f5e-0d0b-4a53-9a55-0a4c86f1b006" };
  /** The newest of the places a picked tile can go to: an arm above or below, where there is one. */
  const slotOf = (): HTMLElement | null => [...document.querySelectorAll<HTMLElement>("button.classicSlot")].at(-1) ?? null;

  it("plays a whole match at its own table, its record is the game's, and the next one is asked for by its name", async () => {
    const asked: { path: string; body: { rules?: string; plays?: string } }[] = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      asked.push({ path: new URL(url).pathname, body: JSON.parse(String(init.body)) });
      return Promise.resolve(new Response("{}", { status: 429 }));
    });
    open(null, { rules: "fives", target: 150, dealt: DEALT, token: "token-1", ownsLightning: true });
    expect(screen.getByRole("main", { name: "All Fives table" })).toBeTruthy();
    expect(document.querySelector(".classicEmblem")!.getAttribute("src")).toBe("/assets/images/all-fives-table.webp");
    // Nobody lays the first tile but a player, and a browser's first match has Lightning too. Its hints are over with its end.
    expect(document.querySelectorAll(".chargeMark")).toHaveLength(1);
    await playToTheEnd(slotOf);
    expect(document.querySelector(".classicTutorial")).toBeNull();
    expect(Object.keys(localStorage)).toEqual(["domino-poker-fives-tutorial"]);
    // The winner is shown before the result here too.
    click("Skip");
    const result = document.querySelector<HTMLElement>(".classicResult")!;
    const places = [...result.querySelectorAll(".finalScores dt")].map((name) => name.textContent!);
    expect(result.querySelector(".fivesReached")!.textContent).toBe(places[0] === "Marta" ? "You reached 150" : `${places[0]} reached 150`);
    expect(asked.map(({ path }) => path)).toEqual(["/classic/solo/finish"]);
    expect(readRecord({ rules: "fives", seed: DEALT.seed, target: 150 }, asked[0]!.body.plays!)).toMatchObject({ ok: true, place: places.indexOf("Marta") + 1 });
    asked.length = 0;
    click("Play again");
    await wait(0);
    expect(asked.map(({ path, body }) => [path, body.rules])).toContainEqual(["/classic/solo/start", "fives"]);
    expect(screen.getByText("Round 1")).toBeTruthy();
    expect(screen.getByRole("main", { name: "All Fives table" })).toBeTruthy();
  }, 30_000);
});

describe("ClassicSetupDialog", () => {
  const setup = { busy: false, onPlay: () => undefined, onCancel: () => undefined };
  const shown = (more: Partial<Parameters<typeof ClassicSetupDialog>[0]> = {}) => {
    const view = render(<ClassicSetupDialog audio={audio} labels={getAppStrings("en")} t={classicTexts("en")} target={150} onTargetChange={() => undefined} setup={setup} {...more} />);
    const dialog = screen.getByRole("dialog");
    const told = { title: within(dialog).getByRole("heading").textContent.trim(), emblem: dialog.querySelector(".classicSetupEmblem")!.getAttribute("src") };
    view.unmount();
    return told;
  };

  it("names and pictures the game it sets up: Classic Domino, or the one it is given", () => {
    expect(shown()).toEqual({ title: "Classic Domino", emblem: "/assets/images/classic-domino.webp" });
    expect(shown({ brand: { name: "All Fives", emblem: "/emblem.webp" } })).toEqual({ title: "All Fives", emblem: "/emblem.webp" });
  });
});
