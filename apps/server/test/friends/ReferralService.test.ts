import { FRIENDS_CONFIG, INVITE_COINS } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ReferralService } from "../../src/friends/ReferralService.js";
import { ParcelStore } from "../../src/storage/ParcelStore.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { ReferralStore } from "../../src/storage/ReferralStore.js";
import type { Script } from "../../src/storage/script.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { utcDayKey } from "../../src/time/utcDay.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";

const DAY = 86_400_000;
const { inviteGames, inviteDaysPlayed } = FRIENDS_CONFIG;
/** The first day is the one bob registers on, late in the evening. */
const REGISTERED = Date.UTC(2027, 0, 1, 23, 30);

const openSqlite = async () => {
  const storage = new SqliteStorage({ filename: ":memory:" });
  return { storage, drop: () => storage.close() };
};
const openPostgres = async () => {
  const schema = await createTestSchema("referrals");
  const storage = await PostgresStorage.open(schema.url);
  const drop = async () => {
    await storage.close();
    await schema.drop();
  };
  return { storage, drop };
};

/** SQLite always runs; PostgreSQL runs when `TEST_POSTGRES_DATABASE_URL` is set. */
describe.each([
  { name: "SQLite", open: openSqlite, available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("invitations on $name", ({ open, available }) => {
  describe.runIf(available)("from the link to the gifts", () => {
    let now: number;
    let storage: SqliteStorage | PostgresStorage;
    let wallet: WalletService;
    let referrals: ReferralService;
    let drop: () => Promise<void>;
    let games = 0;

    beforeEach(async () => {
      ({ storage, drop } = await open());
      const clock = () => now;
      wallet = new WalletService({ coins: storage, clock });
      referrals = new ReferralService({ store: new ReferralStore(storage), games: storage, clock });
      now = REGISTERED - 40 * DAY;
      await register("ann");
      const code = await referrals.codeOf("ann");
      now = REGISTERED;
      await register("bob");
      expect(await referrals.claim("bob", code, true)).toEqual({ answer: "claimed", inviterId: "ann", friends: true });
    });

    afterEach(() => drop());

    const register = async (id: string) => {
      await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: now, updatedAt: now });
      await wallet.grantSignupBonus(id);
    };
    /** bob finishes a game on each of the `days`, the first of them being 0. */
    const play = async (mode: "mp" | "sp", ...days: readonly number[]) => {
      for (const day of days) {
        now = REGISTERED + day * DAY;
        const how = mode === "sp" ? { difficulty: "hard" as const, durationMs: 300_000 } : {};
        await storage.recordGameResult({ id: `g${(games += 1)}`, userId: "bob", mode, placement: 4, roundCount: 7, bidMet: 7, bidExceeded: 0, bidMissed: 0, completedAt: now, ...how });
      }
    };
    /** bob's run of the weekly league on this day. */
    const league = async (day: number, state: "finished" | "expired") => {
      now = REGISTERED + day * DAY;
      const [ended, points] = state === "finished" ? [now, 40] : [null, null];
      const statements = [
        { sql: `INSERT INTO league_weeks (week, state, bands) VALUES ('w', 'open', '[]') ON CONFLICT DO NOTHING`, values: [] },
        { sql: `INSERT INTO league_groups (id, week, band, nr, seed) VALUES ('g', 'w', 0, 0, 's') ON CONFLICT DO NOTHING`, values: [] },
        { sql: `INSERT INTO league_days (group_id, day, seed, dealers) VALUES ('g', @1, 's', '[]')`, values: [utcDayKey(now)] },
        {
          sql: `INSERT INTO league_runs (user_id, day, group_id, state, actions, hints, started_at, finished_at, points) VALUES ('bob', @1, 'g', @2, '[]', '[]', @3, @4, @5)`,
          values: [utcDayKey(now), state, now, ended, points]
        }
      ];
      await storage.runScript(
        (function* (): Script<void> {
          for (const statement of statements) yield statement;
        })(),
        () => true
      );
    };
    /** The coins that wait for each. */
    const waits = () => Promise.all(["bob", "ann"].map(async (id) => (await new ParcelStore(storage).waiting(id, [], now)).reduce((sum, { coins }) => sum + coins, 0)));
    const both = [{ userId: "bob", coins: INVITE_COINS.played }, { userId: "ann", coins: INVITE_COINS.inviter }];

    it("the last of the three things that are asked for brings gifts for both, and no game after it brings more", async () => {
      await play("sp", 0, 0, 1, 4);
      expect(await referrals.played("bob")).toEqual([]);
      expect(await waits()).toEqual([5_000, 0]);
      await play("mp", 4);
      expect(await referrals.played("bob")).toEqual(both);
      expect(await waits()).toEqual([15_000, 25_000]);
      await play("mp", 5, 6);
      expect(await Promise.all([referrals.played("bob"), referrals.played("bob")])).toEqual([[], []]);
      expect(await waits()).toEqual([15_000, 25_000]);
    });

    it("too few games, too few days or no game at the server's tables bring nothing", async () => {
      const progress = () => referrals.progress("bob");
      expect(await progress()).toEqual({ games: 0, days: 0, atServer: false });
      // Five games in one evening, the last of them after midnight (UTC): two days.
      await play("mp", 0, 0, 0, 0, 0.05);
      expect(await progress()).toEqual({ games: inviteGames, days: inviteDaysPlayed - 1, atServer: true });
      expect(await referrals.played("bob")).toEqual([]);
      await play("sp", 2);
      expect(await referrals.played("bob")).toEqual(both);
    });

    it("four games on four days are one too few", async () => {
      await play("mp", 0, 1, 2, 3);
      expect(await referrals.progress("bob")).toEqual({ games: 4, days: 4, atServer: true });
      expect(await referrals.played("bob")).toEqual([]);
      await play("sp", 3);
      expect(await referrals.played("bob")).toEqual(both);
    });

    it("games against bots alone, which a script can report, bring nothing, however many", async () => {
      await play("sp", 0, 1, 2, 3, 4, 5, 6, 7);
      expect(await referrals.progress("bob")).toEqual({ games: 8, days: 8, atServer: false });
      expect(await referrals.played("bob")).toEqual([]);
      expect(await waits()).toEqual([5_000, 0]);
    });

    it("a finished game of the weekly league is one the server judged; one that ran out is no game", async () => {
      await play("sp", 0, 0, 1, 2);
      await league(3, "expired");
      expect(await referrals.progress("bob")).toEqual({ games: 4, days: 3, atServer: false });
      expect(await referrals.played("bob")).toEqual([]);
      await league(4, "finished");
      expect(await referrals.progress("bob")).toEqual({ games: 5, days: 4, atServer: true });
      expect(await referrals.played("bob")).toEqual(both);
    });

    it("who came by nobody's link plays without a bonus", async () => {
      for (let day = 0; day < 5; day += 1) {
        await storage.recordGameResult({ id: `a${day}`, userId: "ann", mode: "mp", placement: 1, roundCount: 7, bidMet: 7, bidExceeded: 0, bidMissed: 0, completedAt: now + day * DAY });
      }
      now += 9 * DAY;
      expect(await referrals.progress("ann")).toEqual({ games: 5, days: 5, atServer: true });
      expect(await referrals.played("ann")).toEqual([]);
    });
  });
});
