import { describe, expect, it } from "vitest";

import {
  answerKind,
  awayText,
  boldParts,
  buttonsOf,
  commandText,
  countdownText,
  filledSections,
  learn,
  lengthText,
  NOTHING_KNOWN,
  peopleText,
  phaseText,
  planOf,
  refusalText,
  resultText,
  serverTime,
  timeIn,
  timeLeft,
  type AdminUpdate
} from "../lib/update";
import { ARRIVED, BLOCKED, COUNTDOWN, FAILED, IDLE, NOW, OFF, QUIET, READY, result, ROLLING_BACK, STALLED, updateOf, waiting } from "./updateFixtures";

const MIN = 60_000;
const all = (view: AdminUpdate, now = NOW): string => Object.values(phaseText(view, now)).join(" | ");

describe("what the page knows", () => {
  it("only a 401 signs the admin out; a server that is not able to answer is away", () => {
    expect([200, 401, 403, 404, 409, 429, 500, 502, 503, 504].map(answerKind)).toEqual([
      "view",
      "signed_out",
      "refused",
      "refused",
      "refused",
      "refused",
      "away",
      "away",
      "away",
      "away"
    ]);
  });

  it("keeps the last view while the server is away, since the first time it did not answer", () => {
    const known = learn(NOTHING_KNOWN, { kind: "view", view: QUIET }, 100);
    expect(known).toEqual({ view: QUIET, at: 100, awaySince: null, refused: null });

    const away = learn(learn(known, { kind: "away" }, 3_100), { kind: "away" }, 6_100);
    expect(away).toEqual({ view: QUIET, at: 100, awaySince: 3_100, refused: null });

    expect(learn(learn(NOTHING_KNOWN, { kind: "away" }, 0), { kind: "away" }, 5).awaySince).toBe(0);
    expect(learn(away, { kind: "view", view: IDLE }, 9_000)).toEqual({ view: IDLE, at: 9_000, awaySince: null, refused: null });
  });

  it("a refusal is an answer: the server is there, and the next view clears it", () => {
    const away = learn(NOTHING_KNOWN, { kind: "away" }, 5);
    const refused = learn(away, { kind: "refused", error: "not_found" }, 9);
    expect(refused).toEqual({ view: null, at: 0, awaySince: null, refused: "not_found" });
    expect(learn(refused, { kind: "view", view: IDLE }, 10).refused).toBeNull();
    expect(learn(refused, { kind: "signed_out" }, 10)).toBe(refused);
  });

  it("reckons the server's time from its answer and the stopwatch", () => {
    expect(serverTime(IDLE, 1_000, 4_500)).toBe(NOW + 3_500);
    expect(serverTime(IDLE, 1_000, 800)).toBe(NOW);
  });
});

describe("numbers in words", () => {
  it.each([
    [0, "Nobody is in a game"],
    [1, "1 person is in a game"],
    [12, "12 people are in a game"]
  ])("%i people", (count, text) => expect(peopleText(count)).toBe(text));

  it("lengths in whole minutes, else in seconds", () => {
    expect([600_000, 120_000, 90_000, 15_400].map(lengthText)).toEqual(["10 min", "2 min", "90 s", "15 s"]);
  });

  it("a countdown shows 0:00 at its end and not before", () => {
    expect([600_000, 419_001, 60_000, 59_999, 9_000, 1, 0, -5].map(countdownText)).toEqual(["10:00", "7:00", "1:00", "1:00", "0:09", "0:01", "0:00", "0:00"]);
  });

  it("times as a clock in the given zone shows them", () => {
    expect(timeIn("Europe/Riga", Date.UTC(2026, 11, 22, 2))).toBe("2026-12-22 04:00");
    expect(timeIn("UTC", Date.UTC(2026, 11, 22, 2))).toBe("2026-12-22 02:00");
  });
});

describe("the phase in plain words", () => {
  it("off, and nothing waiting", () => {
    expect(phaseText(OFF, NOW).title).toBe("The update service is off");
    expect(all(OFF)).toContain("UPDATE_DIR is not set on this server");
    expect(all(IDLE)).toBe("Nothing is waiting | No release waits to be installed. | The next deploy puts one here. | calm");
  });

  it("a release taken out of the queue is gone at once, whatever the server's last round said", () => {
    expect(phaseText({ ...COUNTDOWN, pending: null }, NOW)).toEqual(phaseText(IDLE, NOW));
    expect(timeLeft({ ...COUNTDOWN, pending: null }, NOW)).toBeNull();
  });

  it("a release the server has not looked at yet", () => {
    expect(all(ARRIVED)).toBe("8.4 has just arrived | The server has not looked at it yet. | It does so within 5 seconds. | calm");
  });

  it("quiet: who is waited for, and when the waiting ends", () => {
    expect(phaseText(QUIET, NOW)).toEqual({
      title: "8.4 waits for a quiet moment",
      meaning: "3 people are in a game. Players are told nothing, and new games start as always.",
      next: "8.4 is installed as soon as nobody plays. If somebody still plays at 2026-12-22 04:00, everyone gets a 10 min countdown.",
      tone: "calm"
    });
  });

  it("blocked: the cup is waited for, and then what the release would have done without it", () => {
    expect(phaseText(BLOCKED, NOW)).toMatchObject({ title: "8.4 waits for the Weekly Challenge to end", tone: "busy" });
    expect(phaseText(BLOCKED, NOW).meaning).toContain("in check-in or running");
    expect(phaseText(BLOCKED, NOW).next).toBe(
      "Once it is over: 8.4 is installed as soon as nobody plays. If somebody still plays at 2026-12-22 04:00, everyone gets a 10 min countdown."
    );
    const overdue = "Once it is over: 8.4 is installed as soon as nobody plays. If somebody plays, everyone gets a 10 min countdown.";
    expect(phaseText(BLOCKED, BLOCKED.nightAt!).next).toBe(overdue);
    expect(phaseText({ ...BLOCKED, nightAt: null }, NOW).next).toBe(overdue);
    expect(phaseText({ ...BLOCKED, pending: waiting({ emergency: true }) }, NOW).next).toBe(
      "Once it is over: 8.4 is installed as soon as nobody plays. If somebody plays, everyone gets a 2 min countdown."
    );
  });

  it("countdown: what is left of it, and what happens to games at its end", () => {
    expect(phaseText(COUNTDOWN, NOW)).toEqual({
      title: "Everyone sees a countdown to 8.4",
      meaning: "No new game starts; the games that run can be finished.",
      next: "At zero the server restarts, or sooner if everybody has finished. Games still running when the server restarts, and rooms still waiting for players, are cancelled and their entry fees go back.",
      tone: "busy"
    });
    expect(phaseText({ ...COUNTDOWN, forced: true }, NOW).meaning).toBe("An admin pressed Install now. No new game starts; the games that run can be finished.");
    expect([NOW, NOW + 6 * MIN, NOW + 8 * MIN].map((now) => timeLeft(COUNTDOWN, now))).toEqual([7 * MIN, MIN, 0]);
    expect(timeLeft({ ...COUNTDOWN, deadline: null }, NOW)).toBeNull();
    expect(timeLeft(READY, NOW)).toBeNull();
  });

  it("ready and stalled", () => {
    expect(all(READY)).toContain("8.4 is being installed | The updater may restart the server at any moment. No new game starts. | This page loses the server");
    expect(phaseText(READY, NOW).tone).toBe("busy");
    expect(all(STALLED)).toContain("The updater did not come for 8.4 | The server was ready, but nothing restarted it. Games are allowed again. | Check the domino-updater service");
    expect(phaseText(STALLED, NOW).tone).toBe("alarm");
  });
});

describe("while the server is away", () => {
  it("it is restarting when a release waited or a rollback was asked for, and the page says which", () => {
    expect(awayText(READY, 4_000)).toMatchObject({ title: "Restarting", meaning: expect.stringContaining("to install 8.4") as string, tone: "busy" });
    expect(awayText(ROLLING_BACK, 4_000)).toMatchObject({ title: "Restarting", meaning: expect.stringContaining("to go back to the release before") as string });
  });

  it("otherwise nobody knows why, and the page does not pretend to", () => {
    for (const view of [null, IDLE, updateOf({ command: { id: "c", kind: "cancel", at: NOW } })]) {
      expect(awayText(view, 4_000)).toMatchObject({ title: "The server does not answer", tone: "busy" });
    }
    expect(awayText(IDLE, 4_000).meaning).toBe("It may be restarting, or this computer may be offline.");
    expect(awayText(IDLE, 4_000).next).toBe("This page keeps asking and goes on by itself. You stay signed in.");
  });

  it("longer than a restart and the way back take, it is an alarm", () => {
    expect(awayText(READY, 150_000).tone).toBe("busy");
    expect(awayText(READY, 150_001)).toMatchObject({ title: "The server has been away for too long", tone: "alarm" });
    expect(awayText(null, 150_001).next).toContain("Look at the domino-poker and domino-updater services");
    expect(awayText(null, 150_001).meaning).toContain("about a minute");
  });
});

describe("the updater's last work and the command it has", () => {
  it("installed, cancelled, and a cancel that found nothing", () => {
    expect(resultText(result(), IDLE)).toEqual({ text: "8.3 was installed at 2026-12-21 10:00.", reason: null, alarm: false });
    expect(resultText(result({ version: "8.4", outcome: "cancelled" }), IDLE)).toEqual({ text: "8.4 was cancelled at 2026-12-21 10:00 and not installed.", reason: null, alarm: false });
    expect(resultText(result({ outcome: "cancelled", reason: "nothing was waiting" }), IDLE)).toEqual({
      text: "Cancel was pressed, but it changed nothing (2026-12-21 10:00).",
      reason: "nothing was waiting",
      alarm: false
    });
  });

  it("a failed update says why, and that the release is out of the queue unless it was deployed again", () => {
    expect(resultText(FAILED.lastResult!, FAILED)).toEqual({
      text: "8.4 could not be installed (2026-12-21 19:59). It no longer waits: deploy again to try once more.",
      reason: "8.4: not up after 60 s, /health answers 500; 8.3 runs again",
      alarm: true
    });
    expect(resultText(FAILED.lastResult!, { ...FAILED, pending: waiting() }).text).toBe("8.4 could not be installed (2026-12-21 19:59). It waits for another try.");
    expect(resultText(FAILED.lastResult!, { ...FAILED, pending: waiting({ version: "8.5" }) }).text).toContain("It no longer waits");
  });

  it("a command that failed is not told as a failed update of the version that runs", () => {
    const reason = "8.4 is being put on, it is too late to cancel; a rollback is possible afterwards";
    expect(resultText(result({ outcome: "failed", reason }), IDLE)).toEqual({ text: "The updater could not do what was asked of it (2026-12-21 10:00).", reason, alarm: true });
  });

  it("a command waits for seconds, and then the updater is suspected", () => {
    expect(commandText(IDLE, NOW)).toBeNull();
    expect(commandText(ROLLING_BACK, NOW)).toEqual({ text: "Roll back was pressed. The updater carries it out within a few seconds.", reason: null, alarm: false });
    const cancelled = updateOf({ command: { id: "c", kind: "cancel", at: NOW } });
    expect(commandText(cancelled, NOW + 20_000)).toMatchObject({ text: expect.stringMatching(/^Cancel was pressed\. /u) as string, alarm: false });
    expect(commandText(cancelled, NOW + 20_001)).toEqual({
      text: "Cancel was pressed at 2026-12-21 20:00, and the updater has not reacted. Check the domino-updater service on the server.",
      reason: null,
      alarm: true
    });
  });
});

describe("the buttons", () => {
  const blocked = (view: AdminUpdate, now = NOW): (string | null)[] => {
    const { force, cancel, rollback } = buttonsOf(view, now);
    return [force.blocked, cancel.blocked, rollback.blocked];
  };

  it("say what they do, with the server's own numbers", () => {
    const labels = (view: AdminUpdate): string[] => Object.values(buttonsOf(view, NOW)).map((button) => button.label);
    expect(labels(QUIET)).toEqual(["Install now (2 min countdown)", "Cancel the waiting release", "Roll back to 8.2"]);
    expect(labels({ ...OFF, forceCountdownMs: 15_000 })).toEqual(["Install now (15 s countdown)", "Cancel the waiting release", "Roll back"]);
  });

  it("act when there is something to act on", () => {
    for (const view of [QUIET, BLOCKED, COUNTDOWN, STALLED, ARRIVED]) expect(blocked(view)).toEqual([null, null, null]);
    expect(blocked(IDLE)).toEqual(["Nothing is waiting.", "Nothing is waiting.", null]);
  });

  it("say why they do not act", () => {
    const off = "The update service is off.";
    expect(blocked(OFF)).toEqual([off, off, off]);
    const installing = "8.4 is being installed now.";
    expect(blocked(READY)).toEqual([installing, installing, installing]);
    expect(blocked({ ...READY, pending: null })).toEqual(["Nothing is waiting.", "Nothing is waiting.", null]);
    expect(blocked({ ...QUIET, previousVersion: null })).toEqual([null, null, "There is no earlier release to go back to."]);
    expect(blocked({ ...QUIET, pending: waiting({ version: "8.2" }) })).toEqual([null, null, "8.2 already waits to be installed."]);
    const waits = "The updater has not carried out the last command yet.";
    expect(blocked({ ...QUIET, command: ROLLING_BACK.command })).toEqual([null, waits, waits]);
  });

  it("the short countdown cannot be asked for once it is that short", () => {
    expect(blocked(COUNTDOWN, NOW + 5 * MIN - 1)[0]).toBeNull();
    expect(blocked(COUNTDOWN, NOW + 5 * MIN)[0]).toBe("The countdown is already that short.");
  });
});

describe("what a dialog says before a button acts", () => {
  const ENDS = "Games still running when the server restarts, and rooms still waiting for players, are cancelled and their entry fees go back.";

  it("install now: the countdown, the games, the way back", () => {
    expect(planOf("force", QUIET)).toEqual({
      title: "Install 8.4 now?",
      warning: null,
      body: [
        "3 people are in a game. Everyone sees a 2 min countdown, and no new game starts from then on.",
        ENDS,
        "It does not wait for a Weekly Challenge: one that is in check-in or running is interrupted.",
        "The game is away for about a minute. If 8.4 does not start, 8.3 is put back."
      ],
      confirm: "Install now",
      danger: true
    });
    expect(planOf("force", { ...QUIET, activeHumans: 0 }).body[0]).toBe("Nobody is in a game now, so the server restarts at once, without a countdown.");
    expect(planOf("force", COUNTDOWN).body[0]).toBe("The countdown everyone sees is cut to 2 min.");
  });

  it("install now over a running cup: a warning of its own, said once", () => {
    const plan = planOf("force", BLOCKED);
    expect(plan.warning).toBe(
      "A Weekly Challenge is in check-in or running, and this does not wait for it: its tables stop in the middle of a round and go on after the restart from their last finished round."
    );
    expect(plan.body.join(" ")).not.toContain("Weekly Challenge");
    expect(plan.body).toHaveLength(3);
  });

  it("cancel: players notice nothing, unless they see the countdown", () => {
    expect(planOf("cancel", QUIET)).toEqual({
      title: "Cancel 8.4?",
      warning: null,
      body: ["8.4 is not installed, and 8.3 goes on running.", "Players notice nothing, and no game is touched.", "To install 8.4 after all, deploy again."],
      confirm: "Cancel the release",
      danger: false
    });
    expect(planOf("cancel", COUNTDOWN).body[1]).toBe("The countdown players see goes away, and new games start again.");
  });

  it("roll back: where to, what is lost and what is not", () => {
    expect(planOf("rollback", { ...IDLE, activeHumans: 1 })).toEqual({
      title: "Roll back to 8.2?",
      warning: null,
      body: [
        "8.2 is installed again in place of 8.3, as an emergency.",
        "1 person is in a game. Everyone sees a 2 min countdown, and no new game starts from then on.",
        "If a Weekly Challenge is in check-in or running, 8.2 waits until it is over, unless you then press Install now.",
        ENDS,
        "Accounts, coins and results stay as they are. To get 8.3 back, deploy it again."
      ],
      confirm: "Roll back",
      danger: true
    });
    expect(planOf("rollback", QUIET).body[0]).toBe("8.2 is installed again in place of 8.3, as an emergency. 8.4, which waits now, is not installed.");
    expect(planOf("rollback", COUNTDOWN).body[1]).toBe("The countdown everyone sees goes on, and ends with 8.2.");
    expect(planOf("rollback", BLOCKED).body.slice(1, 3)).toEqual([
      "A Weekly Challenge is in check-in or running, so 8.2 waits until it is over, unless you then press Install now.",
      ENDS
    ]);
  });

  it("stays a sentence when the release is gone while the dialog is open", () => {
    expect(planOf("force", IDLE).title).toBe("Install the release now?");
    expect(planOf("cancel", IDLE).title).toBe("Cancel the release?");
    expect(planOf("rollback", OFF).title).toBe("Roll back to the release before?");
  });
});

describe("refusals and notes", () => {
  it("every code of the routes has its sentence, and another is shown as it is", () => {
    for (const code of ["nothing_waiting", "no_previous_release", "update_off", "csrf_failed", "not_found"]) expect(refusalText(code)).not.toContain(code);
    expect(refusalText("nothing_waiting")).toContain("Nothing is waiting any more");
    expect(refusalText("rate_limited")).toBe("Refused by the server: rate_limited.");
  });

  it("only sections with something in them, in their order", () => {
    expect(filledSections({ new: ["a"], fixes: [], changes: ["b", "c"] })).toEqual([
      { title: "New", entries: ["a"] },
      { title: "Changes", entries: ["b", "c"] }
    ]);
    expect(filledSections({ new: [], fixes: ["x"], changes: [] })).toEqual([{ title: "Fixes", entries: ["x"] }]);
  });

  it("bold is a part of its own, and other markup is text", () => {
    expect(boldParts("**Classic**: <b>four</b> **rooms**")).toEqual([
      { text: "Classic", bold: true },
      { text: ": <b>four</b> ", bold: false },
      { text: "rooms", bold: true }
    ]);
    expect(boldParts("plain")).toEqual([{ text: "plain", bold: false }]);
  });
});
