import { league, type MatchReview, type Parcels } from "@domino-poker/shared";
import { Client } from "pg";
import { expect } from "vitest";

import { THIS_RELEASE } from "../../../../tests/e2e/release-before.js";
import { oneByOne, postgresUrl } from "../cup/pgSchema.js";
import type { Rows } from "../wayback/database.js";
import { startServer, type Account, type Server } from "../wayback/server.js";
import { playToday, type DayAtTheTable, type HowToPlay } from "./leaguePage.js";
import { dayName, MONDAY, momentOf } from "./leagueWorld.js";

/**
 * The built server, whole and in a process of its own, with its process that computes, on a database of its own. Its clock is
 * moved (`movedClock.mjs`), and everything is asked of it as a player's page asks.
 */

export type OwnLeague = Extract<league.MyLeague, { readonly status: "open" }>;
export type PersonRow = Extract<league.LeagueRow, { readonly kind: "person" }>;

const HOUR_MS = 3_600_000;
const SOON = { timeout: 60_000, interval: 20 };
/** What leaves the server and could be a secret: a seed, or the id of an account or of a group. */
const COULD_BE_SECRET = /[0-9a-f]{64}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gu;

export interface WeeksOptions {
  /** The day on which the process that computes ends with every job, and the one on which Medium thinks as it does on the live site. */
  readonly brokenDay: number;
  readonly realDay: number;
}

export class WeeksWorld {
  /** What could be a secret in all that was sent, and to whom. */
  private readonly suspects = new Map<string, string>();

  private constructor(
    readonly server: Server,
    readonly rows: Rows,
    private readonly settings: Record<string, string>,
    readonly close: () => Promise<void>
  ) {}

  static async open({ brokenDay, realDay }: WeeksOptions): Promise<WeeksWorld> {
    // Of its own, and not only a schema: the servers of a database hear each other.
    const name = `league_weeks_${process.pid}`;
    const url = new URL(postgresUrl!);
    url.pathname = `/${name}`;
    const keeper = new Client({ connectionString: postgresUrl });
    await keeper.connect();
    await keeper.query(`CREATE DATABASE ${name}`);
    const client = oneByOne(new Client({ connectionString: url.toString() }));
    await client.connect();
    const settings = { CUP_MODE: "off", CLASSIC_MODE: "off", LEAGUE_MOMENT: String(MONDAY - HOUR_MS), LEAGUE_BROKEN_DAY: dayName(brokenDay), LEAGUE_REAL_DAY: dayName(realDay) };
    const release = { name: "this checkout", directory: THIS_RELEASE, preload: new URL("./movedClock.mjs", import.meta.url).href, settings };
    const server = await startServer(release, url.toString());
    const rows: Rows = async (sql, values = []) => (await client.query(sql, [...values])).rows;
    return new WeeksWorld(server, rows, settings, async () => {
      await server.stop();
      await client.end();
      await keeper.query(`DROP DATABASE ${name} WITH (FORCE)`);
      await keeper.end();
    });
  }

  /** The clock of the server goes on to this hour of a day: 0 is the first Monday. */
  goTo(day: number, hour: number): void {
    this.server.tell({ moment: momentOf(day, hour) });
  }

  /** The server is stopped as an update does it, and started again at this moment. */
  async restart(day: number, hour: number): Promise<void> {
    this.settings.LEAGUE_MOMENT = String(momentOf(day, hour));
    await this.server.restart();
  }

  async play(who: Account, how?: HowToPlay): Promise<DayAtTheTable> {
    const day = await playToday(this.server, who, how);
    // The first one tells an account its own id.
    for (const text of day.heard) if (!text.startsWith('{"type":"WELCOME"')) this.suspect(text, `a frame to ${who.name}`);
    return day;
  }

  async ask<Answer>(who: Account, path: string, body?: unknown): Promise<Answer> {
    const answer = await this.server.ask<Answer>(who, path, body);
    this.suspect(JSON.stringify(answer), `${path} to ${who.name}`);
    return answer;
  }

  /** What the league's window shows, once last week and all days played are counted. */
  async mine(who: Account): Promise<OwnLeague> {
    let mine: league.MyLeague = { status: "counting" };
    const isCounted = async (): Promise<boolean> => {
      mine = league.myLeagueSchema.parse(await this.ask(who, "/league/me"));
      return mine.status === "open" && mine.days.every(({ state }) => state !== "counting");
    };
    await expect.poll(isCounted, { message: `the league of ${who.name} is counted`, ...SOON }).toBe(true);
    return mine as unknown as OwnLeague;
  }

  /** The people of the own group, by name. */
  async group(who: Account): Promise<ReadonlyMap<string, PersonRow>> {
    const { rows } = await this.ask<league.LeagueGroupTable>(who, "/league/group");
    return new Map(rows.flatMap((row) => (row.kind === "person" ? [[row.player.name, row]] : [])));
  }

  /** The gifts of the league that wait, by their week. */
  async prizes(who: Account): Promise<ReadonlyMap<string, Parcels["parcels"][number]>> {
    const { parcels } = await this.ask<Parcels>(who, "/parcels");
    return new Map(parcels.flatMap((parcel) => (parcel.why.of === "leagueWeek" ? [[parcel.why.week, parcel]] : [])));
  }

  /** `undefined`: the server does not give it. */
  async review(who: Account, day: number): Promise<MatchReview | undefined> {
    return this.ask<MatchReview>(who, `/review/league/${dayName(day)}`).catch((error: Error) => {
      expect(error.message).toContain("404");
      return undefined;
    });
  }

  /** Nothing that was sent to anybody, nor the server's log, holds a seed or the id of an account; no answer that of a group either. */
  async expectNothingToldOfSecrets(): Promise<void> {
    const secrets = await this.rows<{ secret: string; in_log: boolean }>(
      `SELECT id AS secret, FALSE AS in_log FROM users UNION ALL SELECT id, TRUE FROM league_groups UNION ALL SELECT seed, FALSE FROM league_groups UNION ALL SELECT seed, FALSE FROM league_days`
    );
    expect(secrets.length).toBeGreaterThan(0);
    expect(secrets.flatMap(({ secret }) => this.suspects.get(secret) ?? [])).toEqual([]);
    const log = this.server.log();
    expect(secrets.filter(({ secret, in_log: mayBeInLog }) => !mayBeInLog && log.includes(secret))).toEqual([]);
  }

  private suspect(text: string, what: string): void {
    for (const [found] of text.matchAll(COULD_BE_SECRET)) this.suspects.set(found, what);
  }
}

