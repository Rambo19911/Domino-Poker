import { cup, publicAvatarKey } from "@domino-poker/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { CupLive } from "../../src/cup/CupLive.js";
import { WAKE_INTERVAL_MS } from "../../src/cup/mountCup.js";
import type { ExtensionLink } from "../../src/net/GatewayExtension.js";
import { ProfileService } from "../../src/profile/ProfileService.js";
import { LoadoutService } from "../../src/store/LoadoutService.js";
import { StoreService } from "../../src/store/StoreService.js";
import { expectNoAccountIds, framesTo, type SentText } from "../noAccountIds.js";
import { publicKeyOf } from "./keys.js";
import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, nameOf, PlayWorld, START } from "./playWorld.js";

// Plays many fake-clock steps against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 180_000, hookTimeout: 60_000 });

/**
 * Who gave to a cup, as everyone is told it: the list, the badge while the cup
 * lasts, and the emblem that stays once it was played. Against real PostgreSQL,
 * with the real wallet, tables and profiles.
 */

const EMBLEM = "reward.emblem.club-patron";
const GUARANTEE = cup.CUP_CONFIG.guarantee;

describeIfPostgres("Weekly Cup: the patrons (real PostgreSQL)", () => {
  let world: PlayWorld;

  beforeEach(async () => {
    world = await PlayWorld.open();
  });

  afterEach(async () => {
    expect(world.wakeFailures).toEqual([]);
    await world.close();
  });

  const wake = (): Promise<void> => world.advanceTo(world.clock.now() + WAKE_INTERVAL_MS);

  async function give(userId: string, donationId: string, amount: number, cupId = CUP_ID): Promise<void> {
    await world.wallet.adminAdjust(userId, `for-${donationId}`, amount);
    expect(await world.service.donate({ userId, donationId, cupId, amount: cup.donationAmount(amount) })).toEqual({ ok: true });
  }

  /** Someone who is subscribed to the live topics, and the topics to tick. */
  function liveTo(...listeners: readonly (string | undefined)[]): { readonly live: CupLive; readonly frames: string[][]; readonly summary: () => cup.SummaryTopic } {
    const live = new CupLive({ store: world.store, rows: world.store.live, balance: (userId) => world.wallet.getBalance(userId), tables: world.net.tables, clock: world.clock.now, defer: (step) => step() });
    const frames = listeners.map((userId, index) => {
      const sent: string[] = [];
      const who = userId === undefined ? { userId: undefined, publicKey: undefined } : { userId, publicKey: publicKeyOf(userId) };
      const link: ExtensionLink = { connectionId: `c${index}`, clientId: `c${index}`, displayId: `c${index}`, ...who, send: (frame) => void sent.push(frame) };
      live.connected(link);
      live.message(link, { type: "CUP_SUBSCRIBE", topics: ["summary", "race", "stage:0", ...(userId === undefined ? [] : (["me"] as const))] });
      return sent;
    });
    return { live, frames, summary: () => topicOf(frames[0]!, "summary") as cup.SummaryTopic };
  }

  /** A topic as a client has it after these frames. */
  function topicOf(frames: readonly string[], topic: cup.SharedTopic): unknown {
    let data: unknown;
    for (const message of frames.map((frame) => JSON.parse(frame) as cup.LiveServerMessage)) {
      if (message.type === "CUP_SNAPSHOT" && message.topic === topic) data = message.data;
      if (message.type === "CUP_DELTA" && message.topic === topic) data = cup.applyOps(data, message.ops);
    }
    return data;
  }

  it("an account is one row with all it gave: the most first, and of equals who gave first; what is not in the fund is nobody's", async () => {
    // Of the two who give the same, the one who gave first has the later id.
    const [ben, ann, cid, dan, eve] = (await world.addAccounts(5, "g", 0)) as [string, string, string, string, string];
    await give(ann, "a1", 50_000);
    world.clock.advance(1_000);
    await give(ben, "b1", 250_000);
    await give(ben, "b2", 50_000);
    await give(cid, "c1", 1_000_000);
    world.clock.advance(1_000);
    await give(ann, "a2", 250_000);
    await world.rows(`INSERT INTO cup_donations VALUES ($1, 'd1', $3, 'x', 50000, 'pending', 1), ($2, 'e1', $3, 'x', 50000, 'refunded', 1)`, [dan, eve, CUP_ID]);
    // The picture and the name of now, and a key for the account a release from before keys registered.
    await world.rows(`UPDATE users SET avatar = 'custom', updated_at = 77, username = 'Renamed' WHERE id = $1`, [ben]);
    await world.rows(`UPDATE users SET public_key = NULL WHERE id = $1`, [cid]);

    const view = await world.service.current();
    const { cupId, patrons } = await world.service.patrons();

    const key = (await world.rows<{ public_key: string }>(`SELECT public_key FROM users WHERE id = $1`, [cid]))[0]!.public_key;
    expect(key).toMatch(/^[0-9a-f]{32}$/u);
    expect({ cupId, patrons }).toEqual({
      cupId: CUP_ID,
      patrons: [
        { publicKey: key, name: nameOf(cid), avatar: "avatar-01", amount: 1_000_000 },
        { publicKey: publicKeyOf(ann), name: nameOf(ann), avatar: "avatar-01", amount: 300_000 },
        { publicKey: publicKeyOf(ben), name: "Renamed", avatar: publicAvatarKey(publicKeyOf(ben), "custom", 77), amount: 300_000 }
      ]
    });
    expect(view.cup.patrons).toEqual({ count: 3, top: patrons });
    // One number everywhere: the list adds up to what was donated, and half of that is in the pool.
    const given = patrons.reduce((sum, patron) => sum + patron.amount, 0);
    expect([view.cup.donated, view.cup.prizePool]).toEqual([given, GUARANTEE + given / 2]);
  });

  it("an account that is gone keeps its row without a key or its name", async () => {
    const [ann] = await world.addAccounts(1, "g", 0);
    await give(ann!, "a1", 50_000);
    // Only a release that knows no donations deletes it now; this one refuses.
    expect(await world.storage.hardDeleteUser(ann!)).toBe("in_cup");
    await world.rows(`DELETE FROM users WHERE id = $1`, [ann]);
    const row = { gone: true, name: "Former player", amount: 50_000 };
    expect(await world.service.patrons()).toEqual({ cupId: CUP_ID, patrons: [row] });
    expect((await world.service.current()).cup.patrons).toEqual({ count: 1, top: [row] });
  });

  it("five hundred patrons: the cup's view and its live topic tell five and how many there are, and the whole list is asked for by itself", async () => {
    const plain = JSON.stringify(await world.service.current()).length;
    await world.rows(
      `INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at, public_key)
       SELECT 'many' || n, 'Patron number ' || n, 'many' || n, 'x', 'custom', 1, 1, md5('many' || n) FROM generate_series(1, 500) n`
    );
    await world.rows(`INSERT INTO cup_donations SELECT 'many' || n, 'd', $1, 'x', 50000 + 2 * n, 'confirmed', n FROM generate_series(1, 500) n`, [CUP_ID]);

    const view = await world.service.current();
    const { live, frames, summary } = liveTo(undefined);
    await live.tick();

    expect(view.cup.patrons).toMatchObject({ count: 500, top: [500, 499, 498, 497, 496].map((n) => ({ name: `Patron number ${n}`, amount: 50_000 + 2 * n })) });
    expect(summary().cup).toEqual(view.cup);
    expect(JSON.stringify(view).length - plain).toBeLessThan(1_000);
    expect(frames[0]!.every((frame) => frame.length < 3_000)).toBe(true);
    const { patrons } = await world.service.patrons();
    expect(patrons).toHaveLength(500);
    expect(patrons.reduce((sum, patron) => sum + patron.amount, 0)).toBe(view.cup.donated);
    // The next second brings nothing new, and nothing is sent.
    const before = frames[0]!.length;
    world.clock.advance(1_000);
    await live.tick();
    expect(frames[0]).toHaveLength(before);
  });

  /** What the accounts have of it: the badge on the card, and the emblem to own and to wear. */
  function shelf() {
    const { storage, wallet, clock } = world;
    const loadouts = new LoadoutService({ store: storage, patrons: storage, wallet, clock: clock.now });
    const profiles = new ProfileService({ store: storage, patrons: storage, wallet, loadouts });
    const store = new StoreService(wallet, { patrons: storage });
    return {
      card: async (userId: string) => (await profiles.publicProfile(publicKeyOf(userId)))!,
      badge: async (userId: string) => (await profiles.publicProfile(publicKeyOf(userId)))!.patron,
      trophy: async (userId: string) => (await profiles.ownProfile(userId))!.earned.includes("trophy.club-patron"),
      owned: async (userId: string) => (await store.listOwned(userId)).includes(EMBLEM),
      wear: async (userId: string) => (await loadouts.save(userId, { medallion: EMBLEM })).ok
    };
  }

  it("a whole cup: the badge is in every list, at the table and on the card until the cup is paid; then the emblem is there to keep; no account id is sent", async () => {
    const players = await world.addAccounts(9);
    const [fan, other] = (await world.addAccounts(2, "w", 0)) as [string, string];
    const patron = players[0]!;
    // Names that hold no id, or the search for ids below would find them there.
    for (const [index, userId] of [...players, fan, other].entries()) {
      await world.rows(`UPDATE users SET username = $2 WHERE id = $1`, [userId, `Player ${index}`]);
      world.net.usernames.set(userId, `Player ${index}`);
    }
    await give(patron, "p", 50_000);
    await give(fan, "f", 250_000);
    const { card, badge, trophy, owned, wear } = shelf();
    const { live, frames } = liveTo(undefined, patron);
    const sent: SentText[] = [];
    const look = async (): Promise<void> => {
      await live.tick();
      for (const userId of [undefined, patron, fan]) sent.push({ what: "/cup/current", text: JSON.stringify(await world.service.current(userId)) });
      sent.push({ what: "/cup/patrons", text: JSON.stringify(await world.service.patrons()) });
      sent.push({ what: "/profile", text: JSON.stringify(await card(patron)) });
    };
    const pageBadges = async (): Promise<string[]> =>
      (await world.store.live.players({ q: "", filter: "all", cursor: undefined, limit: 50 })).rows.filter((row) => row.patron === true).map((row) => row.u);
    const badges = (): Promise<unknown[]> => Promise.all([patron, fan, other].map(badge));

    expect(await badges()).toEqual([true, true, undefined]);
    expect([await owned(patron), await trophy(patron)]).toEqual([false, false]);
    await world.toTheStart(players);
    const clients = await world.net.connectAll([...players, fan]);
    await world.advanceTo(START);
    await look();

    const stage = (): cup.StageTopic => topicOf(frames[0]!, "stage:0") as cup.StageTopic;
    expect(stage().players.filter((player) => player.patron === true).map((player) => player.u)).toEqual([publicKeyOf(patron)]);
    expect(await pageBadges()).toEqual([publicKeyOf(patron)]);
    const own = clients[0]!.table()!.view;
    const spectator = clients.at(-1)!;
    expect(spectator.watch({ cupId: CUP_ID, stage: own.stage, tableNo: own.tableNo }).ok).toBe(true);

    let steps = 0;
    await world.run(
      () => world.decisions.some((decision) => decision.kind === "finish"),
      async () => {
        if ((steps += 1) % 100 === 0) await look();
      }
    );
    // Every message of every table: the badge is the patron's, and is in each of them.
    const seats = clients.flatMap((client) => client.tables().flatMap(({ view }) => view.seats.flatMap((seat) => (seat.kind === "user" ? [seat] : []))));
    expect(seats.length).toBeGreaterThan(100);
    expect(seats.filter((seat) => (seat.patron === true) !== (seat.publicKey === publicKeyOf(patron)))).toEqual([]);
    expect(world.opened.filter(({ input }) => input.patrons !== undefined).every(({ input }) => input.patrons!.join() === patron)).toBe(true);
    expect((await world.rows<{ state_json: string }>(`SELECT state_json FROM cup_checkpoints`)).filter((row) => row.state_json.includes("patron"))).toEqual([]);

    await world.settle();
    expect((await world.cup()).state).toBe("paid");
    await look();
    // The cup that is over has no patrons to thank any more, and the one after it none yet.
    expect(JSON.stringify([stage(), topicOf(frames[0]!, "race"), topicOf(frames[0]!, "summary")])).not.toContain("patron");
    expect(await pageBadges()).toEqual([]);
    expect(await badges()).toEqual([undefined, undefined, undefined]);
    expect(await Promise.all([patron, fan, other].map(owned))).toEqual([true, true, false]);
    expect(await Promise.all([patron, fan, other].map(trophy))).toEqual([true, true, false]);
    expect((await card(fan)).trophies).toContain("trophy.club-patron");
    expect(await Promise.all([patron, fan, other].map(wear))).toEqual([true, true, false]);
    expect((await card(fan)).loadout.medallion).toBe(EMBLEM);

    // A patron of the next cup wears the badge again, and none of it among the people of the last one.
    await give(patron, "next", 50_000, (await world.service.current()).cup.id);
    await look();
    expect(await badge(patron)).toBe(true);
    expect((topicOf(frames[0]!, "summary") as cup.SummaryTopic).cup.patrons?.count).toBe(1);
    expect(JSON.stringify([stage(), topicOf(frames[0]!, "race")])).not.toContain("patron");
    expect(await pageBadges()).toEqual([]);
    expectNoAccountIds([...frames.flatMap((list, index) => framesTo(`listener ${index}`, list)), ...clients.flatMap((client) => framesTo(client.id, client.frames)), ...sent], [...players, fan, other]);
  });

  it("a cup that is cancelled: the badge goes at once, nobody gets the emblem, and the log says the donations are back", async () => {
    const [giver] = (await world.addAccounts(1, "g", 0)) as [string];
    await give(giver, "a", 50_000);
    const { badge, trophy, owned, wear } = shelf();
    expect(await badge(giver)).toBe(true);
    await world.cancelledCup(8, 2);
    expect(await badge(giver)).toBeUndefined();
    await wake();

    expect((await world.cup()).state).toBe("refunded");
    expect(await world.balances([giver])).toEqual([50_000]);
    expect([await badge(giver), await trophy(giver), await owned(giver), await wear(giver)]).toEqual([undefined, false, false, false]);
    expect(world.lines.at(-1)).toMatch(/^\[cup\] cup-2026-W51: refunded, every fee and donation is returned \(\d+ ms\)$/u);
    expect(JSON.stringify(await world.service.current())).not.toContain("patron");
    expect((await world.service.patrons()).patrons).toEqual([]);
  });
});
