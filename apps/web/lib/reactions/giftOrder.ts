import { GIFT_PRICES, type GiftId, type GiftRequest } from "@domino-poker/shared";

import { newUuid } from "../newUuid";
import type { GiftRefusal, ReactionNews } from "./news";

/** As the server counts it (`GiftTill`): one gift from an account in this time. */
export const GIFT_WAIT_MS = 10_000;
/** How long an answer is waited for before the same is asked again. */
export const ANSWER_MS = 4_000;
/** How long after "not now", or while there is no connection. All tries together are longer than the server's own wait. */
export const AGAIN_MS = 2_500;
export const TRIES = 6;
/** How long the player is told why a gift was not sent. */
export const PROBLEM_MS = 6_000;

export type GiftChoice = Pick<GiftRequest, "toSeat" | "giftId">;

/** `noAnswer`: it may have been paid; the same gift sent again is not paid for twice. */
export type GiftProblem = Exclude<GiftRefusal, "again" | "other"> | "notSent" | "noAnswer";

export interface OrderNow {
  /** On its way: nothing else is sent meanwhile. */
  readonly sending: GiftChoice | null;
  /** When the player may give again, on this device's clock; null: now. */
  readonly waitUntil: number | null;
  readonly problem: GiftProblem | null;
}

interface Till {
  /** False when it could not go. */
  readonly give: (request: GiftRequest) => boolean;
  readonly onPaid: (price: number) => void;
  /** The server knows better than this page what the player has. */
  readonly onRefused: () => void;
}

/**
 * The gift one player is giving at one table, and the only way to give one. A press of the
 * button is one payment whatever becomes of the network: until the server says plainly what
 * came of it, the same gift is asked for under the same name (`uuid`), by this as by the
 * player's next press.
 */
export class GiftOrder {
  private now: OrderNow = { sending: null, waitUntil: null, problem: null };
  /** Not known to be paid, nor to be refused. */
  private open: GiftRequest | null = null;
  private tries = 0;
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly listeners = new Set<() => void>();

  /** `self`: the player's seat; null for one who watches. */
  constructor(private readonly self: number | null, private readonly till: Till) {}

  readonly get = (): OrderNow => this.now;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  give(choice: GiftChoice): void {
    if (this.self === null || this.now.sending !== null || this.now.waitUntil !== null) return;
    if (this.open === null || !isFor(this.open, choice)) this.open = { ...choice, uuid: newUuid() };
    this.tries = 0;
    this.change({ sending: choice, problem: null });
    this.ask(this.open);
  }

  hear(news: ReactionNews): void {
    const { open } = this;
    if (open === null) return;
    if (news.kind === "given" ? news.gift.fromSeat === this.self && isFor(open, news.gift) : news.kind === "giftTaken") return this.paid(open);
    if (news.kind !== "giftRefused" || this.now.sending === null) return;
    if (news.reason === "again") return this.later(open, AGAIN_MS);
    this.open = null;
    this.failed(news.reason === "other" ? "notSent" : news.reason);
  }

  /** The table is gone. */
  stop(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  private ask(request: GiftRequest): void {
    this.tries += 1;
    this.later(request, this.till.give(request) ? ANSWER_MS : AGAIN_MS);
  }

  private later(request: GiftRequest, ms: number): void {
    this.after("ask", ms, () => (this.tries < TRIES ? this.ask(request) : this.failed("noAnswer")));
  }

  private paid({ giftId }: GiftRequest): void {
    this.open = null;
    clearTimeout(this.timers.get("ask"));
    this.change({ sending: null, problem: null, waitUntil: Date.now() + GIFT_WAIT_MS });
    this.after("wait", GIFT_WAIT_MS, () => this.change({ waitUntil: null }));
    this.till.onPaid(GIFT_PRICES[giftId]);
  }

  private failed(problem: GiftProblem): void {
    clearTimeout(this.timers.get("ask"));
    this.change({ sending: null, problem });
    this.after("problem", PROBLEM_MS, () => this.change({ problem: null }));
    this.till.onRefused();
  }

  /** One timer for each thing: the next one takes its place. */
  private after(name: "ask" | "wait" | "problem", ms: number, run: () => void): void {
    clearTimeout(this.timers.get(name));
    this.timers.set(name, setTimeout(run, ms));
  }

  private change(change: Partial<OrderNow>): void {
    this.now = { ...this.now, ...change };
    for (const listener of this.listeners) listener();
  }
}

const isFor = (request: { readonly toSeat: number; readonly giftId: GiftId }, { toSeat, giftId }: GiftChoice): boolean => request.toSeat === toSeat && request.giftId === giftId;
