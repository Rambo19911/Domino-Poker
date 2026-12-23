"use client";

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";

import { defaultLocale, isLocale, type AppStrings, type Locale } from "../../lib/i18n";
import type { TurnClock } from "../../lib/profile/tablePlay";
import { mutes } from "../../lib/reactions/mutes";
import type { ReactionLine } from "../../lib/reactions/news";
import { ReactionFeed, type Bubble, type ReactionsNow } from "../../lib/reactions/reactionFeed";
import type { ReactionSeat } from "../../lib/reactions/seat";
import { reactionsShown } from "../../lib/reactions/shown";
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
 * The reactions of one online table, the same for all of them. A table says who sits where and
 * gives its line to the server, and puts four parts in their places: the bubbles on its stage,
 * the button, the menu over the stage, and the row in a player's window. What comes and goes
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
  useEffect(() => line.subscribe((news) => feed.hear(news)), [line, feed]);

  const [isOpen, setOpen] = useState(false);
  const canReact = on && self !== null;
  useEffect(() => {
    if (!canReact) setOpen(false);
  }, [canReact]);

  const value = useMemo<Reactions>(
    () => ({ labels, locale, text: shopTexts(locale), room, seats, clock, feed, line, canReact, isOpen: isOpen && canReact, setOpen }),
    [labels, locale, room, seats, clock, feed, line, canReact, isOpen]
  );
  return <ReactionsContext.Provider value={value}>{children}</ReactionsContext.Provider>;
}

/** What the feed holds now, or a part of it: only a change of that part draws again. */
export function useFeed<T>({ feed }: Reactions, pick: (now: ReactionsNow) => T): T {
  const get = (): T => pick(feed.get());
  return useSyncExternalStore(feed.subscribe, get, get);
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
