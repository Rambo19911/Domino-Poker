import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { z } from "zod";

import { failureKind } from "../cup/failureKind.js";
import type { Script, ScriptRunner } from "../storage/script.js";
import { happenedSchema, type Happened, type TeamWire } from "./TeamNews.js";

/** One for a database: servers whose tables stand in different schemas of it hear each other too, and find nobody who is meant. */
const CHANNEL = "domino_poker_teams";
/** So long after the connection broke, or could not be made, it is made anew. */
const AGAIN_MS = 1_000;

const sentSchema = z.object({ from: z.string(), what: happenedSchema });
type Sent = z.output<typeof sentSchema>;

export interface PostgresTeamWireOptions {
  readonly connectionString: string;
  readonly db: ScriptRunner;
  readonly log: (line: string) => void;
}

/**
 * The way between servers on one PostgreSQL: a notification says in which team something has happened, and each server reads
 * the rest from the tables. No row is written for it, and nobody's words are in it.
 */
export class PostgresTeamWire implements TeamWire {
  /** A server hears its own notifications too. */
  private readonly from = randomUUID();
  private listener: Client | undefined;
  private again: ReturnType<typeof setTimeout> | undefined;
  /** Done when all is sent, one after another. */
  private sending: Promise<void> = Promise.resolve();
  private isStopped = false;

  constructor(private readonly options: PostgresTeamWireOptions) {}

  send(what: Happened): void {
    const { db, log } = this.options;
    const sent: Sent = { from: this.from, what };
    this.sending = this.sending
      .then(() => db.runScript(notify(JSON.stringify(sent)), () => true))
      .catch((error: unknown) => log(`[teams] the other servers were not told that something is new (${failureKind(error)})`));
  }

  start(hear: (what: Happened) => void, lost: () => void): void {
    void this.listen(hear, lost);
  }

  async stop(): Promise<void> {
    this.isStopped = true;
    clearTimeout(this.again);
    await Promise.all([this.sending, this.listener?.end().catch(() => undefined)]);
  }

  private async listen(hear: (what: Happened) => void, lost: () => void): Promise<void> {
    const client = new Client({ connectionString: this.options.connectionString, keepAlive: true });
    this.listener = client;
    const lose = (error?: unknown): void => {
      if (this.listener !== client || this.isStopped) return;
      this.listener = undefined;
      this.options.log(`[teams] the other servers can not be heard, and are listened to again soon (${failureKind(error)})`);
      client.end().catch(() => undefined);
      this.again = setTimeout(() => void this.listen(hear, lost), AGAIN_MS);
    };
    client.on("error", lose);
    client.on("end", () => lose());
    client.on("notification", ({ payload }) => {
      const sent = read(payload);
      if (sent !== undefined && sent.from !== this.from) hear(sent.what);
    });
    try {
      await client.connect();
      await client.query(`LISTEN ${CHANNEL}`);
      // Whatever was sent before this moment was not heard.
      lost();
    } catch (error) {
      lose(error);
    }
  }
}

function* notify(payload: string): Script<void> {
  yield { sql: `SELECT pg_notify(@1, @2)`, values: [CHANNEL, payload] };
}

/** What a server of another release sends may not be understood: its players hear of it, and this one's when they look. */
function read(payload: string | undefined): Sent | undefined {
  try {
    return sentSchema.safeParse(JSON.parse(payload ?? "")).data;
  } catch {
    return undefined;
  }
}
