import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import { createInterface } from "node:readline";

import { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { cupGateway } from "../../src/cup/cupGateway.js";
import { CupLive } from "../../src/cup/CupLive.js";
import type { CupTableInput } from "../../src/cup/CupTableHost.js";
import { PostgresCupStore } from "../../src/cup/PostgresCupStore.js";
import { attachWebSocketGateway } from "../../src/net/wsTransport.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { storedPublicKey } from "../../src/storage/publicKey.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { NetWorld } from "../cup/netWorld.js";
import { createTestSchema } from "../cup/pgSchema.js";

/**
 * The load test of the cup's live topics (slice 5a). Not part of `npm test`:
 *
 *   npm run build -w @domino-poker/shared -w @domino-poker/load-test
 *   TEST_POSTGRES_DATABASE_URL=postgres://... CUP_LIVE_LOAD_CLIENTS=1000 \
 *     npx vitest run test/load/cupLive.load.test.ts      (in apps/server)
 *
 * A real gateway on a real port, the real live topics on real PostgreSQL, the
 * real table registry with every table of the stage open, and a cup of
 * `CLIENTS` players in its heats. The clients are another process
 * (tools/load-test `runCupLiveLoad`): each signs in as one player and holds
 * summary, the stage played, the race and its own `me`. Ten seconds of table
 * results, then the next stage is drawn and every client moves to it. At the
 * end every client is compared with a connection that has just come.
 */

const CLIENTS = Number(process.env.CUP_LIVE_LOAD_CLIENTS ?? 0);
const DATABASE = process.env.TEST_POSTGRES_DATABASE_URL;
const WEDNESDAY = Date.parse("2026-12-16T12:00:00Z");
const START = Date.parse("2026-12-19T08:00:00Z");
const SEED = Uint8Array.from({ length: 32 }, (_, i) => (i * 7 + 1) & 0xff);
const RESULT_SECONDS = 10;
const CLIENT_SCRIPT = fileURLToPath(new URL("../../../../tools/load-test/dist/runCupLiveLoad.js", import.meta.url));

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const noSink = { onCheckpoint: () => undefined, onResult: () => undefined };

describe.skipIf(!(CLIENTS > 0 && DATABASE !== undefined))("load: the cup's live topics", () => {
  it("cup1 clients follow a cup from its heats into the next stage, and none is left with stale data", async () => {
    const schema = await createTestSchema("cup_load");
    const storage = await PostgresStorage.open(schema.url);
    const store = PostgresCupStore.open(schema.url);
    const built: { live?: CupLive } = {};
    const net: NetWorld = new NetWorld({
      startAt: WEDNESDAY,
      // The gateway gets the cup's whole extension, as `index.ts` attaches it.
      extension: (tables, worldClock) => {
        built.live = new CupLive({ store, rows: store.live, balance: (userId) => wallet.getBalance(userId), tables, clock: worldClock.now, log: (line) => console.log(line) });
        return cupGateway(tables, built.live);
      }
    });
    const live = built.live;
    if (live === undefined) throw new Error("the cup's extension was not built");
    const clock = net.clock.now;
    const wallet = new WalletService({ coins: storage, clock });
    const fresh = cup.newCup(WEDNESDAY);
    await store.createCup(fresh);
    await store.openCheckIn({ cupId: fresh.id, rev: 0, seed: Buffer.from(SEED).toString("hex"), seedCommitment: cup.seedCommitment(SEED) });
    const users = Array.from({ length: CLIENTS }, (_unused, index) => `u${String(index + 1).padStart(5, "0")}`);
    await schema.sql.query(
      `INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at)
       SELECT id, 'Player ' || id, id, 'scrypt$fake', 'avatar-07', 1, 1 FROM UNNEST($1::text[]) AS id`,
      [users]
    );
    await schema.sql.query(`INSERT INTO coin_balances (user_id, balance, updated_at) SELECT id, 1000, 1 FROM UNNEST($1::text[]) AS id`, [users]);
    await schema.sql.query(`INSERT INTO cup_entries (cup_id, user_id, attempt, state) SELECT $1, id, 1, 'checked_in' FROM UNNEST($2::text[]) AS id`, [fresh.id, users]);
    await store.play.start({ cupId: fresh.id, rev: 1, decide: (facts) => cup.decideStart({ ...facts, now: START }) });

    /** The tables of a stage as the draw wrote them, opened live as the conductor opens them: in their countdown. */
    const openStage = async (stage: number): Promise<cup.TableFact[]> => {
      const played = await store.live.played();
      const tables = played!.tables.filter((table) => table.stage === stage);
      const keys = await schema.sql.query<{ id: string; public_key: string }>(`SELECT id, public_key FROM users`);
      const publicKeys = Object.fromEntries(keys.rows.map((row) => [row.id, storedPublicKey(row.public_key)]));
      for (const table of tables) {
        const seats = table.seats.map((row, seat): cup.Seat => (row.userId === null ? { kind: "filler", seat: seat as cup.SeatNo } : { kind: "user", seat: seat as cup.SeatNo, userId: row.userId }));
        const input: CupTableInput = {
          cupId: fresh.id,
          table: { stage, tableNo: table.tableNo, seats: [seats[0]!, seats[1]!, seats[2]!, seats[3]!] },
          masterSeed: SEED,
          displayNames: Object.fromEntries(seats.flatMap((seat) => (seat.kind === "user" ? [[seat.userId, `Player ${seat.userId}`]] : []))),
          avatars: Object.fromEntries(seats.flatMap((seat) => (seat.kind === "user" ? [[seat.userId, "avatar-01"]] : []))),
          publicKeys,
          dealAttempt: 0,
          rounds: 7,
          startsAt: clock() + 60 * 60_000
        };
        net.tables.open(input, noSink);
      }
      return tables;
    };
    const stage0 = await openStage(0);

    const server = createServer();
    attachWebSocketGateway(server, net.gateway);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;

    const tickMs: number[] = [];
    const ticker = setInterval(() => {
      net.clock.advance(1_000);
      const began = performance.now();
      void live.tick().then(() => tickMs.push(performance.now() - began));
    }, 1_000);

    const child = spawn(process.execPath, [CLIENT_SCRIPT, `--url=ws://127.0.0.1:${port}/ws`, `--users=${users.join(",")}`], { stdio: ["pipe", "pipe", "inherit"] });
    const events: Record<string, unknown>[] = [];
    createInterface({ input: child.stdout }).on("line", (line) => events.push(JSON.parse(line) as Record<string, unknown>));
    const event = async (name: string): Promise<Record<string, unknown>> => {
      for (;;) {
        const found = events.find((candidate) => candidate.event === name || candidate.event === "failed");
        if (found !== undefined) return found;
        await sleep(100);
      }
    };

    try {
      const ready = await event("ready");
      expect(ready).toMatchObject({ event: "ready", ok: true });

      // Ten seconds of results: a tenth of the stage's tables end every second.
      const perSecond = Math.ceil(stage0.length / RESULT_SECONDS);
      for (let second = 0; second < RESULT_SECONDS; second += 1) {
        for (const table of stage0.slice(second * perSecond, (second + 1) * perSecond)) {
          const key = { cupId: fresh.id, stage: 0, tableNo: table.tableNo };
          // A made-up order, people first: a bot holds no place.
          const order = [0, 1, 2, 3].sort((a, b) => Number(table.seats[a]!.userId === null) - Number(table.seats[b]!.userId === null) || Math.random() - 0.5);
          const scores = [0, 1, 2, 3].map((seat) => ({
            seat: seat as cup.SeatNo,
            points: 100 - order.indexOf(seat) * 10 - (table.tableNo % 7),
            exactBids: 2,
            lastRoundPoints: 3,
            place: table.seats[seat]!.userId === null ? null : order.indexOf(seat) + 1
          }));
          // No table here was claimed: its deal attempt is the first.
          await store.play.saveResult(key, 0, { rounds: 7, seats: scores, at: START + 10_000 });
          net.tables.dispose(key);
        }
        await sleep(1_000);
      }

      // The heats end and the next stage is drawn: every client moves to it at once.
      const rev = Number((await schema.sql.query(`SELECT rev FROM cups WHERE id = $1`, [fresh.id])).rows[0].rev);
      const at = START + 20_000;
      await store.play.endStage({ cupId: fresh.id, rev, stage: 0, at, decide: (facts) => cup.decideStageEnd({ ...facts, now: at }) });
      await openStage(1);
      await sleep(8_000);

      child.stdin.write("verify\n");
      const report = await event("report");
      const sorted = [...tickMs].sort((a, b) => a - b);
      console.log(JSON.stringify({ ...report, tickMs: { count: sorted.length, p50: sorted[Math.floor(sorted.length / 2)], max: sorted.at(-1), inOrder: tickMs.map(Math.round) } }, null, 1));
      expect(report).toMatchObject({ event: "report", stale: 0, staleMe: 0, gaps: 0, closed: 0 });
    } finally {
      clearInterval(ticker);
      child.kill();
      server.close();
      net.tables.stop();
      await store.close();
      await storage.close();
      await schema.drop();
    }
  }, 600_000);
});
