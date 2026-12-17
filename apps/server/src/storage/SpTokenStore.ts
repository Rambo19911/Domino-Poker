import type { CoinDifficulty, SpVariant } from "@domino-poker/shared";

/**
 * SP balvas spēles tokenu glabātuve. Tokens tiek izsniegts SP spēles sākumā un atprasīts
 * beigās, tāpēc tam jāpārdzīvo servera restarts: citādi katra izvietošana atņem balvu un
 * statistiku visām spēlēm, kas tajā brīdī notiek. Noteikumi (derīguma laiks, limits uz
 * lietotāju) dzīvo `SpRewardTokens`; glabātuve tikai glabā.
 */
export interface SpTokenRecord {
  readonly token: string;
  readonly userId: string;
  /** Grūtība, raundu skaits un variants momentuzņemti SĀKUMĀ — balva atvasināta no šiem. */
  readonly difficulty: CoinDifficulty;
  readonly roundCount: number;
  readonly variant?: SpVariant;
  /** Servera laiks (ms). */
  readonly issuedAt: number;
}

export interface SpTokenStore {
  /** Saglabā jaunu tokenu (`token` ir unikāls). */
  putSpToken(record: SpTokenRecord): Promise<void>;
  /** Atrod tokenu, to nepatērējot; nezināms → `undefined`. */
  findSpToken(token: string): Promise<SpTokenRecord | undefined>;
  /**
   * Atomāri izņem tokenu, ja tas pieder `userId`: no diviem vienlaicīgiem izsaukumiem
   * tieši viens to saņem. Nezināms vai cita lietotāja → `undefined`, nekas netiek dzēsts.
   */
  takeSpToken(token: string, userId: string): Promise<SpTokenRecord | undefined>;
  /** Lietotāja tokeni, vecākie vispirms. */
  listSpTokens(userId: string): Promise<readonly SpTokenRecord[]>;
  /** Dzēš tokenus, kas izsniegti `cutoff` brīdī vai agrāk. */
  deleteSpTokensIssuedUpTo(cutoff: number): Promise<void>;
}

/** Runtime pārbaude, vai glabātuve atbalsta SP tokenus (abas to dara; sargs `index.ts`). */
export function isSpTokenStore(value: unknown): value is SpTokenStore {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as SpTokenStore).putSpToken === "function" &&
    typeof (value as SpTokenStore).findSpToken === "function" &&
    typeof (value as SpTokenStore).takeSpToken === "function" &&
    typeof (value as SpTokenStore).listSpTokens === "function" &&
    typeof (value as SpTokenStore).deleteSpTokensIssuedUpTo === "function"
  );
}
