import { TREE_STEPS, treeView, type TreeView } from "@domino-poker/shared";

import type { FinishedGamesStore } from "../storage/finishedGames.js";
import type { WalletService } from "../wallet/WalletService.js";
import { createUserLock } from "./userLock.js";

/**
 * The UTC day (ms) on which the tree comes into the game, for every account. Days played before it do
 * not count, and until then there is no tree. The game does not have it yet: hence a day far ahead.
 */
export const TREE_FIRST_DAY = Date.UTC(2100, 0, 1);

interface TreeAnswer {
  readonly balance: number;
  readonly tree: TreeView;
}

/** `POST /daily/tree/grow`. */
export type TreeGrowAnswer = TreeAnswer;

/** `POST /daily/tree/collect`. */
export interface TreeCollectAnswer extends TreeAnswer {
  /** What this request was paid, the oldest first. */
  readonly paid: TreeView["waiting"];
}

type NotOpen = "not_open";
type NotBought = "not_next" | "not_enough_days" | "insufficient_coins";
type Refused<Refusal> = { readonly ok: false; readonly refusal: Refusal };

export type TreeCollectResult = { readonly ok: true; readonly answer: TreeCollectAnswer } | Refused<NotOpen>;
export type TreeGrowResult = { readonly ok: true; readonly answer: TreeGrowAnswer } | Refused<NotOpen | NotBought>;

export interface TreeServiceOptions {
  readonly games: Pick<FinishedGamesStore, "listPlayedDays">;
  readonly wallet: Pick<WalletService, "treeLedger" | "creditTreeFruit" | "buyTreeStep" | "getBalance">;
  readonly clock: () => number;
  /** For tests; otherwise `TREE_FIRST_DAY`. */
  readonly firstDay?: number;
}

/** The Domino Tree: steps bought for coins, and a fruit with coins for every played day. The ledger is all that is kept of it. */
export class TreeService {
  private readonly firstDay: number;
  private readonly withUserLock = createUserLock();

  constructor(private readonly options: TreeServiceOptions) {
    this.firstDay = options.firstDay ?? TREE_FIRST_DAY;
  }

  /** The account's tree at this moment; `undefined` before the first day. */
  async view(userId: string, now: number): Promise<TreeView | undefined> {
    return now < this.firstDay ? undefined : this.read(userId, now);
  }

  /** Pays all the fruit that waits. The ledger takes each day once, so what a crash left out is paid the next time. */
  collect(userId: string): Promise<TreeCollectResult> {
    const { clock, wallet } = this.options;
    return this.withUserLock(userId, async () => {
      const tree = await this.view(userId, clock());
      if (tree === undefined) {
        return { ok: false, refusal: "not_open" };
      }
      const paid: TreeView["waiting"][number][] = [];
      for (const fruit of tree.waiting) {
        const { applied } = await wallet.creditTreeFruit(userId, fruit.day, fruit.coins);
        if (applied) paid.push(fruit);
      }
      return { ok: true, answer: { paid, ...(await this.present(userId)) } };
    });
  }

  /** Buys a step (1-5). One that is owned already is a request sent again: nothing is taken for it. */
  grow(userId: string, step: number): Promise<TreeGrowResult> {
    return this.withUserLock(userId, async () => {
      const tree = await this.view(userId, this.options.clock());
      if (tree === undefined) {
        return { ok: false, refusal: "not_open" };
      }
      const refusal = step <= tree.step ? undefined : await this.buy(userId, step, tree);
      return refusal === undefined ? { ok: true, answer: await this.present(userId) } : { ok: false, refusal };
    });
  }

  private async buy(userId: string, step: number, tree: TreeView): Promise<NotBought | undefined> {
    const next = TREE_STEPS[tree.step];
    if (next === undefined || step !== tree.step + 1) {
      return "not_next";
    }
    if (tree.playedDays < next.days) {
      return "not_enough_days";
    }
    const bought = await this.options.wallet.buyTreeStep(userId, step, next.price);
    return bought.ok ? undefined : "insufficient_coins";
  }

  /** Read anew once the coins have moved. */
  private async present(userId: string): Promise<TreeAnswer> {
    return { balance: await this.options.wallet.getBalance(userId), tree: await this.read(userId, this.options.clock()) };
  }

  private async read(userId: string, now: number): Promise<TreeView> {
    const { games, wallet } = this.options;
    const [playedDays, ledger] = await Promise.all([games.listPlayedDays(userId, this.firstDay), wallet.treeLedger(userId)]);
    return treeView({ ...ledger, playedDays, now });
  }
}
