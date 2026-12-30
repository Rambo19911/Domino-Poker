import { CLASSIC_CONFIG } from "@domino-poker/core/classic";
import { describe, expect, it } from "vitest";

import { EMPTY_ROOMS, reduceRooms, type HeldRoom, type RoomsAction } from "../../../lib/classic/rooms/roomsState";
import { resultShown, roomPayout, roomPlaces, roomScene as sceneOf, seatLooks } from "../../../lib/classic/rooms/roomScene";
import type { TableScene } from "../../../lib/classic/scene";
import { isFives, type FivesScene } from "../../../lib/fives/scene";
import { bot, eventFrame, fivesEventFrame, fivesFrame, fivesMatchOver, fivesOut, fivesRoundOver, fivesTable, human, matchOverTable, outResult, playingTable, roomFrame, roundOverTable, stateFrame } from "./frames";

type Frame = Extract<RoomsAction, { type: "frame" }>["message"];
const WORDS = { bot: "AI" };
const PASS = CLASSIC_CONFIG.passPauseMs;

function roomScene(room: HeldRoom, now: number, words: { bot: string }): TableScene {
  const scene = sceneOf(room, room.table!, now, words);
  if (isFives(scene)) throw new Error("not a Classic table");
  return scene;
}

function fivesScene(room: HeldRoom, now = 10_000): FivesScene {
  const scene = sceneOf(room, room.table!, now, WORDS);
  if (!isFives(scene)) throw new Error("not a table of All Fives");
  return scene;
}

const seats = [human("Anna", { avatar: "avatar-03" }), human("Ben"), bot, { kind: "leaverBot" } as const] as const;

/** The room as the client holds it after these frames, each come at its own server time: this device's clock is the server's. */
function held(you: 0 | 1 | 2 | 3 | null, ...frames: Frame[]): HeldRoom {
  const actions: RoomsAction[] = [
    ...(you === null ? [{ type: "view", roomId: "room-1" } as const] : []),
    { type: "frame", message: roomFrame({ state: "PLAYING", seats: [...seats] }, you), now: 10_000 },
    ...frames.map((message): RoomsAction => ({ type: "frame", message, now: "serverNow" in message ? message.serverNow : 0 }))
  ];
  const room = actions.reduce(reduceRooms, EMPTY_ROOMS).room;
  if (room === null) throw new Error("no room");
  return room;
}

describe("who sits where", () => {
  it("names each seat as the room shows it: a person by name and picture (a guest by the default one, never an empty circle), a bot and a leaver's bot as AI and its seat", () => {
    const looks = seatLooks(held(0).view, null, WORDS);
    expect(looks.map((look) => look.person.name)).toEqual(["Anna", "Ben", "AI 3", "AI 4"]);
    expect(looks[0].person.avatarUrl).toBe("/assets/avatars/avatar-03.svg");
    expect(looks[1].person.avatarUrl).toBe("/assets/avatars/avatar-01.svg");
    expect(looks[2].person.avatarUrl).toBeNull();
    expect(looks.map((look) => look.person.title)).toEqual([null, null, null, null]);
  });

  it("hands on what each seat wears, a bot and a leaver's bot too, and nothing for one the server says nothing of", () => {
    const loadout = { frame: "frame.gold-casino" };
    const view = { ...held(0).view, seats: [human("Anna", { loadout }), human("Ben"), { ...bot, loadout: { back: "back.royal-velvet" } }, { kind: "leaverBot", loadout: { title: "title.high-roller" } }] as const };
    expect(seatLooks(view, null, WORDS).map((look) => look.person.loadout)).toEqual([loadout, undefined, { back: "back.royal-velvet" }, { title: "title.high-roller" }]);
    // An older server says nothing of a bot's.
    const older = { ...view, seats: [human("Anna"), human("Ben"), bot, { kind: "leaverBot" }] as const };
    expect(seatLooks(older, null, WORDS).map((look) => look.person.loadout)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("marks (A) on a person who is away, and on a seat the table plays for its person", () => {
    const view = { ...held(0).view, seats: [human("Anna", { away: true }), human("Ben"), bot, bot] as const };
    const looks = seatLooks(view, [false, true, false, false], WORDS);
    expect(looks.map((look) => look.auto)).toEqual([true, true, false, false]);
  });
});

describe("the table turned to the player", () => {
  it("puts the player's seat at the bottom, and the others after it clockwise", () => {
    const scene = roomScene(held(2, stateFrame(playingTable({ totals: [1, 2, 3, 4] }, { turn: 2 }), 2)), 0, WORDS);
    expect(scene.seats.map((look) => look.person.name)).toEqual(["AI 3", "AI 4", "Anna", "Ben"]);
    expect(scene.totals).toEqual([3, 4, 1, 2]);
    expect(scene.view.turn).toBe(0);
    expect(scene.self).toBe(true);
  });

  it("shows the player's own tiles and the others' as counts", () => {
    const scene = roomScene(held(1, stateFrame(playingTable({}, { handCounts: [5, 2, 7, 6], turn: 0 }), 1)), 0, WORDS);
    expect(scene.view.hands).toEqual([
      [
        { side1: 6, side2: 3 },
        { side1: 1, side2: 2 }
      ],
      7,
      6,
      5
    ]);
    expect(scene.view.open).toBe(false);
  });

  it.each([
    [null, [3, 0, undefined, 1]],
    [0, [3, 0, undefined, 1]],
    [2, [1, 2, undefined, 3]]
  ] as const)("says whose each tile of the line is as the table's seats run, seen from the room's seat %s; one the server says nothing of stays so", (you, owners) => {
    const line = {
      tiles: [{ left: 3, right: 6, seat: 3 }, { left: 6, right: 6, seat: 0 }, { left: 6, right: 1 }, { left: 1, right: 1, seat: 1 }],
      first: 1
    } as const;
    const played = roomScene(held(you, stateFrame(playingTable({}, { line }), you)), 0, WORDS).view;
    expect(played.line.map((tile) => tile.seat)).toEqual(owners);
    expect(played.line.map(({ left, right }) => `${left}-${right}`)).toEqual(["3-6", "6-6", "6-1", "1-1"]);
    // The same once the round is over and the hands are open.
    const over = roundOverTable({ phase: { kind: "roundOver", result: { ...outResult, line }, nextLead: 1 } });
    expect(roomScene(held(you, stateFrame(over, you)), 0, WORDS).view.line.map((tile) => tile.seat)).toEqual(owners);
  });

  it("shows a spectator seat 0 at the bottom, every hand face down, and never says you", () => {
    const { hand: _hand, ...noHand } = playingTable().phase as Extract<ReturnType<typeof playingTable>["phase"], { kind: "playing" }>;
    const scene = roomScene(held(null, stateFrame(playingTable({}, { ...noHand, handCounts: [3, 4, 5, 6] }), null)), 0, WORDS);
    expect(scene.view.hands).toEqual([3, 4, 5, 6]);
    expect(scene.self).toBe(false);
    expect(scene.hand.myTurn).toBe(false);
    expect(scene.seats[0].person.name).toBe("Anna");
  });

  it("shows a spectator each seat where the room has it: the turn and the clock on the room's own seat", () => {
    const { hand: _hand, ...noHand } = playingTable().phase as Extract<ReturnType<typeof playingTable>["phase"], { kind: "playing" }>;
    const scene = roomScene(held(null, stateFrame(playingTable({}, { ...noHand, turn: 1 }), null)), 10_000, WORDS);
    expect(scene.view.turn).toBe(1);
    expect(scene.clock).toEqual({ seat: 1, seconds: 20 });
  });
});

describe("the player's turn", () => {
  it("is the player's when the table says so and the clock is open: the tiles that fit are playable", () => {
    const scene = roomScene(held(0, stateFrame(playingTable())), 10_000, WORDS);
    expect(scene.hand.myTurn).toBe(true);
    expect(scene.hand.playable).toEqual([{ side1: 6, side2: 3 }]);
    expect(scene.clock).toEqual({ seat: 0, seconds: 20 });
    expect(roomScene(held(0, stateFrame(playingTable())), 21_500, WORDS).clock).toEqual({ seat: 0, seconds: 9 });
    expect(roomScene(held(0, stateFrame(playingTable())), 40_000, WORDS).clock).toEqual({ seat: 0, seconds: 0 });
  });

  it("is not the player's while a move is on its way, or on another seat's turn", () => {
    const sent = reduceRooms({ ...EMPTY_ROOMS, room: held(0, stateFrame(playingTable())) }, { type: "moved", turnId: 5 }).room!;
    expect(roomScene(sent, 10_000, WORDS).hand).toEqual({ playable: [], myTurn: false, picked: null });
    const theirs = roomScene(held(0, stateFrame(playingTable({}, { turn: 1 }))), 10_000, WORDS);
    expect(theirs.hand.myTurn).toBe(false);
    expect(theirs.clock).toEqual({ seat: 1, seconds: 20 });
  });

  it("shows no clock on a seat the server moves: a bot's, or one on autopilot", () => {
    expect(roomScene(held(0, stateFrame(playingTable({}, { turn: 2 }))), 10_000, WORDS).clock).toBeNull();
    expect(roomScene(held(0, stateFrame(playingTable({ autopilot: [false, true, false, false] }, { turn: 1 }))), 10_000, WORDS).clock).toBeNull();
  });

  it("counts the clock on the server's time when this device's clock is behind", () => {
    const room = held(0, stateFrame(playingTable()));
    const behind = { ...room, table: { ...room.table!, offset: 5_000 } };
    expect(roomScene(behind, 10_000, WORDS).clock).toEqual({ seat: 0, seconds: 15 });
  });

  it("holds the turn while a pass is on the screen, even with the server's clock already open", () => {
    const frame = eventFrame([{ type: "PASSED", seat: 1 }], playingTable({ turnClock: { opensAt: 10_000, endsAt: 30_000 } }), 0, 10_000);
    expect(roomScene(held(0, frame), 10_000, WORDS).hand.myTurn).toBe(false);
    expect(roomScene(held(0, frame), 10_000, WORDS).clock).toBeNull();
    expect(roomScene(held(0, frame), 10_000 + PASS, WORDS).hand.myTurn).toBe(true);
  });

  it("does not open the clock before the passes before it are shown", () => {
    const frame = eventFrame([{ type: "PASSED", seat: 1 }], playingTable({ turnClock: { opensAt: 10_000 + PASS, endsAt: 30_000 + PASS } }), 0, 10_000);
    expect(roomScene(held(0, frame), 10_000, WORDS).clock).toBeNull();
    expect(roomScene(held(0, frame), 10_000, WORDS).hand.myTurn).toBe(false);
    expect(roomScene(held(0, frame), 10_000 + PASS, WORDS).hand.myTurn).toBe(true);
  });
});

describe("passes and the round's result", () => {
  const events = [
    { type: "PLAYED", seat: 3, tile: { side1: 6, side2: 1 }, end: "right", source: "player" },
    { type: "PASSED", seat: 0 },
    { type: "PASSED", seat: 1 }
  ] as const;

  it("shows each pass in turn for its pause, over the seat that passed, with the line as played", () => {
    const room = held(0, eventFrame(events, playingTable({}, { turn: 2 }), 0, 50_000));
    expect(roomScene(room, 50_000, WORDS).view).toMatchObject({ passing: 0, turn: 0, open: false, last: 0 });
    expect(roomScene(room, 50_000 + PASS, WORDS).view).toMatchObject({ passing: 1, turn: 1 });
    expect(roomScene(room, 50_000 + 2 * PASS, WORDS).view).toMatchObject({ passing: null, turn: 2 });
  });

  const tiles = [{ left: 3, right: 6 }, { left: 6, right: 6 }, { left: 6, right: 1 }] as const;
  /** The three tiles, and any after them, on the table with the round's first tile at `first`. */
  const onLine = (first: number, more: readonly { left: 0 | 1 | 2 | 3 | 4 | 5 | 6; right: 0 | 1 | 2 | 3 | 4 | 5 | 6 }[] = []) => ({ line: { tiles: [...tiles, ...more], first } });
  const lineOf = (first: number, more: Parameters<typeof onLine>[1] = []) => playingTable({}, onLine(first, more));
  const put = (end: "left" | "right") => ({ type: "PLAYED", seat: 3, tile: { side1: 6, side2: 1 }, end, source: "player" }) as const;

  it("lights the tile just played at the end it went to", () => {
    const played = (end: "left" | "right") => roomScene(held(0, eventFrame([put(end)], lineOf(1))), 10_000, WORDS);
    expect(played("left").view.last).toBe(0);
    expect(played("right").view.last).toBe(2);
    // The one that ended the round is not lit, but the table still knows which it was.
    expect(roomScene(held(0, eventFrame([put("left")], roundOverTable())), 10_000, WORDS).view).toMatchObject({ last: null, newest: 0 });
  });

  it("draws the round's first tile where the server says it lies: the same for one who saw every tile go down and one who joined halfway", () => {
    const sawItAll = held(0, eventFrame([{ type: "ROUND_STARTED", round: 1, lead: 1 }, put("left")], lineOf(0)), eventFrame([put("left")], lineOf(2)));
    const joinedHalfway = held(null, stateFrame(lineOf(2), null));
    expect(roomScene(sawItAll, 10_000, WORDS).view.first).toBe(2);
    expect(roomScene(joinedHalfway, 10_000, WORDS).view.first).toBe(2);
    expect(roomScene(held(0, stateFrame(lineOf(0))), 10_000, WORDS).view.first).toBe(0);
  });

  it("draws a finished round's line from the first tile the server names", () => {
    const over = roundOverTable({ phase: { kind: "roundOver", result: { ...outResult, line: { tiles, first: 2 } }, nextLead: 1 } });
    expect(roomScene(held(0, stateFrame(over)), 10_000, WORDS).view).toMatchObject({ first: 2, line: tiles });
  });

  it("lights no tile for one who did not see it go down, and keeps a tile lit through a frame nothing was played in", () => {
    expect(roomScene(held(0, stateFrame(lineOf(1))), 10_000, WORDS).view.last).toBeNull();
    const seen = [eventFrame([put("right")], lineOf(1))];
    expect(roomScene(held(0, ...seen, stateFrame(lineOf(1)), stateFrame(playingTable({ autopilot: [false, true, false, false] }, onLine(1)))), 10_000, WORDS).view.last).toBe(2);
    // A frame was lost: the line has grown by a tile nobody here saw go down.
    expect(roomScene(held(0, ...seen, stateFrame(lineOf(1, [{ left: 1, right: 4 }]))), 10_000, WORDS).view.last).toBeNull();
  });

  it("lights no tile on a new round's line until one is played on it", () => {
    const next = playingTable({ round: 2 }, { line: { tiles: [], first: 0 } });
    const started = held(0, eventFrame([put("right")], lineOf(1)), eventFrame([{ type: "ROUND_STARTED", round: 2, lead: 0 }], next));
    expect(roomScene(started, 10_000, WORDS).view).toMatchObject({ last: null, first: 0, line: [] });
    // The same number of tiles lies in another round's line: the tile lit there is not lit here.
    const sameLength = held(0, eventFrame([put("right")], lineOf(1)), stateFrame(playingTable({ round: 2 }, onLine(1))));
    expect(roomScene(sameLength, 10_000, WORDS).view.last).toBeNull();
  });

  it("opens every hand once a round is over, and writes its result for the seats as turned", () => {
    const scene = roomScene(held(1, stateFrame(roundOverTable(), 1, 10_000)), 10_000, WORDS);
    expect(scene.view.open).toBe(true);
    expect(scene.view.ends).toBeNull();
    expect(scene.verdict).toMatchObject({ kind: "out", winner: 0, gain: 19 });
    expect(scene.onward).toEqual({ kind: "auto", seconds: 10 });
    expect(scene.lastRound).toBe(false);
    expect(scene.history).toEqual([{ round: 1, kind: "out", winner: 0, gain: 19 }]);
  });

  describe("of a blocked round", () => {
    const { hands, line } = outResult;
    const gains = [{ round: 1, kind: "out", seat: 3, gain: 30 }, { round: 2, kind: "blocked", seat: 1, gain: 19 }] as const;
    const over = roundOverTable({ round: 2, phase: { kind: "roundOver", result: { kind: "blocked", winner: 1, gain: 19, hands, line }, nextLead: 1 }, totals: [0, 19, 0, 30], gains });
    const passes = [{ type: "PASSED", seat: 2 }, { type: "PASSED", seat: 3 }] as const;
    const before = { totals: [0, 0, 0, 30], history: [{ round: 1 }], verdict: null, view: { open: false } };
    const after = { totals: [0, 19, 0, 30], history: [{ round: 1 }, { round: 2, kind: "blocked", winner: 1, gain: 19 }], verdict: { kind: "blocked", winner: 1, gain: 19 }, view: { open: true, passing: null } };

    it("tells the points and the round in the list with its result, once the last pass has been shown", () => {
      const room = held(0, eventFrame(passes, over, 0, 50_000));
      expect(roomScene(room, 50_000, WORDS)).toMatchObject(before);
      expect(roomScene(room, 50_000 + 2 * PASS - 1, WORDS)).toMatchObject(before);
      expect(roomScene(room, 50_000 + 2 * PASS, WORDS)).toMatchObject(after);
    });

    it("tells nothing either while the page's clock still stands before the message", () => {
      expect(roomScene(held(0, eventFrame(passes, over, 0, 50_000)), 49_800, WORDS)).toMatchObject(before);
      // With no passes there is nothing to wait for.
      expect(roomScene(held(0, eventFrame([{ type: "ROUND_ENDED", round: 2, result: { kind: "blocked", winner: 1, gain: 19, hands, line }, totals: [0, 19, 0, 30] }], over, 0, 50_000)), 49_800, WORDS)).toMatchObject(after);
    });

    it("tells all of it at once to who comes in the middle of the passes: the server names them to nobody then", () => {
      expect(roomScene(held(0, stateFrame(over, 0, 51_000)), 51_000, WORDS)).toMatchObject(after);
    });

    it("shows who only watches no face of the hand at the bottom before the hands open", () => {
      const room = held(null, eventFrame(passes, over, null, 50_000));
      expect(roomScene(room, 50_000, WORDS).view.hands[0]).toBe(1);
      expect(roomScene(room, 50_000 + 2 * PASS, WORDS).view.hands[0]).toEqual([{ side1: 1, side2: 2 }]);
    });
  });

  it("lists every finished round as the server says it ended, also the rounds played before the client came, the winners turned to the player", () => {
    const gains = [
      { round: 1, kind: "out", seat: 3, gain: 8 },
      { round: 2, kind: "blocked", seat: 1, gain: 21 },
      { round: 3, kind: "blockedTie", seat: null, gain: 0 }
    ] as const;
    const scene = roomScene(held(1, stateFrame(playingTable({ round: 4, gains }), 1)), 10_000, WORDS);
    expect(scene.history).toEqual([
      { round: 1, kind: "out", winner: 2, gain: 8 },
      { round: 2, kind: "blocked", winner: 0, gain: 21 },
      { round: 3, kind: "blockedTie" }
    ]);
  });

  it("shows the match's last round with the way on to its result", () => {
    const scene = roomScene(held(0, stateFrame(matchOverTable())), 10_000, WORDS);
    expect(scene.lastRound).toBe(true);
    expect(scene.verdict).toMatchObject({ winner: 1 });
  });
});

describe("the match's result", () => {
  it("lists the places with the seats turned to the player", () => {
    expect(roomPlaces(held(1, stateFrame(matchOverTable(), 1)))).toEqual([
      { place: 1, seat: 0, total: 119 },
      { place: 2, seat: 3, total: 40 },
      { place: 3, seat: 2, total: 30 },
      { place: 4, seat: 1, total: 10 }
    ]);
    expect(roomPlaces(held(1, stateFrame(playingTable(), 1)))).toBeNull();
  });

  it("tells what the server says each seat was paid, turned to the player as the places are, and the player's own coins", () => {
    const result = (you: 0 | 1 | 2 | 3 | null, payout: { shares: [number, number, number, number]; burned: number }) =>
      roomPayout(held(you, stateFrame(matchOverTable(), you), roomFrame({ state: "RESULT", decideBy: 40_000, entryFee: 50, seats: [...seats], payout }, you)));
    expect(result(1, { shares: [60, 140, 0, 0], burned: 0 })).toEqual({ coins: [140, 0, 0, 60], yours: 140, burned: 0 });
    expect(result(0, { shares: [60, 140, 0, 0], burned: 0 })).toEqual({ coins: [60, 140, 0, 0], yours: 60, burned: 0 });
    expect(result(3, { shares: [15, 0, 0, 0], burned: 35 })).toEqual({ coins: [0, 15, 0, 0], yours: 0, burned: 35 });
    expect(result(null, { shares: [15, 0, 0, 0], burned: 35 })).toEqual({ coins: [15, 0, 0, 0], yours: null, burned: 35 });
  });

  it("has no payout to tell of in a free room, or before the result", () => {
    expect(roomPayout(held(1, stateFrame(matchOverTable(), 1), roomFrame({ state: "RESULT", decideBy: 40_000, seats: [...seats] }, 1)))).toBeNull();
    expect(roomPayout(held(1, stateFrame(playingTable(), 1)))).toBeNull();
  });

  it("is shown once the last round's result has had its pause, or sooner when the player asks", () => {
    const room = held(0, eventFrame([{ type: "MATCH_ENDED", standings: [1, 0, 3, 2], totals: [40, 119, 10, 30] }], matchOverTable(), 0, 60_000));
    const result = { ...room, view: { ...room.view, state: "RESULT" as const } };
    expect(resultShown(result, 60_000)).toBe(false);
    expect(resultShown(result, 60_000 + CLASSIC_CONFIG.roundPauseMs)).toBe(true);
    expect(resultShown({ ...result, seenResult: true }, 60_000)).toBe(true);
    expect(resultShown({ ...room, seenResult: true }, 90_000)).toBe(false);
  });

  it("waits for the last passes before the result's pause, counted on the server's clock", () => {
    const events = [{ type: "PASSED", seat: 2 }, { type: "PASSED", seat: 3 }, { type: "MATCH_ENDED", standings: [1, 0, 3, 2], totals: [40, 119, 10, 30] }] as const;
    const room = held(0, eventFrame(events, matchOverTable(), 0, 60_000));
    const result = { ...room, view: { ...room.view, state: "RESULT" as const } };
    const shownAt = 60_000 + 2 * PASS + CLASSIC_CONFIG.roundPauseMs;
    expect(resultShown(result, shownAt - 1)).toBe(false);
    expect(resultShown(result, shownAt)).toBe(true);
    const behind = { ...result, table: { ...result.table!, offset: 5_000 } };
    expect(resultShown(behind, shownAt - 5_000)).toBe(true);
    expect(resultShown(behind, shownAt - 5_001)).toBe(false);
  });

  it("is not shown before the room has the match's last table", () => {
    const room = held(0, stateFrame(playingTable()));
    const result = { ...room, view: { ...room.view, state: "RESULT" as const } };
    expect(resultShown({ ...result, table: null }, 90_000)).toBe(false);
    expect(resultShown(result, 90_000)).toBe(false);
  });
});

describe("a table of All Fives", () => {
  it("has every tile on its arm in the order they were played, whose it is and the turn as the table's seats run", () => {
    const scene = fivesScene(held(2, fivesFrame(fivesTable({}, { turn: 2 }), 2)));
    expect(scene.view.laid.map(({ arm, near, far, seat }) => [arm, near, far, seat])).toEqual([[null, 5, 5, 1], ["left", 5, 1, 3], ["right", 5, 4, 0]]);
    expect(scene.view).toMatchObject({ turn: 0, passing: null, open: false });
    expect(scene.totals).toEqual([0, 10, 0, 0]);
    expect(scene.verdict).toBeNull();
  });

  it("lets the player play what fits an arm, the spinner's side arms too, and nothing on another's turn", () => {
    const hand = [{ side1: 3, side2: 5 }, { side1: 1, side2: 6 }, { side1: 2, side2: 3 }] as const;
    expect(fivesScene(held(0, fivesFrame(fivesTable({}, { hand })))).hand).toEqual({ playable: [hand[0], hand[1]], myTurn: true, picked: null });
    expect(fivesScene(held(0, fivesFrame(fivesTable({}, { hand, turn: 1 })))).hand).toEqual({ playable: [], myTurn: false, picked: null });
  });

  it("shows the last passes before the round's result, then the hands and the points as turned to the player", () => {
    const room = held(1, fivesEventFrame([{ type: "PASSED", seat: 0 }], fivesRoundOver(), 1, 50_000));
    const passing = fivesScene(room, 50_000);
    expect(passing.view).toMatchObject({ open: false, passing: 3, turn: 3 });
    expect(passing.verdict).toBeNull();
    const over = fivesScene(room, 50_000 + PASS);
    expect(over.view).toMatchObject({ open: true, passing: null, turn: null });
    expect(over.view.hands[0]).toEqual([]);
    expect(over.verdict).toMatchObject({ kind: "out", winner: 0, gain: 20, addends: [9, 7, 3] });
    expect(over.history).toEqual([{ round: 1, points: [20, 0, 10, 0], seat: 0 }]);
  });

  it("tells the points of the tile that blocked the round while the passes are shown, and those of the hands with the result", () => {
    const { hands, laid } = fivesOut;
    const over = { ...fivesRoundOver({ kind: "blocked", winner: 1, gain: 15, hands, laid }), totals: [0, 15, 5, 10] as const, gains: [{ round: 1, kind: "blocked", seat: 1, gain: 15, points: [0, 15, 5, 10] }] as const };
    const room = held(1, fivesEventFrame([{ type: "PASSED", seat: 3 }], over, 1, 50_000));
    expect(fivesScene(room, 50_000)).toMatchObject({ totals: [0, 5, 10, 0], history: [], verdict: null });
    expect(fivesScene(room, 50_000 + PASS)).toMatchObject({ totals: [15, 5, 10, 0], history: [{ round: 1, seat: 0 }], verdict: { kind: "blocked", gain: 15 } });
  });

  it("names nobody as the winner of a round whose lowest hand is shared", () => {
    const table = { ...fivesRoundOver({ kind: "blockedTie", hands: fivesOut.hands, laid: fivesOut.laid }), gains: [{ round: 1, kind: "blockedTie", seat: null, gain: 0, points: [0, 0, 0, 10] }] as const };
    const scene = fivesScene(held(1, fivesFrame(table, 1)));
    expect(scene.verdict).toMatchObject({ kind: "blockedTie" });
    expect(scene.history).toEqual([{ round: 1, points: [0, 0, 10, 0], seat: null }]);
  });

  it("ends the match on the play that reached the target, with its places", () => {
    const room = held(1, fivesFrame(fivesMatchOver(), 1));
    const scene = fivesScene(room);
    expect(scene.verdict).toMatchObject({ kind: "target", winner: 0, gain: 5, addends: [1, 4] });
    expect(scene.lastRound).toBe(true);
    expect(roomPlaces(room)?.map(({ seat, total }) => [seat, total])).toEqual([[0, 150], [3, 40], [2, 30], [1, 10]]);
  });
});
