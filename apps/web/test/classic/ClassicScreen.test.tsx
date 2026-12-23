// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chooseMove, CLASSIC_CONFIG, type BotLevel } from "@domino-poker/core/classic";
import { createSeededRng } from "@domino-poker/core/multiplayer";

import { ClassicScreen } from "../../components/classic/ClassicScreen";
import { botTurn, startSpMatch } from "../../lib/classic/spMatch";
import { BOT_PAUSE_MS } from "../../lib/classic/useClassicSp";
import { getAppStrings } from "../../lib/i18n";
import type { AudioSettings } from "../../lib/useAudioSettings";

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
  { level = "easy", target = CLASSIC_CONFIG.target.default, ownsLightning = false, onExit = () => undefined }: { level?: BotLevel; target?: number; ownsLightning?: boolean; onExit?: () => void } = {}
) {
  return render(
    <ClassicScreen
      me={{ name: "Marta", avatarUrl: null, title: null }}
      player={{ kind: "guest" }}
      labels={getAppStrings("en")}
      locale="en"
      audio={audio}
      level={level}
      target={target}
      seed={seed}
      ownsLightning={ownsLightning}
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
});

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

  it("draws its bots as it always has: a name in an empty circle, without the robot of the rooms' bots", () => {
    open();
    const circles = [...document.querySelectorAll(".classicProfile .playerProfile")];
    expect(circles.map((circle) => circle.querySelector(".profileName")!.textContent)).toEqual(["AI 1", "AI 2", "AI 3", "Marta"]);
    // Nothing in a circle but the name at its bottom.
    expect(circles.map((circle) => [...circle.children].map((child) => child.className))).toEqual(Array(4).fill(["profileBottom"]));
    expect(document.querySelector(".cupSeatBot")).toBeNull();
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
    open("screen-1", { ownsLightning: true });
    // The first match in a browser may show the tutorial: it has no charged tile, and the next one has.
    expect(document.querySelectorAll(".chargeMark")).toHaveLength(0);
    let rounds = 0;
    for (let step = 0; step < 2000 && screen.queryByRole("dialog") === null; step++) {
      const next = screen.queryByRole("button", { name: /Next round|See the result/ });
      const slot = screen.queryByRole("button", { name: "Place at the left end" });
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
    expect(screen.getByText("Round 1")).toBeTruthy();
    expect(screen.getByText("first to 100")).toBeTruthy();
    expect(document.querySelectorAll(".classicLine .classicTile")).toHaveLength(1);
    expect(document.querySelectorAll(".chargeMark")).toHaveLength(1);
  }, 30_000);

  it("leaves nothing running when the player leaves", async () => {
    const view = open(botFirst);
    view.unmount();
    await wait(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
