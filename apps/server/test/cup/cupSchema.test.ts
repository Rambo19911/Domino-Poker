import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { createTestSchema, postgresUrl } from "./pgSchema.js";

/**
 * Migration 0019 in both dialects, through the real migration runners. Each test
 * writes a legal row first and then the illegal twin, so a typo in the SQL of the
 * test cannot make the illegal row "fail" for the wrong reason.
 */
interface Db {
  run(sql: string): Promise<void>;
  close(): Promise<void>;
}

async function openSqlite(): Promise<Db> {
  const file = join(tmpdir(), `cup-schema-${process.pid}-${Date.now()}-${Math.random()}.sqlite`);
  await new SqliteStorage({ filename: file }).close();
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = ON;");
  return {
    run: async (sql) => db.exec(sql),
    close: async () => {
      db.close();
      for (const suffix of ["", "-wal", "-shm"]) {
        rmSync(`${file}${suffix}`, { force: true });
      }
    }
  };
}

async function openPostgres(): Promise<Db> {
  const schema = await createTestSchema("cup_schema");
  await (await PostgresStorage.open(schema.url)).close();
  return {
    run: async (sql) => {
      await schema.sql.query(sql);
    },
    close: () => schema.drop()
  };
}

const dialects: readonly (readonly [string, () => Promise<Db>])[] = [
  ["SQLite", openSqlite],
  ...(postgresUrl ? ([["PostgreSQL", openPostgres]] as const) : [])
];

const USER = (id: string): string =>
  `INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at)
   VALUES ('${id}', '${id}', '${id}', 'x', 'avatar-01', 1, 1)`;
const CUP = (id: string, more: Record<string, string> = {}): string => {
  const row: Record<string, string> = {
    id: `'${id}'`,
    game: "'poker'",
    local_start: "'2026-12-19T10:00'",
    tz: "'Europe/Riga'",
    starts_at: "1766167200000",
    state: "'registration'",
    entry_fee: "20000",
    guarantee: "200000",
    ...more
  };
  return `INSERT INTO cups (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).join(", ")})`;
};
const ENTRY = (cup: string, user: string, more: Record<string, string> = {}): string => {
  const row: Record<string, string> = {
    cup_id: `'${cup}'`,
    user_id: `'${user}'`,
    attempt: "1",
    state: "'registered'",
    ...more
  };
  return `INSERT INTO cup_entries (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).join(", ")})`;
};
const STAGE = (idx: number, more: Record<string, string> = {}): string => {
  const row: Record<string, string> = {
    cup_id: "'c1'",
    idx: String(idx),
    rule: "'heats'",
    players: "9",
    tables: "3",
    lucky: "1",
    rounds: "7",
    state: "'pending'",
    ...more
  };
  return `INSERT INTO cup_stages (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).join(", ")})`;
};
const TABLE = (stage: number, tableNo: number, more: Record<string, string> = {}): string => {
  const row: Record<string, string> = {
    cup_id: "'c1'",
    stage_idx: String(stage),
    table_no: String(tableNo),
    state: "'seated'",
    ...more
  };
  return `INSERT INTO cup_tables (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).join(", ")})`;
};
const SEAT = (stage: number, tableNo: number, seat: number, user: string | null, more: Record<string, string> = {}) => {
  const row: Record<string, string> = {
    cup_id: "'c1'",
    stage_idx: String(stage),
    table_no: String(tableNo),
    seat: String(seat),
    user_id: user === null ? "NULL" : `'${user}'`,
    ...more
  };
  return `INSERT INTO cup_seats (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).join(", ")})`;
};
const CHECKPOINT = (stage: number, tableNo: number): string =>
  `INSERT INTO cup_checkpoints (cup_id, stage_idx, table_no, round_no, state_json)
   VALUES ('c1', ${stage}, ${tableNo}, 1, '{}')`;
const SEEDED = { seed: "'aa'", seed_commit: "'bb'" };

describe.each(dialects)("Weekly Cup schema (%s)", (_name, open) => {
  let db: Db;
  const legal = (sql: string): Promise<void> => db.run(sql);
  const illegal = async (sql: string): Promise<void> => {
    await expect(db.run(sql), sql).rejects.toThrow();
  };

  beforeEach(async () => {
    db = await open();
    await legal(USER("u1"));
    await legal(USER("u2"));
  });

  afterEach(async () => {
    await db.close();
  });

  describe("cups", () => {
    it("one row per id: a second cup for the same week is refused", async () => {
      await legal(CUP("c1"));
      await illegal(CUP("c1"));
    });

    it("takes every state of the state machine and no other", async () => {
      await legal(CUP("c-registration"));
      await legal(CUP("c-check-in", { state: "'check_in'", ...SEEDED }));
      await legal(CUP("c-running", { state: "'running'", stage_idx: "0", ...SEEDED }));
      await legal(CUP("c-finished", { state: "'finished'", ...SEEDED }));
      await legal(CUP("c-paid", { state: "'paid'", ...SEEDED }));
      await legal(CUP("c-cancelled", { state: "'cancelled'", cancel_reason: "'min_field'" }));
      await legal(CUP("c-refunded", { state: "'refunded'", cancel_reason: "'min_field'", ...SEEDED }));
      await illegal(CUP("c-open", { state: "'open'" }));
    });

    it("has a seed exactly from check-in on, always together with its commitment", async () => {
      await illegal(CUP("c1", { state: "'check_in'" }));
      await illegal(CUP("c2", { state: "'running'", stage_idx: "0" }));
      await illegal(CUP("c3", SEEDED));
      await illegal(CUP("c4", { state: "'check_in'", seed: "'aa'" }));
      await illegal(CUP("c5", { state: "'check_in'", seed_commit: "'bb'" }));
    });

    it("has a stage index exactly while it is running", async () => {
      await illegal(CUP("c1", { state: "'running'", ...SEEDED }));
      await illegal(CUP("c2", { stage_idx: "0" }));
      await illegal(CUP("c3", { state: "'running'", stage_idx: "-1", ...SEEDED }));
    });

    it("has a cancel reason exactly when it is cancelled or refunded", async () => {
      await illegal(CUP("c1", { state: "'cancelled'" }));
      await illegal(CUP("c2", { state: "'refunded'" }));
      await illegal(CUP("c3", { cancel_reason: "'x'" }));
    });

    it("needs a positive fee and no negative numbers", async () => {
      await illegal(CUP("c1", { entry_fee: "0" }));
      await illegal(CUP("c2", { guarantee: "-1" }));
      await illegal(CUP("c3", { rev: "-1" }));
      await illegal(CUP("c5", { state: "'paid'", field_size: "-1", ...SEEDED }));
      await legal(CUP("c6", { guarantee: "0" }));
    });

    it("may say why it was stopped, in any state", async () => {
      await legal(CUP("c1", { state: "'running'", stage_idx: "0", halted: "'5 entries play, the stage has 4'", ...SEEDED }));
      await legal(CUP("c2", { state: "'finished'", halted: "'x'", ...SEEDED }));
    });
  });

  describe("cup_conductor", () => {
    const LEASE = (id: number, aliveAt: number, expiresAt: number): string =>
      `INSERT INTO cup_conductor (id, owner, expires_at, alive_at) VALUES (${id}, 'p1', ${expiresAt}, ${aliveAt})`;

    it("is one row: one process conducts", async () => {
      await legal(LEASE(1, 10, 20));
      await illegal(LEASE(1, 10, 20));
      await illegal(LEASE(2, 10, 20));
    });

    it("is never alive past its own lease, and always names its owner", async () => {
      await illegal(LEASE(1, 21, 20));
      await legal(LEASE(1, 20, 20));
      await illegal(`UPDATE cup_conductor SET owner = NULL`);
    });
  });

  describe("cup_entries", () => {
    beforeEach(() => legal(CUP("c1")));

    it("one entry per account per cup", async () => {
      await legal(ENTRY("c1", "u1"));
      await legal(ENTRY("c1", "u2"));
      await illegal(ENTRY("c1", "u1", { attempt: "2" }));
      await legal(CUP("c2"));
      await legal(ENTRY("c2", "u1"));
    });

    it("belongs to a cup and an account that exist", async () => {
      await illegal(ENTRY("nope", "u1"));
      await illegal(ENTRY("c1", "nobody"));
    });

    it("takes every entry state and no other; attempts count from 1", async () => {
      await legal(ENTRY("c1", "u1", { state: "'pending'" }));
      for (const state of ["registered", "withdrawn", "checked_in", "no_show", "playing"]) {
        await legal(`UPDATE cup_entries SET state = '${state}' WHERE user_id = 'u1'`);
      }
      await illegal(`UPDATE cup_entries SET state = 'banned' WHERE user_id = 'u1'`);
      await illegal(ENTRY("c1", "u2", { attempt: "0" }));
    });

    it("an eliminated entry names its stage, and only an eliminated one", async () => {
      await legal(ENTRY("c1", "u1", { state: "'eliminated'", out_stage: "0" }));
      await illegal(ENTRY("c1", "u2", { state: "'eliminated'" }));
      await illegal(ENTRY("c1", "u2", { out_stage: "0" }));
      await illegal(ENTRY("c1", "u2", { state: "'eliminated'", out_stage: "-1" }));
    });

    it("only a finalist has a place (1 to 4) and a prize", async () => {
      await legal(ENTRY("c1", "u1", { state: "'finalist'", final_place: "4", prize: "38000" }));
      await illegal(ENTRY("c1", "u2", { final_place: "1" }));
      await illegal(ENTRY("c1", "u2", { prize: "1" }));
      await illegal(ENTRY("c1", "u2", { state: "'finalist'", final_place: "5" }));
      await illegal(ENTRY("c1", "u2", { state: "'finalist'", final_place: "0" }));
      await illegal(ENTRY("c1", "u2", { state: "'finalist'", prize: "-1" }));
    });

    it("goes away with its account, and keeps its cup from being deleted", async () => {
      await legal(ENTRY("c1", "u1"));
      await illegal(`DELETE FROM cups WHERE id = 'c1'`);
      await legal(`DELETE FROM users WHERE id = 'u1'`);
      await legal(`DELETE FROM cups WHERE id = 'c1'`);
    });
  });

  describe("the tiles opened with Crystal Eye in a match", () => {
    const OPENED = (round: string, seat: string, side = "3"): string =>
      `INSERT INTO match_eyes (match_id, round, seat, target_seat, side1, side2, event_seq) VALUES ('m', ${round}, ${seat}, 2, ${side}, 6, 12)`;

    it("are one in a round for each player, and each says which it was", async () => {
      await legal(OPENED("1", "0"));
      await illegal(OPENED("1", "0"));
      await legal(OPENED("1", "1"));
      await legal(OPENED("2", "0"));
      await illegal(OPENED("3", "0", "NULL"));
    });
  });

  describe("stages, tables, seats and checkpoints", () => {
    beforeEach(async () => {
      await legal(CUP("c1"));
      await legal(ENTRY("c1", "u1"));
      await legal(STAGE(0));
      await legal(TABLE(0, 1));
      await legal(TABLE(0, 2));
    });

    it("a stage belongs to a cup, once per index, with a known rule and state", async () => {
      await illegal(STAGE(0));
      await illegal(STAGE(1, { cup_id: "'nope'" }));
      await illegal(STAGE(1, { rule: "'swiss'", lucky: "0" }));
      await illegal(STAGE(1, { state: "'paused'", lucky: "0" }));
      await illegal(STAGE(-1));
      await legal(STAGE(1, { rule: "'final'", players: "4", tables: "1", lucky: "0" }));
    });

    it("only the heats have lucky places; a stage has players and tables", async () => {
      await illegal(STAGE(1, { rule: "'top2'" }));
      await illegal(STAGE(1, { lucky: "-1" }));
      await illegal(STAGE(1, { players: "0" }));
      await illegal(STAGE(1, { tables: "0" }));
    });

    it("a stage says how many rounds its tables play: at least one", async () => {
      await illegal(STAGE(1, { rounds: "0" }));
      await illegal(STAGE(1, { rounds: "NULL" }));
      await legal(STAGE(1, { rule: "'final'", lucky: "0", rounds: "40" }));
    });

    it("a stage or a table has a completion time exactly when it is complete", async () => {
      await illegal(STAGE(1, { state: "'complete'" }));
      await illegal(STAGE(1, { completed_at: "5" }));
      await legal(STAGE(1, { state: "'complete'", completed_at: "5" }));
      await illegal(TABLE(0, 3, { state: "'complete'" }));
      await illegal(TABLE(0, 3, { completed_at: "5" }));
      await legal(TABLE(0, 3, { state: "'complete'", completed_at: "5" }));
    });

    it("a table needs its stage, is numbered from 1, once", async () => {
      await illegal(TABLE(7, 1));
      await illegal(TABLE(0, 0));
      await illegal(TABLE(0, 1));
      await illegal(TABLE(0, 3, { state: "'closed'" }));
      await illegal(TABLE(0, 3, { round_no: "-1" }));
      await illegal(TABLE(0, 3, { deal_attempt: "-1" }));
    });

    it("a table may say with which team each seat has Crystal Eye", async () => {
      await legal(TABLE(0, 3, { eye_teams: "'[0, null, 1, 0]'" }));
    });

    it("a seat needs its table and is one of four", async () => {
      await legal(SEAT(0, 1, 0, "u1"));
      await illegal(SEAT(0, 9, 0, null));
      await illegal(SEAT(0, 1, 0, null));
      await illegal(SEAT(0, 1, 4, null));
      await illegal(SEAT(0, 1, -1, null));
      await legal(SEAT(0, 1, 3, null));
    });

    it("an account sits at one table of a stage only, and may sit again in the next stage", async () => {
      await legal(SEAT(0, 1, 0, "u1"));
      await illegal(SEAT(0, 2, 0, "u1"));
      await illegal(SEAT(0, 1, 1, "u1"));
      await legal(STAGE(1, { rule: "'final'", players: "4", tables: "1", lucky: "0" }));
      await legal(TABLE(1, 1));
      await legal(SEAT(1, 1, 0, "u1"));
    });

    it("only an account with an entry in this cup can be seated", async () => {
      await illegal(SEAT(0, 1, 0, "u2"));
      await legal(ENTRY("c1", "u2"));
      await legal(SEAT(0, 1, 0, "u2"));
    });

    it("bots share a stage freely, but only stage 0, with no place and never advancing", async () => {
      await legal(SEAT(0, 1, 0, null));
      await legal(SEAT(0, 1, 1, null));
      await legal(SEAT(0, 2, 0, null, { advanced: "0" }));
      await illegal(SEAT(0, 2, 1, null, { place: "1" }));
      await illegal(SEAT(0, 2, 1, null, { advanced: "1" }));
      await legal(STAGE(1, { rule: "'final'", players: "4", tables: "1", lucky: "0" }));
      await legal(TABLE(1, 1));
      await illegal(SEAT(1, 1, 0, null));
    });

    it("a person's place is 1 to 4 and advancing is yes, no or not decided", async () => {
      await legal(SEAT(0, 1, 0, "u1", { place: "1", advanced: "1", exact_bids: "2" }));
      await illegal(`UPDATE cup_seats SET place = 5 WHERE user_id = 'u1'`);
      await illegal(`UPDATE cup_seats SET place = 0 WHERE user_id = 'u1'`);
      await illegal(`UPDATE cup_seats SET advanced = 2 WHERE user_id = 'u1'`);
      await illegal(`UPDATE cup_seats SET exact_bids = -1 WHERE user_id = 'u1'`);
      await legal(`UPDATE cup_seats SET advanced = NULL, place = NULL WHERE user_id = 'u1'`);
    });

    it("a checkpoint needs its table and there is one per table", async () => {
      await legal(CHECKPOINT(0, 1));
      await illegal(CHECKPOINT(0, 1));
      await illegal(CHECKPOINT(0, 9));
      await illegal(
        `INSERT INTO cup_checkpoints (cup_id, stage_idx, table_no, round_no, state_json) VALUES ('c1', 0, 2, -1, '{}')`
      );
    });

    it("a stage cannot be removed while it has tables, nor a table while it has seats", async () => {
      await legal(SEAT(0, 1, 0, "u1"));
      await illegal(`DELETE FROM cup_tables WHERE table_no = 1`);
      await illegal(`DELETE FROM cup_stages WHERE idx = 0`);
    });

    it("a donation has a cup, an even amount, a known state and an id of its giver's own", async () => {
      const DONATION = (user: string, id: string, more: Record<string, string> = {}): string => {
        const row: Record<string, string> = { user_id: `'${user}'`, id: `'${id}'`, cup_id: "'c1'", display_name: "'x'", amount: "50000", state: "'pending'", created_at: "1", ...more };
        return `INSERT INTO cup_donations (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).join(", ")})`;
      };
      await legal(DONATION("u1", "d1"));
      await illegal(DONATION("u1", "d1"));
      await legal(DONATION("u2", "d1"));
      await illegal(DONATION("u1", "d2", { cup_id: "'nowhere'" }));
      for (const amount of ["0", "-2", "50001"]) await illegal(DONATION("u1", "d2", { amount }));
      await illegal(DONATION("u1", "d2", { state: "'lost'" }));
      for (const state of ["confirmed", "refunded"]) await legal(DONATION("u1", state, { state: `'${state}'` }));
      // A giver who deletes the account leaves the fund as it was.
      await legal(`DELETE FROM users WHERE id = 'u2'`);
      await illegal(DONATION("u2", "d1"));
    });

    it("deleting an account removes its seats too", async () => {
      await legal(SEAT(0, 1, 0, "u1"));
      await legal(`DELETE FROM users WHERE id = 'u1'`);
      await legal(SEAT(0, 1, 0, null));
    });
  });
});
