import type { ReactionId } from "@domino-poker/shared";

import type { ReactionNews, ReactionRefusal } from "./news";

/** How long a reaction stands over its seat. */
export const BUBBLE_MS = 2_500;
/** As the server counts it (`TableReactions`): one reaction from a player in this time. */
export const WAIT_MS = 5_000;
/** How long the player is told why a reaction was not taken. */
export const REFUSAL_MS = 4_000;

export interface Bubble {
  readonly reactionId: ReactionId;
  /** Another for each reaction: the next one of the same player is drawn anew. */
  readonly nth: number;
}

export interface ReactionsNow {
  /** By the game's seat. */
  readonly bubbles: Readonly<Record<number, Bubble>>;
  /** When the player may react again, on this device's clock; null: now. */
  readonly waitUntil: number | null;
  readonly refusal: ReactionRefusal | null;
}

const NOTHING: ReactionsNow = { bubbles: {}, waitUntil: null, refusal: null };

/**
 * The reactions one table shows now. They are of the moment, and no part of the game: the
 * table's own state never sees them, so nothing of it is drawn again for one.
 *
 * The player's own is shown as it is sent, not once the server has answered. Its answer then
 * only says from when the wait counts, or takes the bubble back.
 */
export class ReactionFeed {
  private now: ReactionsNow = NOTHING;
  private count = 0;
  /** The player's own, not answered yet. */
  private asked: Bubble | null = null;
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly listeners = new Set<() => void>();

  /** `self`: the player's seat; null for one who watches. */
  constructor(readonly self: number | null) {}

  readonly get = (): ReactionsNow => this.now;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** The player reacts. Nothing happens while they must wait, or when `send` says that it could not go. */
  react(id: ReactionId, send: (id: ReactionId) => boolean): void {
    if (this.self === null || this.now.waitUntil !== null || !send(id)) return;
    this.asked = this.show(this.self, id);
    this.change({ refusal: null });
    this.wait();
  }

  hear(news: ReactionNews): void {
    if (news.kind === "refused") return this.refused(news.reason);
    if (news.kind !== "shown") return;
    if (news.seat !== this.self) return void this.show(news.seat, news.reactionId);
    if (this.asked?.reactionId !== news.reactionId) this.show(news.seat, news.reactionId);
    this.asked = null;
    this.wait();
  }

  /** The table is gone. */
  stop(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.asked = null;
    this.now = NOTHING;
  }

  private show(seat: number, reactionId: ReactionId): Bubble {
    const bubble: Bubble = { reactionId, nth: (this.count += 1) };
    this.change({ bubbles: { ...this.now.bubbles, [seat]: bubble } });
    this.after(`bubble ${seat}`, BUBBLE_MS, () => this.hide(seat));
    return bubble;
  }

  private hide(seat: number): void {
    const { [seat]: _gone, ...bubbles } = this.now.bubbles;
    this.change({ bubbles });
  }

  private refused(reason: ReactionRefusal): void {
    const { asked, self } = this;
    if (asked === null || self === null) return;
    this.asked = null;
    if (this.now.bubbles[self] === asked) this.hide(self);
    // Too soon: how long to wait says it all.
    if (reason === "reaction_rate_limited") return this.wait();
    this.change({ refusal: reason });
    this.after("refusal", REFUSAL_MS, () => this.change({ refusal: null }));
  }

  private wait(): void {
    this.change({ waitUntil: Date.now() + WAIT_MS });
    this.after("wait", WAIT_MS, () => this.change({ waitUntil: null }));
  }

  /** One timer for each thing that ends: the next one takes its place. */
  private after(name: string, ms: number, run: () => void): void {
    clearTimeout(this.timers.get(name));
    this.timers.set(name, setTimeout(run, ms));
  }

  private change(change: Partial<ReactionsNow>): void {
    this.now = { ...this.now, ...change };
    for (const listener of this.listeners) listener();
  }
}
