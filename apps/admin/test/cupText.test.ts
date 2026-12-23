import { describe, expect, it } from "vitest";

import { actionDoneText, actionPlan, actionReachedItsEnd, coins, deleteErrorText, refusalText, settlementText, type AdminCup } from "../lib/cup";
import { cupOf, DONATED, WAITING_DONATION } from "./cupFixtures";

/**
 * What the admin reads on the cup page and in its confirm dialogs: the texts
 * are the decisions the owner makes with money, so each one is pinned.
 */

const SERVER_REFUSALS = [
  "cup_not_halted",
  "conductor_down",
  "cup_paid",
  "cup_cancelled",
  "cup_being_paid",
  "prizes_in_ledger",
  "cup_not_settling",
  "cup_halted",
  "settlement_not_waiting",
  "cup_not_found",
  "cup_off"
];

describe("a refusal from the server", () => {
  it("is said in a sentence of its own for every code the server answers", () => {
    const texts = SERVER_REFUSALS.map(refusalText);

    expect(new Set(texts).size).toBe(SERVER_REFUSALS.length);
    for (const [index, text] of texts.entries()) {
      expect(text).not.toContain(SERVER_REFUSALS[index]);
      expect(text).toMatch(/^[A-Z].*\.$/u);
    }
  });

  it("names a code it does not know, rather than hiding it", () => {
    expect(refusalText("something_new")).toBe("Refused by the server: something_new.");
  });
});

describe("the answer to deleting an account", () => {
  it("says plainly what player_in_cup means and when deletion becomes possible", () => {
    const text = deleteErrorText("player_in_cup");

    expect(text).toContain("Weekly Challenge");
    expect(text).toContain("started");
    expect(text).toContain("paid or refunded");
    expect(text).not.toContain("player_in_cup");
  });

  it("says that a donation holds the account too, also before the cup starts", () => {
    expect(deleteErrorText("player_in_cup")).toContain("or it has given to a cup whose money is not settled");
  });

  it("keeps the other answers as they were", () => {
    expect(deleteErrorText("player_not_found")).toBe("This player no longer exists.");
    expect(deleteErrorText("csrf_failed")).toBe("Failed: csrf_failed");
  });
});

describe("the cancel dialog", () => {
  const running: AdminCup = cupOf({ state: "running", entries: 11, checkedIn: 9, noShows: 2, fieldSize: 9, money: { feesHeld: 11, held: 220_000, refunded: 0, prizesPaid: 0 } });

  it("states exactly what happens to the money: every fee back, no prize, the guarantee not paid out", () => {
    const plan = actionPlan(running, "cancel");

    expect(plan.danger).toBe(true);
    expect(plan.needsNote).toBe(true);
    expect(plan.confirm).toBe("Cancel the cup");
    const said = plan.body.join(" ");
    expect(said).toContain("11 entry fees, 220,000 coins in all, go back to the accounts that paid them");
    expect(said).toContain("the 2 who did not check in");
    expect(said).toContain("No prize is paid");
    expect(said).toContain("guarantee of 200,000 coins is not paid out");
    expect(said).toContain("live tables close");
    expect(said).toContain("cannot be undone");
  });

  it("says what stops for a cup that has not started, and for a stopped finished cup", () => {
    const registration = actionPlan(cupOf({ state: "registration" }), "cancel").body.join(" ");
    expect(registration).toContain("Registration closes and the cup does not start.");
    // Nobody has missed a check-in yet: no-shows are not mentioned.
    expect(registration).not.toContain("did not check in");
    expect(actionPlan(cupOf({ state: "finished", halted: "x" }), "cancel").body.join(" ")).toContain("The result of the final is set aside.");
  });

  it("says when the cup holds no fee", () => {
    const empty = cupOf({ state: "registration", money: { feesHeld: 0, held: 0, refunded: 0, prizesPaid: 0 } });
    expect(actionPlan(empty, "cancel").body.join(" ")).toContain("The cup holds no fee: no coin moves.");
  });
});

describe("the dialogs of a cup with donations", () => {
  it("cancel says that every donation the cup holds goes back whole, whether it holds a fee or not", () => {
    const said = actionPlan(DONATED, "cancel").body.join(" ");
    expect(said).toContain("3 entry fees, 60,000 coins in all, go back");
    expect(said).toContain("3 donations, 350,000 coins in all, go back whole to the accounts that gave them, the burned half included.");

    const noFee = actionPlan({ ...DONATED, money: { feesHeld: 0, held: 0, refunded: 0, prizesPaid: 0 } }, "cancel").body.join(" ");
    expect(noFee).toContain("The cup holds no fee.");
    expect(noFee).not.toContain("no coin moves");
    expect(noFee).toContain("3 donations");
  });

  it("retry names the donations it waits for, by account", () => {
    const said = actionPlan(WAITING_DONATION, "retry-settlement").body.join(" ");
    expect(said).toContain("It waits for 1 donation: Giver (50,000 coins).");
    expect(said).not.toContain("0 fees");
  });
});

describe("the resume and retry dialogs", () => {
  it("resume quotes why the cup was stopped and what the next pass does", () => {
    const plan = actionPlan(cupOf({ state: "running", halted: "stage 0: 9 entries play, its tables seat 8" }), "resume");

    expect(plan.danger).toBe(false);
    expect(plan.needsNote).toBe(false);
    const said = plan.body.join(" ");
    expect(said).toContain("stage 0: 9 entries play, its tables seat 8");
    expect(said).toContain("stops it again");
  });

  it("retry names the fees it waits for, by account", () => {
    const waiting = cupOf({
      state: "finished",
      settlement: { kind: "wait", fees: [{ userId: "u-late", attempt: 2, amount: 20_000 }] },
      entryList: [{ userId: "u-late", name: "LateOne", state: "pending", attempt: 2, outStage: null, finalPlace: null, prize: null, sharedIp: null }]
    });

    const said = actionPlan(waiting, "retry-settlement").body.join(" ");

    expect(said).toContain("LateOne (attempt 2, 20,000 coins)");
    expect(said).toContain("No coin moves any other way");
  });
});

describe("what the page says of a settlement", () => {
  const names = new Map([["a", "Ann"]]);

  it.each([
    [{ kind: "wait", fees: [{ userId: "a", attempt: 1, amount: 20_000 }] }, "Waiting for 1 fee held by a registration that stopped half way: Ann (attempt 1, 20,000 coins). No prize is paid until it is returned."],
    [{ kind: "pay", prizes: [{ userId: "a", place: 1, amount: 100_000 }] }, "Due now: 100,000 coins in prizes to the finalists."],
    [{ kind: "refund", fees: [{ userId: "a", attempt: 1, amount: 20_000 }] }, "Due now: 1 fee, 20,000 coins, to return."],
    [{ kind: "stop", problem: "the ledger holds 1 prize of the cancelled cup" }, "The numbers do not fit: the ledger holds 1 prize of the cancelled cup."],
    [{ kind: "paid", pool: 420_000, prizes: [] }, "Every prize is in the ledger: the cup is marked paid in the next pass."],
    [{ kind: "refunded" }, "Every fee is back: the cup is marked refunded in the next pass."],
    [{ kind: "wait_donations", donations: [{ userId: "a", donationId: "d", amount: 50_000 }] }, "Waiting for 1 donation to go back: Ann (50,000 coins). The cup is not settled until it is returned."],
    [{ kind: "wait_donations", donations: [{ userId: "a", donationId: "d", amount: 50_000 }, { userId: "b", donationId: "d", amount: 2 }] }, "Waiting for 2 donations to go back: Ann (50,000 coins), b (2 coins). The cup is not settled until they are returned."]
  ] as const)("%o", (settlement, text) => {
    expect(settlementText(settlement, names)).toBe(text);
  });
});

describe("the line after an action", () => {
  it("says what was done", () => {
    expect(actionDoneText("resume", { ok: true, problem: "x" })).toBe("The stop is lifted: the conductor looks at the cup again in its next pass.");
    expect(actionDoneText("cancel", { ok: true, from: "running", fees: 11, amount: 220_000 })).toBe("Cancelled. 11 fees, 220,000 coins, go back in the conductor's next pass.");
    expect(actionDoneText("retry-settlement", { ok: true, waited: [], repairFailures: [], settlement: "paid" })).toBe("Settlement tried again: the cup is paid.");
    expect(actionDoneText("retry-settlement", { ok: true, waited: [], repairFailures: ["Error 57P01"], settlement: "wait" })).toBe(
      "Settlement tried again: it still waits. The repair failed for 1 registration (Error 57P01); the server keeps trying."
    );
  });

  it("counts the donations of a cancelled cup, and says when a retry still waits for one", () => {
    expect(actionDoneText("cancel", { ok: true, from: "registration", fees: 1, amount: 20_000, donations: { count: 2, amount: 300_000 } })).toBe(
      "Cancelled. 1 fee, 20,000 coins, and 2 donations, 300,000 coins, go back in the conductor's next pass."
    );
    expect(actionDoneText("retry-settlement", { ok: true, waited: [], repairFailures: ["Error 57P01"], settlement: "wait_donations" })).toBe(
      "Settlement tried again: it still waits for donations to go back. The repair failed for 1 registration or donation (Error 57P01); the server keeps trying."
    );
    expect(actionReachedItsEnd({ ok: true, waited: [], repairFailures: [], settlement: "wait_donations" })).toBe(false);
  });

  it("counts a retry as done only when the cup is settled by it", () => {
    expect(actionReachedItsEnd({ ok: true, waited: [], repairFailures: [], settlement: "paid" })).toBe(true);
    expect(actionReachedItsEnd({ ok: true, waited: [], repairFailures: [], settlement: "refunded" })).toBe(true);
    expect(actionReachedItsEnd({ ok: true, waited: [], repairFailures: ["Error 57P01"], settlement: "wait" })).toBe(false);
    expect(actionReachedItsEnd({ ok: true, problem: "x" })).toBe(true);
    expect(actionReachedItsEnd({ ok: true, from: "running", fees: 1, amount: 1 })).toBe(true);
  });

  it("formats coins as the rest of the admin does", () => {
    expect(coins(1_234_567)).toBe("1,234,567");
  });
});
