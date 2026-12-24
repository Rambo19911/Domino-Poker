import { describe, expect, it } from "vitest";

import type { TableScene } from "../../../lib/classic/scene";
import { spStep, type SpAction, type SpMatch } from "../../../lib/classic/spMatch";
import { spScene } from "../../../lib/classic/spView";
import { TICK_MS } from "../../../lib/classic/rooms/useClassicRooms";
import { FIVES_HINTS, HINT_MS, HINT_SETTLE_MS, HINTS, hintPlace, openTutorial, tutorialStep, type Experience, type Tutorial, type TutorialEvent, type TutorialHint } from "../../../lib/classic/tutorial/hints";
import type { FivesScene } from "../../../lib/fives/scene";
import { blocking, goingOut, humanToPlay, tile } from "../fixtures";
import { fivesTurn, NOBODY_FITS } from "./fivesTable";

/**
 * The first game's hints, told by the scenes a real match gives: the fixtures'
 * matches stepped by the match's own step function and drawn by `spScene`.
 */

const ME = { name: "You", avatarUrl: null, title: null };
const play = (match: SpMatch, ...actions: SpAction[]) => actions.reduce(spStep, match);
/** The fixtures' matches are in round 3; `inRound` puts one in another round. */
const inRound = (match: SpMatch, round: number): SpMatch => ({ ...match, game: { ...match.game, round } });
const scene = (match: SpMatch, round = 1): TableScene => spScene(inRound(match, round), ME);

const table = (shown: TableScene | FivesScene | null, experience: Experience = "new"): TutorialEvent => ({ type: "table", scene: shown, experience });
const current = (tutorial: Tutorial): TutorialHint | null => (tutorial.status === "running" ? tutorial.current : null);
/** The table has drawn the tutorial's hint, as it does a moment after the hint is due. */
const drawn = (tutorial: Tutorial): Tutorial => {
  const hint = current(tutorial);
  return hint === null ? tutorial : tutorialStep(tutorial, { type: "drawn", hint });
};
/** A table's tutorial through these events, each hint drawn as it comes. */
const run = (...events: TutorialEvent[]): Tutorial => events.reduce((tutorial, event) => drawn(tutorialStep(tutorial, event)), openTutorial(false));
/** The same on a table that has not drawn anything yet: the hints' own code is still on its way. */
const runUndrawn = (...events: TutorialEvent[]): Tutorial => events.reduce(tutorialStep, openTutorial(false));

/** The player to play on the line 3-…-5, holding a tile that fits both ends. */
const myTurn = scene(humanToPlay());
/** The same turn with the tile that fits both ends picked: the table asks for its end. */
const choosing = scene(play(humanToPlay(), { type: "tap", tile: tile(3, 5) }));
/** The player has played 5-6, and AI 1 is to play. */
const afterMyTile = scene(play(humanToPlay(), { type: "tap", tile: tile(5, 6) }));
/** "Pass" is shown over the player. */
const passing = scene({ ...humanToPlay(), beat: { kind: "pass", seats: [0] } });
/** The player went out: the round's result is on the table. */
const wentOut = scene(play(goingOut([0, 0, 0, 0]), { type: "tap", tile: tile(5, 6) }));
/** The round was blocked and AI 1's hand was lowest. */
const blockedRound = scene(play(blocking([tile(2, 2)]), { type: "tap", tile: tile(0, 3) }, ...Array<SpAction>(4).fill({ type: "passShown" })));
/** The round was blocked and the lowest hand is shared: nobody won it. */
const blockedTie = scene(play(blocking([tile(2, 2), tile(2, 6)]), { type: "tap", tile: tile(0, 3) }, ...Array<SpAction>(4).fill({ type: "passShown" })));
/** The player to start a round: nothing lies on the table. */
const leading: TableScene = { ...myTurn, view: { ...myTurn.view, line: [], ends: null } };
/** A room's turn: the clock runs on the player's seat. */
const onTheClock: TableScene = { ...myTurn, clock: { seat: 0, seconds: 17 } };

describe("the fixtures are the moments they are named for", () => {
  it("draws each moment as the table would", () => {
    expect(myTurn.hand).toMatchObject({ myTurn: true, picked: null });
    expect(choosing.hand.picked).toEqual(tile(3, 5));
    expect(afterMyTile.hand.myTurn).toBe(false);
    expect(passing.view.passing).toBe(0);
    expect(wentOut.verdict?.kind).toBe("out");
    expect(blockedRound.verdict?.kind).toBe("blocked");
    expect(blockedTie.verdict?.kind).toBe("blockedTie");
  });
});

describe("the hint of the moment", () => {
  it("says which tiles can be played on the player's first turn with a line on the table", () => {
    expect(runUndrawn(table(myTurn))).toEqual({ status: "running", seen: [], current: "play" });
    expect(run(table(myTurn))).toEqual({ status: "running", seen: ["play"], current: "play" });
  });

  it("does not say a tile must match an end when the player starts a round on an empty table", () => {
    expect(current(run(table(leading)))).toBeNull();
  });

  it("explains the choice of an end the first time a picked tile fits both", () => {
    expect(current(run(table(choosing)))).toBe("chooseEnd");
  });

  it("explains a pass the first time the player's turn is passed", () => {
    expect(current(run(table(passing)))).toBe("pass");
  });

  it("explains where the round's points come from when someone has gone out", () => {
    expect(current(run(table(wentOut)))).toBe("roundWon");
  });

  it("explains a blocked round, with a winner or without one", () => {
    expect(current(run(table(blockedRound)))).toBe("blocked");
    expect(current(run(table(blockedTie)))).toBe("blocked");
  });

  it("says what the match is played to once a second round is on, while the player waits", () => {
    expect(current(run(table(scene(play(humanToPlay(), { type: "tap", tile: tile(5, 6) }), 2))))).toBe("target");
    expect(current(run(table(afterMyTile)))).toBeNull();
  });

  it("explains the turn's clock where one runs on the player's seat: in a room, never against the computer", () => {
    const seenPlay = run(table(onTheClock), { type: "expire", hint: "play" });
    expect(current(seenPlay)).toBeNull();
    expect(current(tutorialStep(seenPlay, table(onTheClock)))).toBe("clock");
    const noClock = run(table(myTurn), { type: "expire", hint: "play" }, table(myTurn));
    expect(current(noClock)).toBeNull();
  });

  it("offers the hints of one moment in their order: how to play before the clock", () => {
    expect(current(run(table(onTheClock)))).toBe("play");
    expect(HINTS.indexOf("play")).toBeLessThan(HINTS.indexOf("clock"));
  });
});

describe("the hints of All Fives", () => {
  const PLAY: SpAction = { type: "tap", tile: tile(3, 5) };
  const fives = (setup: Parameters<typeof fivesTurn>[0], ...actions: SpAction[]): FivesScene => spScene(actions.reduce(spStep, fivesTurn(setup)), ME);
  const noScore = { hand: [tile(2, 6), tile(0, 0)] };
  /** The hint of the moment once these have been shown. */
  const after = (seen: readonly TutorialHint[], shown: TableScene | FivesScene) => current(tutorialStep({ status: "running", seen, current: null }, table(shown)));

  it("says what the points at a tile are on the first turn with a tile that scores, on an empty table too", () => {
    expect(current(run(table(fives({}))))).toBe("points");
    expect(current(run(table(fives({ hand: [tile(2, 3)], table: [] }))))).toBe("points");
  });

  it("says how the open ends score on a turn with a line, and in the turn's free time after the points at a tile", () => {
    expect(current(run(table(fives(noScore))))).toBe("ends");
    expect(current(run(table(fives({})), { type: "expire", hint: "points" }, table(fives({}))))).toBe("ends");
    expect(current(run(table(fives({ ...noScore, table: [] }))))).toBeNull();
  });

  it("explains the choice of an end in place of the hint on the table when a picked tile fits several", () => {
    const setup = { hand: [tile(2, 5), tile(0, 0)] };
    const choice = table(fives(setup, { type: "tap", tile: tile(2, 5) }));
    expect(run(table(fives(setup)), choice)).toEqual({ status: "running", seen: ["points", "chooseEnd"], current: "chooseEnd" });
    expect(current(run(table(fives(setup)), { type: "expire", hint: "points" }, table(fives(setup)), choice))).toBe("chooseEnd");
  });

  it("tells of the two more arms the moment the spinner has both sides, and not before", () => {
    const waiting = fives({}, PLAY);
    expect(waiting.hand.myTurn).toBe(false);
    expect(current(run(table(fives({})), table(waiting)))).toBe("spinner");
    expect(after(["points", "ends"], fives({}))).toBeNull();
  });

  it("has the result's hint for a round somebody went out of or nobody could play in, and none for a target reached", () => {
    const out = fives({ hand: [tile(3, 5)] }, PLAY);
    const blocked = fives({ bots: NOBODY_FITS, hand: [tile(3, 5), tile(6, 6)] }, PLAY, ...Array<SpAction>(4).fill({ type: "passShown" }));
    const reached = fives({ totals: [145, 0, 0, 0] }, PLAY);
    expect([out, blocked, reached].map((scene) => scene.verdict?.kind)).toEqual(["out", "blocked", "target"]);
    expect([out, blocked, reached].map((scene) => current(run(table(scene))))).toEqual(["roundWon", "blocked", null]);
  });

  it("has Classic's for the clock, a pass and the match's points", () => {
    const seen = ["points", "ends", "spinner"] as const;
    expect(after(seen, { ...fives({}), clock: { seat: 0, seconds: 17 } })).toBe("clock");
    expect(after(seen, spScene({ ...fivesTurn(), beat: { kind: "pass", seats: [0] } }, ME))).toBe("pass");
    expect(after(seen, fives({ round: 2 }, PLAY))).toBe("target");
  });

  it("are not in a match of Classic, and Classic's hint on playing is not in one of All Fives", () => {
    for (const shown of [myTurn, choosing, afterMyTile, passing, wentOut, blockedRound, leading, onTheClock]) expect(after(HINTS, shown)).toBeNull();
    for (const shown of [fives({}), fives(noScore), fives({}, PLAY)]) expect(after(FIVES_HINTS, shown)).toBeNull();
  });
});

describe("a hint goes when its moment is over", () => {
  it("closes the hint on playing when the player has played, and never shows it again", () => {
    const played = run(table(myTurn), table(afterMyTile));
    expect(played).toEqual({ status: "running", seen: ["play"], current: null });
    expect(current(tutorialStep(played, table(myTurn)))).toBeNull();
  });

  it("gives way to the choice of an end when the player picks a tile that fits both, and does not come back", () => {
    const picked = run(table(myTurn), table(choosing));
    expect(picked).toEqual({ status: "running", seen: ["play", "chooseEnd"], current: "chooseEnd" });
    expect(tutorialStep(picked, table(myTurn))).toEqual({ status: "running", seen: ["play", "chooseEnd"], current: null });
  });

  it("keeps the hint on a pass while the others play, until the player's next turn", () => {
    const others = run(table(passing), table(afterMyTile));
    expect(current(others)).toBe("pass");
    expect(tutorialStep(others, table(afterMyTile))).toBe(others);
    // The next turn's own hint takes its place.
    expect(tutorialStep(others, table(myTurn))).toEqual({ status: "running", seen: ["pass"], current: "play" });
  });

  it("closes the hint on a pass when the round ends, for the result's own", () => {
    expect(runUndrawn(table(passing), { type: "drawn", hint: "pass" }, table(wentOut))).toEqual({ status: "running", seen: ["pass"], current: "roundWon" });
  });

  it("closes the result's hint when the next round is dealt", () => {
    const next = run(table(wentOut), table(scene(humanToPlay(), 2)));
    expect(current(next)).toBe("play");
    expect(current(tutorialStep(tutorialStep(next, table(afterMyTile)), table(wentOut)))).toBeNull();
  });

  it("keeps the hint on the match's points through the player's turn, until the round ends", () => {
    const waiting = scene(play(humanToPlay(), { type: "tap", tile: tile(5, 6) }), 2);
    const shown = run(table(myTurn), table(waiting));
    expect(current(shown)).toBe("target");
    expect(current(tutorialStep(shown, table(scene(humanToPlay(), 2))))).toBe("target");
    expect(current(tutorialStep(shown, table(wentOut)))).toBe("roundWon");
  });

  it("closes a hint whose time is up, and only that one", () => {
    const shown = run(table(myTurn));
    expect(tutorialStep(shown, { type: "expire", hint: "pass" })).toBe(shown);
    expect(tutorialStep(shown, { type: "expire", hint: "play" })).toEqual({ status: "running", seen: ["play"], current: null });
  });

  it("shows one hint at a time: the next one waits for the table to be free", () => {
    const busy = run(table(passing), table(scene(play(humanToPlay(), { type: "tap", tile: tile(5, 6) }), 2)));
    expect(current(busy)).toBe("pass");
    const free = tutorialStep(busy, { type: "expire", hint: "pass" });
    expect(current(free)).toBeNull();
    expect(current(tutorialStep(free, table(scene(play(humanToPlay(), { type: "tap", tile: tile(5, 6) }), 2))))).toBe("target");
  });

  it("counts a hint as shown once the table has drawn it: one whose moment passed before that comes at its next moment", () => {
    // The hints' own code was still on its way when the player played.
    const missed = runUndrawn(table(myTurn), table(afterMyTile));
    expect(missed).toEqual({ status: "running", seen: [], current: null });
    expect(current(tutorialStep(missed, table(myTurn)))).toBe("play");
    // Drawn, it is shown for good, whenever its moment ends.
    expect(current(run(table(myTurn), table(afterMyTile), table(myTurn)))).toBeNull();
  });

  it("is told of a drawn hint once: the same word again, or of a hint that is not on the table, changes nothing", () => {
    const shown = run(table(myTurn));
    expect(tutorialStep(shown, { type: "drawn", hint: "play" })).toBe(shown);
    expect(tutorialStep(shown, { type: "drawn", hint: "pass" })).toBe(shown);
    expect(tutorialStep(openTutorial(false), { type: "drawn", hint: "play" })).toEqual({ status: "idle" });
  });

  it("changes nothing while the table shows the same moment", () => {
    const shown = run(table(myTurn));
    expect(tutorialStep(shown, table(myTurn))).toBe(shown);
  });
});

describe("the first match, and only it", () => {
  it("is over from the start in a browser that has been through a first match", () => {
    const used = openTutorial(true);
    expect(used).toEqual({ status: "over" });
    expect(tutorialStep(used, table(myTurn))).toBe(used);
  });

  it("waits, unused, while no match of the player's is on the table", () => {
    expect(run(table(null))).toEqual({ status: "idle" });
  });

  it("is not for one who watches a table, and is not used up by watching", () => {
    expect(run(table({ ...myTurn, self: false }))).toEqual({ status: "idle" });
  });

  it("is on from the match's first moment, hint or none", () => {
    expect(run(table(afterMyTile))).toEqual({ status: "running", seen: [], current: null });
  });

  it("ends for good when the match's result is shown", () => {
    const over = run(table(myTurn), table(null));
    expect(over).toEqual({ status: "over" });
    expect(tutorialStep(over, table(myTurn))).toBe(over);
  });

  it("ends for good when the player skips it", () => {
    const skipped = run(table(myTurn), { type: "skip" });
    expect(skipped).toEqual({ status: "over" });
    expect(tutorialStep(skipped, table(wentOut))).toBe(skipped);
    expect(tutorialStep(skipped, { type: "expire", hint: "play" })).toBe(skipped);
  });
});

describe("an account that has played before", () => {
  it("shows nothing and starts nothing while the account's games are being asked for", () => {
    expect(run(table(myTurn, "asking"))).toEqual({ status: "idle" });
  });

  it("starts with the hint of the moment once the account turns out to be new", () => {
    expect(current(run(table(myTurn, "asking"), table(myTurn, "new")))).toBe("play");
  });

  it("never runs for an account with Classic games, and stops at once if the answer came late", () => {
    expect(run(table(myTurn, "asking"), table(myTurn, "played"))).toEqual({ status: "over" });
    expect(run(table(myTurn, "new"), table(myTurn, "played"))).toEqual({ status: "over" });
    expect(run(table(null, "played"))).toEqual({ status: "over" });
  });
});

describe("where a hint stands", () => {
  it("is beside the hand while the round is played and beside the result while that is shown", () => {
    expect(hintPlace(myTurn)).toBe("play");
    expect(hintPlace(wentOut)).toBe("result");
    expect(hintPlace(blockedTie)).toBe("result");
  });
});

describe("a hint's times", () => {
  it("lets a moment stand longer than a tick of a room table's clock before the hint is drawn, and far shorter than the hint stays", () => {
    // Between two such ticks a room's table shows a round's result before the round's last passes: no moment of a hint.
    expect(HINT_SETTLE_MS).toBeGreaterThan(TICK_MS);
    expect(HINT_SETTLE_MS).toBeLessThanOrEqual(HINT_MS / 10);
  });
});
