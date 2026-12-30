import type { AddressInfo } from "node:net";

import { CRYSTAL_BONUSES, FRIENDS_CONFIG, INVITE_COINS, openedParcelSchema, parcelsSchema, REWARDS, STARTING_COINS, STORE_CATALOG, TROPHY_IDS, WALLET_LIMIT, WEEKLY_TASKS, type Parcel } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { AdminAnalyticsService } from "../../src/admin/AdminAnalyticsService.js";
import { InviteBonuses } from "../../src/friends/InviteBonuses.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { createParcelHandler } from "../../src/parcels/parcelRoutes.js";
import { ParcelService } from "../../src/parcels/ParcelService.js";
import { ProfileService } from "../../src/profile/ProfileService.js";
import { ParcelStore } from "../../src/storage/ParcelStore.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { ReferralStore } from "../../src/storage/ReferralStore.js";
import { rowsOf } from "../../src/storage/script.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { LoadoutService } from "../../src/store/LoadoutService.js";
import { StoreService } from "../../src/store/StoreService.js";
import { TeamService } from "../../src/teams/TeamService.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { WeeklyTaskService } from "../../src/weekly/WeeklyTaskService.js";
import { createTestSchema, describeIfPostgres, postgresUrl, type TestSchema } from "../cup/pgSchema.js";
import { DyingPool } from "../dyingPool.js";
import { expectNoAccountIds, type SentText } from "../noAccountIds.js";

/** What a player has earned and not opened yet, over HTTP: from the event to the purse. */

type Storage = SqliteStorage | PostgresStorage;
const DAY = 86_400_000;
const { joined, played, inviter } = INVITE_COINS;
const { title: TITLE_AT, frame: FRAME_AT, trophy: TROPHY_AT } = FRIENDS_CONFIG.hostSteps;
const TITLE = "reward.title.the-host";
const FRAME = "reward.frame.open-house";

/** `again`: another server on the same database. */
const openSqlite = async () => {
  const storage: Storage = new SqliteStorage({ filename: ":memory:" });
  return { storage, again: async (): Promise<Storage> => storage, drop: () => storage.close() };
};
const openPostgres = async () => {
  const schema = await createTestSchema("parcels");
  const all: PostgresStorage[] = [];
  const again = async (): Promise<Storage> => {
    const storage = await PostgresStorage.open(schema.url);
    all.push(storage);
    return storage;
  };
  const drop = async () => {
    await Promise.all(all.map((storage) => storage.close()));
    await schema.drop();
  };
  return { storage: await again(), again, drop };
};

/** SQLite always runs; PostgreSQL runs when `TEST_POSTGRES_DATABASE_URL` is set. */
describe.each([
  { name: "SQLite", open: openSqlite, available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("parcels on $name", ({ open, available }) => {
  describe.runIf(available)("from what was earned to the purse", () => {
    let storage: Storage;
    let again: () => Promise<Storage>;
    let drop: () => Promise<void>;
    let now: number;
    let wallet: WalletService;
    let referrals: ReferralStore;
    let ask: Ask;
    let service: ParcelService;
    let closers: (() => Promise<unknown>)[];
    /** Whose pages were told of something, and what they were told is in the purse. */
    let told: string[];
    let sent: SentText[];
    let friends: number;
    let logged: string[];

    type Ask = (who: string | null, method: string, path: string, body?: unknown) => Promise<[status: number, answer: unknown]>;

    beforeEach(async () => {
      ({ storage, again, drop } = await open());
      // Later than the step of the database: these are accounts of this release.
      now = Date.now() + DAY;
      [closers, told, sent, friends, logged] = [[], [], [], 0, []];
      wallet = new WalletService({ coins: storage, clock: () => now });
      referrals = new ReferralStore(storage);
      ask = await serve(storage);
      await join("ann");
    });
    afterEach(async () => {
      await Promise.all(closers.map((close) => close()));
      await drop();
      if (sent.length > 0) expectNoAccountIds(sent, ["account-"]);
    });

    const idOf = (name: string): string => `account-${name}`;
    const join = async (name: string, createdAt = now): Promise<void> => {
      await storage.createUser({ id: idOf(name), username: name, usernameNorm: name.toLowerCase(), passwordHash: "x", avatar: "avatar-01", createdAt, updatedAt: createdAt });
      await wallet.grantSignupBonus(idOf(name));
    };

    /** A server on `db`, and the way to ask it. */
    async function serve(db: Storage): Promise<Ask> {
      const clock = () => now;
      const purses = new WalletService({ coins: db, clock });
      const deeds = { patrons: db, referrals: new ReferralStore(db) };
      const profiles = new ProfileService({ store: db, wallet: purses, loadouts: new LoadoutService({ store: db, wallet: purses, clock, ...deeds }), ...deeds });
      const nameOf = (userId: string): string => userId.replace("account-", "");
      service = new ParcelService({
        db,
        profiles,
        onOpened: (userId, { awarded, balance }) => void told.push(`${nameOf(userId)} ${awarded} ${balance}`),
        onLaid: (userId) => void told.push(`${nameOf(userId)} has a new box`),
        clock,
        log: (line) => void logged.push(line)
      });
      const auth = {
        resolveToken: async (token: string) => {
          const user = await db.getUserById(idOf(token));
          return user && { id: user.id, publicKey: user.publicKey, username: user.username, avatar: user.avatar, avatarVersion: user.updatedAt };
        }
      };
      const server = createHealthHttpServer({ apiHandlers: [createParcelHandler({ auth, service, webOrigins: ["http://localhost:3000"], clock, dev: false })] });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      closers.push(() => new Promise((resolve) => server.close(resolve)));
      return async (who, method, path, body) => {
        const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
          method,
          headers: { origin: "http://localhost:3000", ...(who === null ? {} : { authorization: `Bearer ${who}` }) },
          ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) })
        });
        // A page of the game may read the answer, and every other address is left alone.
        expect(response.headers.get("access-control-allow-origin")).toBe(/^\/parcels(\/|$)/u.test(path) ? "http://localhost:3000" : null);
        const text = await response.text();
        sent.push({ what: `${method} ${path} to ${who}`, text });
        return [response.status, text === "" || response.status === 204 ? null : JSON.parse(text)];
      };
    }

    const waiting = async (who: string, by = ask): Promise<readonly Parcel[]> => {
      const [status, answer] = await by(who, "GET", "/parcels");
      expect(status).toBe(200);
      // Everything the server sends is something the page can read.
      const { parcels } = parcelsSchema.parse(answer);
      expect(parcels).toEqual((answer as { parcels: unknown }).parcels);
      return parcels;
    };
    /** What each says, without its name. */
    const inBoxes = async (who: string) => (await waiting(who)).map(({ ref: _ref, ...parcel }) => parcel);
    const things = async (who: string) => (await waiting(who)).map(({ item }) => item);
    const press = async (who: string, ref: string, by = ask): Promise<unknown> => {
      const [status, answer] = await by(who, "POST", "/parcels/open", { ref });
      return status === 200 ? openedParcelSchema.strict().parse(answer) : `${status} ${(answer as { error: string }).error}`;
    };
    const purse = (who: string): Promise<number> => wallet.getBalance(idOf(who));

    /** `name` comes by Ann's link and has played enough. */
    async function bring(name = `friend-${(friends += 1)}`): Promise<string> {
      const code = await referrals.codeOf(idOf("ann"), now);
      await join(name);
      expect(await referrals.claim(idOf(name), code, now)).toMatchObject({ answer: "claimed" });
      await referrals.played(idOf(name), now);
      return name;
    }

    /** `name` comes by Ann's link, plays as long as it takes, and the server looks for whom that brings something. */
    async function playsInvited(name: string): Promise<void> {
      await join(name);
      await referrals.claim(idOf(name), await referrals.codeOf(idOf("ann"), now), now);
      for (const day of [0, 0, 1, 1, 2]) {
        const completedAt = now + day * DAY;
        await storage.recordGameResult({ id: `${name}-${(friends += 1)}`, userId: idOf(name), mode: "mp", placement: 4, roundCount: 7, bidMet: 7, bidExceeded: 0, bidMissed: 0, completedAt });
      }
      now += 2 * DAY + 1;
      const looks: Promise<void>[] = [];
      const bonuses = new InviteBonuses({ db: storage, games: storage, online: () => [idOf(name)], isOn: () => true, tell: () => undefined, friendPlays: (inviterId) => void looks.push(service.look(inviterId)), clock: () => now, log: (line) => void logged.push(line) });
      await bonuses.round();
      await Promise.all(looks);
    }

    it("the inviter hears of the thing for so many friends at once, also when the last of them brings no coins", async () => {
      for (let n = 1; n < TROPHY_AT; n += 1) await bring();
      for (const { ref } of await waiting("ann")) await press("ann", ref);
      told.length = 0;
      await playsInvited("bob");
      expect(told).toEqual(["ann has a new box"]);
      expect(await inBoxes("ann")).toEqual([{ kind: "egg", coins: 0, item: "trophy.club-host", why: { of: "friendsPlay", count: TROPHY_AT } }]);
      await playsInvited("cat");
      expect(told).toEqual(["ann has a new box"]);
    });

    describe("the coins for an invited friend", () => {
      it("are in no purse until their box is opened, each box pays its own, and says what for", async () => {
        await bring("bob");
        expect(await inBoxes("bob")).toEqual([
          { kind: "small", coins: joined, item: null, why: { of: "invitedBy", name: "ann" } },
          { kind: "club", coins: played, item: null, why: { of: "fiveGames" } }
        ]);
        expect(await inBoxes("ann")).toEqual([{ kind: "club", coins: inviter, item: null, why: { of: "bonusCame", name: "bob" } }]);
        expect([await purse("bob"), await purse("ann")]).toEqual([STARTING_COINS, STARTING_COINS]);

        const [first, second] = await waiting("bob");
        expect(await press("bob", second!.ref)).toEqual({ awarded: played, balance: STARTING_COINS + played });
        expect(await waiting("bob")).toEqual([first]);
        expect(await press("bob", first!.ref)).toEqual({ awarded: joined, balance: STARTING_COINS + played + joined });
        expect(await waiting("bob")).toEqual([]);
        expect(await press("ann", (await waiting("ann"))[0]!.ref)).toEqual({ awarded: inviter, balance: STARTING_COINS + inviter });
        expect(told).toEqual([`bob ${played} ${STARTING_COINS + played}`, `bob ${joined} ${STARTING_COINS + played + joined}`, `ann ${inviter} ${STARTING_COINS + inviter}`]);
      });

      it("pressed at once in two tabs, on two devices and at two servers they are paid once", async () => {
        await bring("bob");
        const other = await serve(await again());
        const [box] = await waiting("ann");
        const answers = (await Promise.all([ask, other, ask, other, ask, other].map((by) => press("ann", box!.ref, by)))) as { awarded: number; balance: number }[];
        expect(answers.map(({ awarded }) => awarded).sort((a, b) => a - b)).toEqual([0, 0, 0, 0, 0, inviter]);
        expect(answers.map(({ balance }) => balance)).toEqual(answers.map(() => STARTING_COINS + inviter));
        // Pressed again later: a page whose answer was lost on the way.
        expect(await press("ann", box!.ref, other)).toEqual({ awarded: 0, balance: STARTING_COINS + inviter });
        expect(await waiting("ann", other)).toEqual([]);
      });

      it("wait beside a purse that has no room for them, and come once it has", async () => {
        await bring("bob");
        const [box] = await waiting("ann");
        const spend = (delta: number, ref: string) => storage.applyLedger({ id: ref, userId: idOf("ann"), delta, reason: "admin_adjust", ref, now });
        await spend(WALLET_LIMIT - STARTING_COINS - inviter + 1, "one too many");
        expect(await press("ann", box!.ref)).toBe("409 purse_full");
        expect([await waiting("ann"), await purse("ann"), told]).toEqual([[box], WALLET_LIMIT - inviter + 1, []]);
        await spend(-1, "one less");
        expect(await press("ann", box!.ref)).toEqual({ awarded: inviter, balance: WALLET_LIMIT });
        // One that is open already is not refused for want of room.
        expect(await press("ann", box!.ref)).toEqual({ awarded: 0, balance: WALLET_LIMIT });
      });

      it("count for the panel's flows of coins at the opening, not before", async () => {
        const flows = async () => {
          const all = await new AdminAnalyticsService(storage, () => now, { resolve: () => "LV" }).coins(7);
          return all.filter(({ reason }) => reason === "invite_bonus");
        };
        await bring("bob");
        now += DAY;
        expect(await flows()).toEqual([]);
        await press("ann", (await waiting("ann"))[0]!.ref);
        expect(await flows()).toMatchObject([{ reason: "invite_bonus", inflow: inviter, players: 1 }]);
      });

      it("go with the account they wait for, and stay when the friend's goes, name and all", async () => {
        await bring("bob");
        await storage.hardDeleteUser(idOf("bob"));
        expect(await inBoxes("ann")).toEqual([{ kind: "club", coins: inviter, item: null, why: { of: "bonusCame", name: "bob" } }]);
        const [box] = await waiting("ann");
        await storage.hardDeleteUser(idOf("ann"));
        expect(await press("ann", box!.ref)).toBe("401 unauthorized");
        expect(await storage.runScript(rowsOf(z.unknown(), { sql: "SELECT ref FROM parcels", values: [] }), () => true)).toEqual([]);
      });

      it("opened while the account is deleted: it is there and paid, or gone, and the server never fails over it", async () => {
        await bring("bob");
        for (let round = 0; round < 12; round += 1) {
          const name = `guest-${round}`;
          await bring(name);
          const [box] = await waiting(name);
          const [answer] = await Promise.all([press(name, box!.ref), storage.hardDeleteUser(idOf(name)), press(name, box!.ref)]);
          expect([{ awarded: joined, balance: STARTING_COINS + joined }, { awarded: 0, balance: STARTING_COINS + joined }, "409 gone", "401 unauthorized"], JSON.stringify(answer)).toContainEqual(answer);
        }
      });
    });

    describe("a thing that was earned", () => {
      const hostBoxes = [
        { kind: "egg", coins: 0, item: TITLE, why: { of: "friendsPlay", count: TITLE_AT } },
        { kind: "egg", coins: 0, item: FRAME, why: { of: "friendsPlay", count: FRAME_AT } }
      ];
      const eggs = async (who: string) => (await inBoxes(who)).filter(({ item }) => item !== null);

      it("comes in an egg the first time it is looked for, says what for, pays nothing, and never comes again", async () => {
        expect(await waiting("ann")).toEqual([]);
        for (let n = 1; n < TITLE_AT; n += 1) await bring();
        expect(await eggs("ann")).toEqual([]);
        await bring();
        expect(await eggs("ann")).toEqual(hostBoxes.slice(0, 1));
        expect(await eggs("ann")).toEqual(hostBoxes.slice(0, 1));
        const egg = (await waiting("ann")).find(({ item }) => item === TITLE)!;
        expect(await press("ann", egg.ref)).toEqual({ awarded: 0, balance: STARTING_COINS });
        expect(await eggs("ann")).toEqual([]);
        expect(await press("ann", egg.ref)).toEqual({ awarded: 0, balance: STARTING_COINS });

        while (friends < FRAME_AT) await bring();
        expect(await eggs("ann")).toEqual(hostBoxes.slice(1));
      });

      it("a trophy and an emblem for the same deed are two eggs", async () => {
        await giveToACup("ann");
        expect(await inBoxes("ann")).toEqual([
          { kind: "egg", coins: 0, item: "reward.emblem.club-patron", why: { of: "newThing" } },
          { kind: "egg", coins: 0, item: "trophy.club-patron", why: { of: "newThing" } }
        ]);
      });

      it("looked for in several tabs at once it comes in one egg", async () => {
        await giveToACup("ann");
        const other = await serve(await again());
        const seen = await Promise.all([ask, other, ask, other].map((by) => waiting("ann", by)));
        for (const one of seen) expect(one).toEqual(seen[0]);
        expect(seen[0]).toHaveLength(2);
      });

      it("that is not the player's any more is shown no more: a cup whose coins were given back", async () => {
        await giveToACup("ann");
        expect(await waiting("ann")).toHaveLength(2);
        await storage.runScript(oneStatement(`UPDATE cup_donations SET state = 'refunded'`), () => true);
        expect(await waiting("ann")).toEqual([]);
      });

      it("of everything there is to earn: each once, but for what comes with a purchase", async () => {
        const all = { owned: ["frame.gold-casino", ...REWARDS.map(({ id }) => id)], trophies: TROPHY_IDS };
        const teams = { factsOf: async () => ({ team: "Night Owls", level: 30 }) };
        const everything = new ParcelService({ db: storage, profiles: { belongings: async () => all }, teams, onOpened: () => undefined, onLaid: () => undefined, clock: () => now, log: () => undefined });
        const { parcels } = await everything.waiting(idOf("ann"));
        const bought = REWARDS.filter(({ withPurchase }) => withPurchase);
        expect(bought).toHaveLength(5);
        expect(parcels.map(({ item }) => item).sort()).toEqual([...REWARDS.filter((one) => !bought.includes(one)).map(({ id }) => id), ...TROPHY_IDS].sort());
        const ofTheCrystal = parcels.filter(({ why }) => why.of === "crystalBack");
        expect(Object.fromEntries(ofTheCrystal.map(({ item, why }) => [item, why]))).toEqual(Object.fromEntries(CRYSTAL_BONUSES.map(({ id, level }) => [id, { of: "crystalBack", team: "Night Owls", level }])));
        expect(parcels.filter(({ why }) => why.of !== "newThing" && why.of !== "crystalBack").map(({ item, why }) => [item, why])).toEqual([
          [FRAME, { of: "friendsPlay", count: FRAME_AT }],
          [TITLE, { of: "friendsPlay", count: TITLE_AT }],
          ["trophy.club-host", { of: "friendsPlay", count: FRIENDS_CONFIG.hostSteps.trophy }]
        ]);
      });

      it("a bonus of a team is none for who has left it since it was asked what they own", async () => {
        const teams = { factsOf: async () => undefined };
        const late = new ParcelService({ db: storage, profiles: { belongings: async () => ({ owned: [CRYSTAL_BONUSES[0]!.id, TITLE], trophies: [] }) }, teams, onOpened: () => undefined, onLaid: () => undefined, clock: () => now, log: () => undefined });
        expect((await late.waiting(idOf("ann"))).parcels.map(({ item }) => item)).toEqual([TITLE]);
      });

      it("what was bought is no egg: the store has shown it", async () => {
        const buy = (item: string) => storage.applyLedger({ id: item, userId: idOf("ann"), delta: -1, reason: "store_purchase", ref: item, now });
        await buy("title.night-owl");
        await buy("frame.gold-casino");
        expect(await waiting("ann")).toEqual([]);
      });

      describe("in the lobby itself, where no page asks again: its pages are told once, when there is a box", () => {
        const [doubles, slayer, roller] = ["reward.title.lord-of-doubles", "trophy.boss-slayer", "trophy.high-roller"];
        let looks: Promise<void>[];
        let store: StoreService;
        const look = (userId: string): void => void looks.push(service.look(userId));

        beforeEach(async () => {
          looks = [];
          store = new StoreService(wallet, { onPurchase: look });
          await storage.applyLedger({ id: "rich", userId: idOf("ann"), delta: 50_000_000, reason: "admin_adjust", ref: "rich", now });
          // As the lobby opened.
          expect(await waiting("ann")).toEqual([]);
        });
        const buy = async (item: string): Promise<void> => {
          expect(await store.purchase(idOf("ann"), item, now)).toMatchObject({ ok: true });
          await Promise.all(looks);
        };

        it("the last engraving of a set in the vault", async () => {
          for (const level of [1, 2]) {
            for (let pip = 0; pip <= 6; pip += 1) {
              expect(told).toEqual([]);
              await buy(`vault.${pip}-${pip}.${level}`);
            }
          }
          expect(told).toEqual(["ann has a new box"]);
          expect(await things("ann")).toEqual([doubles]);
          await buy("vault.0-1.1");
          await buy("vault.0-1.1");
          expect(told).toHaveLength(1);
        });

        it("the purchase that makes a High Roller", async () => {
          let worth = 0;
          for (const { id, price } of STORE_CATALOG.filter(({ requires, retired, hidden, season }) => !requires && !retired && !hidden && !season).sort((a, b) => b.price - a.price)) {
            if (worth >= 10_000_000) break;
            expect(told, id).toEqual([]);
            await buy(id);
            worth += price;
          }
          expect(told).toEqual(["ann has a new box"]);
          expect(await things("ann")).toEqual([roller]);
        });

        it("the week's reward for the bosses, and no other of the week", async () => {
          const weekly = new WeeklyTaskService({ stats: { countMpFinishedSince: async () => 99, countSpTaskWins: async () => 99 }, wallet, clock: () => now, onClaimed: look });
          const [bosses, others] = [WEEKLY_TASKS.filter((task) => "variant" in task), WEEKLY_TASKS.filter((task) => !("variant" in task))];
          for (const { id } of [...others, ...bosses, ...bosses]) {
            expect(await weekly.claim(idOf("ann"), id, now)).toMatchObject({ ok: true });
            await Promise.all(looks);
            expect(told, id).toHaveLength(bosses.some((task) => task.id === id) ? 1 : 0);
          }
          expect(await things("ann")).toEqual([slayer]);
          expect(looks).toHaveLength(others.length + bosses.length);
        });

        it("a team that was founded, and nothing for who joins one", async () => {
          const teams = await TeamService.start({
            db: storage, accounts: storage, crests: { prepare: async () => undefined }, words: { list: () => [], filter: (text) => text }, onBalance: () => undefined, onFounded: look,
            tell: () => undefined, onlineSince: () => undefined, arePayoutsOn: () => true, isCrystalOn: () => true, clock: () => now
          });
          const wish = { pressId: "press", name: "Night Owls", tag: "OWL", crest: "1-1-1-1-2-1-v1" };
          expect(await teams.found(idOf("bob"), wish)).toBe("gone");
          const { teamId } = (await teams.found(idOf("ann"), wish)) as { readonly teamId: string };
          await teams.found(idOf("ann"), wish);
          await join("cat");
          await teams.apply(idOf("cat"), teamId);
          await teams.letIn({ leaderId: idOf("ann"), teamId, applicantId: idOf("cat") });
          await Promise.all(looks);
          expect(told).toEqual(["ann has a new box"]);
          expect(await inBoxes("ann")).toEqual([{ kind: "egg", coins: 0, item: "trophy.team-founder", why: { of: "newThing" } }]);
          expect(await waiting("cat")).toEqual([]);
        });

        it("however many look at once, and never for what an account from before the parcels has long had", async () => {
          await giveToACup("ann");
          await join("cat", Date.now() - DAY);
          await giveToACup("cat");
          await Promise.all(["ann", "cat", "ann", "cat", "ann", "ann", "ann", "ann"].map((who) => service.look(idOf(who))));
          expect(told).toEqual(["ann has a new box"]);
          expect([await things("ann"), await things("cat")]).toEqual([["reward.emblem.club-patron", "trophy.club-patron"], []]);
        });

        it("a database that fails costs nobody the purchase, and the log does not say whose it was", async () => {
          vi.spyOn(ParcelStore.prototype, "lay").mockRejectedValueOnce(new Error("account-ann"));
          await buy("vault.0-0.1");
          expect(logged).toEqual(["[parcels] nobody was told whether a new thing waits (Error)"]);
          expect(told).toEqual([]);
          vi.restoreAllMocks();
        });
      });

      describe("before there were parcels", () => {
        const old = async (name: string) => {
          await join(name, Date.now() - DAY);
          await giveToACup(name);
        };

        it("is not given again to an account from before, and what that earns from now on is", async () => {
          await old("cat");
          expect([await waiting("cat"), await waiting("cat")]).toEqual([[], []]);
          await play("cat", 5);
          expect(await things("cat")).toEqual(["trophy.win-streak"]);
        });

        it("of an account from before with nothing yet the first thing comes in an egg", async () => {
          await join("cat", Date.now() - DAY);
          expect(await waiting("cat")).toEqual([]);
          await play("cat", 5);
          expect(await things("cat")).toEqual(["trophy.win-streak"]);
        });

        it("is not given again however many tabs look for the first time at once", async () => {
          await old("cat");
          const other = await serve(await again());
          expect(await Promise.all([ask, other, ask, other, ask, other].map((by) => waiting("cat", by)))).toEqual([[], [], [], [], [], []]);
        });

        it("coins that wait are shown all the same", async () => {
          await old("cat");
          const code = await referrals.codeOf(idOf("cat"), now - 1);
          await join("dan");
          await referrals.claim(idOf("dan"), code, now);
          await referrals.played(idOf("dan"), now);
          expect(await inBoxes("cat")).toEqual([{ kind: "club", coins: inviter, item: null, why: { of: "bonusCame", name: "dan" } }]);
        });
      });

      /** `who` gave to a cup that was then played. */
      async function giveToACup(who: string): Promise<void> {
        await storage.runScript(aGiftToACup(idOf(who), now), () => true);
      }
      /** `who` wins so many rated games online in a row. */
      async function play(who: string, wins: number): Promise<void> {
        for (let n = 0; n < wins; n += 1) {
          await storage.recordUserMatchOutcome(`${who}-${n}`, idOf(who), "win", now + n);
          await storage.recordGameResult({ id: `mp:${who}-${n}:${idOf(who)}`, userId: idOf(who), mode: "mp", placement: 1, roundCount: 7, bidMet: 7, bidExceeded: 0, bidMissed: 0, completedAt: now + n });
        }
      }
    });

    it("one a newer release has laid, for a reason nobody knows here, hides no other and waits on", async () => {
      await bring("bob");
      const lay = (ref: string, params: unknown): Promise<unknown> =>
        storage.runScript(rowsOf(z.unknown(), { sql: `INSERT INTO parcels (user_id, ref, kind, coins, reason, params, created_at) VALUES (@1, @2, 'small', 7, 'of_next_year', @3, 1)`, values: [idOf("ann"), ref, JSON.stringify(params)] }), () => true);
      await lay("crystal", { of: "crystal", level: 7 });
      await lay("nothing", {});
      expect((await inBoxes("ann")).map(({ why }) => why)).toEqual([{ of: "bonusCame", name: "bob" }]);
      expect(await storage.runScript(rowsOf(z.unknown(), { sql: "SELECT ref FROM parcels WHERE reason = 'of_next_year' AND opened_at IS NULL", values: [] }), () => true)).toHaveLength(2);
    });

    it("asked and opened while the account is deleted no question fails", async () => {
      const parcels = new ParcelStore(storage);
      const things = ["trophy.win-streak", "trophy.club-patron"].map((item) => ({ item, why: { of: "newThing" as const } }));
      for (let round = 0; round < 40; round += 1) {
        const name = await bring(`gone-${round}`);
        const id = idOf(name);
        const box = (await parcels.waiting(id, [], now))[0]!;
        // So many ask the database at once from now on: else those that come first are done before the others are connected.
        await Promise.all(Array.from({ length: 6 }, () => storage.getUserById(id)));
        const [deleted, ...ended] = await Promise.allSettled([storage.hardDeleteUser(id), parcels.waiting(id, things, now), parcels.open(id, box.ref, now), parcels.waiting(id, things, now), parcels.open(id, box.ref, now)]);
        expect(deleted).toEqual({ status: "fulfilled", value: "deleted" });
        expect(ended.filter(({ status }) => status === "rejected")).toEqual([]);
      }
      expect(await storage.runScript(rowsOf(z.unknown(), { sql: "SELECT ref FROM parcels WHERE user_id LIKE 'account-gone%'", values: [] }), () => true)).toEqual([]);
    });

    describe("over HTTP", () => {
      it("takes nothing from a guest, and knows one account's boxes in no other's hands", async () => {
        await bring("bob");
        const [box] = await waiting("bob");
        expect([await ask(null, "GET", "/parcels"), await ask(null, "POST", "/parcels/open", { ref: box!.ref }), await ask("nobody", "GET", "/parcels")]).toEqual([
          [401, { error: "unauthorized" }],
          [401, { error: "unauthorized" }],
          [401, { error: "unauthorized" }]
        ]);
        for (const ref of [box!.ref, "first-look", `${idOf("bob")}:played`, "x"]) expect(await press("ann", ref), ref).toBe("409 gone");
        // The server's own names of the rows open nothing for their owner either.
        expect(await press("bob", `${idOf("bob")}:played`)).toBe("409 gone");
        expect(await purse("bob")).toBe(STARTING_COINS);
      });

      it("refuses what it can not read, and leaves other addresses to others", async () => {
        for (const body of [undefined, "{", {}, { ref: "" }, { ref: 1 }, { ref: "x".repeat(65) }, { ref: "x", coins: 1 }]) expect(await ask("ann", "POST", "/parcels/open", body)).toEqual([400, { error: "invalid_input" }]);
        for (const [method, path] of [["POST", "/parcels"], ["GET", "/parcels/open"], ["GET", "/parcels/"]] as const) expect(await ask("ann", method, path)).toEqual([404, { error: "not_found" }]);
        expect((await ask("ann", "GET", "/parcelsandmore"))[0]).toBe(404);
        expect(await ask(null, "OPTIONS", "/parcels/open")).toEqual([204, null]);
      });

      it("one account that asks without end is refused, and nobody else", async () => {
        await join("bob");
        let status = 200;
        for (let n = 0; n < 2_000 && status === 200; n += 1) [status] = await ask("ann", "POST", "/parcels/open", { ref: "x" }).then(([answer]) => [answer === 409 ? 200 : answer]);
        expect(status).toBe(429);
        expect(await waiting("bob")).toEqual([]);
        now += 60 * 60_000;
        expect(await waiting("ann")).toEqual([]);
      });

      it("a database that fails is no answer that says what is in it", async () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        vi.spyOn(storage, "runScript").mockRejectedValue(new Error("account-ann"));
        expect(await ask("ann", "GET", "/parcels")).toEqual([500, { error: "internal_error" }]);
        expect(error.mock.calls.flat().join()).not.toContain("account-");
        vi.restoreAllMocks();
      });
    });
  });
});

function* oneStatement(sql: string) {
  yield { sql, values: [] };
}

/** A donation to a cup that is played and paid. */
function* aGiftToACup(userId: string, now: number) {
  yield {
    sql: `INSERT INTO cups (id, game, local_start, tz, starts_at, state, entry_fee, guarantee, seed_commit, seed) VALUES (@1, 'poker', '2027-01-02T10:00', 'Europe/Riga', @2, 'paid', 500, 0, 'c', 's')`,
    values: [`cup-${userId}`, now]
  };
  yield { sql: `INSERT INTO cup_donations (user_id, id, cup_id, display_name, amount, state, created_at) VALUES (@1, 'd', @2, 'somebody', 1000, 'confirmed', @3)`, values: [userId, `cup-${userId}`, now] };
}

describeIfPostgres("a box that is opened at a bad moment", () => {
  let schema: TestSchema;
  let storage: PostgresStorage;
  const [ann, code] = ["account-ann", "ABC234"];

  beforeEach(async () => {
    schema = await createTestSchema("parcels_dying");
    storage = await PostgresStorage.open(schema.url);
  });
  afterEach(async () => {
    await storage.close();
    await schema.drop();
  });

  const walletOf = (): WalletService => new WalletService({ coins: storage, clock: () => 1 });
  /** Somebody new for whose friend a box waits. */
  async function withBox(nth: number) {
    const [id, friend] = [`${ann}-${nth}`, `friend-${nth}`];
    for (const one of [id, friend]) await storage.createUser({ id: one, username: one, usernameNorm: one, passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
    await walletOf().grantSignupBonus(id);
    const store = new ReferralStore(storage, () => `${code}${nth}`);
    await store.claim(friend, await store.codeOf(id, 1), 1);
    await store.played(friend, 1);
    return { id, box: (await new ParcelStore(storage).waiting(id, [], 1))[0]! };
  }

  /** `deed`, begun while the account is being deleted: it has read the account by then, and waits for the end of that. */
  async function whileDeleted<T>(id: string, deed: () => Promise<T>): Promise<T> {
    await schema.sql.query("BEGIN");
    await schema.sql.query("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", [id]);
    const done = deed();
    done.catch(() => undefined);
    const waits = `SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND datname = current_database() AND pg_backend_pid() = ANY (pg_blocking_pids(pid))`;
    await vi.waitFor(async () => expect((await schema.sql.query(waits)).rowCount).toBeGreaterThan(0));
    await schema.sql.query("DELETE FROM users WHERE id = $1", [id]);
    await schema.sql.query("COMMIT");
    return done;
  }

  it("while the account is being deleted is gone, and nothing fails", async () => {
    const { id, box } = await withBox(0);
    await schema.sql.query("DELETE FROM coin_balances WHERE user_id = $1", [id]);
    expect(await whileDeleted(id, () => new ParcelStore(storage).open(id, box.ref, 1))).toBe("gone");
  });

  it("laid while its owner is being deleted is not there, whoever it is, and neither waits for the other for ever", async () => {
    const store = new ReferralStore(storage);
    const { id } = await withBox(1);
    await schema.sql.query("UPDATE referrals SET paid_at = NULL");
    expect(await whileDeleted(id, () => store.payInviter(id, 1))).toEqual([]);
    for (const [nth, lay] of [store.payJoined.bind(store), store.played.bind(store)].entries()) {
      await withBox(nth + 2);
      const friend = `friend-${nth + 2}`;
      await schema.sql.query("UPDATE referrals SET played_at = NULL, paid_at = NULL");
      await schema.sql.query("DELETE FROM parcels");
      expect(await whileDeleted(friend, () => lay(friend, 1))).toEqual([]);
      expect((await schema.sql.query("SELECT 1 FROM referrals WHERE invited_id = $1 AND played_at IS NOT NULL", [friend])).rowCount).toBe(0);
    }
  });

  it("by a server that dies is paid and open, or neither, wherever it stopped; the next one pays it once", async () => {
    const wallet = walletOf();
    const parcels = new ParcelStore(storage);
    let [unpaid, paid] = [0, 0];
    for (let statements = 0; paid === 0 || statements < 12; statements += 1) {
      const { id, box } = await withBox(statements);

      const pool = new DyingPool(schema.url);
      const dying = await PostgresStorage.fromPool(pool as never);
      pool.left = statements;
      await new ParcelStore(dying).open(id, box.ref, 1).catch(() => undefined);
      await pool.end();

      const isPaid = (await wallet.getBalance(id)) === STARTING_COINS + inviter;
      expect(await parcels.waiting(id, [], 1), `died after ${statements}`).toEqual(isPaid ? [] : [box]);
      if (isPaid) paid += 1;
      else unpaid += 1;
      expect(await parcels.open(id, box.ref, 1)).toEqual({ awarded: isPaid ? 0 : inviter, balance: STARTING_COINS + inviter });
      expect(await wallet.getBalance(id)).toBe(STARTING_COINS + inviter);
      expect(statements).toBeLessThan(40);
    }
    expect(unpaid).toBeGreaterThan(5);
  });
});
