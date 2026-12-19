import { cup, cupErrorCodes } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { branchView } from "../../lib/cup/branchView";
import { cupFormat } from "../../lib/cup/format";
import { cupModel } from "../../lib/cup/model";
import { cancelText, failureText, refusalText } from "../../lib/cup/problemText";
import { stageName, stageRule } from "../../lib/cup/stageText";
import { cupTexts } from "../../lib/cup/texts";
import { youBar } from "../../lib/cup/youBar";
import { OPENS, START, viewOf, type ViewInput } from "./views";

const t = cupTexts("en");
const f = cupFormat("en", "Europe/Riga");
const bar = (input: ViewInput) => youBar(cupModel(viewOf(input)), t, f);
const branch = (input: ViewInput) => branchView(cupModel(viewOf(input)), t, f);
const plain = (text: string): string => text.replace(/\s/gu, " ");
const RUNNING = { state: "running", now: START + 60_000 } as const;

describe("youBar: what the status bar says and offers", () => {
  it("a guest is asked to log in while a place can be had", () => {
    expect(bar({ guest: true })).toEqual({
      tone: "plain",
      title: "Join this week's challenge",
      line: "Log in to register. The entry fee is 20,000.",
      short: null,
      countdown: null,
      fact: null,
      action: { kind: "login", label: "Log in to register", quiet: false }
    });
  });

  it("a guest in the check-in window sees the time left to the start", () => {
    expect(bar({ guest: true, now: OPENS })).toMatchObject({
      countdown: { until: START, label: "Starts in" },
      action: { kind: "login" }
    });
  });

  it("a guest after the start is told registration is closed, and gets no button", () => {
    expect(bar({ guest: true, ...RUNNING })).toMatchObject({ title: "Registration is closed", action: null });
    expect(bar({ guest: true, state: "check_in", now: START })).toMatchObject({ title: "Registration is closed" });
    expect(bar({ guest: true, state: "finished", now: START + 1 })).toMatchObject({
      title: "This week's challenge is over",
      action: null
    });
    expect(bar({ guest: true, state: "cancelled", now: START + 1 })).toMatchObject({
      title: "This week's challenge was cancelled",
      line: "Every entry fee is returned within seconds. The next challenge opens soon.",
      action: null
    });
  });

  it("an account without a place is offered to register for the fee", () => {
    expect(bar({})).toMatchObject({
      tone: "plain",
      title: "You're not in this week's challenge yet",
      line: "The entry fee is 20,000. Withdraw any time before check-in opens and it comes back in full.",
      countdown: null,
      action: { kind: "register", label: "Register for 20,000", quiet: false }
    });
  });

  it("inside the check-in window registering is still offered, with the closing time and no promise of a refund", () => {
    expect(bar({ now: OPENS + 1 })).toMatchObject({
      title: "There's still time to join",
      line: "Registration closes at 10:00. Register now and you're checked in at once; the fee can no longer be returned.",
      countdown: { until: START, label: "Starts in" },
      action: { kind: "register" }
    });
  });

  it("with too few coins it says how many are missing and offers the store", () => {
    expect(bar({ balance: 5_000 })).toMatchObject({
      title: "Not enough coins. Missing: 15,000",
      line: "The entry fee is 20,000 and your balance is 5,000. Get coins in the store or win them at the tables.",
      action: { kind: "store", label: "Open the store", quiet: false }
    });
  });

  it("an account that is not in a cup that started is told so, without a button", () => {
    expect(bar({ ...RUNNING })).toMatchObject({
      title: "Registration is closed",
      line: "The challenge has started. You can register for the next one as soon as this one ends.",
      action: null
    });
    expect(bar({ state: "finished", now: START + 1 })).toMatchObject({ title: "This week's challenge is over", action: null });
  });

  it("a refusal it has no own words for is shown with the refusal's text", () => {
    const model = cupModel(viewOf({}));
    const odd = { ...model, player: { code: "not_registered", register: { allowed: false, reason: "CUP_NOT_CURRENT" } } } as const;
    expect(youBar(odd, t, f)).toMatchObject({
      title: "Registration isn't possible right now",
      line: refusalText("CUP_NOT_CURRENT", model, t),
      action: null
    });
  });

  it("a registered account sees when check-in opens, in its own time, and may withdraw", () => {
    expect(bar({ entry: "registered" })).toEqual({
      tone: "good",
      title: "You're registered",
      line: "Check-in opens Saturday 09:45. Come back then and confirm you're here, or you lose the entry fee.",
      short: null,
      countdown: { until: OPENS, label: "Check-in opens in" },
      fact: null,
      action: { kind: "withdraw", label: "Withdraw", quiet: true }
    });
    expect(youBar(cupModel(viewOf({ entry: "registered" })), t, cupFormat("en", "Pacific/Honolulu")).line).toContain(
      "Check-in opens Friday 21:45."
    );
  });

  it("with check-in open the bar asks for the one tap and counts to the deadline", () => {
    expect(bar({ entry: "registered", now: OPENS })).toEqual({
      tone: "attention",
      title: "Check-in is open: confirm you're here",
      line: "Not confirmed by 10:00 means no seat, and the entry fee is not returned: it stays in the prize pool.",
      short: null,
      countdown: { until: START, label: "Starts in" },
      fact: null,
      action: { kind: "check-in", label: "I'm here", quiet: false }
    });
  });

  it("a checked-in account waits for the draw and is told when play starts after it", () => {
    const checkedIn = bar({ entry: "checked_in", state: "check_in", now: OPENS + 1 });
    expect(checkedIn).toMatchObject({
      tone: "good",
      title: "You're checked in",
      countdown: { until: START, label: "Starts in" },
      action: null
    });
    expect(plain(checkedIn.line)).toBe("The draw is at 10:00. Your table opens by itself, and play starts 60 secs later.");
  });

  it("a playing account sees its stage, its table and who advances from it, and no button", () => {
    expect(bar({ entry: "playing", ...RUNNING, checkedIn: 22, standing: { kind: "playing", stage: 0, tableNo: 5 } })).toEqual({
      tone: "good",
      title: "Your match is on",
      line: "Heats, table 5. Table winners advance, plus the 2 best runners-up. 2 bots fill the empty seats.",
      short: null,
      countdown: null,
      fact: { label: "Table", value: "5" },
      action: null
    });
    expect(
      bar({ entry: "playing", ...RUNNING, checkedIn: 22, standing: { kind: "playing", stage: 2, tableNo: 1 } }).line
    ).toBe("Final, table 1. All four finalists win a prize.");
  });

  it("an account between tables is told the next one opens by itself", () => {
    const waiting = bar({ entry: "playing", ...RUNNING, checkedIn: 22 });
    expect(waiting).toMatchObject({ tone: "good", title: "You're in the challenge", action: null, fact: null });
    expect(plain(waiting.line)).toBe("Your next table opens by itself. Play starts 60 secs after the draw.");
  });

  it("an account that went out is told where, calmly", () => {
    expect(bar({ entry: "eliminated", ...RUNNING, checkedIn: 22, standing: { kind: "eliminated", stage: 1 } })).toMatchObject({
      tone: "out",
      title: "You're out of this week's challenge",
      line: "You went out in this stage: Semifinals. Thanks for playing. You can follow the rest of the challenge here.",
      action: null
    });
    expect(bar({ entry: "eliminated", ...RUNNING }).line).toBe("Thanks for playing. You can follow the rest of the challenge here.");
  });

  it("a finalist sees the place and the prize the pool gives it", () => {
    expect(
      bar({ entry: "finalist", state: "finished", now: START + 1, entries: 22, checkedIn: 22, standing: { kind: "finalist", place: 2 } })
    ).toMatchObject({
      tone: "good",
      title: "You finished 2nd in the final",
      line: "Your prize is 160,000. It is paid into your wallet within seconds of the final.",
      action: null
    });
    expect(bar({ entry: "finalist", ...RUNNING })).toMatchObject({
      title: "You're in the final",
      line: "All four finalists win a prize."
    });
  });

  it("a place the pool has no prize for is shown without one", () => {
    const line = bar({ entry: "finalist", state: "finished", now: START + 1, standing: { kind: "finalist", place: 9 } }).line;
    expect(line).toBe("All four finalists win a prize.");
  });

  it("an account that did not check in is told the fee stays in the pool", () => {
    expect(bar({ entry: "no_show", ...RUNNING })).toMatchObject({
      tone: "out",
      title: "You didn't check in",
      line: "Your place wasn't confirmed before the start, so you're not in the draw. The entry fee stays in the prize pool.",
      action: null
    });
  });

  it("in a cancelled cup an account that paid is told its own fee comes back", () => {
    expect(bar({ entry: "checked_in", state: "cancelled", now: START + 1 })).toMatchObject({
      tone: "plain",
      title: "This week's challenge was cancelled",
      line: "Your entry fee of 20,000 comes back to your wallet within seconds.",
      action: null
    });
    expect(bar({ state: "cancelled", now: START + 1 }).line).toBe(
      "Every entry fee is returned within seconds. The next challenge opens soon."
    );
  });
});

describe("youBar on a phone: a short word only where the clock, the table and the button say nothing", () => {
  const short = (input: ViewInput): string | null => bar(input).short;

  it("an offer to act needs no word: the button says it", () => {
    expect(short({ guest: true })).toBeNull();
    expect(short({ guest: true, now: OPENS })).toBeNull();
    expect(short({})).toBeNull();
    expect(short({ now: OPENS + 1 })).toBeNull();
    expect(short({ entry: "registered" })).toBeNull();
    expect(short({ entry: "registered", now: OPENS })).toBeNull();
  });

  it("the store's button alone would not say why: the word says what is missing", () => {
    expect(short({ balance: 5_000 })).toBe("Missing 15,000");
  });

  it("a place in the cup without a button is named", () => {
    expect(short({ entry: "checked_in", state: "check_in", now: OPENS + 1 })).toBe("Checked in");
    expect(short({ entry: "playing", ...RUNNING, checkedIn: 22 })).toBe("Still in");
    expect(short({ entry: "eliminated", ...RUNNING, checkedIn: 22, standing: { kind: "eliminated", stage: 1 } })).toBe("Out");
    expect(short({ entry: "no_show", ...RUNNING })).toBe("Not checked in");
    expect(short({ entry: "finalist", ...RUNNING })).toBe("In the final");
    expect(
      short({ entry: "finalist", state: "finished", now: START + 1, entries: 22, checkedIn: 22, standing: { kind: "finalist", place: 2 } })
    ).toBe("2nd place");
  });

  it("a table's number says it plays: no word beside it", () => {
    expect(short({ entry: "playing", ...RUNNING, checkedIn: 22, standing: { kind: "playing", stage: 0, tableNo: 5 } })).toBeNull();
  });

  it("one without a place is told the cup's state in a word", () => {
    expect(short({ guest: true, ...RUNNING })).toBe("Registration closed");
    expect(short({ ...RUNNING })).toBe("Registration closed");
    expect(short({ state: "finished", now: START + 1 })).toBe("Finished");
    expect(short({ guest: true, state: "cancelled", now: START + 1 })).toBe("Cancelled");
    expect(short({ entry: "checked_in", state: "cancelled", now: START + 1 })).toBe("Cancelled");
  });

  it("a refusal it has no own words for is a word too", () => {
    const model = cupModel(viewOf({}));
    const odd = { ...model, player: { code: "not_registered", register: { allowed: false, reason: "CUP_NOT_CURRENT" } } } as const;
    expect(youBar(odd, t, f).short).toBe("Can't register now");
  });

  it("registered without the way back still says it is in", () => {
    const model = cupModel(viewOf({ entry: "registered" }));
    const locked = { ...model, player: { code: "registered", checkInOpensAt: OPENS, canWithdraw: false } } as const;
    expect(youBar(locked, t, f)).toMatchObject({ short: "Registered", action: null });
  });
});

describe("branchView: the next thing that matters, on the wheel", () => {
  it("carries no words for the plate besides its value: the emblem says what it is", () => {
    const playing = { entry: "playing", ...RUNNING, checkedIn: 22, standing: { kind: "playing", stage: 0, tableNo: 12 } } as const;
    for (const input of [{ guest: true }, { entry: "registered" }, playing] as const) {
      expect(Object.keys(branch(input)).sort()).toEqual(["live", "spoken", "value"]);
    }
  });

  it("before check-in it shows the start in the user's own time and counts to it", () => {
    expect(branch({ guest: true })).toEqual({
      value: { kind: "countdown", until: START },
      live: false,
      spoken: "Weekly Challenge. Starts Saturday 19 December at 10:00"
    });
    expect(branchView(cupModel(viewOf({})), t, cupFormat("en", "Pacific/Honolulu")).spoken).toBe(
      "Weekly Challenge. Starts Friday 18 December at 22:00"
    );
  });

  it("a registered account counts to the opening of check-in", () => {
    expect(branch({ entry: "registered" })).toMatchObject({
      value: { kind: "countdown", until: OPENS },
      live: false
    });
  });

  it("with check-in open for the account it says so, pulsing, and counts to the deadline", () => {
    expect(branch({ entry: "registered", now: OPENS })).toEqual({
      value: { kind: "countdown", until: START },
      live: true,
      spoken: "Weekly Challenge. Check-in is open"
    });
  });

  it("in the check-in window everyone else counts to the start", () => {
    for (const input of [{ guest: true }, {}, { entry: "checked_in" }] as const) {
      expect(branch({ ...input, state: "check_in", now: OPENS + 1 })).toMatchObject({
        value: { kind: "countdown", until: START },
        live: false
      });
    }
  });

  it("at the start it says starting, and live while the cup runs", () => {
    expect(branch({ state: "check_in", now: START })).toMatchObject({
      value: { kind: "text", text: "Starting" },
      live: true,
      spoken: "Weekly Challenge. Starting"
    });
    expect(branch({ guest: true, ...RUNNING })).toMatchObject({ value: { kind: "text", text: "Live now" }, live: true });
    expect(branch({ entry: "eliminated", ...RUNNING })).toMatchObject({ value: { kind: "text", text: "Live now" } });
  });

  it("a playing account sees that its table is on, and which", () => {
    expect(branch({ entry: "playing", ...RUNNING, checkedIn: 22, standing: { kind: "playing", stage: 0, tableNo: 12 } })).toEqual({
      value: { kind: "text", text: "Your table is on" },
      live: true,
      spoken: "Weekly Challenge. Your table is on. Table 12"
    });
  });

  it("a finished or cancelled cup says so, without a pulse", () => {
    expect(branch({ state: "paid", now: START + 1 })).toMatchObject({ value: { kind: "text", text: "Finished" }, live: false });
    expect(branch({ state: "refunded", now: START + 1 })).toMatchObject({
      value: { kind: "text", text: "Cancelled" },
      live: false
    });
  });
});

describe("stage texts", () => {
  const stages = (field: number) => cup.plan(field);

  it("names a stage, a round-of stage with its players", () => {
    expect(stages(75).map((stage) => stageName(stage, t))).toEqual(["Heats", "Round of 32", "Semifinals", "Final"]);
  });

  it("says who advances from each kind of stage", () => {
    const [heats, roundOf, semifinals, final] = stages(75);
    expect(stageRule(heats!, t)).toBe("Table winners advance, plus the 13 best runners-up. One bot fills the empty seat.");
    expect(stageRule(roundOf!, t)).toBe("The top two at each table advance.");
    expect(stageRule(semifinals!, t)).toBe("Only the table winner advances.");
    expect(stageRule(final!, t)).toBe("All four finalists win a prize.");
  });

  it("leaves out runners-up and bots where a field needs none", () => {
    expect(stageRule(stages(16)[0]!, t)).toBe("Table winners advance.");
    expect(stageRule(stages(15)[0]!, t)).toBe("Table winners advance. One bot fills the empty seat.");
    expect(stageRule(stages(9)[0]!, t)).toBe("Table winners advance, plus the best runner-up. 3 bots fill the empty seats.");
  });
});

describe("refusals and failures in words", () => {
  const model = cupModel(viewOf({}));

  it("every refusal code has its own text", () => {
    const texts = cupErrorCodes.map((code) => refusalText(code, model, t));
    expect(new Set(texts).size).toBe(cupErrorCodes.length);
    expect(cupErrorCodes).toHaveLength(9);
    expect(texts).toContain("Not enough coins for the entry fee of 20,000.");
    expect(texts).toContain("Check-in isn't open yet.");
    expect(refusalText("CUP_WITHDRAW_CLOSED", model, t)).toBe("Withdrawing is no longer possible: check-in has opened.");
    expect(refusalText("CUP_CHECK_IN_CLOSED", model, t)).toBe("Check-in has closed: the challenge has started.");
  });

  it("every failure has its own text", () => {
    expect(failureText("offline", t)).toBe("No connection. Try again.");
    expect(failureText("signed_out", t)).toBe("Your session has ended. Log in again.");
    expect(failureText("rate_limited", t)).toBe("Too many attempts. Try again in a few minutes.");
    expect(failureText("server", t)).toBe("Something went wrong on our side. Try again.");
  });
});

describe("why a cup was cancelled, in words", () => {
  it("names the smallest field a cup is played with", () => {
    expect(cancelText("below_min_field", t)).toBe("A challenge is played only when enough players check in. Minimum: 9.");
  });

  it("says the server was down, at the start or for too long during play, and that the fees came back", () => {
    expect(cancelText("start_missed", t)).toBe(
      "The server was down at the start, so the challenge could not begin. Every entry fee was returned."
    );
    expect(cancelText("server_down", t)).toBe(
      "The server was down for too long during play, so the challenge was stopped. Every entry fee was returned."
    );
  });

  it("says the organiser cancelled it by hand, and that the fees came back", () => {
    expect(cancelText("admin", t)).toBe("Cancelled by the organiser. Every entry fee has been returned.");
  });

  it("says nothing where it has no words for the reason", () => {
    expect(cancelText(null, t)).toBeNull();
  });
});
