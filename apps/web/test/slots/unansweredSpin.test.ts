// @vitest-environment happy-dom
import type { SpinResult } from "@domino-poker/core/slots";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SpinRequest, SpinResponse } from "../../components/slots/app/GameController";
import { totalBetOf } from "../../components/slots/app/gameState";
import { openGame, REELS_MS, WIN_MS, type SlotsButton } from "./openGame";

const NOT_CONFIRMED = "CONNECTION LOST — SPIN NOT CONFIRMED";
const START = 1_000_000;
const BETS: readonly SlotsButton[] = ["Decrease bet", "Increase bet", "Maximum bet"];

/** What becomes of one request: it is lost on its way there or on its way back, it is refused, or it is answered. */
type Line = "never arrives" | "answer lost" | "answer cut off" | "answered" | Extract<SpinResponse, { ok: false }>["reason"];

/** The server keeps every spin by its id, as the real one does: asked twice it takes one bet, and the first bet counts. */
function serverBehind(...line: Line[]) {
  const taken = new Map<string, SpinResult>();
  const asked: string[] = [];
  let balance = START;
  const spin: SpinRequest = async (spinId, lineBet) => {
    asked.push(spinId);
    const now = line.shift() ?? "answered";
    if (now === "never arrives") return { ok: false, reason: "network" };
    if (now === "insufficient") return { ok: false, reason: now, balance };
    if (now === "unauthorized" || now === "rate_limited" || now === "failed") return { ok: false, reason: now };
    if (!taken.has(spinId)) {
      const totalBet = totalBetOf(lineBet);
      taken.set(spinId, { spinId, lineBet, totalBet, totalWin: totalBet * 3n } as SpinResult);
      balance += Number(totalBet) * 2;
    }
    if (now === "answer lost") return { ok: false, reason: "network" };
    if (now === "answer cut off") throw new Error("no JSON");
    const result = taken.get(spinId)!;
    return { ok: true, value: { balance, payout: Number(result.totalWin), result } };
  };
  return { spin, asked, bets: () => [...taken.values()].map(({ totalBet }) => totalBet), balance: () => balance };
}

function open(...line: Line[]) {
  const server = serverBehind(...line);
  const game = openGame(server.spin);
  /** Every spin the reels have shown, with the bet that stood on the screen meanwhile. */
  const shown: { readonly spin: bigint; readonly screen: bigint }[] = [];
  game.store.subscribe(({ phase, pendingSpin, lineBet }) => {
    if (phase === "SPINNING") shown.push({ spin: pendingSpin!.totalBet, screen: totalBetOf(lineBet) });
  });
  return {
    ...game,
    server,
    shown,
    pressSpin: async () => {
      game.press("Spin");
      await vi.advanceTimersByTimeAsync(REELS_MS + WIN_MS);
    },
    /** Somebody who wants another bet tries every way there is. */
    tryAnotherBet: () => {
      for (const name of BETS) {
        game.press(name);
        for (const key of ["ArrowLeft", "ArrowRight"]) game.button(name)!.dispatchEvent(new KeyboardEvent("keydown", { key }));
      }
    }
  };
}

describe("a spin of Domino Slots whose answer never came", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it.each<[string, Line[]]>([
    ["the answer is lost, and the line stays down for the game's own second try", ["answer lost", "never arrives"]],
    ["the request is lost as well: it is played when Spin is pressed again", ["never arrives", "never arrives"]],
    ["the server fails after it has taken the bet", ["answer cut off"]],
    ["the login has run out at the second try", ["answer lost", "unauthorized"]],
    ["the hourly limit is reached at the second try", ["answer lost", "rate_limited"]],
    ["the server fails at the second try", ["answer lost", "failed"]],
    ["the next press is refused for the hourly limit", ["answer lost", "never arrives", "rate_limited"]]
  ])("is shown at the bet it was sent with, and takes one bet: %s", async (_name, line) => {
    const game = open(...line);
    game.press("Increase bet");
    while (game.shown.length === 0) {
      await game.pressSpin();
      if (game.shown.length === 0) game.tryAnotherBet();
    }

    expect(game.shown).toEqual([{ spin: 440n, screen: 440n }]);
    expect(game.server.bets()).toEqual([440n]);
    expect(new Set(game.server.asked).size, "it is asked for by one id").toBe(1);
    expect(game.store.getState()).toMatchObject({ balance: BigInt(game.server.balance()), lastWin: 1_320n });
  });

  it("is not called refused: nobody knows yet whether the bet was taken", async () => {
    const game = open("answer lost", "never arrives");
    await game.pressSpin();
    expect(game.server.bets()).toEqual([220n]);
    expect(game.message()).toBe(NOT_CONFIRMED);
  });

  it("keeps its bet on the screen until it is answered; Spin, Auto and Rules stay on, and then every bet can be chosen again", async () => {
    const game = open("answer lost", "never arrives");
    game.press("Increase bet");
    await game.pressSpin();
    expect(BETS.filter(game.isOn)).toEqual([]);
    expect((["Spin", "Auto spin", "Game rules and paytable"] as const).every(game.isOn)).toBe(true);

    await game.pressSpin();
    expect(BETS.filter(game.isOn)).toEqual(BETS);
    game.press("Maximum bet");
    await game.pressSpin();
    expect(game.shown).toEqual([{ spin: 440n, screen: 440n }, { spin: 2_200n, screen: 2_200n }]);
    expect(game.server.bets()).toEqual([440n, 2_200n]);
  });

  it("is over when the server says that the coins do not suffice: another bet can be chosen, and is a spin of its own", async () => {
    const game = open("never arrives", "insufficient");
    game.press("Maximum bet");
    await game.pressSpin();
    game.press("Decrease bet");
    await game.pressSpin();
    expect(new Set(game.server.asked).size).toBe(2);
    expect(game.shown).toEqual([{ spin: 1_100n, screen: 1_100n }]);
  });

  it("leaves the coins as the spin before has left them", async () => {
    const game = open("answered", "never arrives", "never arrives");
    await game.pressSpin();
    await game.pressSpin();
    expect(game.message()).toBe(NOT_CONFIRMED);
    expect(game.store.getState().balance).toBe(BigInt(START + 440));
  });

  it("is the first of the auto spins that are picked next: as many are shown as were picked", async () => {
    const game = open("answer lost", "never arrives");
    await game.pressSpin();
    game.press("Auto spin");
    game.pick(10);
    await vi.advanceTimersByTimeAsync(20 * (REELS_MS + WIN_MS));
    expect(game.shown).toEqual(Array.from({ length: 10 }, () => ({ spin: 220n, screen: 220n })));
    expect(game.server.bets()).toHaveLength(10);
  });
});
