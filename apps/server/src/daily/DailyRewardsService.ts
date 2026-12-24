import { randomInt, randomUUID } from "node:crypto";

import { spinCoins, type TreeView, type WheelSpin, type WheelView } from "@domino-poker/shared";

import type { CoinStore } from "../storage/CoinStore.js";
import type { FinishedGamesStore } from "../storage/finishedGames.js";
import type { SettledWheelSpin, WheelStore } from "../storage/WheelStore.js";
import { DAY_MS, utcDayKey, utcDayStart } from "../time/utcDay.js";
import { drawGoldenSpin, drawSpin, wheelView, type WheelRef } from "./wheel.js";

/** What waits for an account today: `GET /daily/rewards`. */
export interface DailyRewards {
  readonly serverDay: string;
  /** Seconds until the next UTC midnight. */
  readonly secondsUntilReset: number;
  readonly wheel: WheelView;
  /** Missing on a server without the tree. */
  readonly tree?: TreeView;
}

/** `POST /daily/wheel/spin`. */
export interface WheelSpinAnswer {
  readonly spin: WheelSpin;
  readonly balance: number;
  /** After the spin. */
  readonly wheel: WheelView;
}

/** Refused: the account can not make this spin now. `wheel` has the one it can. */
export type WheelSpinResult = { readonly ok: true; readonly answer: WheelSpinAnswer } | { readonly ok: false; readonly wheel: WheelView };

export interface DailyRewardsServiceOptions {
  readonly store: WheelStore & Pick<FinishedGamesStore, "countFinishedGames"> & Pick<CoinStore, "getBalance">;
  readonly clock: () => number;
}

/** The Daily Wheel: a free spin for a finished game, drawn here and paid once. */
export class DailyRewardsService {
  constructor(private readonly options: DailyRewardsServiceOptions) {}

  async rewards(userId: string): Promise<DailyRewards> {
    const now = this.options.clock();
    return {
      serverDay: utcDayKey(now),
      secondsUntilReset: Math.ceil((utcDayStart(now) + DAY_MS - now) / 1000),
      wheel: await this.wheel(userId, now)
    };
  }

  async spin(userId: string, asked: WheelRef): Promise<WheelSpinResult> {
    const now = this.options.clock();
    const wheel = await this.wheel(userId, now);
    // Looked for only after the view was read: the same ref from another device may be paid in between, and has to be found.
    const settled = wheel.next === asked.ref ? await this.draw(userId, asked, now) : await this.made(userId, asked.ref);
    return settled === undefined ? { ok: false, wheel } : { ok: true, answer: { ...settled, wheel: await this.wheel(userId, now) } };
  }

  /** The store keeps the first spin of a ref alone, so the answer is what it kept, not what was drawn. */
  private draw(userId: string, { ref, day }: WheelRef, now: number): Promise<SettledWheelSpin> {
    const stops = day === null ? drawGoldenSpin(randomInt) : drawSpin(randomInt);
    return this.options.store.settleWheelSpin({ userId, ref, day, stops, coins: spinCoins(stops), ledgerId: randomUUID() }, now);
  }

  private async made(userId: string, ref: string): Promise<SettledWheelSpin | undefined> {
    const { store } = this.options;
    const spin = await store.findWheelSpin(userId, ref);
    return spin && { spin, balance: await store.getBalance(userId) };
  }

  /**
   * Read one by one, without a transaction: finished games, days and spins only grow in number, and a ref
   * is given out only when the one before it is used, so what was free to spin at any moment is still so.
   */
  private async wheel(userId: string, now: number): Promise<WheelView> {
    const { store } = this.options;
    const today = utcDayStart(now);
    const yesterday = today - DAY_MS;
    const [earned, spins, earnedYesterday, spinsYesterday, days, goldenUsed] = await Promise.all([
      store.countFinishedGames(userId, today, today + DAY_MS),
      store.listWheelSpins(userId, utcDayKey(today)),
      store.countFinishedGames(userId, yesterday, today),
      store.listWheelSpins(userId, utcDayKey(yesterday)),
      store.wheelDays(userId),
      store.goldenSpinsUsed(userId)
    ]);
    return wheelView({ now, earned, used: spins.length, earnedYesterday, usedYesterday: spinsYesterday.length, days, goldenUsed });
  }
}
