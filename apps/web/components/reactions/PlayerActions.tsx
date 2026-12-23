"use client";

import { useSyncExternalStore } from "react";

import type { Player } from "../../lib/profile/player";
import { mutes } from "../../lib/reactions/mutes";
import { Button } from "../ui/Button";
import { useReactions } from "./TableReactions";

/** At the foot of another player's window at a table: what can be done about them there. A bot sends nothing, and nobody mutes themselves. */
export function PlayerActions({ player }: { readonly player: Player }) {
  const reactions = useReactions();
  useSyncExternalStore(mutes.subscribe, mutes.get, mutes.get);
  if (reactions === null || player.kind === "bot" || reactions.seats.some((seat) => seat.self && isSame(seat.player, player))) return null;
  const { room, text } = reactions;
  const isMuted = mutes.has(player, room);
  return (
    <div className="playerActions">
      <Button variant="secondary" onClick={() => mutes.set(player, room, !isMuted)}>
        {text(isMuted ? "unmutePlayer" : "mutePlayer")}
      </Button>
      {isMuted ? <p>{text("mutedNote")}</p> : null}
    </div>
  );
}

function isSame(one: Player | null, other: Player): boolean {
  if (one?.kind === "account") return other.kind === "account" && one.key === other.key;
  return one?.kind === other.kind && one.name === other.name;
}
