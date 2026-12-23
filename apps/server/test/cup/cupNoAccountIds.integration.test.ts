import { cup } from "@domino-poker/shared";
import { afterEach, expect, it, vi } from "vitest";

import { CupLive } from "../../src/cup/CupLive.js";
import type { ExtensionLink } from "../../src/net/GatewayExtension.js";
import { expectNoAccountIds, framesTo } from "../noAccountIds.js";
import { publicKeyOf } from "./keys.js";
import type { Client } from "./netWorld.js";
import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, PlayWorld, START } from "./playWorld.js";

// Plays many fake-clock steps against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 180_000, hookTimeout: 60_000 });

const TOPICS: readonly cup.SharedTopic[] = ["summary", "race", "stage:0", "stage:1"];

/** A connection to the live topics alone: the tables have their own. */
class Listener {
  readonly frames: string[] = [];
  readonly link: ExtensionLink;

  constructor(
    readonly name: string,
    account: string | undefined
  ) {
    const who = account === undefined ? { userId: undefined, publicKey: undefined } : { userId: account, publicKey: publicKeyOf(account) };
    this.link = { connectionId: name, clientId: name, displayId: name, ...who, send: (payload) => void this.frames.push(payload) };
  }

  /** The last frame of a type. */
  last<T extends cup.LiveServerMessage["type"]>(type: T): Extract<cup.LiveServerMessage, { readonly type: T }> {
    return this.frames.map((frame) => JSON.parse(frame) as cup.LiveServerMessage).filter((frame) => frame.type === type).at(-1) as Extract<cup.LiveServerMessage, { readonly type: T }>;
  }
}

describeIfPostgres("Weekly Cup: nobody is sent an account id (real PostgreSQL)", () => {
  let world: PlayWorld;

  afterEach(async () => {
    expect(world.wakeFailures).toEqual([]);
    await world.close();
  });

  it("a whole cup to its payout, with its tables, their chats and watchers, the live topics, the lists and GET /cup/current: people are told by their keys", async () => {
    world = await PlayWorld.open();
    // An uploaded picture each: its address is made of what the account is known by.
    const everyone = [...(await world.addAccounts(9)), ...(await world.addAccounts(1, "w"))];
    for (const [index, userId] of everyone.entries()) {
      await world.rows(`UPDATE users SET username = $2, avatar = 'custom', updated_at = 77 WHERE id = $1`, [userId, `Player ${index}`]);
      world.net.usernames.set(userId, `Player ${index}`);
    }
    const [players, watcher] = [everyone.slice(0, 9), everyone[9]!];
    const live = new CupLive({
      store: world.store,
      rows: world.store.live,
      balance: (userId) => world.wallet.getBalance(userId),
      tables: world.net.tables,
      clock: world.clock.now,
      defer: (step) => step()
    });
    const listeners = [new Listener("a guest", undefined), new Listener("a player", players[0]), new Listener("a watcher", watcher)];
    for (const { link } of listeners) {
      live.connected(link);
      live.message(link, { type: "CUP_SUBSCRIBE", topics: link.userId === undefined ? TOPICS : [...TOPICS, "me"] });
    }
    const views: string[] = [];
    const look = async (): Promise<void> => {
      await live.tick();
      for (const userId of [undefined, players[0], watcher]) views.push(JSON.stringify(await world.service.current(userId)));
    };

    await world.toTheStart(players);
    await look();
    const clients = await world.net.connectAll(players.slice(0, 4));
    const spectator = await world.net.connect(watcher);
    await world.advanceTo(START);
    await look();
    const first: cup.TableKey = { cupId: CUP_ID, stage: 0, tableNo: 1 };
    expect(spectator.watch(first).ok).toBe(true);
    const seated = clients.find((client) => client.table() !== undefined)!;
    const own = seated.table()!.view;
    expect(seated.chat({ cupId: CUP_ID, stage: own.stage, tableNo: own.tableNo }, "good luck").ok).toBe(true);
    expect(spectator.chat(first, "have fun").ok).toBe(true);
    await world.run(() => seated.table()!.view.moment.kind !== "countdown");
    seated.react({ cupId: CUP_ID, stage: own.stage, tableNo: own.tableNo }, "🙂");
    expect(seated.reactions()).toEqual([`${own.you.seat} 🙂`]);
    await world.wallet.adminAdjust(seated.userId!, "for-a-gift", 500);
    const receiver = (own.you.seat + 1) % 4;
    seated.give({ cupId: CUP_ID, stage: own.stage, tableNo: own.tableNo }, 1, receiver);
    await vi.waitFor(() => expect(seated.gifts()).toEqual([`${own.you.seat}>${receiver} gift.espresso`]));
    let steps = 0;
    await world.run(
      () => world.decisions.some((decision) => decision.kind === "finish"),
      async () => {
        if ((steps += 1) % 100 === 0) await look();
      }
    );
    await world.settle();
    expect((await world.cup()).state).toBe("paid");
    await look();
    for (const { link } of listeners) {
      live.message(link, { type: "CUP_PLAYERS", requestId: "p" });
      live.message(link, { type: "CUP_CHAMPIONS", requestId: "c" });
    }
    await vi.waitFor(() => expect(listeners.every((listener) => listener.frames.some((frame) => frame.includes("CUP_CHAMPIONS_LIST")))).toBe(true));

    // Each group of messages tells its people by their keys.
    const keys = new Set(everyone.map(publicKeyOf));
    const finalists = (await world.entries()).filter((row) => row.state === "finalist").sort((a, b) => a.final_place! - b.final_place!);
    const placed = finalists.map((row) => publicKeyOf(row.user_id));
    const told = (client: Client): string[] =>
      client.tables().flatMap(({ view, result }) => [
        ...view.seats.flatMap((seat) => (seat.kind === "user" ? [seat.publicKey] : [])),
        ...(result?.ranking.flatMap((row) => (row.kind === "user" ? [row.publicKey] : [])) ?? [])
      ]);
    expect(told(seated).length).toBeGreaterThan(0);
    expect(told(seated).filter((key) => !(keys as Set<string>).has(key))).toEqual([]);
    expect(spectator.lines().map((line) => line.message.author.publicKey)).toContain(publicKeyOf(watcher));
    const [guest] = listeners as [Listener];
    expect(guest.last("CUP_PLAYERS_PAGE").rows.map((row) => row.u).sort()).toEqual(players.map(publicKeyOf).sort());
    expect(guest.last("CUP_CHAMPIONS_LIST").rows.map((row) => row.u)).toEqual(placed.slice(0, 1));
    const last = (JSON.parse(views.at(-1)!) as cup.CupView).last;
    expect(last?.state === "paid" ? last.places.map((place) => ("gone" in place ? place.name : place.publicKey)) : []).toEqual(placed);

    expect(listeners[1]!.frames.some((frame) => frame.includes('"topic":"me"'))).toBe(true);
    expectNoAccountIds(
      [
        ...listeners.flatMap((listener) => framesTo(listener.name, listener.frames)),
        ...[...clients, spectator].flatMap((client) => framesTo(client.id, client.frames)),
        ...views.map((text) => ({ what: "/cup/current", text }))
      ],
      everyone
    );
  });
});
