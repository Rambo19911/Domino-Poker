import {
  checkLoadout,
  cleanLoadout,
  listLook,
  ownedWithRewards,
  publicLoadoutSchema,
  REWARDS,
  vaultString,
  type ListLook,
  type LoadoutCheck,
  type LoadoutChoice,
  type LoadoutError,
  type PublicLoadout,
  type WornCrest
} from "@domino-poker/shared";

import type { LoadoutStore } from "../storage/LoadoutStore.js";
import type { WalletService } from "../wallet/WalletService.js";
import { deedsOf, type DeedSources } from "./ownedBy.js";

const REMEMBER_MS = 60_000;
const REMEMBER_PLAYERS = 5_000;
/** How many looks of one list are read at the same time: the games share the database connections. */
const LIST_READS = 4;

/** A player's own view of what they wear. */
export interface LoadoutView {
  readonly loadout: LoadoutChoice;
  /** What the others see of it, with the vault and the crest of their team. */
  readonly public: PublicLoadout;
  /** Whether the player has ever chosen: an empty choice is the standard look on purpose. */
  readonly saved: boolean;
}

export type SaveLoadoutResult =
  | { readonly ok: true; readonly view: LoadoutView }
  | { readonly ok: false; readonly error: LoadoutError };

/** What the players of a list wear, by account. It always answers: a look that could not be read is missing. */
export type ListLooks = (userIds: readonly string[]) => Promise<ReadonlyMap<string, ListLook>>;

export interface LoadoutServiceOptions extends DeedSources {
  readonly store: LoadoutStore;
  readonly wallet: Pick<WalletService, "listOwnedItems" | "bossPoints">;
  readonly clock: () => number;
  /** The crest of the team the account is in now. It asks nothing of the database; left out, nobody wears one. */
  readonly crestOf?: (userId: string) => WornCrest | undefined;
  /** Told whenever a player's look may have changed; `resolvePublicLoadout` then reads the new one. */
  readonly onChange?: (userId: string) => unknown;
}

function viewOf(stored: unknown, owned: readonly string[]): LoadoutView {
  const loadout = cleanLoadout(stored, owned);
  return {
    loadout,
    public: { ...publicLoadoutSchema.parse(loadout), vault: vaultString(owned) },
    saved: stored !== undefined
  };
}

const REWARD_IDS = REWARDS.map(({ id }) => id);

/** Whether anything in a choice is earned, not bought. */
function hasReward(choice: unknown): boolean {
  return Object.keys(cleanLoadout(choice, REWARD_IDS)).length > 0;
}

/** What players wear: their stored choice, held against what they own. */
export class LoadoutService {
  /**
   * The reads themselves, not their answers, oldest first. `forget` drops a read that is still
   * going on, and nothing is written here when it ends, so it cannot bring an old look back.
   */
  private readonly remembered = new Map<string, { readonly look: Promise<PublicLoadout>; readonly until: number }>();

  constructor(private readonly options: LoadoutServiceOptions) {}

  /**
   * What the player may wear of `choice`. What they have done is asked for only when something in it is earned:
   * most looks have no such thing, and a list asks for a hundred of them.
   */
  private async ownedFor(choice: unknown, bought: readonly string[], userId: string): Promise<readonly string[]> {
    return hasReward(choice) ? ownedWithRewards(bought, await deedsOf(this.options, userId)) : bought;
  }

  /** `owned`: all the player owns, from who knows it already. */
  async view(userId: string, owned?: readonly string[]): Promise<LoadoutView> {
    const view = await this.chosen(userId, owned);
    return { ...view, public: this.withCrest(userId, view.public) };
  }

  private async chosen(userId: string, owned?: readonly string[]): Promise<LoadoutView> {
    const { store, wallet } = this.options;
    const [stored, bought] = await Promise.all([store.getLoadout(userId), owned ?? wallet.listOwnedItems(userId)]);
    return viewOf(stored, owned ?? (await this.ownedFor(stored, bought, userId)));
  }

  /** Put on last, when all else has been read: it is always the one they have now, also on a look that is remembered. */
  private withCrest(userId: string, look: PublicLoadout): PublicLoadout {
    const crest = this.options.crestOf?.(userId);
    return crest === undefined ? look : { ...look, crest };
  }

  /** Replaces the whole choice, or changes nothing. */
  async save(userId: string, raw: unknown): Promise<SaveLoadoutResult> {
    const { store, wallet, clock } = this.options;
    const owned = await this.ownedFor(raw, await wallet.listOwnedItems(userId), userId);
    const check = await this.check(userId, raw, owned);
    if (!check.ok) return check;
    await store.putLoadout(userId, check.loadout, clock());
    this.forget(userId);
    const view = viewOf(check.loadout, owned);
    return { ok: true, view: { ...view, public: this.withCrest(userId, view.public) } };
  }

  /** What is worn now is asked for only when something in the new choice is not the player's: they may have lost it since their page read it. */
  private async check(userId: string, raw: unknown, owned: readonly string[]): Promise<LoadoutCheck> {
    const check = checkLoadout(raw, owned);
    return check.ok ? check : checkLoadout(raw, owned, await this.options.store.getLoadout(userId));
  }

  /**
   * What the others at a table see. Up to a minute old when another server changed it;
   * a choice or a purchase made through this one shows at once, and so does the crest.
   */
  async resolvePublicLoadout(userId: string): Promise<PublicLoadout> {
    return this.withCrest(userId, await this.remember(userId));
  }

  /** The look without the crest. */
  private remember(userId: string): Promise<PublicLoadout> {
    const now = this.options.clock();
    const known = this.remembered.get(userId);
    if (known && now < known.until) return known.look;

    const look = this.chosen(userId).then((view) => view.public);
    const entry = { look, until: now + REMEMBER_MS };
    this.remembered.delete(userId);
    this.remembered.set(userId, entry);
    const [oldest] = this.remembered.keys();
    if (oldest !== undefined && this.remembered.size > REMEMBER_PLAYERS) this.remembered.delete(oldest);
    look.catch(() => {
      if (this.remembered.get(userId) === entry) this.remembered.delete(userId);
    });
    return look;
  }

  /** For every list of players; as old as `resolvePublicLoadout` may be. */
  readonly listLooks: ListLooks = async (userIds) => {
    const looks = new Map<string, ListLook>();
    let failed = 0;
    // One iterator for all the readers: each takes the next account that nobody has taken.
    const waiting = userIds.values();
    const read = async (): Promise<void> => {
      for (const userId of waiting) {
        try {
          looks.set(userId, listLook(await this.remember(userId)));
        } catch {
          failed += 1;
        }
      }
    };
    await Promise.all(Array.from({ length: LIST_READS }, () => read()));
    if (failed > 0) {
      console.error(`[loadout] a list is shown without the looks of ${failed} of its ${userIds.length} players: they could not be read`);
    }
    return looks;
  };

  /** The player's look may have changed: the next `resolvePublicLoadout` reads it again, and `onChange` is told. Its answer is given back, for who waits until the tables have the new one. */
  forget(userId: string): unknown {
    this.remembered.delete(userId);
    return this.options.onChange?.(userId);
  }
}
