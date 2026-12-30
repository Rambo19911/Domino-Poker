import {
  applyCommand,
  createPlayerSnapshot,
  createPublicSnapshot,
  type MultiplayerGameState
} from "@domino-poker/core/multiplayer";
import { describe, expect, it } from "vitest";

import type { SeatControl } from "../../src/cup/control.js";
import { tableServerMessageSchema } from "../../src/cup/protocol.js";
import { rankTable } from "../../src/cup/rank.js";
import { tieKey } from "../../src/cup/seed.js";
import { keyOf } from "./keys.js";
import {
  matchResult,
  publicTableView,
  seatTableView,
  type RoundRecord,
  type RoundSeat,
  type SeatAtTable,
  type TableKey,
  type TableMoment
} from "../../src/cup/table.js";

const SEED = Uint8Array.from({ length: 32 }, (_, i) => (i * 29 + 3) & 0xff);
const KEY: TableKey = { cupId: "cup-2026-W51", stage: 0, tableNo: 7 };
const IN_CONTROL: SeatControl = { control: "player", timeoutsInARow: 0 };
const PLAY: TableMoment = { kind: "play" };

const SEATS: readonly [SeatAtTable, SeatAtTable, SeatAtTable, SeatAtTable] = [
  { kind: "user", seat: 0, userId: "ann", publicKey: keyOf("ann"), displayName: "Ann", avatar: "avatar-03", control: IN_CONTROL, presence: "online" },
  { kind: "user", seat: 1, userId: "ben", publicKey: keyOf("ben"), displayName: "Ben", avatar: "custom:ben:17", control: { control: "autopilot" }, presence: "offline" },
  { kind: "user", seat: 2, userId: "cid", publicKey: keyOf("cid"), displayName: "Cid", avatar: "avatar-01", control: { control: "player", timeoutsInARow: 1 }, presence: "offline" },
  { kind: "filler", seat: 3 }
];

type Row = readonly [bid: number, tricksWon: number, points: number];

function round(no: number, dealAttempt: number, rows: readonly [Row, Row, Row, Row]): RoundRecord {
  const seat = ([bid, tricksWon, points]: Row): RoundSeat => ({ bid, tricksWon, points });
  return { round: no, dealAttempt, seats: [seat(rows[0]), seat(rows[1]), seat(rows[2]), seat(rows[3])] };
}

const ROUNDS: readonly RoundRecord[] = [
  round(1, 0, [[2, 2, 30], [1, 3, 15], [0, 0, 0], [3, 2, -5]]),
  round(2, 0, [[1, 0, -5], [2, 2, 30], [0, 1, 5], [4, 4, 60]]),
  round(3, 1, [[3, 3, 45], [1, 1, 15], [2, 3, 15], [0, 0, 0]])
];

function freshGame(): MultiplayerGameState {
  const created = applyCommand(undefined, {
    type: "CREATE_GAME",
    gameId: "cup-2026-W51:0:7",
    requestId: "create",
    seed: "table-view-seed",
    humanSeatIndices: [0, 1, 2],
    numberOfRounds: 3,
    turnDurationMs: 30_000
  });
  if (!created.nextState) {
    throw new Error("The game was not created.");
  }
  return created.nextState;
}

/** Every `{ side1, side2 }` anywhere in a value, as "a-b". */
function tilesIn(value: unknown): string[] {
  if (value === null || typeof value !== "object") {
    return [];
  }
  const fields = value as Record<string, unknown>;
  const own = typeof fields.side1 === "number" && typeof fields.side2 === "number" ? [`${fields.side1}-${fields.side2}`] : [];
  return [...own, ...Object.values(fields).flatMap(tilesIn)];
}

describe("matchResult: what a finished table reports", () => {
  const result = matchResult({ key: KEY, seats: SEATS, masterSeed: SEED, rounds: ROUNDS });

  it("carries the table's key and the rounds as they were played", () => {
    expect(result).toMatchObject(KEY);
    expect(result.rounds).toEqual(ROUNDS);
  });

  it("gives every seat its points over the match, its exact bids and its last round's points", () => {
    const scores = result.seats.map(({ seat, points, exactBids, lastRoundPoints }) => ({ seat, points, exactBids, lastRoundPoints }));

    expect(scores).toEqual([
      { seat: 0, points: 70, exactBids: 2, lastRoundPoints: 45 },
      { seat: 1, points: 60, exactBids: 2, lastRoundPoints: 15 },
      { seat: 2, points: 20, exactBids: 1, lastRoundPoints: 15 },
      { seat: 3, points: 55, exactBids: 2, lastRoundPoints: 0 }
    ]);
  });

  it("a person's seat carries the account and its tie key for this table; a bot's seat has neither", () => {
    expect(result.seats[0]).toEqual({
      kind: "user",
      seat: 0,
      userId: "ann",
      points: 70,
      exactBids: 2,
      lastRoundPoints: 45,
      tieKey: tieKey(SEED, KEY.stage, KEY.tableNo, keyOf("ann"))
    });
    expect(result.seats[3]).toEqual({ kind: "filler", seat: 3, points: 55, exactBids: 2, lastRoundPoints: 0 });
  });

  it("the ranking is rankTable's, so a bot is listed by its score and holds no place", () => {
    expect(result.ranking).toEqual(rankTable(result.seats));
    expect(result.ranking.map((seat) => (seat.kind === "user" ? `${seat.place}:${seat.userId}` : "bot"))).toEqual([
      "1:ann",
      "2:ben",
      "bot",
      "3:cid"
    ]);
  });

  it.each([1, 7, 20, 40])("counts over a match of %i rounds: nothing in it depends on the number of rounds", (count) => {
    // Seat 0 hits its bid in every round, seat 1 in every second one, seats 2 and 3 never.
    const rounds = Array.from({ length: count }, (_, index) =>
      round(index + 1, 0, [[1, 1, 10], [2, index % 2 === 0 ? 2 : 0, 5], [0, 1, index], [3, 0, -1]])
    );

    const long = matchResult({ key: KEY, seats: SEATS, masterSeed: SEED, rounds });

    expect(long.rounds).toHaveLength(count);
    expect(long.seats.map(({ points, exactBids, lastRoundPoints }) => [points, exactBids, lastRoundPoints])).toEqual([
      [10 * count, count, 10],
      [5 * count, Math.ceil(count / 2), 5],
      [(count * (count - 1)) / 2, 0, count - 1],
      [-count, 0, -1]
    ]);
    expect(long.ranking).toEqual(rankTable(long.seats));
  });

  it("a table that played no round has every seat on zero", () => {
    const empty = matchResult({ key: KEY, seats: SEATS, masterSeed: SEED, rounds: [] });

    expect(empty.seats.map(({ points, exactBids, lastRoundPoints }) => [points, exactBids, lastRoundPoints])).toEqual([
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0]
    ]);
  });
});

describe("what a person wears at a table", () => {
  const LOOK = { frame: "frame.brushed-steel", vault: "3".repeat(28) };
  const WORN: typeof SEATS = [{ ...SEATS[0], loadout: LOOK } as SeatAtTable, SEATS[1], SEATS[2], SEATS[3]];
  const snapshot = createPublicSnapshot(freshGame());

  it("is in the view of that person's seat, and a person whose look is not known has no such field", () => {
    const { seats } = publicTableView(KEY, WORN, snapshot, PLAY);
    expect(seats[0]).toMatchObject({ publicKey: keyOf("ann"), loadout: LOOK });
    expect(seats.map((seat) => "loadout" in seat)).toEqual([true, false, false, false]);
  });

  it("changes nothing else of the view", () => {
    const { seats, ...rest } = publicTableView(KEY, WORN, snapshot, PLAY);
    const bare = publicTableView(KEY, SEATS, snapshot, PLAY);
    expect({ ...rest, seats: [{ ...seats[0], loadout: undefined }, ...seats.slice(1)] }).toEqual(bare);
  });

  it("goes over the wire, and a broken look costs neither the message nor the rest of the look", () => {
    const sent = (loadout: unknown) => {
      const view = publicTableView(KEY, SEATS, snapshot, PLAY);
      const seats = [{ ...view.seats[0], loadout }, ...view.seats.slice(1)];
      const read = tableServerMessageSchema.parse({ type: "CUP_TABLE_PUBLIC", v: 1, serverNow: 1, events: [], view: { ...view, seats } });
      const first = read.type === "CUP_TABLE_PUBLIC" ? read.view.seats[0] : undefined;
      return first?.kind === "user" ? first.loadout : "no such seat";
    };
    expect(sent(LOOK)).toEqual(LOOK);
    expect(sent("nonsense")).toBeUndefined();
    expect(sent({ ...LOOK, frame: 7 })).toEqual({ vault: LOOK.vault });
  });

  it("a gift beside a seat goes over the wire, a bot's too, and one that cannot be read costs only itself", () => {
    const sent = (gift: unknown) => {
      const view = publicTableView(KEY, SEATS, snapshot, PLAY);
      const read = tableServerMessageSchema.parse({ type: "CUP_TABLE_PUBLIC", v: 1, serverNow: 1, events: [], view: { ...view, seats: view.seats.map((seat) => ({ ...seat, gift })) } });
      return read.type === "CUP_TABLE_PUBLIC" ? read.view.seats.map((seat) => seat.gift) : [];
    };
    const gift = { giftId: "gift.rose", count: 2 };
    expect(sent(gift)).toEqual([gift, gift, gift, gift]);
    expect(sent({ giftId: "gift.newer", count: 1 })).toEqual([undefined, undefined, undefined, undefined]);
  });
});

describe("publicTableView: what anyone may see of a table", () => {
  const state = freshGame();
  const view = publicTableView(KEY, SEATS, createPublicSnapshot(state), PLAY);

  it("names the table and shows each person's name, picture, control and presence", () => {
    expect(view).toMatchObject(KEY);
    expect(view.seats[0]).toEqual({
      kind: "user", seat: 0, publicKey: keyOf("ann"), displayName: "Ann", avatar: "avatar-03", control: "player", presence: "online",
      bid: -1, tricksWon: 0, points: 0, handCount: 7
    });
    expect(view.seats[1]).toMatchObject({ publicKey: keyOf("ben"), avatar: "custom:ben:17", control: "autopilot", presence: "offline" });
    expect(view.seats[2]).toMatchObject({ publicKey: keyOf("cid"), control: "player", presence: "offline" });
  });

  it("every seat shows its own bid, tricks, points and tile count, not another seat's", () => {
    const snapshot = createPublicSnapshot(state);
    const players = snapshot.players.map((player, seat) => ({
      ...player,
      bid: seat,
      tricksWon: seat + 1,
      totalScore: seat * 10,
      handCount: 7 - seat
    }));

    const seats = publicTableView(KEY, SEATS, { ...snapshot, players }, PLAY).seats;

    expect(seats.map((seat) => [seat.bid, seat.tricksWon, seat.points, seat.handCount])).toEqual([
      [0, 1, 0, 7],
      [1, 2, 10, 6],
      [2, 3, 20, 5],
      [3, 4, 30, 4]
    ]);
  });

  it("a bot's seat has no account, no control and no presence", () => {
    expect(view.seats[3]).toEqual({ kind: "filler", seat: 3, bid: -1, tricksWon: 0, points: 0, handCount: 7 });
  });

  it("shows the game by seat index, without the engine's own player rows or its game id", () => {
    expect(view.game).toMatchObject({ phase: "bidding", currentRound: 1, totalRounds: 3 });
    expect(view.game).not.toHaveProperty("players");
    expect(view.game).not.toHaveProperty("gameId");
    expect(JSON.stringify(view)).not.toContain(state.gameId);
  });

  it("holds no hand and none of the 28 tiles that are still hidden", () => {
    const json = JSON.stringify(view);
    const hidden = state.coreState.players.flatMap((player) => tilesIn(player.hand));

    expect(hidden).toHaveLength(28);
    expect(json).not.toContain('"hand"');
    expect(tilesIn(JSON.parse(json))).toEqual([]);
    expect(json).not.toContain(state.seed);
  });

  it("does not say how many timeouts a seat has behind it", () => {
    expect(JSON.stringify(view)).not.toContain("timeoutsInARow");
  });
});

describe("the move clock in the views: shown only while a player is waited for", () => {
  const state = freshGame();
  const DEADLINE = 1_234_567;
  /** The game with a turn open for `seat`. SEATS: 0 in control, 1 on autopilot, 2 in control after one timeout, 3 a bot. */
  const withTurnOf = <S extends object>(snapshot: S, seat: number): S => ({
    ...snapshot,
    currentPlayerIndex: seat,
    turnId: "turn-9",
    deadlineAt: DEADLINE
  });
  const publicWithTurnOf = (seat: number) => publicTableView(KEY, SEATS, withTurnOf(createPublicSnapshot(state), seat), PLAY);

  it.each([
    [0, "a seat under its player's control"],
    [2, "a player's seat with one timeout behind it"]
  ])("a turn of seat %i, %s, shows its deadline", (seat) => {
    expect(publicWithTurnOf(seat).game).toMatchObject({ currentPlayerIndex: seat, turnId: "turn-9", deadlineAt: DEADLINE });
  });

  it.each([
    [1, "a seat on autopilot"],
    [3, "a bot's seat"]
  ])("a turn of seat %i, %s, shows no deadline: nobody is waited for", (seat) => {
    const { game } = publicWithTurnOf(seat);

    expect(game).not.toHaveProperty("deadlineAt");
    expect(JSON.stringify(game)).not.toContain("deadlineAt");
    expect(game).toMatchObject({ currentPlayerIndex: seat, turnId: "turn-9" });
  });

  it("with no turn open there is no deadline", () => {
    expect(publicTableView(KEY, SEATS, createPublicSnapshot(state), PLAY).game.deadlineAt).toBeUndefined();
  });

  it("a seat's own view follows the same rule, whoever is looking", () => {
    const ann = (seat: number) => seatTableView(KEY, SEATS, withTurnOf(createPlayerSnapshot(state, "1"), seat), PLAY).game;
    const ben = (seat: number) => seatTableView(KEY, SEATS, withTurnOf(createPlayerSnapshot(state, "2"), seat), PLAY).game;

    expect(ann(0).deadlineAt).toBe(DEADLINE);
    expect(ben(0).deadlineAt).toBe(DEADLINE);
    expect(ann(2).deadlineAt).toBe(DEADLINE);
    for (const game of [ann(1), ben(1), ann(3), ben(3)]) {
      expect(game).not.toHaveProperty("deadlineAt");
      expect(game.turnId).toBe("turn-9");
    }
  });

  it("the same turn shows its deadline once its seat is back under its player's control", () => {
    const back: typeof SEATS = [SEATS[0], { ...SEATS[1], control: IN_CONTROL } as SeatAtTable, SEATS[2], SEATS[3]];

    const game = publicTableView(KEY, back, withTurnOf(createPublicSnapshot(state), 1), PLAY).game;

    expect(game.deadlineAt).toBe(DEADLINE);
  });
});

describe("the moment in the views", () => {
  const state = freshGame();
  const COUNTDOWN: TableMoment = { kind: "countdown", startsAt: 2_000_000 };
  const AFTER_THE_START: readonly TableMoment[] = [
    { kind: "dealing", until: 2_003_000 },
    PLAY,
    { kind: "round_result", round: 1 },
    { kind: "round_result", round: 1, until: 2_008_000 },
    { kind: "over" }
  ];

  it.each([COUNTDOWN, ...AFTER_THE_START])("both views say which moment the table is in: %j", (moment) => {
    expect(publicTableView(KEY, SEATS, createPublicSnapshot(state), moment).moment).toEqual(moment);
    expect(seatTableView(KEY, SEATS, createPlayerSnapshot(state, "2"), moment).moment).toEqual(moment);
  });

  it("during the countdown nobody holds a tile: no seat shows one, and no count of them", () => {
    const view = publicTableView(KEY, SEATS, createPublicSnapshot(state), COUNTDOWN);

    expect(view.seats.map((seat) => seat.handCount)).toEqual([0, 0, 0, 0]);
    expect(tilesIn(JSON.parse(JSON.stringify(view)))).toEqual([]);
  });

  it.each(["1", "2", "3"])("during the countdown player %s's own view holds an empty hand", (playerId) => {
    const view = seatTableView(KEY, SEATS, createPlayerSnapshot(state, playerId), COUNTDOWN);

    expect(view.you).toEqual({ seat: Number(playerId) - 1, hand: [] });
    expect(view.seats.map((seat) => seat.handCount)).toEqual([0, 0, 0, 0]);
    expect(tilesIn(JSON.parse(JSON.stringify(view)))).toEqual([]);
  });

  it("the countdown still shows who sits where, who deals and who bids first", () => {
    const view = publicTableView(KEY, SEATS, createPublicSnapshot(state), COUNTDOWN);
    const playing = publicTableView(KEY, SEATS, createPublicSnapshot(state), PLAY);

    expect(view.seats.map((seat) => ({ ...seat, handCount: 7 }))).toEqual(playing.seats);
    expect(view.game).toEqual(playing.game);
    expect(view.game.currentPlayerIndex).toBe((view.game.dealerIndex + 1) % 4);
  });

  it.each(AFTER_THE_START)("once the table has started the tiles are shown as the game holds them: %j", (moment) => {
    const view = seatTableView(KEY, SEATS, createPlayerSnapshot(state, "2"), moment);

    expect(view.seats.map((seat) => seat.handCount)).toEqual([7, 7, 7, 7]);
    expect(view.you.hand).toEqual(state.coreState.players[1]!.hand);
  });
});

describe("what a table tells beside its moment: rebuilt after a restart, paused while the server cannot save", () => {
  const state = freshGame();

  it("a table as it was drawn tells neither", () => {
    const view = publicTableView(KEY, SEATS, createPublicSnapshot(state), PLAY);
    expect(view).not.toHaveProperty("recovered");
    expect(view).not.toHaveProperty("paused");
  });

  it("a rebuilt table names the round it dealt anew, to every seat and to anyone who watches", () => {
    const notices = { recovered: { round: 4 } };
    expect(publicTableView(KEY, SEATS, createPublicSnapshot(state), PLAY, notices).recovered).toEqual({ round: 4 });
    expect(seatTableView(KEY, SEATS, createPlayerSnapshot(state, "2"), PLAY, notices).recovered).toEqual({ round: 4 });
  });

  it("a paused table says so, to every seat and to anyone who watches", () => {
    expect(seatTableView(KEY, SEATS, createPlayerSnapshot(state, "2"), PLAY, { paused: true }).paused).toBe(true);
    expect(publicTableView(KEY, SEATS, createPublicSnapshot(state), PLAY, { paused: true }).paused).toBe(true);
  });

  it("both go over the wire as they are", () => {
    const view = seatTableView(KEY, SEATS, createPlayerSnapshot(state, "2"), PLAY, { recovered: { round: 2 }, paused: true });
    const message = { type: "CUP_TABLE", v: 1, serverNow: 1, events: [], view };
    expect(tableServerMessageSchema.parse(JSON.parse(JSON.stringify(message)))).toEqual(JSON.parse(JSON.stringify(message)));
  });
});

describe("seatTableView: what one seat may see", () => {
  const state = freshGame();
  const view = seatTableView(KEY, SEATS, createPlayerSnapshot(state, "2"), PLAY);

  it("is the public view plus that seat's own hand", () => {
    const { you, ...rest } = view;

    expect(rest).toEqual(publicTableView(KEY, SEATS, createPublicSnapshot(state), PLAY));
    expect(you).toEqual({ seat: 1, hand: state.coreState.players[1]!.hand });
  });

  it("takes the seat from the snapshot's viewer, so a hand cannot carry another seat's number", () => {
    const third = seatTableView(KEY, SEATS, createPlayerSnapshot(state, "3"), PLAY);

    expect(third.you).toEqual({ seat: 2, hand: state.coreState.players[2]!.hand });
  });

  it("refuses a snapshot whose viewer is not at the table", () => {
    const stranger = { ...createPlayerSnapshot(state, "2"), viewerPlayerId: "9" };

    expect(() => seatTableView(KEY, SEATS, stranger, PLAY)).toThrow("not at the table");
  });

  it("holds none of the tiles of the other three seats", () => {
    const mine = tilesIn(state.coreState.players[1]!.hand);
    const others = state.coreState.players.filter((_, seat) => seat !== 1).flatMap((player) => tilesIn(player.hand));

    expect(tilesIn(JSON.parse(JSON.stringify(view))).sort()).toEqual([...mine].sort());
    expect(others).toHaveLength(21);
    expect(others.filter((tile) => mine.includes(tile))).toEqual([]);
  });
});

describe("Lightning in the views", () => {
  const [ann, ben, cid] = freshGame().coreState.players.map((player) => player.hand[0]!) as [Tile, Tile, Tile];
  /** Ann and Ben have a charged tile each, and one of Cid's tiles is face up. */
  const state: MultiplayerGameState = {
    ...freshGame(),
    lightning: {
      seed: "lightning-seed",
      charges: [
        { seat: 0, fromRound: 1, tile: ann },
        { seat: 1, fromRound: 1, tile: ben }
      ],
      revealed: [{ seat: 2, tile: cid }]
    }
  };

  it("the owner's view names their own charged tile, and nobody else's names it", () => {
    const seen = (playerId: string) => seatTableView(KEY, SEATS, createPlayerSnapshot(state, playerId), PLAY);

    expect(seen("1").you.chargedTile).toEqual(ann);
    expect(seen("2").you.chargedTile).toEqual(ben);
    expect(seen("3").you).not.toHaveProperty("chargedTile");
    for (const view of [seen("1"), seen("2"), seen("3")]) {
      expect(JSON.stringify({ ...view, you: undefined })).not.toMatch(/chargedTile|lightning/u);
    }
  });

  it("the public view shows the tile that is face up, and no charge", () => {
    const view = publicTableView(KEY, SEATS, createPublicSnapshot(state), PLAY);

    expect(view.game.revealed).toEqual([{ seat: 2, tile: cid }]);
    expect(tilesIn(view)).toEqual([`${cid.side1}-${cid.side2}`]);
    expect(JSON.stringify(view)).not.toMatch(/chargedTile|lightning/u);
  });

  it("during the countdown not even the owner is told that they have a charge", () => {
    const view = seatTableView(KEY, SEATS, createPlayerSnapshot(state, "1"), { kind: "countdown", startsAt: 5_000 });

    expect(view.you).toEqual({ seat: 0, hand: [] });
  });

  it("goes over the wire as it is, to a seat and to a watcher", () => {
    const seat = { type: "CUP_TABLE", v: 3, serverNow: 7, events: [], view: seatTableView(KEY, SEATS, createPlayerSnapshot(state, "1"), PLAY) };
    const watcher = { ...seat, type: "CUP_TABLE_PUBLIC", view: publicTableView(KEY, SEATS, createPublicSnapshot(state), PLAY) };

    expect(tableServerMessageSchema.parse(seat)).toEqual(seat);
    expect(tableServerMessageSchema.parse(watcher)).toEqual(watcher);
  });
});

describe("Crystal Eye in the views", () => {
  const fresh = freshGame();
  const [, ben, cid] = fresh.coreState.players.map((player) => player.hand[0]!) as [Tile, Tile, Tile];
  /** Ann and Cid are of one team, Ben of another. Ann has opened a tile of Ben's, and Ben one of Cid's. It is nobody's turn. */
  const state: MultiplayerGameState = {
    ...fresh,
    eye: {
      seed: "the-seed-of-the-backs",
      teams: [0, 1, 0, null],
      opened: [
        { round: 1, by: 0, target: 1, tile: ben },
        { round: 1, by: 1, target: 2, tile: cid }
      ]
    }
  };
  const seen = (playerId: string, moment = PLAY) => seatTableView(KEY, SEATS, createPlayerSnapshot(state, playerId), moment);
  const watched = publicTableView(KEY, SEATS, createPublicSnapshot(state), PLAY);
  const eyeOf = ({ you }: ReturnType<typeof seen>): unknown => ({ ...you, seat: undefined, hand: undefined });

  it("each seat is told what is its own, beside its hand: its team's open tiles, its own that were seen, and how its Eye stands", () => {
    expect(eyeOf(seen("1"))).toEqual({ eyeTiles: [{ seat: 1, tile: ben }], ownEye: "spent" });
    expect(eyeOf(seen("2"))).toEqual({ eyeTiles: [{ seat: 2, tile: cid }], ownEyed: [ben], ownEye: "spent" });
    expect(eyeOf(seen("3"))).toEqual({ eyeTiles: [{ seat: 1, tile: ben }], ownEyed: [cid], ownEye: "waiting" });
  });

  it("everybody else at the table and who watches gets counts only", () => {
    expect(watched.game.eyed).toEqual([0, 1, 1, 0]);
    expect(tilesIn(watched)).toEqual([]);
    for (const { you: _you, ...forAll } of [seen("1"), seen("2"), seen("3")]) {
      expect(forAll).toEqual(watched);
    }
    expect(JSON.stringify(watched)).not.toMatch(/eyeTiles|ownEye|seed/u);
  });

  it("a table where nobody has opened a tile says nothing to anybody but the owners of an Eye", () => {
    const unopened = { ...state, eye: { ...state.eye!, opened: [] } };
    expect(publicTableView(KEY, SEATS, createPublicSnapshot(unopened), PLAY)).toEqual(publicTableView(KEY, SEATS, createPublicSnapshot(fresh), PLAY));
    const without = { ...unopened, eye: { ...unopened.eye, teams: [0, null, null, null] as const } };
    expect(Object.keys(seatTableView(KEY, SEATS, createPlayerSnapshot(without, "2"), PLAY).you)).toEqual(["seat", "hand"]);
  });

  it("goes over the wire as it is, to a seat and to a watcher", () => {
    const seat = { type: "CUP_TABLE", v: 3, serverNow: 7, events: [], view: seen("2") };
    const watcher = { ...seat, type: "CUP_TABLE_PUBLIC", view: watched };

    expect(tableServerMessageSchema.parse(JSON.parse(JSON.stringify(seat)))).toEqual(seat);
    expect(tableServerMessageSchema.parse(JSON.parse(JSON.stringify(watcher)))).toEqual(watcher);
  });
});

type Tile = MultiplayerGameState["coreState"]["players"][number]["hand"][number];
