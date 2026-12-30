import { splitPot } from "@domino-poker/shared";

import type { MatchSeatRecord, MatchStartedRecord } from "../storage/StoragePort.js";
import { PendingWork } from "../update/PendingWork.js";
import type { PotShare, WalletService } from "./WalletService.js";

/** Vienas poda daļas izmaksas rezultāts (orķestrācijai bilances push vajadzībām). */
export interface PayoutResult {
  /** Sēdvietas savienojuma `clientId` (WALLET_UPDATED push mērķis). */
  readonly clientId: string;
  readonly userId: string;
  /** Izmaksātā summa (poda daļa). */
  readonly amount: number;
  /** Bilance pēc izmaksas. */
  readonly balance: number;
}

interface PayoutState {
  /** Norēķins sākts (turējumi tiek atbrīvoti) — atkārtots GAME_OVER tad ir no-op. */
  settling: boolean;
  readonly pot: number;
  /** Partijas SĀKUMA sastāvs (eligibility un userId no šejienes, NE no dzīvajām sēdvietām). */
  readonly roster: readonly MatchSeatRecord[];
  /** Forfeitējušo core spēlētāju id (izslēgti no izmaksas, pat ja bot-spēle finišē augstu). */
  readonly forfeited: Set<string>;
}

/**
 * `releaseRoomHolds` ir neobligāts: maks bez turējumu glabātuves (vai testa dubultnieks)
 * vienkārši izmaksā kā agrāk.
 */
export type PayoutWallet = Pick<WalletService, "settlePot"> &
  Partial<Pick<WalletService, "releaseRoomHolds">>;

export interface MatchPayoutServiceOptions {
  readonly wallet: PayoutWallet;
  readonly onError?: (context: string, error: unknown) => void;
}

/**
 * MP poda izmaksas dzinējs (Fāze 3) — atsevišķs serviss (kā `OutcomeRecorder`), ko
 * sauc no spēles dzīves cikla āķiem: partijas sākums (kešo podu + sastāvu maksas
 * spēlēm), forfeit (izslēdz no izmaksas), fināls (GAME_OVER → sadala podu top-2
 * reģistrētajiem cilvēkiem) un pamesta istaba (atmet — neviena nav, kam izmaksāt).
 *
 * Politika:
 *  - **Izmaksa tikai maksas spēlēs** (`pot > 0`), neatkarīgi no stats eligibility —
 *    maksas istabā var būt cilvēki + boti, un cilvēks(-i) tomēr saņem podu (D4/D5).
 *  - **Boti nesaņem podu** (`kind === "human"` + `userId`); **forfeitējušie cilvēki arī ne**.
 *  - **Dzēsts konts nav reģistrēts cilvēks**: kam izmaksas brīdī konta vairs nav, tā vietā
 *    ir nākamais pēc rezultāta. To izlemj izmaksas transakcija, jo dzēst var arī cits serveris.
 *  - **Sadalījums** 70/30 ar atlikumu 1. vietai (A1); 1 cilvēks → 100% (A2) — `splitPot`.
 *  - **Idempotents pēc `matchId`** (kešs dzēsts pie pirmā GAME_OVER + `WalletService`
 *    ledger `mp_payout/ref=matchId` kā galīgais aizsargs pret dubultu izmaksu).
 *
 * Fire-and-forget izmaksa (kā `OutcomeRecorder`): kešotais sastāvs+pods nav atkarīgs
 * no istabas dzīves cikla, tāpēc droši arī pēc istabas iznīcināšanas.
 *
 * **Restarts/krahs mača laikā:** šis kešs pazūd, bet iemaksas ir noturīgi turētas
 * (`EntryHoldStore`), tāpēc nākamais starts tās atmaksā. Lai tā pati nauda netiktu gan
 * izmaksāta, gan atmaksāta, gan pazaudēta, norēķins turējumus noņem un banku izmaksā
 * vienā transakcijā; ja tā neizdodas, izmaksas nav (iemaksas atgriež saskaņošana).
 */
export class MatchPayoutService {
  private readonly wallet: PayoutWallet;
  private readonly onError: (context: string, error: unknown) => void;
  private readonly matches = new Map<string, PayoutState>();
  /** Norēķini un atbrīvošanas, kas vēl rit: serveris tos sagaida, pirms aizver datubāzi. */
  private readonly work = new PendingWork();

  constructor(options: MatchPayoutServiceOptions) {
    this.wallet = options.wallet;
    this.onError =
      options.onError ??
      ((context, error) => {
        console.error(`[payout] ${context}:`, error);
      });
  }

  /** Partija sākta: kešo podu + sastāvu TIKAI maksas spēlēm (`pot > 0`). */
  matchStarted(record: MatchStartedRecord): void {
    if (record.pot === undefined || record.pot <= 0) return;
    this.matches.set(record.matchId, {
      settling: false,
      pot: record.pot,
      roster: record.players,
      forfeited: new Set()
    });
  }

  /** Forfeit (apzināts exit / auto-forfeit): izslēdz šo core spēlētāju no izmaksas. */
  playerForfeited(matchId: string, corePlayerId: string): void {
    this.matches.get(matchId)?.forfeited.add(corePlayerId);
  }

  /** Pamesta istaba (visi offline): neviena nav, kam izmaksāt → atmet (pods paliek neizmaksāts). */
  matchAbandoned(matchId: string): void {
    this.discard(matchId);
  }

  /**
   * Partija atcelta (serveris apstājas): bankas nav, bet turējumi PALIEK, jo iemaksas tiks
   * atmaksātas. Norēķins, kas jau rit, netiek aiztikts: tā partija paliek `isPending`.
   */
  matchCancelled(matchId: string): void {
    if (this.matches.get(matchId)?.settling === false) {
      this.matches.delete(matchId);
    }
  }

  /** Atrisinās, kad neviens norēķins vairs nerit. */
  settled(): Promise<void> {
    return this.work.settled();
  }

  /**
   * Vai šai partijai vēl ir neizmaksāta banka (mačs notiek vai norēķins vēl rit).
   * Saskaņošana to jautā, lai neatmaksātu iemaksas, kuras tūlīt tiks izmaksātas.
   */
  isPending(matchId: string): boolean {
    return this.matches.has(matchId);
  }

  /** Banka apzināti zaudēta: iemaksas vairs nav atmaksājamas (politika nemainās). */
  private discard(matchId: string): void {
    if (!this.matches.delete(matchId)) return;
    const released = this.wallet.releaseRoomHolds?.(matchId);
    if (released !== undefined) {
      void this.work.track(released).catch((error: unknown) => this.onError("releaseRoomHolds", error));
    }
  }

  /**
   * Normāls fināls: sadala podu top-2 reģistrētajiem, NE-forfeitējušajiem cilvēkiem
   * pēc `standings` (core id rangā; index 0 = 1. vieta). Atgriež izmaksas bilances
   * push vajadzībām. Idempotents: atkārtots izsaukums (arī norēķina laikā) → `[]`.
   */
  async gameOver(matchId: string, standings: readonly string[]): Promise<readonly PayoutResult[]> {
    const state = this.matches.get(matchId);
    if (!state || state.settling) return [];
    state.settling = true;
    const clients = contendersOf(state, standings);
    try {
      const paid = await this.work.track(this.wallet.settlePot(matchId, [...clients.keys()], (there) => potShares(state.pot, there)));
      return paid.flatMap((share) => {
        const clientId = clients.get(share.userId);
        return clientId === undefined ? [] : [{ clientId, ...share }];
      });
    } catch (error) {
      this.onError("settlePot", error);
      return [];
    } finally {
      this.matches.delete(matchId);
    }
  }
}

/** Reģistrētie, NE-forfeitējušie cilvēki `standings` secībā: `userId` → `clientId`. */
function contendersOf(state: PayoutState, standings: readonly string[]): ReadonlyMap<string, string | undefined> {
  const seatByCore = new Map(state.roster.map((seat) => [seat.corePlayerId, seat] as const));
  return new Map(
    standings.flatMap((coreId) => {
      const seat = seatByCore.get(coreId);
      const contends = seat?.kind === "human" && seat.userId !== undefined && !state.forfeited.has(coreId);
      return contends ? [[seat.userId, seat.clientId] as const] : [];
    })
  );
}

/** Bankas saņēmēji: divi labākie no `there`, kas ir rezultāta secībā, katrs ar savu daļu. */
function potShares(pot: number, there: readonly string[]): readonly PotShare[] {
  const best = there.slice(0, 2);
  const amounts = splitPot(pot, best.length);
  return best.map((userId, at) => ({ userId, amount: amounts[at] ?? 0 })).filter((share) => share.amount > 0);
}
