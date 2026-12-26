import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { UpdateView } from "../app/(panel)/update/UpdatePanels";
import { learn, NOTHING_KNOWN, type AdminUpdate, type Known } from "../lib/update";
import type { SessionState } from "../lib/updateSession";
import { BLOCKED, COUNTDOWN, FAILED, IDLE, OFF, QUIET, READY, result, ROLLING_BACK, updateOf, waiting, WITH_HISTORY } from "./updateFixtures";

/** The update page as the admin sees it: text without tags, and which buttons can be pressed. */

const textOf = (html: string): string =>
  html
    .replace(/<[^>]+>/gu, " ")
    .replace(/&#x27;/gu, "'")
    .replace(/&lt;/gu, "<")
    .replace(/&gt;/gu, ">")
    .replace(/\s+/gu, " ");

const AT = 50_000;
const knownOf = (view: AdminUpdate): Known => learn(NOTHING_KNOWN, { kind: "view", view }, AT);

const nothing = (): void => undefined;
const draw = (state: Partial<SessionState> & Pick<SessionState, "known">, passed = 0): string =>
  renderToStaticMarkup(<UpdateView state={{ asked: null, busy: false, error: null, ...state }} stopwatch={AT + passed} onOpen={nothing} onClose={nothing} onConfirm={nothing} />);

/** The page, `passed` ms after the answer it knows. */
function show(known: Known, passed = 0): { html: string; text: string; pressable: string[] } {
  const html = draw({ known }, passed);
  const pressable = [...html.matchAll(/<button([^>]*)>([^<]*)<\/button>/gu)].filter((match) => !match[1]!.includes("disabled")).map((match) => match[2]!);
  return { html, text: textOf(html), pressable };
}

describe("the update page", () => {
  it("nothing waiting: the version that runs, the last work, and only a rollback to press", () => {
    const { text, pressable } = show(knownOf(IDLE));
    expect(text).toContain("Nothing is waiting");
    expect(text).toContain("Running 8.3 Players Nobody is in a game Waiting nothing");
    expect(text).toContain("Last result 8.3 was installed at 2026-12-21 10:00.");
    expect(text).toContain("No release is on record yet.");
    expect(pressable).toEqual(["Roll back to 8.2"]);
  });

  it("a waiting release: version, when it was built, since when it waits, and whether it is an emergency", () => {
    const { text, pressable } = show(knownOf(QUIET));
    expect(text).toContain("Running 8.3 Players 3 people are in a game Waiting 8.4 Built 2026-12-21 19:40 Waiting since 2026-12-21 19:45");
    expect(text).not.toContain("Emergency");
    expect(pressable).toEqual(["Install now (2 min countdown)", "Cancel the waiting release", "Roll back to 8.2"]);
    expect(show(knownOf({ ...QUIET, pending: waiting({ emergency: true }) })).text).toContain("8.4 Emergency Built");
  });

  it("the countdown runs on by the server's clock between two answers", () => {
    expect(show(knownOf(COUNTDOWN)).text).toContain(" 7:00 ");
    expect(show(knownOf(COUNTDOWN), 61_000).text).toContain(" 5:59 ");
    expect(show(knownOf(COUNTDOWN), 999 * 60_000).text).toContain(" 0:00 ");
    expect(show(knownOf(QUIET)).html).not.toContain('role="timer"');
  });

  it("a button that cannot act says why", () => {
    const { text, pressable } = show(knownOf(OFF));
    expect(text).toContain("The update service is off UPDATE_DIR is not set");
    expect(text).toContain("Roll back The update service is off.");
    expect(pressable).toEqual([]);
  });

  it("a failure shows the updater's own reason, and a pressed command shows until it is carried out", () => {
    expect(show(knownOf(FAILED)).text).toContain("8.4 could not be installed (2026-12-21 19:59). It no longer waits: deploy again to try once more. 8.4: not up after 60 s, /health answers 500; 8.3 runs again");
    expect(show(knownOf(FAILED)).html).toContain('class="alert danger"');
    expect(show(knownOf(FAILED)).text).not.toContain("Last result");
    expect(show(knownOf(ROLLING_BACK)).text).toContain("Roll back was pressed. The updater carries it out");
    expect(show(knownOf(ROLLING_BACK), 60_000).text).toContain("the updater has not reacted");
    expect(show(knownOf({ ...IDLE, lastResult: null })).text).not.toContain("Last result");
    expect(show(knownOf(updateOf({ lastResult: result({ outcome: "cancelled", reason: "nothing was waiting" }) }))).text).toContain("changed nothing (2026-12-21 10:00). nothing was waiting");
  });

  it("while the server is away: restarting, no countdown and nothing to press, and what was known stays", () => {
    const away = learn(knownOf(COUNTDOWN), { kind: "away" }, AT + 3_000);
    const { text, html, pressable } = show(away, 4_000);
    expect(text).toContain("Restarting The server is away, most likely to install 8.4.");
    expect(text).toContain("You stay signed in.");
    expect(html).not.toContain('role="timer"');
    expect(text).toContain("Install now (2 min countdown) The server does not answer now.");
    expect(text).toContain("Running 8.3");
    expect(pressable).toEqual([]);
    expect(show(learn(knownOf(ROLLING_BACK), { kind: "away" }, AT), 60_000).text).not.toContain("has not reacted");
    expect(show(learn(knownOf(READY), { kind: "away" }, AT), 151_000).text).toContain("away for too long");
  });

  it("opened while the server is away it says so, and before the first answer it is loading", () => {
    expect(show(learn(NOTHING_KNOWN, { kind: "away" }, AT)).text).toContain("The server does not answer");
    expect(show(NOTHING_KNOWN).text).toContain("Loading…");
    expect(show(NOTHING_KNOWN).text).not.toContain("Times are");
  });

  it("a server that refuses is not shown with an old state beside it", () => {
    const { text } = show(learn(knownOf(QUIET), { kind: "refused", error: "not_found" }, AT));
    expect(text).toContain("The release that runs now does not have this page: it is older than the update page.");
    expect(text).not.toContain("Running");
  });

  it("the history: both kinds of notes apart, bold as bold, HTML as text, the newest open", () => {
    const [newest, older] = WITH_HISTORY.history;
    const { text, html } = show(knownOf({ ...WITH_HISTORY, history: [{ ...newest!, internal: { new: [], fixes: ["<b>x</b>"], changes: [] } }, older!] }));
    expect(text).toContain("8.3 Running 2026-12-21 10:00 For players New Classic Domino : rooms for four Fixes The chat no longer jumps Internal Fixes <b>x</b>");
    expect(text).toContain("8.2 2026-12-21 10:00 · came with 8.3 For players No notes. Internal No notes.");
    expect(html).toContain("<strong>Classic Domino</strong>: rooms for four");
    expect(html.match(/<details[^>]*>/gu)).toEqual(['<details class="release" open="">', '<details class="release">']);
  });
});

describe("the history after a rollback", () => {
  it("marks the release that runs, which is not the newest", () => {
    const { text } = show(knownOf({ ...WITH_HISTORY, version: "8.2" }));
    expect(text).toContain("8.2 Running 2026-12-21");
    expect(text).not.toContain("8.3 Running");
  });
});

describe("the dialog of a button", () => {
  it("is not there until a button is pressed, nor before anything is known", () => {
    expect(draw({ known: knownOf(QUIET) })).not.toContain('role="dialog"');
    expect(draw({ known: NOTHING_KNOWN, asked: "force" })).not.toContain('role="dialog"');
    expect(draw({ known: knownOf(QUIET), asked: "cancel" })).toContain("Cancel 8.4?");
  });

  it("sets the running cup apart as a warning, and asks for no note", () => {
    const html = draw({ known: knownOf(BLOCKED), asked: "force" });
    expect(html).toMatch(/<p class="alert danger">A Weekly Challenge is in check-in or running/u);
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain("disabled");
    expect(draw({ known: knownOf(QUIET), asked: "force" })).not.toContain("alert danger");
  });

  it("cannot be confirmed once the button cannot act any more, and says why, but can be closed", () => {
    const html = draw({ known: knownOf(READY), asked: "force" });
    expect(html).toContain('<p class="error">8.4 is being installed now.</p>');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Install now<\/button>/u);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Back<\/button>/u);
  });

  it("shows why the button did not work, and lets it be pressed again", () => {
    const html = draw({ known: knownOf(QUIET), asked: "force", error: "No answer." });
    expect(html).toContain('<p class="error">No answer.</p>');
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Install now<\/button>/u);
  });

  it("while it is busy neither button can be pressed", () => {
    const html = draw({ known: knownOf(QUIET), asked: "force", busy: true });
    expect(html.match(/<button[^>]*disabled=""[^>]*>(Back|Install now)<\/button>/gu)).toHaveLength(2);
  });
});
