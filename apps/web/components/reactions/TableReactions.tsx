"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { defaultLocale, isLocale, type AppStrings, type Locale } from "../../lib/i18n";
import type { TurnClock } from "../../lib/profile/tablePlay";
import { GiftOrder, type OrderNow } from "../../lib/reactions/giftOrder";
import { giftsShown, GiftShelf, type GiftsShown } from "../../lib/reactions/giftShelf";
import { mutes } from "../../lib/reactions/mutes";
import type { ReactionLine, ReactionNews } from "../../lib/reactions/news";
import { ReactionFeed, type Bubble, type ReactionsNow } from "../../lib/reactions/reactionFeed";
import type { ReactionSeat } from "../../lib/reactions/seat";
import { reactionsShown } from "../../lib/reactions/shown";
import { CoinsContext } from "../../lib/store/CoinsContext";
import { shopTexts, type ShopTexts } from "../../lib/store/texts";

interface Reactions {
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly text: ShopTexts;
  readonly room: string;
  readonly seats: readonly ReactionSeat[];
  readonly clock: TurnClock | null;
  readonly feed: ReactionFeed;
  readonly line: ReactionLine;
  /** The player may react here: they play in the match, and it is on. */
  readonly canReact: boolean;
  readonly isOpen: boolean;
  readonly setOpen: (open: boolean) => void;
  readonly shelf: GiftShelf;
  /** The player's own gift, on its way or not taken. */
  readonly order: GiftOrder;
  /** The window of gifts is open, and says itself what became of one. */
  readonly isGiving: boolean;
  readonly setGiving: (giving: boolean) => void;
}

const ReactionsContext = createContext<Reactions | null>(null);

/** The reactions of the table around; null in every game against the computer, and away from a table. */
export const useReactions = (): Reactions | null => useContext(ReactionsContext);

export interface TableReactionsProps {
  readonly labels: AppStrings;
  /** Names the room or the cup's table: a guest is muted for as long as it lasts. */
  readonly room: string;
  /** Its match is on. */
  readonly on: boolean;
  readonly seats: readonly ReactionSeat[];
  /** Null: this table has none. */
  readonly line: ReactionLine | null;
  readonly clock: TurnClock | null;
  readonly children: ReactNode;
}

/**
 * The reactions and gifts of one online table, the same for all of them. A table says who sits
 * where and gives its line to the server, and puts five parts in their places: the bubbles and
 * the gifts on its stage, the button, the menu over the stage, and the row in a player's window. What comes and goes
 * is drawn by those parts alone: the table is never drawn again for a reaction.
 */
export function TableReactions({ line, children, ...table }: TableReactionsProps) {
  return line === null ? children : <WithReactions line={line} {...table}>{children}</WithReactions>;
}

function WithReactions({ labels, room, on, seats, line, clock, children }: TableReactionsProps & { readonly line: ReactionLine }) {
  const locale = isLocale(labels.localeCode) ? labels.localeCode : defaultLocale;
  const self = seats.find((each) => each.self)?.seat ?? null;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- another room is another feed
  const feed = useMemo(() => new ReactionFeed(self), [room, self]);
  useEffect(() => () => feed.stop(), [feed]);
  const { order, shelf, hear } = useGifts({ room, seats, self, line });
  useEffect(
    () =>
      line.subscribe((news) => {
        feed.hear(news);
        hear(news);
      }),
    [line, feed, hear]
  );

  const [isOpen, setOpen] = useState(false);
  const [isGiving, setGiving] = useState(false);
  const canReact = on && self !== null;
  useEffect(() => {
    if (!canReact) setOpen(false);
  }, [canReact]);

  const value = useMemo<Reactions>(
    () => ({ labels, locale, text: shopTexts(locale), room, seats, clock, feed, line, canReact, isOpen: isOpen && canReact, setOpen, shelf, order, isGiving, setGiving }),
    [labels, locale, room, seats, clock, feed, line, canReact, isOpen, shelf, order, isGiving]
  );
  return <ReactionsContext.Provider value={value}>{children}</ReactionsContext.Provider>;
}

/** What was given at this table, and the one way for its player to give. */
function useGifts({ room, seats, self, line }: { readonly room: string; readonly seats: readonly ReactionSeat[]; readonly self: number | null; readonly line: ReactionLine }) {
  const { refresh } = useContext(CoinsContext);
  const latest = useRef({ seats, refresh });
  latest.current = { seats, refresh };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- another room has gifts of its own
  const shelf = useMemo(() => new GiftShelf(), [room]);
  const order = useMemo(() => {
    const askAgain = (): void => latest.current.refresh();
    return new GiftOrder(self, { give: line.give, onPaid: askAgain, onRefused: askAgain });
  }, [self, line]);
  useEffect(() => () => shelf.stop(), [shelf]);
  useEffect(() => () => order.stop(), [order]);
  const hear = useCallback(
    (news: ReactionNews): void => {
      order.hear(news);
      if (news.kind === "given") shelf.hear(news.gift, latest.current.seats.find((each) => each.seat === news.gift.fromSeat)?.player ?? null);
    },
    [order, shelf]
  );
  const given = JSON.stringify(seats.map(({ seat, gift }) => [seat, gift?.giftId, gift?.count]));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the seats are new with every move at the table, the gifts seldom
  useEffect(() => shelf.table(Object.fromEntries(seats.map(({ seat, gift }) => [seat, gift]))), [shelf, given]);
  return { order, shelf, hear };
}

/** What the feed holds now, or a part of it: only a change of that part draws again. */
export function useFeed<T>({ feed }: Reactions, pick: (now: ReactionsNow) => T): T {
  const get = (): T => pick(feed.get());
  return useSyncExternalStore(feed.subscribe, get, get);
}

/** What becomes of the gift the player is giving. */
export function useGiftOrder({ order }: Reactions): OrderNow {
  return useSyncExternalStore(order.subscribe, order.get, order.get);
}

/** The gifts that this player sees, by whom they were given to: none from a muted player, and none at all while they are hidden. */
export function useShownGifts({ shelf, seats, room }: Reactions): readonly (GiftsShown & { readonly seat: ReactionSeat })[] {
  const now = useSyncExternalStore(shelf.subscribe, shelf.get, shelf.get);
  const shown = reactionsShown.use();
  useSyncExternalStore(mutes.subscribe, mutes.get, mutes.get);
  return shown ? seats.map((seat) => ({ seat, ...giftsShown(now[seat.seat], (player) => mutes.has(player, room)) })) : [];
}

const bubblesOf = (now: ReactionsNow): ReactionsNow["bubbles"] => now.bubbles;

/** The bubbles that this player sees: none of a muted player, and none at all while they are hidden. */
export function useShownBubbles(reactions: Reactions): readonly { readonly seat: ReactionSeat; readonly bubble: Bubble }[] {
  const bubbles = useFeed(reactions, bubblesOf);
  const shown = reactionsShown.use();
  useSyncExternalStore(mutes.subscribe, mutes.get, mutes.get);
  if (!shown) return [];
  return reactions.seats.flatMap((seat) => {
    const bubble = bubbles[seat.seat];
    const isMuted = !seat.self && seat.player !== null && mutes.has(seat.player, reactions.room);
    return bubble === undefined || isMuted ? [] : [{ seat, bubble }];
  });
}
