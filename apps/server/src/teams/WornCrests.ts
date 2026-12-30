import { crestSetting, CRYSTAL_BONUSES, type WornCrest } from "@domino-poker/shared";
import { z } from "zod";

import { integer } from "../cup/cupRows.js";
import { rowsOf, type ScriptRunner } from "../storage/script.js";
import { openLevel } from "./TeamFacts.js";

export interface WornCrestsOptions {
  readonly db: ScriptRunner;
  /** The switch `teams`: while it is off, nobody wears one. */
  readonly isOn: () => boolean;
  /**
   * The account wears another crest than before, or none any more, or the crystal opens more or less for it: whatever is
   * remembered of its look is old. A promise is waited for before the next is told.
   */
  readonly onChange: (userId: string) => unknown;
  /** The crystal opens something for the account that it did not before: a box may wait. */
  readonly onOpened?: (userId: string) => void;
  readonly clock: () => number;
}

interface Member {
  readonly teamId: string;
  readonly crest: WornCrest;
  /** How many of its bonuses the crystal opens for them. */
  readonly bonuses: number;
}

const memberRow = z
  .object({ user_id: z.string(), team_id: z.string(), crest: z.string(), level: integer, open_level: integer })
  .transform(({ user_id, team_id, crest, level, open_level }) => {
    const bonuses = CRYSTAL_BONUSES.filter((bonus) => bonus.level <= open_level).length;
    return [user_id, { teamId: team_id, crest: { code: crest, setting: crestSetting(level) }, bonuses }] as const;
  });

/** A team by its id; `undefined`: all of them. */
type Where = string | undefined;

/**
 * Which crest each player wears: that of the team they are in now, in the setting its crystal has reached. Everybody in a
 * team is remembered, so nobody who shows a player asks the database. `look` is called for a team after each deed that may
 * have changed who is in it, its level or its crest, and compares what is there now with what was known: what the deed was
 * does not matter, nor which server did it. The bonuses of the crystal come and go with the same deeds, and are looked at
 * with it.
 */
export class WornCrests {
  private members = new Map<string, Member>();
  /** Where the database did not answer. */
  private readonly unseen = new Set<Where>();
  private wasOn: boolean;
  /** One look after another: of two answers the later one has to be the newer. */
  private last: Promise<unknown> = Promise.resolve();
  private isStopped = false;

  constructor(private readonly options: WornCrestsOptions) {
    this.wasOn = options.isOn();
  }

  /** To be called before anybody can come: nobody is told. */
  async start(): Promise<void> {
    this.members = await this.read(undefined);
  }

  of(userId: string): WornCrest | undefined {
    return this.options.isOn() ? this.members.get(userId)?.crest : undefined;
  }

  /** Without a team at all of them: something may have gone by unheard. */
  look(teamId?: string): Promise<void> {
    return this.inTurn(() => this.compare(teamId));
  }

  /** Where it has to be looked again, for the database did not answer. */
  missed(): readonly Where[] {
    return [...this.unseen];
  }

  /** A switch was turned: with this one everybody's crest comes or goes. */
  switched(): Promise<void> {
    return this.inTurn(async () => {
      const isOn = this.options.isOn();
      if (isOn === this.wasOn) return;
      this.wasOn = isOn;
      await this.tell([...this.members.keys()]);
    });
  }

  /** The server stops: nobody sees a player any more, so whoever has not been told by now is not. Waits for what is being read. */
  async stop(): Promise<void> {
    this.isStopped = true;
    await this.last;
  }

  private inTurn(deed: () => Promise<void>): Promise<void> {
    const done = this.last.then(() => (this.isStopped ? undefined : deed()));
    this.last = done.catch(() => undefined);
    return done;
  }

  private async compare(teamId: Where): Promise<void> {
    this.unseen.add(teamId);
    const now = await this.read(teamId);
    this.unseen.delete(teamId);
    // Who has gone over to another team since is known by that one.
    const out = [...this.members].filter(([userId, before]) => (teamId === undefined || before.teamId === teamId) && !now.has(userId)).map(([userId]) => userId);
    const changed = [...now].filter(([userId, member]) => !isSame(this.members.get(userId), member)).map(([userId]) => userId);
    const richer = [...now].filter(([userId, { bonuses }]) => bonuses > (this.members.get(userId)?.bonuses ?? 0)).map(([userId]) => userId);
    out.forEach((userId) => this.members.delete(userId));
    now.forEach((member, userId) => this.members.set(userId, member));
    await this.tell([...out, ...changed]);
    richer.forEach((userId) => this.options.onOpened?.(userId));
  }

  private async read(teamId: Where): Promise<Map<string, Member>> {
    const [where, values] = teamId === undefined ? ["", []] : ["WHERE m.team_id = @2", [teamId]];
    const sql = `SELECT m.user_id, m.team_id, t.crest, t.level, ${openLevel("@1")} FROM team_members m JOIN teams t ON t.id = m.team_id ${where}`;
    return new Map(await this.options.db.runScript(rowsOf(memberRow, { sql, values: [this.options.clock(), ...values] }), () => true));
  }

  /** One after another: each asks the database what else the player wears, and the games need it too. */
  private async tell(userIds: readonly string[]): Promise<void> {
    for (const userId of userIds) if (!this.isStopped) await this.options.onChange(userId);
  }
}

const isSame = (before: Member | undefined, { crest, bonuses }: Member): boolean =>
  before?.crest.code === crest.code && before.crest.setting === crest.setting && before.bonuses === bonuses;
