import type { GiftId, SeatGift, TableGift } from "@domino-poker/shared";

import { lessMotion } from "../effects/motion";
import type { Player } from "../profile/player";

/** How long a gift is on its way from one player to another (`styles/gifts.css`). */
export const FLIGHT_MS = 1_000;
/** Gifts told of and not on the table yet; more than a few there never are. */
const COMING = 8;

/** A gift by a player. */
interface Given {
  /** Null: it was given while this page was not at the table, and another came after it. */
  readonly giftId: GiftId | null;
  /** Null: this page did not see who gave it. */
  readonly from: { readonly seat: number; readonly player: Player | null } | null;
  /** On its way there. */
  readonly flies: boolean;
}

/** What one seat was given in the round being played, the last one at the end. */
export type SeatShelf = readonly Given[];

const EMPTY: SeatShelf = [];

/**
 * The gifts by each player of one table. How many there are and which is the last the table's
 * own state says, so whoever comes in the middle of a round has them too. It does not say who
 * gave them: that is told once, as each is given, and kept here, because the gifts of a muted
 * player are not shown, and because a gift comes from somewhere.
 */
export class GiftShelf {
  private now: Readonly<Record<number, SeatShelf>> = {};
  private readonly coming = new Map<number, Given[]>();
  private readonly flying = new Set<Given>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly listeners = new Set<() => void>();

  readonly get = (): Readonly<Record<number, SeatShelf>> => this.now;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Told of a gift: it is shown once it is in the table's state too. */
  hear({ fromSeat, toSeat, giftId }: TableGift, giver: Player | null): void {
    const given: Given = { giftId, from: { seat: fromSeat, player: giver }, flies: !lessMotion() };
    this.coming.set(toSeat, [...(this.coming.get(toSeat) ?? []), given].slice(-COMING));
  }

  /** The table's state has changed: what each seat was given in this round. */
  table(gifts: Readonly<Record<number, SeatGift | undefined>>): void {
    const next = Object.entries(gifts).map(([seat, gift]) => [seat, gift === undefined ? EMPTY : this.agreed(Number(seat), gift)] as const);
    this.change(Object.fromEntries(next));
    const started = next.flatMap(([, shelf]) => shelf.filter((given) => given.flies && !this.flying.has(given)));
    if (started.length === 0) return;
    for (const given of started) this.flying.add(given);
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      this.land(started);
    }, FLIGHT_MS);
    this.timers.add(timer);
  }

  /** The table is gone. */
  stop(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  /** What is known of the seat's gifts, made to agree with the table. */
  private agreed(seat: number, { giftId, count }: SeatGift): SeatShelf {
    const known = this.now[seat] ?? EMPTY;
    const isSame = known.length === count && known.at(-1)?.giftId === giftId;
    if (isSame) return known;
    // No more than there were, and others: a new round.
    const before = known.length < count ? known : EMPTY;
    const missing = count - before.length;
    const heard = (this.coming.get(seat) ?? []).slice(-missing);
    this.coming.delete(seat);
    const last = heard.at(-1)?.giftId === giftId ? heard : [{ giftId, from: null, flies: false }];
    const unseen = Array.from({ length: missing - last.length }, (): Given => ({ giftId: null, from: null, flies: false }));
    return [...before, ...unseen, ...last];
  }

  private land(those: readonly Given[]): void {
    for (const given of those) this.flying.delete(given);
    const landed = (given: Given): Given => (those.includes(given) ? { ...given, flies: false } : given);
    this.change(Object.fromEntries(Object.entries(this.now).map(([seat, shelf]) => [seat, shelf.map(landed)])));
  }

  private change(next: Readonly<Record<number, SeatShelf>>): void {
    this.now = next;
    for (const listener of this.listeners) listener();
  }
}

export interface GiftsShown {
  /** By the player: the last one, and how many they are. */
  readonly resting: SeatGift | null;
  readonly flying: { readonly giftId: GiftId; readonly fromSeat: number } | null;
}

/** What of a seat's gifts one sees who has muted some of the players. */
export function giftsShown(shelf: SeatShelf = EMPTY, isMuted: (player: Player) => boolean): GiftsShown {
  const seen = shelf.filter(({ from }) => from === null || from.player === null || !isMuted(from.player));
  const last = seen.at(-1);
  const flying = last?.flies === true && last.giftId !== null && last.from !== null ? { giftId: last.giftId, fromSeat: last.from.seat } : null;
  const there = flying === null ? seen : seen.slice(0, -1);
  const giftId = there.reduce<GiftId | null>((last, given) => given.giftId ?? last, null);
  return { resting: giftId === null ? null : { giftId, count: there.length }, flying };
}
