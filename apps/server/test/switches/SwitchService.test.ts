import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { SWITCH_KEYS, SWITCHES, type SwitchKey } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { SwitchStore } from "../../src/storage/SwitchStore.js";
import { SwitchService } from "../../src/switches/SwitchService.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";

const NOW = 1_800_000_000_000;
const ADMIN = { ip: "10.0.0.1" };

type Storage = SqliteStorage | PostgresStorage;
/** One database, and the storage of each server process that is started on it. */
type Open = () => Promise<{ readonly connect: () => Promise<Storage>; readonly drop: () => Promise<void> }>;

const openSqlite: Open = async () => {
  const dir = mkdtempSync(join(tmpdir(), "switches-"));
  return {
    connect: async () => new SqliteStorage({ filename: join(dir, "game.sqlite") }),
    drop: async () => rmSync(dir, { recursive: true, force: true })
  };
};

const openPostgres: Open = async () => {
  const schema = await createTestSchema("switches");
  return { connect: () => PostgresStorage.open(schema.url), drop: () => schema.drop() };
};

/** SQLite always runs; PostgreSQL runs when `TEST_POSTGRES_DATABASE_URL` is set. */
describe.each([
  { name: "SQLite", open: openSqlite, available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("the switches on $name", ({ open, available }) => {
  describe.runIf(available)("of a server", () => {
    let database: Awaited<ReturnType<Open>>;
    let logged: string[];
    let running: { readonly service: SwitchService; readonly storage: Storage }[];

    beforeEach(async () => {
      // Only the ticking stands still: the database answers in its own time.
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      logged = [];
      running = [];
      database = await open();
    });

    afterEach(async () => {
      vi.useRealTimers();
      await stopAll();
      await database.drop();
    });

    async function server(around: (store: SwitchStore) => Pick<SwitchStore, "list" | "set"> = (store) => store, missing: readonly SwitchKey[] = []) {
      const storage = await database.connect();
      const service = new SwitchService({ store: around(new SwitchStore(storage)), missing, clock: () => NOW, log: (line) => logged.push(line) });
      running.push({ service, storage });
      await service.start();
      return service;
    }

    async function stopAll(): Promise<void> {
      for (const { service, storage } of running.splice(0)) {
        await service.stop();
        await storage.close();
      }
    }

    /** The servers' next reading comes, and is done. */
    async function readAgain(...services: readonly SwitchService[]): Promise<void> {
      await vi.advanceTimersByTimeAsync(15_000);
      await Promise.all(services.map((service) => service.stop()));
    }

    it("a part is off at once and after a restart, until it is switched on; the others stay on", async () => {
      const before = await server();
      expect([before.isOn("social"), before.off()]).toEqual([true, []]);

      await before.set("social", false, "Too many connections", ADMIN);
      expect([before.isOn("social"), before.isOn("inviteBonus"), before.off()]).toEqual([false, true, ["social"]]);
      await stopAll();

      const after = await server();
      expect([after.isOn("social"), after.isOn("inviteBonus")]).toEqual([false, true]);
      await after.set("inviteBonus", false, "Someone invites bots", ADMIN);
      expect(after.off()).toEqual(["social", "inviteBonus"]);
      await after.set("social", true, "All is well again", ADMIN);
      expect(after.off()).toEqual(["inviteBonus"]);
      await stopAll();

      expect((await server()).off()).toEqual(["inviteBonus"]);
    });

    it("what a server can not do is off there, whatever the admin turns, and nobody hears of a change; another server can do it", async () => {
      const [without, other] = [await server(undefined, ["privateTranslate"]), await server()];
      const heard: (readonly SwitchKey[])[] = [];
      without.onChange((off) => heard.push(off));
      expect([without.isOn("privateTranslate"), without.off(), other.off()]).toEqual([false, ["privateTranslate"], []]);

      await without.set("privateTranslate", false, "It costs too much", ADMIN);
      await without.set("privateTranslate", true, "It is paid for", ADMIN);
      expect([without.isOn("privateTranslate"), without.view().find(({ key }) => key === "privateTranslate")?.on, heard]).toEqual([false, false, []]);
      await without.set("social", false, "Too many connections", ADMIN);
      expect(heard).toEqual([["social", "privateTranslate"]]);
      await readAgain(other);
      expect(other.off()).toEqual(["social"]);
    });

    it("two servers on one database agree after 15 seconds, and until then each goes by what it knows", async () => {
      const [one, other] = [await server(), await server()];
      await other.set("inviteBonus", false, "Someone invites bots", ADMIN);
      await one.set("social", false, "Too many connections", ADMIN);
      expect(other.isOn("social")).toBe(true);

      await readAgain(one, other);

      expect([one.off(), other.off()]).toEqual([["social", "inviteBonus"], ["social", "inviteBonus"]]);
    });

    /** A server whose next reading has its rows already, and is not done before `release`. */
    async function serverInReading() {
      const held: (() => void)[] = [];
      let holds = false;
      let readings = 0;
      const service = await server((store) => ({
        set: (change, ip) => store.set(change, ip),
        list: async () => {
          readings += 1;
          const rows = await store.list();
          if (holds) await new Promise<void>((resolve) => held.push(resolve));
          return rows;
        }
      }));
      holds = true;
      await vi.advanceTimersByTimeAsync(15_000);
      await vi.waitFor(() => expect(held).not.toEqual([]));
      holds = false;
      return { service, release: () => held.forEach((resolve) => resolve()), readings: () => readings };
    }

    it("a reading that began before a change does not bring back what was before it", async () => {
      const { service, release } = await serverInReading();
      const change = service.set("social", false, "Too many connections", ADMIN);
      release();
      await change;
      await service.stop();
      expect(service.isOn("social")).toBe(false);
    });

    it("has stopped when the reading under way is done, and reads no more", async () => {
      const { service, release, readings } = await serverInReading();
      const heard: string[] = [];
      const stopped = service.stop().then(() => heard.push("stopped"));
      await new Promise((resolve) => setTimeout(resolve, 20));
      heard.push("released");
      release();
      await stopped;
      expect(heard).toEqual(["released", "stopped"]);

      const before = readings();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(readings()).toBe(before);
    });

    it("whoever listens hears what is off after each change, also after another server's, and nothing when all stays as it was", async () => {
      const [one, other] = [await server(), await server()];
      const heard: Record<string, (readonly SwitchKey[])[]> = { one: [], other: [] };
      one.onChange((off) => heard.one!.push(off));
      one.onChange(() => {
        throw new Error("a listener that fails");
      });
      one.onChange((off) => heard.one!.push(off));
      other.onChange((off) => heard.other!.push(off));

      await one.set("social", true, "It is on already", ADMIN);
      expect(heard).toEqual({ one: [], other: [] });
      await one.set("social", false, "Too many connections", ADMIN);
      await one.set("social", false, "Still too many", ADMIN);
      expect(heard).toEqual({ one: [["social"], ["social"]], other: [] });
      expect(logged).toEqual(["[switches] somebody was not told of a change (Error)"]);

      await readAgain(other);
      expect(heard.other).toEqual([["social"]]);
      expect(heard.one).toHaveLength(2);

      await one.set("social", true, "All is well again", ADMIN);
      expect(heard.one!.slice(2)).toEqual([[], []]);
    });

    it("shows the admin every switch, what players see when it is off, and its last change", async () => {
      const service = await server();
      await service.set("inviteBonus", false, "Someone invites bots", ADMIN);
      await service.set("inviteBonus", true, "It has stopped", ADMIN);

      expect(service.view().map(({ key }) => key)).toEqual(SWITCH_KEYS);
      expect(service.view().slice(0, 2)).toMatchObject([
        { key: "social", whenOff: SWITCHES.social, on: true, lastChange: null },
        { key: "inviteBonus", whenOff: SWITCHES.inviteBonus, on: true, lastChange: { reason: "It has stopped", changedBy: "admin", changedAt: NOW } }
      ]);
    });

    it("a database that does not answer leaves everything as it is; without its first answer there is no start", async () => {
      let answers = true;
      const failing = (store: SwitchStore): Pick<SwitchStore, "list" | "set"> => ({
        set: (change, ip) => (answers ? store.set(change, ip) : Promise.reject(new Error("no answer"))),
        list: () => (answers ? store.list() : Promise.reject(new Error("no answer")))
      });
      const service = await server(failing);
      await service.set("social", false, "Too many connections", ADMIN);

      answers = false;
      await expect(service.set("social", true, "All is well again", ADMIN)).rejects.toThrow("no answer");
      await readAgain(service);
      expect(service.off()).toEqual(["social"]);
      expect(logged).toEqual(["[switches] could not be read again (Error)"]);

      await expect(server(failing)).rejects.toThrow("no answer");

      answers = true;
      await service.set("social", true, "All is well again", ADMIN);
      expect(service.off()).toEqual([]);
    });
  });
});
