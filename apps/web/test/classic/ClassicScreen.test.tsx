// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLASSIC_CONFIG } from "@domino-poker/core/classic";

import { ClassicScreen } from "../../components/classic/ClassicScreen";
import { botTurn, startSpMatch } from "../../lib/classic/spMatch";
import { BOT_PAUSE_MS } from "../../lib/classic/useClassicSp";
import { getAppStrings } from "../../lib/i18n";
import type { AudioSettings } from "../../lib/useAudioSettings";

/**
 * Classic Domino from its first screen: choosing the bots and the target, then a
 * match in time: a bot's tile after its pause, each "Pass" for its pause, a round's
 * result for its pause, the places at the end. This test environment has no Worker,
 * so the bots think on the page (see botThinker.test.ts).
 */

const audio = { play: () => undefined } as unknown as AudioSettings;

/** The screen as the shell holds it: the points to play to are the shell's, chosen on the wheel and here. */
function Held({ seed, onExit, firstTarget }: { readonly seed: string | null; readonly onExit: () => void; readonly firstTarget: number }) {
  const [target, setTarget] = useState(firstTarget);
  return (
    <ClassicScreen
      me={{ name: "Marta", avatarUrl: null, title: null }}
      labels={getAppStrings("en")}
      locale="en"
      audio={audio}
      seed={seed}
      target={target}
      onTargetChange={setTarget}
      onExit={onExit}
    />
  );
}

function open(seed: string | null = "screen-1", onExit = () => undefined, firstTarget: number = CLASSIC_CONFIG.target.default) {
  return render(<Held seed={seed} onExit={onExit} firstTarget={firstTarget} />);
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

/** A seed whose first round opens with a bot to play, nobody passing. */
const botFirst = ["a", "b", "c", "d", "e", "f", "g"].find((seed) => botTurn(startSpMatch({ level: "easy", target: 50, seed })) !== null)!;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("ClassicScreen: before the match", () => {
  it("offers the three bot levels and the targets from 50 to 300, Normal and 100 at first", () => {
    open();
    expect(screen.getByRole("heading", { name: "Classic Domino" })).toBeTruthy();
    const pressed = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed");
    expect(["Easy", "Normal", "Hard"].map(pressed)).toEqual(["false", "true", "false"]);
    expect(["50", "100", "150", "200", "250", "300"].map(pressed)).toEqual(["false", "true", "false", "false", "false", "false"]);
    expect(screen.getByText("The first to 100 points wins.")).toBeTruthy();
  });

  it("opens on the points chosen on the lobby's wheel", () => {
    open("screen-1", () => undefined, 250);
    expect(screen.getByRole("button", { name: "250" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "100" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByText("The first to 250 points wins.")).toBeTruthy();
  });

  it("starts the match the player chose", () => {
    open();
    click("Easy");
    click("50");
    expect(screen.getByText("The first to 50 points wins.")).toBeTruthy();
    click("Play");
    expect(screen.getByText("first to 50")).toBeTruthy();
    expect(screen.getByText("Round 1")).toBeTruthy();
    // Round 1 opens with the 6-6, put down for whoever holds it.
    expect(document.querySelector(".classicLine .classicTile")!.getAttribute("data-tile")).toBe("6-6");
  });

  it("goes back to the lobby from the choice", () => {
    const onExit = vi.fn();
    open(null, onExit);
    click("Back to lobby");
    expect(onExit).toHaveBeenCalledTimes(1);
  });
});

describe("ClassicScreen: the match in time", () => {
  it("puts a bot's tile down only after its pause", async () => {
    open(botFirst);
    click("Easy");
    click("50");
    click("Play");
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
    open("pass-at-start-1");
    click("Play");
    for (const seat of start.beat.seats) {
      expect(passing()).toEqual([String(seat)]);
      await wait(CLASSIC_CONFIG.passPauseMs - 1);
      expect(passing()).toEqual([String(seat)]);
      await wait(1);
    }
    expect(passing()).toEqual([]);
  });

  it("plays a whole match: the first round's result goes on by itself, the last waits for the player", async () => {
    open("screen-1");
    click("Easy");
    click("Play");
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
    const dialog = screen.getByRole("dialog");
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
  });

  it("leaves nothing running when the player leaves", async () => {
    const view = open(botFirst);
    click("Play");
    view.unmount();
    await wait(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
