import { seatedPerson, type Player } from "../profile/player";
import { NOTHING_PLAYED, type TablePlay, type TurnClock } from "../profile/tablePlay";
import type { TableSide } from "../reactions/bubblePlaces";
import type { ReactionSeat } from "../reactions/seat";
import { resultShown } from "./rooms/roomScene";
import type { HeldRoom } from "./rooms/roomsState";
import type { Person, SeatLook, TableScene } from "./scene";

/** The person of a room or its list; null: an account whose key this server does not tell. */
export function playerOf({ name, avatarUrl, loadout, publicKey }: Person): Player | null {
  return seatedPerson(publicKey, publicKey === null, { name, avatarSrc: avatarUrl, loadout });
}

/** Who sits in a seat of a room's table. */
export function playerAt({ person, isBot }: SeatLook): Player | null {
  return isBot ? { kind: "bot", name: person.name, avatarSrc: person.avatarUrl, loadout: person.loadout } : playerOf(person);
}

/** Who sits where, for the reactions at a room's table; nobody before the match. */
export function reactionSeats(room: HeldRoom, scene: TableScene | null): readonly ReactionSeat[] {
  return (scene?.seats ?? []).map((look, at) => {
    const seat = (at + (room.you ?? 0)) % 4;
    const taken = room.view.seats[seat];
    return { seat, at: at as TableSide, name: look.person.name, player: playerAt(look), self: at === 0 && room.you !== null, gift: taken !== undefined && "gift" in taken ? taken.gift : undefined };
  });
}

/** `scene`: the match on the table; null before one. */
export function playOf(room: HeldRoom, scene: TableScene | null, now: number): TablePlay {
  if (scene === null || room.table === null) return NOTHING_PLAYED;
  return {
    ownTurn: scene.hand.myTurn ? room.table.view.turnId : null,
    round: scene.verdict === null ? scene.round : null,
    over: resultShown(room, now)
  };
}

export function clockOf(room: HeldRoom, scene: TableScene | null): TurnClock | null {
  const clock = room.table?.view.turnClock;
  if (scene === null || scene.clock === null || room.table === null || clock === undefined) return null;
  const { seat } = scene.clock;
  return { name: scene.self && seat === 0 ? null : scene.seats[seat].person.name, until: clock.endsAt - room.table.offset };
}
