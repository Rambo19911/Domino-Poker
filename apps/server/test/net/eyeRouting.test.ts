import { openTile } from "@domino-poker/core";
import type { MultiplayerGameState, PlayerSnapshot } from "@domino-poker/core/multiplayer";
import type { ServerEvent } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { eyeOwners, eyeSeed, type EyeOwners } from "../../src/teams/eyeTeams.js";
import { FOUR } from "../cup/tableWorld.js";
import { flush, owning, ROOM_SEED, RoomWorld, type GameOptions } from "../lightning/wholeGames.js";

/** Crystal Eye in a room, behind the real gateway: a press goes in, and each of the four is told only what is theirs. */

type Player = Awaited<ReturnType<RoomWorld["connect"]>>;
type Snapshot = Extract<ServerEvent, { type: "STATE_SNAPSHOT" }>;

/** Names that would be found in any frame. */
const OWLS = "team-of-the-night-owls";
const LARKS = "team-of-the-day-larks";
/** Ann and Cid are of one team, Ben of another, and Dan plays without the Eye. */
const TEAMS: Readonly<Record<string, string>> = { ann: OWLS, ben: LARKS, cid: OWLS };

const having =
  (teams: Readonly<Record<string, string>>): EyeOwners =>
  async (userIds) =>
    new Map(userIds.flatMap((userId) => (teams[userId] === undefined ? [] : [[userId, teams[userId]] as const])));

const EYE_FIELDS = ["eyed", "eyeTiles", "ownEyed", "ownEye"] as const;
/** Only what a view says of the Eye. */
const eyeOf = (view: PlayerSnapshot): Partial<PlayerSnapshot> => Object.fromEntries(Object.entries(view).filter(([key]) => (EYE_FIELDS as readonly string[]).includes(key)));
const lastView = (player: Player): Snapshot => player.typed("STATE_SNAPSHOT").at(-1)!;
const seen = (player: Player): Partial<PlayerSnapshot> => eyeOf(lastView(player).snapshot);

let requests = 0;

class EyeRoom extends RoomWorld {
  players: Player[] = [];

  /** A game of these accounts, and bots in the other seats, up to the first turn. */
  static async open(options: GameOptions = { eye: having(TEAMS) }, names: readonly string[] = FOUR): Promise<EyeRoom> {
    const room = new EyeRoom(options);
    for (const name of names) room.players.push(await room.connect(name));
    await room.seat(room.players);
    await room.start(room.players[0]!);
    room.until((state) => state.currentTurn !== undefined);
    return room;
  }

  get game(): MultiplayerGameState {
    return this.state()!;
  }

  until(isThere: (state: MultiplayerGameState) => boolean): void {
    this.playOn(this.players, () => isThere(this.game));
  }

  /** `players` move, and for the others the clock does, until `isDone`, which is asked before each step. */
  playOn(players: readonly Player[], isDone: () => boolean = () => this.state() === undefined): void {
    for (let steps = 0; !isDone(); steps += 1) {
      if (steps > 1_000) throw new Error("It never came to that.");
      this.step(players);
    }
  }

  turnOf(seat: number): void {
    this.until(({ currentTurn }) => currentTurn?.playerId === String(seat + 1));
  }

  /** The press as a page sends it; `wrong` is laid over it. */
  press(seat: number, target: number, back = 0, wrong: Readonly<Record<string, unknown>> = {}): void {
    const turnId = this.game.currentTurn?.turnId ?? "none";
    this.say(this.players[seat]!, { type: "OPEN_EYE", requestId: `eye-${(requests += 1)}`, roomId: this.roomId, turnId, seat: target, back, ...wrong });
  }

  /** What each of the players was sent since this was last asked. */
  heard(): ServerEvent[][] {
    return this.players.map((player) => player.frames.splice(0).map((frame) => JSON.parse(frame) as ServerEvent));
  }

  /** The line of the player in `seat` is cut, `meanwhile` happens, and the page comes back. */
  async cut(seat: number, meanwhile: () => void = () => undefined): Promise<Player> {
    const { userId } = this.players[seat]!;
    this.gateway.close(this.players[seat]!);
    meanwhile();
    return (this.players[seat] = await this.connect(userId, true));
  }

  get opened(): NonNullable<MultiplayerGameState["eye"]>["opened"] {
    return this.game.eye!.opened;
  }
}

/** A game in which Ann, whose turn it is, has opened a tile of Ben's. */
async function annOpened(): Promise<{ readonly room: EyeRoom; readonly tile: PlayerSnapshot["hand"][number] }> {
  const room = await EyeRoom.open();
  room.turnOf(0);
  room.heard();
  room.press(0, 1, 3);
  return { room, tile: room.opened[0]!.tile };
}

describe("a pressed back", () => {
  it("is the one that is opened, whichever it is", async () => {
    const tiles: unknown[] = [];
    for (const [target, back] of [[1, 0], [1, 6], [2, 0], [3, 4]] as const) {
      const room = await EyeRoom.open();
      room.turnOf(0);
      const answer = openTile(room.game, 0, target, back);
      room.press(0, target, back);
      expect(room.opened).toEqual([answer.ok && answer.opened]);
      tiles.push(room.opened[0]!.tile);
    }
    expect(new Set(tiles.map((tile) => JSON.stringify(tile))).size).toBe(4);
  });

  it("is open to who pressed it and to their mate; its owner is told which it is, and everybody how many", async () => {
    const { room, tile } = await annOpened();
    const [ann, ben, cid, dan] = room.players as [Player, Player, Player, Player];
    const eyed = [0, 1, 0, 0];
    expect(room.game.coreState.players[1]!.hand).toContainEqual(tile);
    expect(seen(ann)).toEqual({ eyed, eyeTiles: [{ seat: 1, tile }], ownEye: "spent" });
    expect(seen(ben)).toEqual({ eyed, ownEyed: [tile], ownEye: "waiting" });
    expect(seen(cid)).toEqual({ eyed, eyeTiles: [{ seat: 1, tile }], ownEye: "waiting" });
    expect(seen(dan)).toEqual({ eyed });
  });

  it("is told by the views alone: no event, no number of one, and the turn goes on with its clock", async () => {
    const room = await EyeRoom.open();
    room.turnOf(0);
    const [turn, seq, written] = [room.game.currentTurn, room.rooms.getSeq(room.roomId), room.events.length];
    room.heard();
    room.press(0, 1);
    expect(room.heard().map((frames) => frames.map(({ type }) => type))).toEqual([["STATE_SNAPSHOT"], ["STATE_SNAPSHOT"], ["STATE_SNAPSHOT"], ["STATE_SNAPSHOT"]]);
    expect([room.game.currentTurn, room.rooms.getSeq(room.roomId), room.events.length]).toEqual([turn, seq, written]);
    room.step(room.players);
    expect(room.heard()[0]!.flatMap((frame) => (frame.type === "GAME_EVENT" ? [frame.event.type] : []))).toEqual(["BID_ACCEPTED"]);
  });

  it("sent twice is one use: the same request is answered with the view, a new one is refused", async () => {
    const { room } = await annOpened();
    const before = room.game;
    room.heard();
    const again = { requestId: "the-same" };
    room.turnOf(1);
    room.press(1, 0, 0, again);
    const once = room.game;
    room.heard();
    room.press(1, 0, 0, again);
    const [ann, ben, cid, dan] = room.heard();
    expect([ann, cid, dan]).toEqual([[], [], []]);
    expect(ben!.map(({ type }) => type)).toEqual(["STATE_SNAPSHOT"]);
    expect(eyeOf((ben![0] as Snapshot).snapshot)).toMatchObject({ eyeTiles: [{ seat: 0 }], ownEye: "spent" });
    expect(room.game).toBe(once);
    expect(once.eye!.opened).toHaveLength(before.eye!.opened.length + 1);

    room.press(1, 2);
    expect(room.heard()[1]).toMatchObject([{ type: "ERROR", code: "eye_used" }]);
    expect(room.game).toBe(once);
  });

  it("is there again in the next round", async () => {
    const { room } = await annOpened();
    room.until(({ coreState, currentTurn }) => coreState.currentRound === 2 && currentTurn?.playerId === "1");
    expect(seen(room.players[0]!)).toEqual({ ownEye: "ready" });
    room.press(0, 1);
    expect(room.opened.map(({ round, by }) => [round, by])).toEqual([[1, 0], [2, 0]]);
  });
});

describe("a press that is refused changes nothing, and only its sender hears of it", () => {
  const refused = async (press: (room: EyeRoom) => void, seat = 1, before: (room: EyeRoom) => void = (room) => room.turnOf(1)): Promise<unknown> => {
    const room = await EyeRoom.open();
    before(room);
    const { game } = room;
    room.heard();
    press(room);
    expect(room.game).toBe(game);
    const heard = room.heard();
    expect(heard.filter((_frames, at) => at !== seat)).toEqual([[], [], []]);
    expect(heard[seat]).toHaveLength(1);
    const { type, code, message, requestId } = heard[seat]![0] as Extract<ServerEvent, { type: "ERROR" }>;
    expect(type).toBe("ERROR");
    // An open page shows these words as they are.
    expect(message).not.toMatch(/OPEN_EYE|_/u);
    return requestId === undefined ? code : `${code} ${requestId}`;
  };
  const asked = { requestId: "r" };

  it("in another's turn", async () => {
    expect(await refused((room) => room.press(0, 1, 0, asked), 0)).toBe("NOT_YOUR_TURN r");
  });

  it("for a turn that is over", async () => {
    let turnId = "";
    expect(
      await refused((room) => room.press(1, 0, 0, { ...asked, turnId }), 1, (room) => {
        room.turnOf(1);
        turnId = room.game.currentTurn!.turnId;
        room.step(room.players);
      })
    ).toBe("NOT_YOUR_TURN r");
  });

  it("from who plays without the Eye", async () => {
    expect(await refused((room) => room.press(3, 0, 0, asked), 3, (room) => room.turnOf(3))).toBe("eye_not_owned r");
  });

  it("for a back that is not there: the own hand has none", async () => {
    expect(await refused((room) => room.press(1, 1, 0, asked))).toBe("eye_no_such_back r");
  });

  it("for another room", async () => {
    expect(await refused((room) => room.press(1, 0, 0, { ...asked, roomId: "room-7" }))).toBe("ROOM_NOT_FOUND r");
  });

  it.each([{ seat: 4 }, { seat: "0" }, { seat: undefined }, { back: 7 }, { back: -1 }, { back: 0.5 }, { back: undefined }, { turnId: "" }, { requestId: undefined }])("that makes no sense: %j", async (wrong) => {
    expect(await refused((room) => room.press(1, 0, 0, wrong))).toBe("INVALID_MESSAGE");
  });
});

describe("a page whose line was cut", () => {
  it("has the opened tile again, or the count of it, by who may know what; also when it was opened meanwhile", async () => {
    const room = await EyeRoom.open();
    room.turnOf(0);
    const cid = await room.cut(2, () => room.press(0, 1, 3));
    const { tile } = room.opened[0]!;
    const eyed = [0, 1, 0, 0];
    expect(seen(cid)).toEqual({ eyed, eyeTiles: [{ seat: 1, tile }], ownEye: "waiting" });
    expect(seen(await room.cut(0))).toEqual({ eyed, eyeTiles: [{ seat: 1, tile }], ownEye: "spent" });
    expect(seen(await room.cut(1))).toEqual({ eyed, ownEyed: [tile], ownEye: "waiting" });
    expect(seen(await room.cut(3))).toEqual({ eyed });
  });

  /** What a page gets that asks what came after the last event it knows, although there was none. */
  const asksAnew = (room: EyeRoom, seat: number): ServerEvent[] => {
    room.heard();
    room.say(room.players[seat]!, { type: "REQUEST_SNAPSHOT", roomId: room.roomId, lastSeq: room.rooms.getSeq(room.roomId) });
    return room.heard()[seat]!;
  };

  it("and asks for what it missed gets the view as well: a press has no number", async () => {
    const { room } = await annOpened();
    const before = room.players.map(seen);
    for (const seat of [0, 1, 2, 3]) {
      const [answer, ...more] = asksAnew(room, seat);
      expect(more).toEqual([]);
      expect(eyeOf((answer as Snapshot).snapshot)).toEqual(before[seat]);
    }
  });

  it("learns from no answer that somebody else has the Eye", async () => {
    const [withEye, without] = [await EyeRoom.open(), await EyeRoom.open({})];
    expect(asksAnew(withEye, 3)).toEqual([]);
    expect(asksAnew(without, 3)).toEqual([]);
  });
});

describe("who has the Eye is asked as the game starts, and kept to its end", () => {
  /** Teams a test may change, and every question that was asked. */
  const teamHouse = (teams: Record<string, string>, isOn = (): boolean => true) => {
    const asked: (readonly string[])[] = [];
    const eye = eyeOwners({
      facts: {
        teamsWith: async (userIds) => {
          asked.push(userIds);
          return having(teams)(userIds);
        }
      },
      isOn
    });
    return { asked, eye };
  };

  it("in one question about all accounts at the table, and never for a guest or a bot", async () => {
    const { asked, eye } = teamHouse(TEAMS);
    const room = new EyeRoom({ eye });
    room.players = [await room.connect("ann"), await room.connect(undefined), await room.connect("ben")];
    await room.seat(room.players);
    await room.start(room.players[0]!);
    expect(asked).toEqual([["ann", "ben"]]);
    expect(room.game.eye).toEqual({ seed: eyeSeed(ROOM_SEED), teams: [0, null, 1, null], opened: [] });
  });

  it("who leaves the team during it keeps the Eye and what the mates open, and has none in the next one", async () => {
    const teams: Record<string, string> = { ...TEAMS };
    const { asked, eye } = teamHouse(teams);
    const room = await EyeRoom.open({ eye }, ["ann", "cid"]);
    delete teams["cid"];
    room.turnOf(0);
    room.press(0, 2);
    room.until(({ currentTurn }) => currentTurn?.playerId === "2");
    expect(seen(room.players[1]!)).toMatchObject({ eyeTiles: [{ seat: 2 }], ownEye: "ready" });
    room.press(1, 2);
    expect(room.opened.map(({ by }) => by)).toEqual([0, 1]);
    expect(asked).toHaveLength(1);

    const next = await EyeRoom.open({ eye }, ["ann", "cid"]);
    expect(next.game.eye!.teams).toEqual([0, null, null, null]);
  });

  it("while the switch is off no new game has it, a running one goes on with it, and turned on again the next one has it", async () => {
    let isOn = true;
    const { asked, eye } = teamHouse(TEAMS, () => isOn);
    const running = await EyeRoom.open({ eye });
    isOn = false;
    running.turnOf(0);
    running.press(0, 1);
    expect(running.opened).toHaveLength(1);

    const off = await EyeRoom.open({ eye });
    expect(off.game).not.toHaveProperty("eye");
    expect(asked).toHaveLength(1);
    off.turnOf(0);
    off.press(0, 1);
    expect(off.heard()[0]!.at(-1)).toMatchObject({ type: "ERROR", code: "eye_not_owned" });

    isOn = true;
    expect((await EyeRoom.open({ eye })).game.eye!.teams).toEqual([0, 1, 0, null]);
  });

  it("also for who took a bot's seat while the question was under way, with Lightning beside it", async () => {
    const answers: (() => void)[] = [];
    const asked: (readonly string[])[] = [];
    const eye: EyeOwners = (userIds) => {
      asked.push(userIds);
      return new Promise((resolve) => answers.push(() => void having(TEAMS)(userIds).then(resolve)));
    };
    const room = new EyeRoom({ eye, owners: owning("ann", "ben") });
    room.players = [await room.connect("ann"), await room.connect("ben")];
    await room.seat([room.players[0]!]);
    await room.start(room.players[0]!);
    room.say(room.players[1]!, { type: "JOIN_ROOM", roomId: room.roomId, seatIndex: 2 });
    for (const answer of [0, 1]) {
      answers[answer]!();
      await flush();
    }
    expect(asked).toEqual([["ann"], ["ben"]]);
    expect(room.game.eye!.teams).toEqual([0, null, 1, null]);
    expect(room.game.lightning!.charges.map(({ seat }) => seat)).toEqual([0, 2]);
  });

  it("a game nobody has it in is as one of a server that never asks, frame for frame", async () => {
    const frames = async (options: GameOptions): Promise<readonly (readonly string[])[]> => {
      const room = await EyeRoom.open(options);
      room.playOn(room.players);
      return room.players.map((player) => player.frames.filter((frame) => !frame.startsWith('{"type":"WELCOME"')));
    };
    expect(await frames({ eye: having({}) })).toEqual(await frames({}));
  });
});

describe("who leaves the room", () => {
  it("opens nothing more, and what they opened stays open to their mate", async () => {
    const { room, tile } = await annOpened();
    room.say(room.players[0]!, { type: "LEAVE_ROOM" });
    expect(seen(room.players[2]!)).toEqual({ eyed: [0, 1, 0, 0], eyeTiles: [{ seat: 1, tile }], ownEye: "waiting" });
    room.heard();
    room.press(0, 1);
    expect(room.heard()).toMatchObject([[{ type: "ERROR", code: "FORBIDDEN" }], [], [], []]);
    expect(room.opened).toHaveLength(1);
  });
});

/** Every tile anywhere in a value. */
function tilesIn(value: unknown): string[] {
  if (value === null || typeof value !== "object") return [];
  const { side1, side2 } = value as Record<string, unknown>;
  return [...(typeof side1 === "number" ? [`${side1}-${side2}`] : []), ...Object.values(value).flatMap(tilesIn)];
}

describe("a whole game in which everybody opens what they can", () => {
  /** Whoever may press opens a back, another one each time, before they bid or play. Those named in `idle` press, and then let their time run out. */
  const playThrough = async (options: GameOptions, look: (room: EyeRoom) => void = () => undefined, idle: readonly string[] = []): Promise<EyeRoom> => {
    const room = await EyeRoom.open(options);
    const moving = room.players.filter(({ userId }) => !idle.includes(userId!));
    let presses = 0;
    room.playOn(moving, () => {
      if (room.state() === undefined) return true;
      const by = Number(room.game.currentTurn?.playerId ?? 0) - 1;
      if (by >= 0 && lastView(room.players[by]!).snapshot.ownEye === "ready") {
        presses += 1;
        room.press(by, (by + 1 + (presses % 3)) % 4);
      }
      look(room);
      return false;
    });
    return room;
  };

  it("nobody is sent a tile they may not know, whose the Eye is, a team's name or a seed", async () => {
    let uses = 0;
    const room = await playThrough({ eye: having(TEAMS), owners: owning("dan") }, (now) => {
      uses = now.opened.length;
      const { players: seats, currentRound } = now.game.coreState;
      const faceUp = now.game.lightning!.revealed.map(({ tile }) => `${tile.side1}-${tile.side2}`);
      now.players.forEach((player, seat) => {
        const mates = [[0, 2], [1], [0, 2], [3]][seat]!;
        const known = now.opened.filter(({ round, by }) => round === currentRound && mates.includes(by)).map(({ tile }) => `${tile.side1}-${tile.side2}`);
        const hidden = seats.flatMap(({ hand }, holder) => (holder === seat ? [] : tilesIn(hand))).filter((tile) => !faceUp.includes(tile) && !known.includes(tile));
        const { snapshot } = lastView(player);
        // A round that has just been dealt comes with the next view.
        if (snapshot.currentRound === currentRound) expect(tilesIn(snapshot).filter((tile) => hidden.includes(tile))).toEqual([]);
      });
    });
    expect(uses).toBe(9);
    for (const { frames } of room.players) expect(frames.join("")).not.toMatch(new RegExp(`${OWLS}|${LARKS}|${ROOM_SEED}|"seed"|"opened"|"teams"`, "u"));
    expect(room.players[3]!.frames.join("")).not.toMatch(/ownEye"|eyeTiles/u);
  });

  it("leaves in the storage what the same game without the Eye leaves and, for its review, with which team each seat has it, also when who pressed lets their time run out", async () => {
    const [withEye, without] = [await playThrough({ eye: having(TEAMS) }, undefined, ["cid"]), await playThrough({}, undefined, ["cid"])];
    expect(withEye.events.map(({ event }) => event.type)).toEqual(expect.arrayContaining(["TURN_TIMEOUT", "AUTO_PLAY_ENABLED", "GAME_OVER"]));
    expect(withEye.events).toEqual(without.events);
    expect(withEye.started).toEqual(without.started.map((record) => ({ ...record, eyeTeams: [0, 1, 0, null] })));
    expect(without.started.map((record) => "eyeTeams" in record)).toEqual([false]);
  });
});
