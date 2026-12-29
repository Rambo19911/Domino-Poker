import { PLAIN_CREST, TEAM_PRICE, type cup, type PublicLoadout, type RoomView, type ServerEvent } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { LobbyChat } from "../../src/chat/LobbyChat.js";
import { DisplayIdRegistry } from "../../src/identity/DisplayIdRegistry.js";
import type { GatewayConnection } from "../../src/net/GatewayConnection.js";
import { CoreMessageRouter } from "../../src/net/messageRouter.js";
import { WebSocketGateway } from "../../src/net/WebSocketGateway.js";
import { RoomManager } from "../../src/rooms/RoomManager.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import type { Founded } from "../../src/storage/TeamStore.js";
import { LoadoutService } from "../../src/store/LoadoutService.js";
import { mountTeams, type TeamsModule } from "../../src/teams/mountTeams.js";
import { WornCrests } from "../../src/teams/WornCrests.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { ClassicWorld } from "../classic/classicWorld.js";
import { publicKeyOf } from "../cup/keys.js";
import { NetWorld } from "../cup/netWorld.js";

/** Teams as the server runs them, and beside them the tables of each game with real connections: what the others at a table are told. */
describe("the crest of a team, at the tables", () => {
  const CREST = "3-7-12-4-11-2-v1";
  let storage: SqliteStorage;
  let teams: TeamsModule;
  let loadouts: LoadoutService;
  /** Of the table that is looked at. */
  let gateway: WebSocketGateway;
  let isOn: boolean;
  let worn: WornCrests;
  let teamId: string;

  beforeEach(async () => {
    storage = new SqliteStorage({ filename: ":memory:" });
    isOn = true;
    const clock = () => 1_800_000_000_000;
    for (const id of ["ann", "ben", "cid", "dan"]) {
      await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "h", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
    }
    await storage.applyLedger({ id: "gift", userId: "ann", delta: TEAM_PRICE, reason: "admin_adjust", ref: "gift", now: 1 });
    worn = new WornCrests({ db: storage, isOn: () => isOn, onChange: (userId) => gateway.refreshLoadout(userId) });
    loadouts = new LoadoutService({ store: storage, wallet: new WalletService({ coins: storage, clock }), crestOf: (userId) => worn.of(userId), clock });
    teams = await mountTeams({
      db: storage, pictures: storage, accounts: storage, words: { list: () => [], filter: (text) => text }, onBalance: () => undefined, onFounded: () => undefined, arePayoutsOn: () => true, isCrystalOn: () => true,
      hub: { onlineSince: () => undefined, isOnline: () => false, toUser: () => undefined, circleChanged: () => undefined }, worn, clock, log: () => undefined,
      draw: async () => ({ 96: Uint8Array.of(1), 256: Uint8Array.of(2), 1024: Uint8Array.of(3) }),
      startLoop: () => ({ kick: () => undefined, stop: async () => undefined })
    });
  });
  afterEach(async () => {
    await teams.stop();
    storage.close();
  });

  const looks = (userId: string): Promise<PublicLoadout> => loadouts.resolvePublicLoadout(userId);
  const crest = (setting = 0) => ({ code: CREST, setting });
  const join = async (userId: string): Promise<void> => {
    await teams.service.apply(userId, teamId);
    await teams.service.letIn({ leaderId: "ann", teamId, applicantId: userId });
  };
  /** Ann leads a team, and Ben is in it. */
  const found = async (): Promise<void> => {
    teamId = ((await teams.service.found("ann", { pressId: "press", name: "Night Owls", tag: "OWL", crest: CREST })) as Founded).teamId;
    await join("ben");
    await teams.settled();
  };

  /** All that can happen to it while a table is on. `shown`: the crests of Ann, Ben and Cid, who sit there; `settle`: what was read has arrived. */
  const follow = async (shown: () => readonly unknown[], settle: () => Promise<void>): Promise<void> => {
    const now = async (): Promise<readonly unknown[]> => {
      await teams.settled();
      await settle();
      return shown();
    };
    expect(await now()).toEqual([crest(), crest(), undefined]);
    await join("cid");
    expect(await now(), "who joins").toEqual([crest(), crest(), crest()]);
    await setLevel(20);
    expect(await now(), "a new level").toEqual([crest(20), crest(20), crest(20)]);
    await teams.service.leave("ben", teamId);
    expect(await now(), "who leaves").toEqual([crest(20), undefined, crest(20)]);
    await teams.service.remove({ leaderId: "ann", teamId, memberId: "cid", reason: null });
    expect(await now(), "who is removed").toEqual([crest(20), undefined, undefined]);
    await teams.house.mend({ teamId, resetCrest: true, reason: "rude", ip: undefined });
    expect(await now(), "taken away by the house").toEqual([{ code: PLAIN_CREST, setting: 20 }, undefined, undefined]);
    for (isOn of [false, true]) {
      await worn.switched();
      expect(await now(), `the switch ${isOn}`).toEqual([isOn ? { code: PLAIN_CREST, setting: 20 } : undefined, undefined, undefined]);
    }
    await teams.service.leave("ann", teamId);
    expect(await now(), "the last one").toEqual([undefined, undefined, undefined]);
  };
  const setLevel = async (level: number): Promise<void> => {
    await storage.runScript(
      (function* () {
        yield { sql: `UPDATE teams SET level = @1`, values: [level] };
      })(),
      () => true
    );
    await worn.look(teamId);
  };
  const read = async (): Promise<void> => {
    for (let n = 0; n < 5; n += 1) await new Promise((resolve) => setImmediate(resolve));
  };

  it("comes, changes and goes at once at a table of the cup, for the seated and for who watches", async () => {
    const world = new NetWorld({ looks });
    gateway = world.gateway;
    await found();
    const [, ben, , fan] = await world.connectAll(["ann", "ben", "cid", "dan"]);
    await read();
    fan!.watch(world.open({ people: ["ann", "ben", "cid", null] }));
    const seen = (view: cup.PublicTableMessage["view"] | cup.SeatTableMessage["view"]) => view.seats.slice(0, 3).map((seat) => (seat.kind === "user" ? seat.loadout?.crest : seat));
    await follow(() => {
      expect(seen(fan!.watched()!.view)).toEqual(seen(ben!.table()!.view));
      return seen(ben!.table()!.view);
    }, read);
  });

  it.each(["classic", "fives"] as const)("comes, changes and goes at once in a room of %s, for the seated and for who watches", async (rules) => {
    const world = new ClassicWorld({ looks, fives: true });
    gateway = world.gateway;
    await found();
    const people = [];
    for (const userId of ["ann", "ben", "cid", "dan"]) people.push(await world.connect(userId, { fives: true }));
    const [ann, ben, cid, eve] = people;
    await read();
    ann!.create(100, 0, rules);
    await world.settle();
    const roomId = ann!.roomId();
    ben!.sit(roomId, 1);
    cid!.sit(roomId, 2);
    eve!.view(roomId);
    const settle = async (): Promise<void> => {
      await read();
      await world.settle();
    };
    await settle();
    expect(ann!.room()!.room.rules ?? "classic").toBe(rules);
    const seen = ({ room }: NonNullable<ReturnType<NonNullable<typeof ann>["room"]>>) => room.seats.slice(0, 3).map((seat) => (seat.kind === "human" ? seat.loadout?.crest : seat));
    await follow(() => {
      expect(seen(eve!.room()!)).toEqual(seen(ben!.room()!));
      return seen(ben!.room()!);
    }, settle);
  });

  it("comes, changes and goes at once in a room of Domino Poker, also for who has lost the connection", async () => {
    const displayIds = new DisplayIdRegistry();
    const clock = () => 1_800_000_000_000;
    const rooms = new RoomManager({ clock, displayIds });
    gateway = new WebSocketGateway({
      clock, displayIds,
      router: new CoreMessageRouter({ rooms, chat: new LobbyChat({ clock }) }),
      resolveAuth: async (token) => ({ userId: token, publicKey: publicKeyOf(token), username: token, avatar: "avatar-01", title: "student" }),
      resolveLoadout: looks
    });
    rooms.setSeatProfileResolver((clientId) => gateway.getSeatProfile(clientId));
    await found();
    const [ann, ben, cid] = ["ann", "ben", "cid"].map((userId) => new Page(userId, gateway));
    await read();
    ann!.say({ type: "CREATE_ROOM", visibility: "public" });
    await read();
    const roomId = ann!.room()!.id;
    ben!.say({ type: "JOIN_ROOM", roomId, seatIndex: 1 });
    cid!.say({ type: "JOIN_ROOM", roomId, seatIndex: 2 });
    await read();
    ann!.say({ type: "FILL_SEATS_WITH_BOTS" });
    await read();
    ann!.say({ type: "START_GAME" });
    await read();
    ben!.drop();
    cid!.drop();
    await follow(() => {
      const { seats, status } = ann!.room()!;
      expect([status === "WAITING", seats[3]!.kind, seats[3]!.loadout?.crest]).toEqual([false, "bot", undefined]);
      return seats.slice(0, 3).map(({ loadout }) => loadout?.crest);
    }, read);
  });
});

/** A connection of an account, and what it was told of its room. */
class Page implements GatewayConnection {
  readonly id: string;
  private last: RoomView | undefined;

  constructor(userId: string, private readonly gateway: WebSocketGateway) {
    this.id = `page-${userId}`;
    gateway.open(this);
    this.say({ type: "HELLO", protocolVersion: "1", clientBuild: "test", clientId: this.id, authToken: userId });
  }

  say(message: object): void {
    this.gateway.message(this, JSON.stringify(message));
  }

  drop(): void {
    this.gateway.close(this);
  }

  room(): RoomView | undefined {
    return this.last;
  }

  send(event: ServerEvent): void {
    if ("room" in event) this.last = event.room as RoomView;
  }

  sendSerialized(payload: string): void {
    this.send(JSON.parse(payload) as ServerEvent);
  }

  close(): void {}

  bufferedAmount(): number {
    return 0;
  }
}
