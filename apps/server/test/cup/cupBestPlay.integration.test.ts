import { createHash } from "node:crypto";

import { cup } from "@domino-poker/shared";
import { afterEach, expect, it, vi } from "vitest";

import { BestPlay } from "../../src/cup/BestPlay.js";
import { LEASE_TTL_MS } from "../../src/cup/CupConductor.js";
import type { Jobs } from "../../src/compute/jobs.js";
import type { Client } from "./netWorld.js";
import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, PlayWorld } from "./playWorld.js";

/**
 * The rounds of a cup that are kept to be judged, and the list made of them, as the server has both: real tables, real rows.
 * What a round was worth is told here by a stand-in that thinks no time at all; what comes of it is only a function of the round.
 */

// Every test plays thousands of fake-clock steps against a real database: see `cupConductor.integration.test.ts`.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

function judge({ id, round, seats, most, from }: Jobs["playedRound"]["given"]): cup.JudgedSeat[] {
  return round.people
    .filter(({ seat }) => seats.includes(seat as cup.SeatNo))
    .map((person) => {
      const chance = createHash("sha256").update(JSON.stringify([id, person, round.plays, from])).digest();
      return { seat: person.seat as cup.SeatNo, choices: Math.min(most, person.own.length), lost: chance.readUInt8(0) / 10, points: chance.readInt8(1) };
    });
}

describeIfPostgres("Weekly Cup: who plays best (real PostgreSQL, real tables, fake clock)", () => {
  let world: PlayWorld;
  let clients: Client[] = [];

  afterEach(async () => {
    expect(world.wakeFailures).toEqual([]);
    expect(world.net.logged).toEqual([]);
    clients = [];
    await world.close();
  });

  /** A cup of `players`, all at their tables but for the last `away` of them. */
  async function begin(players: number, away = 0): Promise<string[]> {
    world = await PlayWorld.open();
    const ids = await world.addAccounts(players);
    await world.toTheStart(ids);
    clients = await Promise.all(ids.slice(0, players - away).map((userId) => world.net.connect(userId)));
    return ids;
  }

  const everyoneActs = (): void => {
    while (clients.map((client) => client.act()).some((acted) => acted));
  };
  /** All three tables are open and at round `round` at least. */
  const allAt = (round: number) => (): boolean => {
    const tables = world.net.tables.publicViews(CUP_ID);
    return tables.length === 3 && tables.every(({ view }) => view.game.currentRound >= round);
  };
  const serverNow = (): BestPlay => new BestPlay({ store: world.store.play, clock: world.clock.now });
  /** Works off what waits, as the process that computes does. The rounds it was given. */
  async function workOff(best: BestPlay): Promise<string[]> {
    const ids: string[] = [];
    for (let job = await best.next(new Set()); job !== undefined; job = await best.next(new Set())) {
      ids.push(job.id);
      await best.save(job.id, judge(job.given));
    }
    return ids;
  }
  const list = async (best: BestPlay): Promise<readonly cup.BestPlayer[] | undefined> => best.list((await world.store.live.played())!);
  const roundsSaved = async (stage = 0): Promise<number[]> => (await world.tables(stage)).map((table) => table.round_no);

  it("a server that dies in the middle of a round shows the same three again, and of the round that played nothing was ever written", async () => {
    await begin(9);
    const best = serverNow();
    await world.run(() => allAt(3)() && world.net.tables.publicViews(CUP_ID).some(({ view }) => view.game.phase === "playing" && view.game.completedTricks.length > 2), everyoneActs);
    const judged = await workOff(best);
    const saved = await roundsSaved();
    // One for each round that is over, whatever is on the tables now.
    expect(judged).toHaveLength(saved.reduce((sum, rounds) => sum + rounds, 0));
    // The oldest first, and each was told of.
    const roundOf = (id: string): number => Number(id.split("/").at(-1));
    expect(judged.map(roundOf)).toEqual(judged.map(roundOf).sort((a, b) => a - b));
    expect(world.roundsKept).toBe(judged.length);
    const before = await list(best);
    expect(before).toHaveLength(3);

    await world.crash();
    world.clock.advance(LEASE_TTL_MS);
    await world.startAgain();
    const again = serverNow();
    expect(await list(again)).toBeUndefined();
    expect(await workOff(again)).toEqual(judged);
    expect(await list(again)).toEqual(before);

    // What the crash cut off is dealt anew, and then judged as it was played.
    clients = await Promise.all((await world.entries()).map(({ user_id }) => world.net.connect(user_id)));
    await world.run(allAt(5), everyoneActs);
    expect((await workOff(again)).every((id) => !judged.includes(id))).toBe(true);
    const all = serverNow();
    expect(await workOff(all)).toHaveLength((await roundsSaved()).reduce((sum, rounds) => sum + rounds, 0));
    world.clock.advance(10_000);
    expect(await list(all)).toEqual(await list(again));
  });

  it("the last round of a table is kept too; once a stage is over only those still in the cup are judged and told", async () => {
    const rounds = cup.CUP_CONFIG.roundsByStage.heats;
    const ids = await begin(9, 1);
    await world.run(() => world.decisions.length === 2, everyoneActs);
    const best = serverNow();
    const kept = await world.store.play.keptRounds();
    const still = (await world.entries()).filter(({ state }) => state === "playing").map(({ user_id }) => user_id);
    expect(still.length).toBeLessThan(ids.length);
    const seats = await world.seats(0);
    for (const { tableNo, seats: judgedSeats, tables } of kept) {
      expect(tables).toBe(3);
      expect(judgedSeats).toEqual(seats.filter((seat) => seat.table_no === tableNo && seat.user_id !== null && still.includes(seat.user_id)).map(({ seat }) => seat));
    }
    expect(Math.max(...kept.map(({ round }) => round))).toBe(rounds);
    await workOff(best);
    const names = (await list(best))!.map(({ u }) => u);
    const keys = new Map((await world.rows<{ id: string; public_key: string }>("SELECT id, public_key FROM users")).map((row) => [row.public_key, row.id]));
    expect(names).toHaveLength(3);

    // A table of which nobody is left has nothing to judge any more.
    const gone = seats.filter(({ table_no: no }) => no === 1).map(({ user_id: id }) => id);
    await world.rows("UPDATE cup_entries SET state = 'eliminated', out_stage = 0 WHERE user_id = ANY($1)", [gone]);
    expect(new Set((await world.store.play.keptRounds()).map(({ tableNo }) => tableNo))).toEqual(new Set([2, 3]));
    for (const name of names) expect(still).toContain(keys.get(name));
  });

  it("what is kept names no account, and a match of the rooms is not taken for a round of the cup", async () => {
    const ids = await begin(9, 8);
    await world.rows(`INSERT INTO match_events (match_id, seq, event_json) VALUES ('a-room', 1, '{"type":"GAME_OVER"}')`);
    await world.run(allAt(3), everyoneActs);
    const rows = await world.rows<{ match_id: string; event_json: unknown }>("SELECT match_id, event_json FROM match_events WHERE match_id <> 'a-room'");
    expect(rows.length).toBeGreaterThan(0);
    for (const id of ids) expect(JSON.stringify(rows)).not.toContain(id);
    // One person played, at one table: the rounds of the others hold nobody's choices and are not kept.
    expect(new Set(rows.map(({ match_id: match }) => match)).size).toBe(1);
    const kept = await world.store.play.keptRounds();
    expect(kept.map(({ round }) => round)).toEqual(rows.map((_row, index) => index + 1));
    expect((await world.store.play.playedRound(kept[0]!)).people).toHaveLength(1);
  });

  it("nothing is kept of a round whose write the database refuses, and none twice", async () => {
    await begin(9);
    await world.run(allAt(2), everyoneActs);
    const [first] = await world.store.play.keptRounds();
    const played = await world.store.play.playedRound(first!);
    const [table] = (await world.tables(0)).filter(({ table_no: no }) => no === first!.tableNo);
    const { play } = world.store;
    const count = async (): Promise<number> => (await world.rows("SELECT 1 FROM match_events")).length;
    const before = await count();
    // Claimed again since: another server has the table.
    expect(await play.saveCheckpoint(first!, table!.deal_attempt - 1, 2, "{}", played)).toBe(false);
    expect(await count()).toBe(before);
    expect(await play.saveCheckpoint(first!, table!.deal_attempt, 1, "{}", { ...played, bids: "7777" })).toBe(true);
    expect(await count()).toBe(before);
    expect(await play.playedRound(first!)).toEqual(played);
  });
});
