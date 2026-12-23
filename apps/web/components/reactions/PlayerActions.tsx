"use client";

import { useSyncExternalStore } from "react";

import type { Player } from "../../lib/profile/player";
import type { TableSide } from "../../lib/reactions/bubblePlaces";
import { mutes } from "../../lib/reactions/mutes";
import { reactionsShown } from "../../lib/reactions/shown";
import { Button } from "../ui/Button";
import { useReactions } from "./TableReactions";

/**
 * At the foot of another player's window at a table: what can be done about them there. A bot
 * sends nothing, so it is not muted, but can be given a gift; and there is nothing to do about
 * oneself. `at`: where they sit; missing for who is not at the table, or not at one of its seats.
 */
export function PlayerActions({ player, at, onGift }: { readonly player: Player; readonly at?: TableSide | undefined; readonly onGift?: () => void }) {
  const reactions = useReactions();
  const shown = reactionsShown.use();
  useSyncExternalStore(mutes.subscribe, mutes.get, mutes.get);
  if (reactions === null || reactions.seats.some((seat) => seat.self && isSame(seat.player, player))) return null;
  const { room, text, canReact, seats } = reactions;
  const canGive = canReact && shown && onGift !== undefined && seats.some((seat) => seat.at === at && !seat.self);
  const canMute = player.kind !== "bot";
  if (!canGive && !canMute) return null;
  const isMuted = canMute && mutes.has(player, room);
  return (
    <div className="playerActions">
      {canGive ? <Button className="giftOpen" onClick={onGift}>{text("giftSend")}</Button> : null}
      {canMute ? (
        <Button variant="secondary" onClick={() => mutes.set(player, room, !isMuted)}>
          {text(isMuted ? "unmutePlayer" : "mutePlayer")}
        </Button>
      ) : null}
      {isMuted ? <p>{text("mutedNote")}</p> : null}
    </div>
  );
}

function isSame(one: Player | null, other: Player): boolean {
  if (one?.kind === "account") return other.kind === "account" && one.key === other.key;
  return one?.kind === other.kind && one.name === other.name;
}
