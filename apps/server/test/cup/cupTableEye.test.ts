import { openTile, type EyedTile, type GameState } from "@domino-poker/core";
import { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { isOver, NetWorld, type Client, type PublicMessage, type TableMessage } from "./netWorld.js";
import { lookAtEverything, nameOf, namesIn } from "./secrecy.js";
import { FOUR, hex, MOVE_CLOCK, SEED, TIMED_OUT, type TableOptions } from "./tableWorld.js";

/**
 * Crystal Eye at a table of the cup, behind the real gateway: a press goes in,
 * each seat is told only what is its own, and who watches gets counts. It comes
 * back with every round, also with one that is dealt anew after a crash.
 */

type You = TableMessage["view"]["you"];
type Tile = You["hand"][number];

/** Ann and Cid are of one team, Ben of another, and Dan plays without the Eye. */
const TEAMS = [0, 1, 0, null] as const;

const EYE_FIELDS = ["eyeTiles", "ownEyed", "ownEye"] as const;
/** What the last message says of the Eye: to the seat itself, and to everybody. */
function seen(client: Client): Partial<You> & Pick<TableMessage["view"]["game"], "eyed"> {
  const { you, game } = client.table()!.view;
  const own = Object.fromEntries(Object.entries(you).filter(([field]) => (EYE_FIELDS as readonly string[]).includes(field)));
  return { ...(game.eyed === undefined ? {} : { eyed: game.eyed }), ...own };
}

class EyeTable {
  readonly world = new NetWorld();
  players: Client[] = [];
  watcher!: Client;
  key!: cup.TableKey;

  /** A table of these four with a watcher, up to its first deal. */
  static async open(options: TableOptions = { eyeTeams: TEAMS }): Promise<EyeTable> {
    const table = new EyeTable();
    await table.comeIn();
    table.key = table.world.open(options);
    table.watcher.watch(table.key);
    return table;
  }

  async comeIn(): Promise<void> {
    this.players = await this.world.connectAll(FOUR);
    this.watcher = await this.world.connect("eve");
  }

  /** The process dies with every connection, and the next one opens the table again: from the last checkpoint, if there is one. */
  async crash(options: TableOptions = { eyeTeams: TEAMS }): Promise<void> {
    const { world } = this;
    const dealAttempt = (world.inputs.at(-1)!.dealAttempt ?? 0) + 1;
    const checkpoint = world.sink.checkpoints.at(-1);
    world.tables.dispose(this.key);
    [...this.players, this.watcher].forEach((client) => client.drop());
    if (checkpoint === undefined) {
      world.open({ ...options, dealAttempt }, { openedBefore: true });
    } else {
      world.restore(checkpoint, { ...options, dealAttempt });
    }
    await this.comeIn();
    this.watcher.watch(this.key);
  }

  at(seat: number): Client {
    return this.players[seat]!;
  }

  get view(): TableMessage["view"] {
    return this.at(0).table()!.view;
  }

  get hands(): readonly (readonly Tile[])[] {
    return this.players.map((client) => client.table()!.view.you.hand);
  }

  /** The four play on until the turn of `seat` is open, in `round` if one is named. */
  turnOf(seat: number, round = this.view.game.currentRound): void {
    const isThere = (): boolean => this.view.game.currentRound === round && this.view.game.turnId !== undefined && this.view.game.currentPlayerIndex === seat;
    this.world.play(this.players, isThere);
  }

  press(seat: number, target: number, back = 0, requestId?: string): ReturnType<Client["openEye"]> {
    return this.at(seat).openEye(this.key, this.view.game.turnId ?? "none", target, back, requestId);
  }

  /** What each of the four, and then the watcher, was sent since this was last asked, without the answers to their own requests. */
  heard(): string[][] {
    const heard = [...this.players, this.watcher].map((client) => client.told(this.read.get(client) ?? 0));
    [...this.players, this.watcher].forEach((client) => this.read.set(client, client.frames.length));
    return heard;
  }
  private readonly read = new Map<Client, number>();
}

/** What a press opens as the game's own rule says it, with the hands and the seed as the server has them. */
function under(table: EyeTable, seat: number, target: number, back: number, opened: readonly EyedTile[] = []): EyedTile {
  const { game } = table.view;
  const { stage, tableNo } = table.key;
  const seed = cup.eyeSeed(SEED, stage, tableNo, table.world.inputs.at(-1)!.dealAttempt);
  const answer = openTile(
    { coreState: { ...game, players: table.hands.map((hand) => ({ hand })) } as unknown as GameState, lightning: { seed: "", charges: [], revealed: game.revealed ?? [] }, eye: { seed, teams: TEAMS, opened } },
    seat as cup.SeatNo,
    target as cup.SeatNo,
    back
  );
  if (!answer.ok) throw new Error(answer.reason);
  return answer.opened;
}

describe("a pressed back at a cup table", () => {
  it("is open to who pressed it and to their mate; its owner is told which it is, and everybody how many", async () => {
    const table = await EyeTable.open();
    table.turnOf(0);
    expect(table.players.map(seen)).toEqual([{ ownEye: "ready" }, { ownEye: "waiting" }, { ownEye: "waiting" }, {}]);
    const { tile } = under(table, 0, 1, 3);

    expect(table.press(0, 1, 3)).toMatchObject({ ok: true });

    const eyed = [0, 1, 0, 0];
    expect(table.at(1).table()!.view.you.hand).toContainEqual(tile);
    expect(table.players.map(seen)).toEqual([
      { eyed, eyeTiles: [{ seat: 1, tile }], ownEye: "spent" },
      { eyed, ownEyed: [tile], ownEye: "waiting" },
      { eyed, eyeTiles: [{ seat: 1, tile }], ownEye: "waiting" },
      { eyed }
    ]);
    const watched = table.watcher.watched()!;
    expect(watched.view.game.eyed).toEqual(eyed);
    expect(namesIn(watched)).toEqual([]);
  });

  it("is told by the views alone, once to each connection: no event, no number of one, and the turn goes on with its clock", async () => {
    const table = await EyeTable.open();
    table.turnOf(0);
    const { game } = table.view;
    const { v } = table.at(0).table()!;
    table.heard();

    table.press(0, 1);

    const heard = table.heard().map((frames) => frames.map((frame) => JSON.parse(frame) as TableMessage | PublicMessage));
    expect(heard.map((messages) => messages.map(({ type }) => type))).toEqual([["CUP_TABLE"], ["CUP_TABLE"], ["CUP_TABLE"], ["CUP_TABLE"], ["CUP_TABLE_PUBLIC"]]);
    for (const [message] of heard) {
      expect(message).toMatchObject({ v: v + 1, events: [], view: { moment: { kind: "play" } } });
      expect(message!.view.game).toEqual({ ...game, eyed: [0, 1, 0, 0] });
    }
    expect(table.at(0).act()).toBe(true);
    expect(table.at(0).table()!.events).toEqual([{ type: "bid", seat: 0, bid: 1 }]);
  });

  it("sent twice is one use: a copy is answered as the first was and nobody hears of it, a new one is refused", async () => {
    const table = await EyeTable.open();
    table.turnOf(1);
    expect(table.press(1, 0, 2, "the-same")).toEqual({ type: "CUP_TABLE_REPLY", requestId: "the-same", ok: true });
    const once = table.players.map(seen);
    table.heard();

    expect(table.press(1, 0, 2, "the-same")).toEqual({ type: "CUP_TABLE_REPLY", requestId: "the-same", ok: true });
    expect(table.press(1, 2)).toMatchObject({ ok: false, code: "eye_used" });

    expect(table.heard()).toEqual([[], [], [], [], []]);
    expect(table.players.map(seen)).toEqual(once);
  });

  it("is closed when its tile is played, and there is a new use in the next round", async () => {
    const table = await EyeTable.open();
    table.turnOf(0);
    table.press(0, 1);
    table.turnOf(0, 2);
    expect(table.players.map(seen)).toEqual([{ ownEye: "ready" }, { ownEye: "waiting" }, { ownEye: "waiting" }, {}]);
    expect(table.press(0, 3)).toMatchObject({ ok: true });
    expect(seen(table.at(3))).toEqual({ eyed: [0, 0, 0, 1], ownEyed: [expect.anything()] });
  });

  it("is a use for each player: two of one team open two, and a page that comes later has what is its own", async () => {
    const table = await EyeTable.open();
    table.turnOf(0);
    table.press(0, 1, 0);
    table.turnOf(2);
    // The back that is open already is no longer counted: the same number is another tile.
    table.press(2, 1, 0);
    const before = table.players.map(seen);
    expect(before[0]!.eyeTiles).toHaveLength(2);
    expect(before[0]!.eyeTiles).toEqual(before[2]!.eyeTiles);
    expect(before[1]!.ownEyed).toHaveLength(2);

    for (const [seat, userId] of FOUR.entries()) {
      expect(seen(await table.world.connect(userId))).toEqual(before[seat]);
    }
    const late = await table.world.connect("fay");
    late.watch(table.key);
    expect(late.watched()!.view).toEqual(table.watcher.watched()!.view);
  });
});

describe("a press the table refuses changes nothing, and only its sender hears of it", () => {
  /** `press` in the turn of Ann, at a table of which everybody has been told all there is. */
  const refused = async (press: (table: EyeTable) => { readonly ok: boolean; readonly code?: string }, before: (table: EyeTable) => void = (table) => table.turnOf(0)): Promise<string | undefined> => {
    const table = await EyeTable.open();
    before(table);
    const views = table.players.map((client) => client.table());
    table.heard();
    const answer = press(table);
    expect(answer.ok).toBe(false);
    expect(table.heard()).toEqual([[], [], [], [], []]);
    expect(table.players.map((client) => client.table())).toEqual(views);
    return answer.code;
  };

  it("in another's turn", async () => {
    expect(await refused((table) => table.press(1, 0))).toBe("CUP_TABLE_NOT_YOUR_TURN");
  });

  it("for a turn that is over", async () => {
    let turnId = "";
    const late = (table: EyeTable): void => {
      table.turnOf(0);
      turnId = table.view.game.turnId!;
      table.turnOf(1);
    };
    expect(await refused((table) => table.at(0).openEye(table.key, turnId, 1), late)).toBe("CUP_TABLE_TURN_PASSED");
  });

  it("after the clock ran out, in the instant before the server moves for the seat", async () => {
    const late = (table: EyeTable): void => {
      table.turnOf(0);
      table.world.clock.advance(MOVE_CLOCK + 0.5);
    };
    expect(await refused((table) => table.press(0, 1), late)).toBe("CUP_TABLE_TURN_PASSED");
  });

  it("while a deal is on show: no turn is open", async () => {
    expect(await refused((table) => table.press(0, 1), () => undefined)).toBe("CUP_TABLE_NOT_YOUR_TURN");
  });

  it("from a seat that plays without the Eye", async () => {
    expect(await refused((table) => table.press(3, 0), (table) => table.turnOf(3))).toBe("eye_not_owned");
  });

  it("for a back that is not there: the own hand has none", async () => {
    expect(await refused((table) => table.press(0, 0))).toBe("eye_no_such_back");
  });

  it("from who only watches", async () => {
    expect(await refused((table) => table.watcher.openEye(table.key, table.view.game.turnId!, 1))).toBe("CUP_TABLE_NOT_SEATED");
  });

  it("that makes no sense", async () => {
    expect(await refused((table) => table.press(0, 1, 7))).toBe("CUP_TABLE_BAD_REQUEST");
  });
});

describe("a press is no sign that somebody is there", () => {
  it("who only presses is played for as who does nothing: the seat goes over to the autopilot in the same instant", async () => {
    const controls = async (presses: boolean): Promise<string[]> => {
      const table = await EyeTable.open();
      const seen: string[] = [];
      for (const turn of [1, 2, 3]) {
        table.world.play(table.players.slice(1), () => table.view.game.turnId !== undefined && table.view.game.currentPlayerIndex === 0);
        if (presses) table.press(0, 1);
        const { control } = table.view.seats[0] as Extract<cup.SeatView, { kind: "user" }>;
        seen.push(`${turn} ${table.world.clock.now()} ${control}`);
        table.world.clock.advance(TIMED_OUT);
      }
      return seen;
    };
    const idle = await controls(false);
    expect(idle.map((line) => line.split(" ")[2])).toEqual(["player", "player", "autopilot"]);
    expect(await controls(true)).toEqual(idle);
  });

  it("a press at a seat the autopilot plays gives the seat back to nobody, and the autopilot moves when it would have", async () => {
    const table = await EyeTable.open();
    const { world } = table;
    const isAnnsTurn = (): boolean => table.view.game.turnId !== undefined && table.view.game.currentPlayerIndex === 0;
    for (const _twice of [1, 2]) {
      world.play(table.players.slice(1), isAnnsTurn);
      world.clock.advance(TIMED_OUT);
    }
    world.play(table.players.slice(1), isAnnsTurn);
    expect(table.view.seats[0]).toMatchObject({ control: "autopilot" });

    const movesAt = world.clock.nextFireAt()!;
    expect(table.press(0, 1)).toMatchObject({ ok: true });
    expect(table.view.seats[0]).toMatchObject({ control: "autopilot" });
    expect([isAnnsTurn(), world.clock.nextFireAt()]).toEqual([true, movesAt]);
    world.clock.advance(movesAt - world.clock.now());
    expect(isAnnsTurn()).toBe(false);
  });

  it("a whole match is the same with presses, without a press and without the Eye: every bid, tile, instant, point, checkpoint and place", async () => {
    const match = async (presses: boolean, options?: TableOptions) => {
      const table = await EyeTable.open(options);
      let pressed = 0;
      const isDone = (): boolean => {
        for (const [seat, client] of table.players.entries()) {
          if (presses && client.table()!.view.you.ownEye === "ready") {
            expect(table.press(seat, (seat + 1) % 4, 6 - client.table()!.view.game.completedTricks.length)).toMatchObject({ ok: true });
            pressed += 1;
          }
        }
        return isOver(table.at(0));
      };
      // Dan does nothing, so the clock and the autopilot are in it too.
      table.world.play(table.players.slice(0, 3), isDone);
      const played = table.watcher.publics().flatMap(({ events, serverNow }) => events.map((event) => ({ ...event, serverNow })));
      return { pressed, played, checkpoints: JSON.stringify(table.world.sink.checkpoints), result: JSON.stringify(table.world.sink.results) };
    };
    const pressed = await match(true);
    expect(pressed.pressed).toBe(9);
    expect(await match(false)).toEqual({ ...pressed, pressed: 0 });
    // What a table with the Eye writes down is, to the letter, what one without it does: the release before the Eye reads it as its own.
    expect(await match(true, {})).toEqual({ ...pressed, pressed: 0 });
    expect(pressed.checkpoints).not.toMatch(/eye|"seed"/iu);
    expect(pressed.checkpoints).not.toContain(hex(SEED));
  });
});

describe("a table that is opened again after a crash", () => {
  const closed = [{ ownEye: "ready" }, { ownEye: "waiting" }, { ownEye: "waiting" }, {}];

  it("after round 2: everybody has the Eye in round 3, who had used it too, and what was open is closed", async () => {
    const table = await EyeTable.open();
    table.turnOf(0, 1);
    table.press(0, 1);
    table.turnOf(0, 3);
    table.press(0, 1);
    const late = table.view.game.turnId!;

    await table.crash();

    expect(table.view).toMatchObject({ game: { currentRound: 3 }, moment: { kind: "dealing" }, recovered: { round: 3 } });
    expect(table.players.map(seen)).toEqual([{ ownEye: "waiting" }, { ownEye: "waiting" }, { ownEye: "waiting" }, {}]);
    expect(table.watcher.watched()!.view.game).not.toHaveProperty("eyed");
    table.turnOf(0, 3);
    expect(table.players.map(seen)).toEqual(closed);
    // A press that was on its way as the server went down.
    expect(table.at(0).openEye(table.key, late, 1)).toMatchObject({ ok: false, code: "CUP_TABLE_TURN_PASSED" });

    const { tile } = under(table, 0, 1, 2);
    expect(table.press(0, 1, 2)).toMatchObject({ ok: true });
    expect(seen(table.at(2))).toEqual({ eyed: [0, 1, 0, 0], eyeTiles: [{ seat: 1, tile }], ownEye: "waiting" });
    table.turnOf(1);
    expect(table.press(1, 0)).toMatchObject({ ok: true });
  });

  it("in round 1, before anything was saved: the same", async () => {
    const table = await EyeTable.open();
    table.turnOf(0);
    table.press(0, 1);

    await table.crash();

    expect(table.view).toMatchObject({ game: { currentRound: 1 }, recovered: { round: 1 } });
    table.turnOf(0);
    expect(table.players.map(seen)).toEqual(closed);
    const { tile } = under(table, 0, 1, 2);
    expect(table.press(0, 1, 2)).toMatchObject({ ok: true });
    expect(seen(table.at(1)).ownEyed).toEqual([tile]);
  });

  it.each([1, 2])("that a release before the Eye had opened, in round %i: it plays on, and nobody has it", async (round) => {
    const table = await EyeTable.open({});
    table.turnOf(0, round);

    await table.crash({});

    table.turnOf(0, round);
    expect(table.players.map(seen)).toEqual([{}, {}, {}, {}]);
    expect(table.press(0, 1)).toMatchObject({ ok: false, code: "eye_not_owned" });
    table.world.play(table.players, () => isOver(table.at(0)));
    expect(table.world.sink.results).toHaveLength(1);
  });
});

describe("what everybody at the table is sent, through whole matches", () => {
  it("in the countdown an owner is told of the Eye, and nobody of a tile", async () => {
    const table = await EyeTable.open({ eyeTeams: TEAMS, startsIn: 20_000 });
    expect(table.view.moment.kind).toBe("countdown");
    expect(table.players.map(seen)).toEqual([{ ownEye: "waiting" }, { ownEye: "waiting" }, { ownEye: "waiting" }, {}]);
    expect(table.press(0, 1)).toMatchObject({ ok: false, code: "CUP_TABLE_NOT_YOUR_TURN" });
    expect(lookAtEverything(table.world).withHiddenTiles).toBeGreaterThan(4);
  });

  it.each<[string, TableOptions]>([
    ["alone", { eyeTeams: TEAMS }],
    ["with Lightning beside it", { eyeTeams: TEAMS, lightningSeats: [0, 1, 2, 3] }]
  ])("%s: a press by each owner in every round, over a crash, and after every step each is told exactly what is theirs", async (_what, options) => {
    const table = await EyeTable.open(options);
    const names = (tiles: readonly Tile[]): string[] => tiles.map(nameOf).sort();
    let opened: EyedTile[] = [];
    let presses = 0;
    const looksRight = (): void => {
      const { currentRound, revealed = [], eyed = [0, 0, 0, 0] } = table.view.game;
      const faceUp = revealed.map(({ tile }) => nameOf(tile));
      const open = opened.filter(({ round, target, tile }) => round === currentRound && names(table.hands[target]!).includes(nameOf(tile)) && !faceUp.includes(nameOf(tile)));
      for (const [seat, client] of table.players.entries()) {
        const { you, game } = client.table()!.view;
        const team = TEAMS[seat as cup.SeatNo];
        const own = [...new Set(names(open.filter(({ target }) => target === seat).map(({ tile }) => tile)))];
        expect(names((you.eyeTiles ?? []).map(({ tile }) => tile))).toEqual(names(open.filter(({ by, target }) => team !== null && TEAMS[by] === team && target !== seat).map(({ tile }) => tile)));
        expect(names(you.ownEyed ?? [])).toEqual(own);
        expect(eyed[seat]).toBe(own.length);
        expect(game.eyed ?? [0, 0, 0, 0]).toEqual(eyed);
      }
      expect(table.watcher.watched()!.view.game).toEqual(table.view.game);
    };
    const isDone = (): boolean => {
      const seat = table.players.findIndex((client) => client.table()!.view.you.ownEye === "ready");
      // Some press while they bid, and others later in the round.
      if (seat >= 0 && table.view.game.completedTricks.length >= (presses % 3)) {
        presses += 1;
        const target = (seat + 1 + (presses % 3)) % 4;
        const next = under(table, seat, target, presses % 3, opened);
        expect(table.press(seat, target, presses % 3)).toMatchObject({ ok: true });
        opened.push(next);
      }
      looksRight();
      return isOver(table.at(0));
    };
    table.world.play(table.players, () => isDone() || (table.view.game.currentRound === 2 && opened.filter(({ round }) => round === 2).length === 2));
    await table.crash(options);
    opened = [];
    table.world.play(table.players, isDone);

    expect(presses).toBe(3 + 2 + 3 + 3);
    const looked = lookAtEverything(table.world);
    expect(looked.withHiddenTiles).toBeGreaterThan(800);
    expect(looked.toWatchers).toBeGreaterThan(150);
  });
});
