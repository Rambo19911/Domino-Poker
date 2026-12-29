import type { AdminStore, CoinFlow, SegmentPlayer, SuspiciousPlayer } from "./AdminStore.js";
import { VISIT_DIMENSIONS, type GameCount, type VisitDimension, type VisitGroup, type VisitSteps, type VisitStore } from "../storage/VisitStore.js";
import { utcDayKey } from "../time/utcDay.js";
import type { CountryResolver } from "./CountryResolver.js";
import { classifyPlatform } from "./platform.js";

/**
 * Admin analītikas serviss (Fāze 4A, read-only). Komponē agregātu vaicājumus no `AdminStore`
 * pārskatam, aktivitātes laikrindai un segmentiem. Visi skaitļi ir servera-autoritatīvi; nekādu
 * mutāciju. Dienu bucketi ir UTC (`created_at / 86400000` = epohas-dienas indekss).
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Drošības griesti distinct (lietotājs, IP/UA) pāriem, ko velk valsts/platformas segmentiem.
 * Aizsargā pret neierobežotu kardinalitāti (Codex). Ja sasniegts → `geoTruncated = true`
 * (skaiti daļēji, NE kluss cap).
 */
const GEO_DISTINCT_PAIR_CAP = 50_000;

/** Pārskata metrikas (Fāze 4A.1). */
export interface AnalyticsOverview {
  readonly totalUsers: number;
  readonly newUsers7d: number;
  readonly newUsers30d: number;
  /** "successful-login active users" (atšķirīgi konti ar veiksmīgu login logā). */
  readonly activeUsers7d: number;
  readonly activeUsers30d: number;
  readonly totalMatches: number;
  /** Materializētās monētu bilances (rindas eksistē tikai pēc pirmā getBalance), and what the banks of the teams hold. */
  readonly totalCoins: number;
  /** Of them, what is in the banks. */
  readonly bankCoins: number;
  readonly activeBans: number;
}

/** Viena diena aktivitātes laikrindā (UTC). */
export interface ActivityDay {
  readonly date: string;
  readonly registrations: number;
  readonly logins: number;
}

/** Viens valsts/platformas spaiņa skaits (D4). `key` = ISO valsts kods vai platformas spainis. */
export interface SegmentBucket {
  readonly key: string;
  readonly count: number;
}

/** Segmentu rezultāts (Fāze 4A.2; D4 valsts/platforma iekļauta). */
export interface AnalyticsSegments {
  readonly newPlayers: readonly SegmentPlayer[];
  readonly inactivePlayers: readonly SegmentPlayer[];
  readonly suspiciousPlayers: readonly SuspiciousPlayer[];
  /** Unikāli spēlētāji uz valsti (GeoIP no veiksmīgo login IP `geoWithinDays` logā), skaits dilstoši. */
  readonly countries: readonly SegmentBucket[];
  /** Unikāli spēlētāji uz platformu (mobile/desktop/other) tajā pašā logā, skaits dilstoši. */
  readonly platforms: readonly SegmentBucket[];
  /** `true`, ja distinct-pāru skaits sasniedza drošības griestus → valsts/platformas skaiti daļēji. */
  readonly geoTruncated: boolean;
}

/** The windows the coin table and the visits can be asked for. */
export type CoinFlowDays = 7 | 30;

/** The visits of a window: all of them, the same ones told apart in each way, and their games. */
export interface VisitSummary {
  readonly total: VisitSteps;
  /** `day` has every day of the window as `yyyy-mm-dd`, the newest first; the others have the most visits first. */
  readonly by: Readonly<Record<VisitDimension, readonly VisitGroup[]>>;
  readonly games: readonly GameCount[];
}

export interface AnalyticsSegmentParams {
  /** Cik dienas atpakaļ skaitās "jauns" (noklusējums 7). */
  readonly newWithinDays: number;
  /** Cik dienas bez veiksmīga login skaitās "neaktīvs" (noklusējums 30). */
  readonly inactiveAfterDays: number;
  /** Aizdomīguma logs dienās (noklusējums 7) + minimālais neveiksmju skaits. */
  readonly suspiciousWithinDays: number;
  readonly suspiciousMinFailed: number;
  readonly limit: number;
  /** Logs dienās valsts/platformas distribūcijai (noklusējums 30). */
  readonly geoWithinDays: number;
}

/**
 * Saliek distinct `(userId, ...)` pārus spaiņos pēc `keyOf`, skaitot UNIKĀLUS lietotājus uz spaini
 * (`Set<userId>`). Tāpēc viens lietotājs no 2 IP vienā valstī = 1 (Codex: novērš pārskaitīšanu),
 * bet lietotājs no 2 valstīm skaitās abās. Kārto pēc skaita dilstoši, tad atslēgas augoši (stabils).
 */
function bucketize<T extends { readonly userId: string }>(
  pairs: readonly T[],
  keyOf: (pair: T) => string
): readonly SegmentBucket[] {
  const byKey = new Map<string, Set<string>>();
  for (const pair of pairs) {
    const key = keyOf(pair);
    let users = byKey.get(key);
    if (!users) {
      users = new Set();
      byKey.set(key, users);
    }
    users.add(pair.userId);
  }
  return [...byKey.entries()]
    .map(([key, users]) => ({ key, count: users.size }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

const NO_VISITS: VisitSteps = { visits: 0, opened: 0, started: 0, finished: 0 };

function totalOf(groups: readonly VisitSteps[]): VisitSteps {
  return groups.reduce<VisitSteps>(
    (sum, group) => ({
      visits: sum.visits + group.visits,
      opened: sum.opened + group.opened,
      started: sum.started + group.started,
      finished: sum.finished + group.finished
    }),
    NO_VISITS
  );
}

/** The last `days` days, the newest first: one without a visit has its zeros. */
function everyDay(groups: readonly VisitGroup[], now: number, days: number): readonly VisitGroup[] {
  const known = new Map(groups.map((group) => [group.key, group]));
  return Array.from({ length: days }, (_, ago) => {
    const at = now - ago * DAY_MS;
    return { ...NO_VISITS, ...known.get(utcDayKey(at)), key: new Date(at).toISOString().slice(0, 10) };
  });
}

export class AdminAnalyticsService {
  constructor(
    private readonly store: AdminStore & VisitStore,
    private readonly clock: () => number,
    private readonly countryResolver: CountryResolver
  ) {}

  /** Pārskata metrikas (7d + 30d logi). */
  async overview(): Promise<AnalyticsOverview> {
    const now = this.clock();
    const since7d = now - 7 * DAY_MS;
    const since30d = now - 30 * DAY_MS;
    const [
      totalUsers,
      newUsers7d,
      newUsers30d,
      activeUsers7d,
      activeUsers30d,
      totalMatches,
      { purses, banks },
      activeBans
    ] = await Promise.all([
      this.store.countUsers(),
      this.store.countNewUsers(since7d),
      this.store.countNewUsers(since30d),
      this.store.countActiveUsers(since7d),
      this.store.countActiveUsers(since30d),
      this.store.countMatches(),
      this.store.sumCoins(),
      this.store.countActiveBans(now)
    ]);
    return {
      totalUsers,
      newUsers7d,
      newUsers30d,
      activeUsers7d,
      activeUsers30d,
      totalMatches,
      totalCoins: purses + banks,
      bankCoins: banks,
      activeBans
    };
  }

  /**
   * Aktivitātes laikrinda pēdējām `days` UTC KALENDĀRAJĀM dienām (ieskaitot šodienu) — tieši
   * `days` rindas (reģistrācijas + veiksmīgi login), tukšās aizpildītas ar 0.
   */
  async activity(days: number): Promise<readonly ActivityDay[]> {
    const now = this.clock();
    const lastDay = Math.floor(now / DAY_MS);
    const firstDay = lastDay - (days - 1);
    const sinceMs = firstDay * DAY_MS;
    const [regs, logins] = await Promise.all([
      this.store.dailyRegistrations(sinceMs),
      this.store.dailyLogins(sinceMs)
    ]);
    const regByDay = new Map(regs.map((r) => [r.day, r.count]));
    const loginByDay = new Map(logins.map((r) => [r.day, r.count]));
    const out: ActivityDay[] = [];
    for (let day = firstDay; day <= lastDay; day += 1) {
      out.push({
        date: new Date(day * DAY_MS).toISOString().slice(0, 10),
        registrations: regByDay.get(day) ?? 0,
        logins: loginByDay.get(day) ?? 0
      });
    }
    return out;
  }

  /** Where coins came from and went to in the last `days` days, per ledger reason. */
  async coins(days: CoinFlowDays): Promise<readonly CoinFlow[]> {
    return this.store.coinFlows(this.clock() - days * DAY_MS);
  }

  /** The visits of the last `days` UTC days, today included; `without` leaves out one country. */
  async visits(days: CoinFlowDays, without = ""): Promise<VisitSummary> {
    const now = this.clock();
    const window = { sinceDay: utcDayKey(now - (days - 1) * DAY_MS), without };
    const [games, ...groups] = await Promise.all([
      this.store.visitGames(window),
      ...VISIT_DIMENSIONS.map(async (dimension) => [dimension, await this.store.visitsBy(dimension, window)] as const)
    ]);
    const by = Object.fromEntries(groups) as Record<VisitDimension, readonly VisitGroup[]>;
    return { total: totalOf(by.day), by: { ...by, day: everyDay(by.day, now, days) }, games };
  }

  /**
   * Segmenti: jaunie / neaktīvie / aizdomīgie (capped saraksti) + valsts/platformas distribūcija
   * (D4). Valsti/platformu atvasina LASĪŠANAS laikā no veiksmīgo login distinct pāriem; skaita
   * unikālus lietotājus uz spaini. Jēldati (IP/UA) NEpamet servisu — atbildē tikai agregāti.
   */
  async segments(params: AnalyticsSegmentParams): Promise<AnalyticsSegments> {
    const now = this.clock();
    const geoSince = now - params.geoWithinDays * DAY_MS;
    const [newPlayers, inactivePlayers, suspiciousPlayers, ipPairs, uaPairs] = await Promise.all([
      this.store.listNewPlayers(now - params.newWithinDays * DAY_MS, params.limit),
      this.store.listInactivePlayers(now - params.inactiveAfterDays * DAY_MS, params.limit),
      this.store.listSuspiciousPlayers(
        now - params.suspiciousWithinDays * DAY_MS,
        params.suspiciousMinFailed,
        params.limit
      ),
      this.store.successfulLoginUserIps(geoSince, GEO_DISTINCT_PAIR_CAP),
      this.store.successfulLoginUserAgents(geoSince, GEO_DISTINCT_PAIR_CAP)
    ]);
    const countries = bucketize(ipPairs, (pair) => this.countryResolver.resolve(pair.ip));
    const platforms = bucketize(uaPairs, (pair) => classifyPlatform(pair.userAgent));
    const geoTruncated =
      ipPairs.length >= GEO_DISTINCT_PAIR_CAP || uaPairs.length >= GEO_DISTINCT_PAIR_CAP;
    return { newPlayers, inactivePlayers, suspiciousPlayers, countries, platforms, geoTruncated };
  }
}
