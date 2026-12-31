import { failureKind } from "../cup/failureKind.js";
import { startWakeLoop, type WakeLoop } from "../cup/wakeLoop.js";
import type { FinishedGamesStore } from "../storage/finishedGames.js";
import { ReferralStore, type InviteBonus, type OpenInvitation } from "../storage/ReferralStore.js";
import type { ScriptRunner } from "../storage/script.js";
import { ReferralService } from "./ReferralService.js";

export interface InviteBonusesOptions {
  readonly db: ScriptRunner;
  readonly games: FinishedGamesStore;
  /** The accounts that are online here. */
  readonly online: () => Iterable<string>;
  /** Whether the coins are laid ready now. Off, everything waits. */
  readonly isOn: () => boolean;
  /** Tells every page of an account that a parcel waits for it. */
  readonly tell: (userId: string) => void;
  /** A friend this account invited has just played enough: that may earn it a thing, also when no coins come with the friend. */
  readonly friendPlays: (inviterId: string) => void;
  readonly clock: () => number;
  readonly log: (line: string) => void;
}

const ROUND_MS = 60_000;
/** So many invitations are read at once, and so many of those who are not online are looked at in a round. */
const PAGE = 100;

/**
 * Lays the coins for invited friends ready to be opened, in the background: no game and no page waits for it.
 *
 * What is owed stands in the database alone, so a server that stops anywhere on the way has forgotten nothing, and two
 * servers may look at the same. An invited friend is looked at right after a game online or in the league, as they come and as they go,
 * and in every round while they are online, for most kinds of game do not say that they are over. All other open
 * invitations take turns, a hundred in a round: the server may have stopped between the game and the parcel, or a ban
 * may have ended, and the friend may never come back.
 */
export class InviteBonuses {
  private readonly store: ReferralStore;
  private readonly referrals: ReferralService;
  /** Who has come, gone or finished a game since the last look. While the bonus is off they gather here. */
  private readonly soon = new Set<string>();
  /** The last of those whose turn it was in the round before; "" when the next is the first. */
  private walkedTo = "";
  private stopped = false;
  private rounds: WakeLoop | undefined;
  private visits: WakeLoop | undefined;

  constructor(private readonly options: InviteBonusesOptions) {
    const { db, games, clock } = options;
    this.store = new ReferralStore(db);
    this.referrals = new ReferralService({ store: this.store, games, clock });
  }

  start(): void {
    this.rounds = startWakeLoop(() => this.round(), ROUND_MS, "friends");
    this.visits = startWakeLoop(() => this.carefully(() => this.lookAtVisitors()), ROUND_MS, "friends");
  }

  /** Resolves when the parcel under way is laid and told of, and nothing asks the database any more. */
  async stop(): Promise<void> {
    this.stopped = true;
    await Promise.all([this.rounds?.stop(), this.visits?.stop()]);
  }

  /** The account may have played enough just now. Nobody waits for it, and one without an open invitation costs a reading of the index. */
  look(userId: string): void {
    this.soon.add(userId);
    this.visits?.kick();
  }

  /** The switch may be on again: whoever is owed something does not wait for the next minute. */
  roundNow(): void {
    this.rounds?.kick();
  }

  /** Never rejects: what failed is still owed, and is found again. */
  round(): Promise<void> {
    return this.carefully(async () => {
      const page = await this.store.openAfter(this.walkedTo, PAGE);
      this.walkedTo = page.length < PAGE ? "" : page.at(-1)!;
      await this.lookAt([...this.options.online(), ...page]);
      const { clock } = this.options;
      await this.each(await this.store.waitingInviters(clock()), async (inviterId) => this.laid(await this.store.payInviter(inviterId, clock())));
    });
  }

  /** Something waits: its owners hear of it on every page. */
  laid(bonuses: readonly InviteBonus[]): void {
    for (const userId of new Set(bonuses.map((bonus) => bonus.userId))) this.options.tell(userId);
  }

  private async lookAtVisitors(): Promise<void> {
    const visitors = [...this.soon];
    this.soon.clear();
    await this.lookAt(visitors);
  }

  private async lookAt(userIds: readonly string[]): Promise<void> {
    for (let from = 0; from < userIds.length; from += PAGE) {
      const open = await this.store.openOf(userIds.slice(from, from + PAGE));
      await this.each(open, (invitation) => this.settle(invitation));
    }
  }

  private async settle({ invitedId, inviterId, owesJoined }: OpenInvitation): Promise<void> {
    if (owesJoined) this.laid(await this.store.payJoined(invitedId, this.options.clock()));
    const bonuses = await this.referrals.played(invitedId);
    this.laid(bonuses);
    if (bonuses.length > 0 && inviterId !== null) this.options.friendPlays(inviterId);
  }

  /** One after another, for the games need the database too. One that fails holds up no other. */
  private async each<T>(all: readonly T[], look: (one: T) => Promise<void>): Promise<void> {
    const failed: unknown[] = [];
    for (const one of all) {
      if (!this.mayPay()) break;
      await look(one).catch((error: unknown) => failed.push(error));
    }
    if (failed.length > 0) {
      this.options.log(`[friends] ${failed.length} of ${all.length} could not be looked at for the bonus of an invited friend, and will be again (${failureKind(failed.at(-1))})`);
    }
  }

  private async carefully(work: () => Promise<void>): Promise<void> {
    if (!this.mayPay()) return;
    await work().catch((error: unknown) => this.options.log(`[friends] nobody was looked at for the bonus of an invited friend this time (${failureKind(error)})`));
  }

  private mayPay(): boolean {
    return !this.stopped && this.options.isOn();
  }
}
