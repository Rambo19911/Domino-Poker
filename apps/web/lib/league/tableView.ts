import { botLoadout, titleForWins, type PublicLoadout, type RoomSeatView, type RoomView } from "@domino-poker/shared";

import type { AuthUser } from "../auth/authApi";
import type { UseAuthUser } from "../auth/useAuthUser";
import { botsOpening, type Opening } from "../entrance/opening";
import { toGameTableView, type MpGameTableView } from "../mp/gameTableView";
import type { ReactionLine } from "../reactions/news";
import { ownTurn, type LeagueState, type LeagueTable, type LeagueView } from "./gameState";

/** The player at this page, as the tables of a room have a player. */
export type LeaguePerson = Pick<RoomSeatView, "displayId" | "avatar" | "publicKey" | "title" | "rankBadge" | "loadout">;

/** A picture the player has sent in has the address the server gives it in a room. */
const avatarOf = ({ avatar, publicKey, avatarVersion }: AuthUser): string => (avatar === "custom" ? `custom:${publicKey}:${avatarVersion ?? ""}` : avatar);

export function personOf({ user, stats, rankBadge }: Pick<UseAuthUser, "user" | "stats" | "rankBadge">, loadout: PublicLoadout): LeaguePerson {
  return {
    displayId: user?.username,
    avatar: user ? avatarOf(user) : undefined,
    publicKey: user?.publicKey,
    title: titleForWins(stats?.wins ?? 0),
    rankBadge: rankBadge ?? undefined,
    loadout
  };
}

/** The table as the multiplayer table draws it; null: there is none to draw. A turn is offered only while a bid or a tile can go for it. */
export function leagueTable(state: LeagueState, me: LeaguePerson): MpGameTableView | null {
  if (state.table === null) return null;
  const turnId = ownTurn(state) ?? undefined;
  const { view } = state.table;
  return toGameTableView({ ...view, turnId }, roomOf(view, me), turnId) ?? null;
}

/** The league's table is no room. This one says who sits at it: the player, and bots that look as they do in a room. It has no host. */
function roomOf({ gameId, totalRounds, players }: LeagueView, me: LeaguePerson): RoomView {
  const seats = players.map<RoomSeatView>(({ seatIndex: index, isAI }) =>
    isAI
      ? { index, kind: "bot", isAI, isHost: false, displayId: undefined, loadout: botLoadout(gameId, index, "middle") }
      : { index, kind: "human", isAI, isHost: false, ...me }
  );
  return { id: gameId, code: "", visibility: "private", isPrivate: true, status: "IN_GAME", seatsFilled: seats.length, seatsTotal: seats.length, hostDisplayId: undefined, createdAt: 0, expiresAt: 0, numberOfRounds: totalRounds, entryFee: 0, pot: 0, seats };
}

/** The player's own entrance, as at a table against bots. `hidesHand`: the table is a phone's. */
export function leagueOpening({ day, view: { currentRound, phase, currentPlayerIndex } }: LeagueTable, { displayId = "", loadout }: LeaguePerson, hidesHand: boolean): Opening | null {
  const opening = botsOpening(day, { currentRound, phase, currentPlayerIndex, players: [] }, loadout, hidesHand);
  return opening && { ...opening, comers: opening.comers.map((comer) => ({ ...comer, who: displayId })) };
}

/** The reactions of a table with nobody else at it: the player's own are seen on this page, and no server has to hear of them. */
export const ALONE: ReactionLine = { send: () => true, give: () => false, subscribe: () => () => undefined };
