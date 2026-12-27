import { FRIENDS_CONFIG } from "@domino-poker/shared";

import type { FinishedGamesStore } from "../storage/finishedGames.js";
import type { Claim, InviteBonus, ReferralStore } from "../storage/ReferralStore.js";

/** What an account has played since it registered, as far as the bonus for an invited friend asks for it. */
export interface InviteProgress {
  readonly games: number;
  /** Different UTC days with a finished game. */
  readonly days: number;
  /** Whether the server judged one of them itself: a script can report games against bots, but not sit at a table. */
  readonly atServer: boolean;
}

export interface ReferralServiceOptions {
  readonly store: Pick<ReferralStore, "codeOf" | "claim" | "played">;
  readonly games: FinishedGamesStore;
  readonly clock: () => number;
}

/** From the link of a player to the coins for the friend who came by it. */
export class ReferralService {
  constructor(private readonly options: ReferralServiceOptions) {}

  /** The code of the account's own link. */
  codeOf(userId: string): Promise<string> {
    return this.options.store.codeOf(userId, this.options.clock());
  }

  /** A new account says by whose link it came. */
  claim(userId: string, code: string): Promise<Claim> {
    return this.options.store.claim(userId, code, this.options.clock());
  }

  async progress(userId: string): Promise<InviteProgress> {
    const { games, clock } = this.options;
    const [finished, days, atServer] = await Promise.all([
      games.countFinishedGames(userId, 0, clock() + 1),
      games.listPlayedDays(userId, 0),
      games.countServerGames(userId)
    ]);
    return { games: finished, days: days.length, atServer: atServer > 0 };
  }

  /** Pays what the account's playing has earned, itself and its inviter, if it has played enough. Asked again it pays nothing. */
  async played(userId: string): Promise<readonly InviteBonus[]> {
    return (await this.hasPlayedEnough(userId)) ? this.options.store.played(userId, this.options.clock()) : [];
  }

  /** One question after another, that which most accounts fail first: this is asked in the background, again and again. */
  private async hasPlayedEnough(userId: string): Promise<boolean> {
    const { games, clock } = this.options;
    if ((await games.countServerGames(userId)) === 0) return false;
    if ((await games.listPlayedDays(userId, 0)).length < FRIENDS_CONFIG.inviteDaysPlayed) return false;
    return (await games.countFinishedGames(userId, 0, clock() + 1)) >= FRIENDS_CONFIG.inviteGames;
  }
}
