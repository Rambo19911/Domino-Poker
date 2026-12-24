import { describe, expect, it } from "vitest";

import { FASTEST_BOSS_GAME_MS, finishBossTicket, rulePurchase, startBossTicket, type BossTicket, type OpenBossTicket } from "../../src/sp/bossTicket.js";

const T = 1_000_000;
const DONE = T + FASTEST_BOSS_GAME_MS;

const fresh: OpenBossTicket = { id: "t1", tier: "silver", status: "open", starts: 0 };
const once: OpenBossTicket = { ...fresh, starts: 1, startedAt: T };
const twice: OpenBossTicket = { ...fresh, starts: 2, startedAt: T };
const won: BossTicket = { ...fresh, status: "won", starts: 1, startedAt: T, settledAt: DONE, finishedAt: DONE };
const lost: BossTicket = { ...won, status: "lost" };

describe("starting a game on a ticket", () => {
  it("works twice; the third time the ticket is lost", () => {
    expect(startBossTicket(fresh, T)).toEqual({ ticket: once, answer: "started" });
    expect(startBossTicket(once, T + 5)).toEqual({ ticket: { ...twice, startedAt: T + 5 }, answer: "started" });
    expect(startBossTicket(twice, T + 9)).toEqual({ ticket: { ...twice, status: "lost", settledAt: T + 9 }, answer: "used_up" });
  });

  it.each([won, lost])("changes nothing of one that is settled", (ticket) => {
    expect(startBossTicket(ticket, DONE + 1)).toEqual({ ticket, answer: "used_up" });
  });
});

describe("finishing the game of a ticket", () => {
  it("is won in 1st place and lost in every other", () => {
    expect(finishBossTicket(once, 1, DONE)).toEqual({ ticket: won, answer: "settled" });
    for (const placement of [2, 3, 4] as const) expect(finishBossTicket(once, placement, DONE)).toEqual({ ticket: lost, answer: "settled" });
  });

  it("is refused when no game was started", () => {
    expect(finishBossTicket(fresh, 1, DONE)).toEqual({ ticket: fresh, answer: "not_started" });
  });

  it("is refused sooner than a game can end, counted from the last start, and the ticket stays open", () => {
    expect(finishBossTicket(once, 1, DONE - 1)).toEqual({ ticket: once, answer: "too_soon" });
    const again: OpenBossTicket = { ...twice, startedAt: DONE };
    expect(finishBossTicket(again, 1, DONE + 1)).toEqual({ ticket: again, answer: "too_soon" });
  });

  it("never changes what it once became", () => {
    expect(finishBossTicket(won, 4, DONE + 5)).toEqual({ ticket: won, answer: "settled" });
    expect(finishBossTicket(lost, 1, DONE + 5)).toEqual({ ticket: lost, answer: "settled" });
  });
});

describe("buying a ticket", () => {
  it("is the same ticket for the same uuid, whatever became of it, and a mismatch for another tier", () => {
    for (const known of [fresh, twice, won, lost]) {
      expect(rulePurchase({ known, open: undefined, tier: "silver", now: T })).toEqual({ ruling: "already", ticket: known });
      expect(rulePurchase({ known, open: undefined, tier: "obsidian", now: T })).toEqual({ ruling: "mismatch" });
    }
  });

  it("waits while another can still be played, and settles one that is used up", () => {
    expect(rulePurchase({ known: undefined, open: undefined, tier: "silver", now: T })).toEqual({ ruling: "sell", usedUp: undefined });
    for (const open of [fresh, once]) expect(rulePurchase({ known: undefined, open, tier: "silver", now: T })).toEqual({ ruling: "ticket_open" });
    expect(rulePurchase({ known: undefined, open: twice, tier: "silver", now: DONE })).toEqual({ ruling: "sell", usedUp: { ...twice, status: "lost", settledAt: DONE } });
  });
});
