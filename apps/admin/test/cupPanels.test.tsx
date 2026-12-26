import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ConfirmDialog } from "../app/(panel)/ConfirmDialog";
import { CupOverviewView } from "../app/(panel)/cup/CupPanels";
import { actionPlan } from "../lib/cup";
import { cupOf, DONATED, DONATION_BACK, HALTED, NOW, overviewOf, REFUNDED, RUNNING, WAITING, WAITING_DONATION } from "./cupFixtures";

/**
 * The cup page as the admin sees it, rendered from the shapes the server sends
 * (the fixtures the server's contract test parses). Text is read without tags,
 * as the admin reads it.
 */

const textOf = (html: string): string =>
  html
    .replace(/<[^>]+>/gu, " ")
    .replace(/&#x27;|&#39;/gu, "'")
    .replace(/&quot;/gu, '"')
    .replace(/&amp;/gu, "&")
    .replace(/\s+/gu, " ");

const page = (...args: Parameters<typeof overviewOf>): { html: string; text: string } => {
  const html = renderToStaticMarkup(<CupOverviewView overview={overviewOf(...args)} onAction={() => undefined} />);
  return { html, text: textOf(html) };
};

const buttons = (html: string): string[] => [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/gu)].map((match) => match[1]!.trim());

describe("the cup page", () => {
  it("shows a cup in registration: field, pool, prizes, the seed still hidden, and only cancel", () => {
    const { html, text } = page([cupOf()]);

    expect(text).toContain("cup-2026-W51");
    expect(text).toContain("Registration");
    expect(text).toContain("2026-12-19T10:00 Europe/Riga · 3 entries · pool 260,000");
    expect(text).toMatch(/Entries 3 /u);
    expect(text).toContain("Prize pool 260,000");
    expect(text).toContain("130,000 · 65,000 · 39,000 · 26,000");
    expect(text).toContain("Seed hidden until the cup is over");
    expect(buttons(html)).toEqual(["Cancel cup"]);
  });

  it("flags the entries that share an address, with the address and the other account by name", () => {
    const { text } = page([cupOf()]);

    expect(text).toContain("Ann registered");
    expect(text).toContain("Shared IP 203.0.113.7 with Ben");
    expect(text).toContain("Shared IP 203.0.113.7 with Ann");
    expect(text).toContain("2 entries share an address with another entry. A flag only: nothing is done about it automatically.");
  });

  it("says when two accounts on one address were drawn to one table", () => {
    const { text } = page([RUNNING]);

    expect(text).toContain("Shared IP 203.0.113.7 with Ben, same table");
  });

  it("shows a running cup: its stages with tables done, and each live table with its round, paused or stuck", () => {
    const { text } = page([cupOf({ ...RUNNING, live: [...RUNNING.live, { stage: 0, tableNo: 3, moment: "round_result", round: 2, watchers: 1, paused: true, stalled: null }] })]);

    expect(text).toContain("Running");
    expect(text).toMatch(/Stage 0 heats 9 players 1 \/ 3 running/u);
    expect(text).toMatch(/Stage 1 win 4 players 0 \/ 1 pending/u);
    expect(text).toMatch(/Table 0\/1 play round 4 2 watching ok/u);
    expect(text).toMatch(/Table 0\/2 play round 3 0 watching stuck 12 s past its move_clock/u);
    expect(text).toMatch(/Table 0\/3 round_result round 2 1 watching paused: cannot save/u);
    expect(text).toContain(`Seed commitment ${RUNNING.seedCommitment}`);
  });

  it("shows a stopped cup with why, and offers resume and cancel", () => {
    const { html, text } = page([HALTED], { conductor: { owner: "other-server", here: false, aliveAt: NOW - 90_000, expiresAt: NOW - 75_000, outage: "paused" } });

    expect(text).toContain("Stopped by the server: stage 0: 9 entries play, its tables seat 8");
    expect(buttons(html)).toEqual(["Resume", "Cancel cup"]);
    expect(text).toContain("No heartbeat for over a minute: live tables are paused");
    expect(text).toContain("another server (other-server)");
    expect(text).toContain("90 s ago");
  });

  it("shows a settlement that waits, for whom, and offers retry; says why cancel does not apply", () => {
    const { html, text } = page([WAITING]);

    expect(text).toContain("Waiting for 1 fee held by a registration that stopped half way: Late (attempt 1, 20,000 coins).");
    expect(buttons(html)).toEqual(["Retry settlement"]);
    expect(text).toContain("Cancel does not apply: The final is over and the prizes are being paid now.");
  });

  it("shows a cup that is over: why it was cancelled, what went back, and its seed", () => {
    const { html, text } = page([REFUNDED]);

    expect(text).toContain("Refunded");
    expect(text).toContain("Cancelled by the admin");
    expect(text).toContain("Fees returned 60,000");
    expect(text).toContain(`Seed ${REFUNDED.seed}`);
    expect(buttons(html)).toEqual([]);
    // A cup that is over has nothing to cancel: no line says why not.
    expect(text).not.toContain("Cancel does not apply");
  });

  it("names the server's own cancel reasons", () => {
    expect(page([cupOf({ ...REFUNDED, cancelReason: "below_min_field" })]).text).toContain("Cancelled at its start: fewer than the smallest field checked in");
    expect(page([cupOf({ ...REFUNDED, cancelReason: "server_down" })]).text).toContain("Cancelled: no server could conduct it for too long");
  });

  it("shows the conductor and the cup log: counters and the last lines, the latest first", () => {
    const { text } = page([cupOf()], {
      journal: {
        since: NOW - 3_600_000,
        counts: { stop: 1, stall: 2, failure: 3, wait: 0, recovery: 1 },
        recent: [
          { at: NOW - 4_000, kind: "stall", line: "[cup] table cup-2026-W51/0/2: stuck 12 s past its move_clock, moved on", repeats: 1 },
          { at: NOW - 9_000, kind: "failure", line: "[cup] wake failed: Error 57P01", repeats: 37 }
        ]
      }
    });

    expect(text).toContain("Conductor Alive on this server");
    expect(text).toMatch(/Stops 1 Stuck tables 2 Failures 3 Waits 0 Recoveries 1/u);
    expect(text).toContain("since 2026-12-19 07:50:00 UTC");
    expect(text.indexOf("stuck 12 s past")).toBeLessThan(text.indexOf("wake failed"));
    expect(text).toContain("[cup] wake failed: Error 57P01 ×37");
    expect(text).not.toContain("moved on ×1");
  });

  it("says the outcome of an action inside the cup it was done to, beside its buttons, where the admin is looking", () => {
    const html = renderToStaticMarkup(
      <CupOverviewView overview={overviewOf([WAITING, REFUNDED])} notice={{ cupId: WAITING.id, ok: false, text: "Settlement tried again: it still waits." }} onAction={() => undefined} />
    );
    const text = textOf(html);

    const notice = text.indexOf("Settlement tried again: it still waits.");
    expect(notice).toBeGreaterThan(text.indexOf(WAITING.id));
    expect(notice).toBeLessThan(text.indexOf("Retry settlement"));
    expect(text.indexOf(REFUNDED.id)).toBeGreaterThan(notice);
  });

  it("opens the panel of an older cup an action was done to, so its outcome is seen", () => {
    const html = renderToStaticMarkup(
      <CupOverviewView overview={overviewOf([cupOf(), REFUNDED])} notice={{ cupId: REFUNDED.id, ok: true, text: "Cancelled." }} onAction={() => undefined} />
    );

    expect(html.match(/<details[^>]*open=""/gu)).toHaveLength(2);
    expect(renderToStaticMarkup(<CupOverviewView overview={overviewOf([cupOf(), REFUNDED])} onAction={() => undefined} />).match(/<details[^>]*open=""/gu)).toHaveLength(1);
  });

  it("shows who gave to a cup, how much, when and how it stands, and where the coins are", () => {
    const { html, text } = page([DONATED]);

    expect(text).toContain("Donated 350,000 (3 donations)");
    expect(text).toContain("Donated, in the pool 150,000");
    expect(text).toContain("Donated, burned 150,000");
    expect(text).toContain("Donated, returned 0");
    expect(text).toContain("Donations (3) Name Amount State Time");
    expect(text).toContain("Giver 250,000 confirmed 2026-12-19 07:10:00 UTC");
    expect(text).toContain("Late 50,000 pending");
    expect(html).toContain('href="/players/u-giver"');
  });

  it("of a cup nobody gave to says nothing of donations", () => {
    expect(page([cupOf()]).text).not.toMatch(/donat/iu);
  });

  it("shows a settlement that waits for a donation, by name and as an alarm", () => {
    const { html, text } = page([WAITING_DONATION]);

    expect(html).toContain('<div class="alert warn">Waiting for 1 donation');
    expect(text).toContain("Giver (50,000 coins)");
    expect(buttons(html)).toEqual(["Retry settlement"]);
  });

  it("shows a donation that went back, and gives no link to an account that is deleted", () => {
    const { html, text } = page([DONATION_BACK]);

    expect(text).toContain("Donated 50,000 (1 donation)");
    expect(text).toContain("Donated, returned 50,000");
    expect(html).toContain("<td>Former player</td>");
  });

  it("says when there is no cup and no conductor at all", () => {
    const { text } = page([], { conductor: { owner: null, here: false, aliveAt: null, expiresAt: null, outage: "too_long" } });

    expect(text).toContain("No server has conducted a cup yet.");
    expect(text).toContain("No cup yet.");
  });
});

describe("the confirm dialog", () => {
  const dialog = (plan: ReturnType<typeof actionPlan>, note: string): { html: string; text: string } => {
    const html = renderToStaticMarkup(<ConfirmDialog plan={plan} note={note} onNote={() => undefined} busy={false} error={null} onConfirm={() => undefined} onClose={() => undefined} />);
    return { html, text: textOf(html) };
  };

  it("says every line of the plan, asks for a note for a cancellation, and cannot be confirmed without one", () => {
    const plan = actionPlan(RUNNING, "cancel");
    const empty = dialog(plan, "");

    for (const line of plan.body) expect(empty.text).toContain(textOf(line));
    expect(empty.html).toContain("<textarea");
    expect(empty.html).toMatch(/<button[^>]*disabled=""[^>]*>Cancel the cup<\/button>/u);
    expect(dialog(plan, "a table was lost").html).not.toMatch(/<button[^>]*disabled=""[^>]*>Cancel the cup<\/button>/u);
  });

  it("asks no note to resume", () => {
    const { html } = dialog(actionPlan(HALTED, "resume"), "");

    expect(html).not.toContain("<textarea");
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Lift the stop<\/button>/u);
  });
});
