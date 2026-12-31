import { ANALYST_CONFIG, analystWeekSchema, league, type AnalystWeek, type AnalystWeekRow, type AnalystWeekShown } from "@domino-poker/shared";

import type { ScriptRunner } from "../storage/script.js";
import { peopleOf } from "../storage/TeamChatStore.js";
import type { VerdictStore, WeekTotal } from "../storage/VerdictStore.js";
import type { ListLooks } from "../store/LoadoutService.js";
import { DAY_MS, dayStartOf, utcDayStart } from "../time/utcDay.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import { meanOf, rankWeek, type RankedTotal } from "./weekRanking.js";

/** How old a table may be. */
export const KEPT_MS = 60_000;
const WEEK_MS = 7 * DAY_MS;

export interface AnalystWeekServiceOptions {
  readonly store: Pick<VerdictStore, "weekTotals">;
  /** For the names. */
  readonly db: ScriptRunner;
  /** Without it no row shows a look. */
  readonly listLooks?: ListLooks | undefined;
  /** So many rows a table shows. */
  readonly size: number;
  /** Whether the switch of the Analyst is on now. */
  readonly isOn: () => boolean;
  readonly clock: Clock;
}

interface Table {
  readonly week: string;
  readonly endsAt: number;
  /** Everybody with a judged round. */
  readonly totals: readonly WeekTotal[];
  readonly ranked: readonly RankedTotal[];
  /** The first rows, by account. */
  readonly top: ReadonlyMap<string, AnalystWeekRow>;
}
type Tables = Readonly<Record<AnalystWeekShown, Table>>;

/** The Analyst's ranking of this week and the last. Both are made in one go and kept for a minute, for everybody who asks. */
export class AnalystWeekService {
  private kept: { readonly at: number; readonly tables: Promise<Tables> } | undefined;

  constructor(private readonly options: AnalystWeekServiceOptions) {}

  /** `userId`: nobody for a guest. `asked`: without it the week the table opens on. */
  async week(userId: string | undefined, asked: AnalystWeekShown | undefined): Promise<AnalystWeek> {
    const { isOn, clock } = this.options;
    const now = clock();
    const tables = await this.tables(now);
    const shown = asked ?? opensOn(tables);
    const table = tables[shown];
    const isFinal = isOver(table, now);
    return analystWeekSchema.parse({
      shown,
      week: table.week,
      endsAt: table.endsAt,
      serverNow: now,
      isFinal,
      isPaused: !isFinal && !isOn(),
      leastRounds: ANALYST_CONFIG.leastRounds,
      top: [...table.top.values()],
      winners: isOver(tables.last, now) ? [...tables.last.top.values()].slice(0, ANALYST_CONFIG.winners) : [],
      me: userId === undefined ? null : await this.own(table, userId)
    });
  }

  /** Never those of another day: on Monday a week begins, and what is called final on Tuesday must hold all of Monday. */
  private tables(now: number): Promise<Tables> {
    if (this.kept !== undefined && now - this.kept.at < KEPT_MS && utcDayStart(now) === utcDayStart(this.kept.at)) return this.kept.tables;
    const made = { at: now, tables: this.make(now) };
    this.kept = made;
    made.tables.catch(() => {
      if (this.kept === made) this.kept = undefined;
    });
    return made.tables;
  }

  private async make(now: number): Promise<Tables> {
    const monday = dayStartOf(league.weekOf(now));
    const totalsOf = (weeksAgo: number): Promise<readonly WeekTotal[]> => this.options.store.weekTotals(league.weekOf(monday - weeksAgo * WEEK_MS));
    const [current, last, before] = await Promise.all([totalsOf(0), totalsOf(1), totalsOf(2)]);
    return { this: await this.table(monday, current, last), last: await this.table(monday - WEEK_MS, last, before) };
  }

  private async table(monday: number, totals: readonly WeekTotal[], before: readonly WeekTotal[]): Promise<Table> {
    const ranked = rankWeek(totals, meanOf(totals, before));
    return { week: league.weekOf(monday), endsAt: monday + WEEK_MS, totals, ranked, top: await this.rowsOf(ranked.slice(0, this.options.size)) };
  }

  /** By account, in their order. An account that was deleted meanwhile has none. */
  private async rowsOf(ranked: readonly RankedTotal[]): Promise<ReadonlyMap<string, AnalystWeekRow>> {
    const { db, listLooks } = this.options;
    const userIds = ranked.map(({ userId }) => userId);
    const [people, looks] = await Promise.all([db.runScript(peopleOf(userIds), () => true), listLooks?.(userIds)]);
    const byId = new Map(people.map((person) => [person.userId, person]));
    return new Map(
      ranked.flatMap(({ userId, place, rounds, score }) => {
        const person = byId.get(userId);
        if (person === undefined) return [];
        return [[userId, { place, publicKey: person.publicKey, username: person.name, avatar: person.avatar, loadout: looks?.get(userId), rounds, score }]];
      })
    );
  }

  private async own({ totals, ranked, top }: Table, userId: string): Promise<AnalystWeek["me"]> {
    const isMine = (total: WeekTotal): boolean => total.userId === userId;
    const mine = ranked.find(isMine);
    if (mine === undefined) return { status: "short", rounds: totals.find(isMine)?.rounds ?? 0 };
    const row = top.get(userId) ?? (await this.rowsOf([mine])).get(userId);
    return row === undefined ? null : { status: "listed", row };
  }
}

/** On last week until this one has people enough, but never on an empty table for it. */
function opensOn({ this: current, last }: Tables): AnalystWeekShown {
  return current.ranked.length < ANALYST_CONFIG.openFrom && last.ranked.length > 0 ? "last" : "this";
}

/** On Monday the games of last week are still looked over: Sunday's of the league can be only then (`VerdictStore`). */
const isOver = ({ endsAt }: Table, now: number): boolean => now >= endsAt + DAY_MS;
