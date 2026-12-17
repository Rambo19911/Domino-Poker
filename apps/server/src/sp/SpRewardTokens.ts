import type { CoinDifficulty, SpVariant } from "@domino-poker/shared";

import type { SpTokenRecord, SpTokenStore } from "../storage/SpTokenStore.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";

/** Tokena momentuzņēmums (peek/consume rezultāts): serverī uzticamie spēles parametri. */
export interface SpTokenSnapshot {
  /** Grūtība momentuzņemta SĀKUMĀ — balva tiek atvasināta no ŠĪS, ne no klienta. */
  readonly difficulty: CoinDifficulty;
  /**
   * Raundu skaits momentuzņemts SĀKUMĀ (Fāze: statistika). Bid-accuracy validācijai —
   * `/sp/complete` pārbauda, ka klienta ziņoto solījumu skaitītāju summa sakrīt ar ŠO
   * (nevis ar klienta apgalvojumu), tāpēc to nevar uzpūst.
   */
  readonly roundCount: number;
  /**
   * Spēles variants momentuzņemts SĀKUMĀ (`weekly_bosses` = nedēļas speciālā istaba;
   * `undefined` = parasta istaba). Serverī-autoritatīvs → nedēļas uzdevumu 3/4 skaits
   * balstās uz ŠO, ne uz klienta apgalvojumu spēles beigās.
   */
  readonly variant?: SpVariant;
  readonly issuedAt: number;
}

export interface SpRewardTokensOptions {
  /** Kur tokeni dzīvo. Noturīga glabātuve → tokens pārdzīvo servera restartu. */
  readonly store: SpTokenStore;
  readonly clock: Clock;
  /** Tokena derīgums (ms); pēc tam balva netiek piešķirta (SP spēle pa to laiku beidzas). */
  readonly ttlMs: number;
  /** Maks. aktīvo tokenu uz lietotāju (novērš pirms-ģenerēšanu); pārsniedzot — vecākais izstumts. */
  readonly maxPerUser: number;
  readonly createId: () => string;
}

/**
 * SP balvas spēles tokeni (Fāze 2, D3 anti-cheat). Pie SP spēles SĀKUMA serveris
 * izsniedz vienreizēju tokenu, kas momentuzņem grūtību. Pie spēles beigām balvu
 * piešķir TIKAI pret derīgu, neizmantotu, neizbeigušos tokenu, kas pieder tam pašam
 * lietotājam. `consume` to dzēš (vienreizējs) — atkārtota izmantošana neizdodas.
 *
 * Noteikumi (derīgums, limits uz lietotāju) dzīvo šeit; pats tokens dzīvo glabātuvē,
 * tāpēc izvietošana vai krahs spēles laikā balvu neatņem. DB-līmeņa idempotence
 * (ledger ref = gameToken) ir papildu sargs pret dubultu kreditēšanu.
 */
export class SpRewardTokens {
  private readonly store: SpTokenStore;
  private readonly clock: Clock;
  private readonly ttlMs: number;
  private readonly maxPerUser: number;
  private readonly createId: () => string;

  constructor(options: SpRewardTokensOptions) {
    this.store = options.store;
    this.clock = options.clock;
    this.ttlMs = options.ttlMs;
    this.maxPerUser = options.maxPerUser;
    this.createId = options.createId;
  }

  /** Izsniedz jaunu vienreizēju tokenu lietotājam, momentuzņemot grūtību + raundu skaitu + variantu. */
  async issue(
    userId: string,
    difficulty: CoinDifficulty,
    roundCount: number,
    variant?: SpVariant
  ): Promise<string> {
    const now = this.clock();
    await this.prune(now);
    await this.makeRoomFor(userId);
    const token = this.createId();
    await this.store.putSpToken({
      token,
      userId,
      difficulty,
      roundCount,
      ...(variant === undefined ? {} : { variant }),
      issuedAt: now
    });
    return token;
  }

  /**
   * Apskata (NEpatērē) tokenu. Atgriež momentuzņēmumu, ja tokens derīgs, neizbeidzies
   * un pieder `userId`; citādi `null`. Lieto `/sp/complete`, lai DB kļūme PĒC peek
   * nepazaudētu tokenu (token patērē TIKAI pēc veiksmīgas ierakstīšanas — sk. plānu).
   */
  async peek(token: string, userId: string): Promise<SpTokenSnapshot | null> {
    await this.prune(this.clock());
    const record = await this.store.findSpToken(token);
    return record === undefined || record.userId !== userId ? null : toSnapshot(record);
  }

  /**
   * Patērē (vienreizēji) tokenu. Atgriež momentuzņēmumu, ja tokens derīgs, neizbeidzies
   * un pieder `userId`; citādi `null`. Izņemšana ir atomāra: no diviem vienlaicīgiem
   * pieprasījumiem tieši viens saņem tokenu.
   */
  async consume(token: string, userId: string): Promise<SpTokenSnapshot | null> {
    await this.prune(this.clock());
    const record = await this.store.takeSpToken(token, userId);
    return record === undefined ? null : toSnapshot(record);
  }

  /** Izmet beigušos tokenus (slinki, pie katra izsaukuma): derīgs, kamēr `now - issuedAt < ttlMs`. */
  private async prune(now: number): Promise<void> {
    await this.store.deleteSpTokensIssuedUpTo(now - this.ttlMs);
  }

  /** Ja lietotājam jau ir `maxPerUser` aktīvi tokeni, izstumj vecākos, lai jaunajam būtu vieta. */
  private async makeRoomFor(userId: string): Promise<void> {
    const held = await this.store.listSpTokens(userId);
    const excess = held.length - this.maxPerUser + 1;
    for (const record of held.slice(0, Math.max(0, excess))) {
      await this.store.takeSpToken(record.token, userId);
    }
  }
}

function toSnapshot(record: SpTokenRecord): SpTokenSnapshot {
  return {
    difficulty: record.difficulty,
    roundCount: record.roundCount,
    ...(record.variant === undefined ? {} : { variant: record.variant }),
    issuedAt: record.issuedAt
  };
}
