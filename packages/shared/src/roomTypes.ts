/**
 * Publiskie istabu DTO (transporta līgumi), ko serveris ražo un klients patērē.
 * Šeit ir **tikai** publiskie skati — bez iekšējā `playerId`. Servera iekšējais
 * `Room`/`Seat` (ar `playerId`) paliek `apps/server` (LobbyManager).
 */

import type { PublicKey } from "./avatarCatalog.js";
import type { RankBadgeId } from "./leaderboard.js";
import type { PublicLoadout } from "./loadout.js";
import type { SeatGift } from "./tableGifts.js";
import type { TitleId } from "./titles.js";

export type RoomStatus =
  | "WAITING"
  | "STARTING"
  | "IN_GAME"
  | "FINISHED"
  | "DESTROYED";

export type RoomVisibility = "public" | "private";

export type SeatKind = "empty" | "human" | "bot";

export const minRoomNumberOfRounds = 1;
export const maxRoomNumberOfRounds = 50;
export const defaultRoomNumberOfRounds = 7;

export interface RoomSeatView {
  readonly index: number;
  readonly kind: SeatKind;
  readonly displayId: string | undefined;
  readonly isHost: boolean;
  readonly isAI: boolean;
  /**
   * Reģistrēta (ielogota) spēlētāja profila avatara `id` (sk. `avatarCatalog`) un
   * MP tituls (Fāze 4). `undefined` botiem un anonīmiem. Serveris atrisina no
   * sesijas publiskā profila keša (pārdzīvo disconnect). Klients to rāda gan
   * waiting-room, gan spēles galda sēdvietās.
   */
  readonly avatar?: string | undefined;
  /** What a registered player is known to others by; missing for guests and bots. */
  readonly publicKey?: PublicKey | undefined;
  readonly title?: TitleId | undefined;
  /**
   * Globālā ranga badge (Leaderboard fāze): atvasināts no spēlētāja vietas topā
   * caur `rankToBadge`. `undefined`, ja spēlētājs nav badge-piešķirošā rangā (31+),
   * bots vai anonīms. Serveris to aizpilda no LeaderboardService keša (F4). Klients
   * rāda kā badge pārklājumu uz sēdvietas avatara (waiting-room + spēles galds).
   */
  readonly rankBadge?: RankBadgeId | undefined;
  /** What a registered player wears, or a bot (`botLoadout`); missing for guests and until the server has read it. */
  readonly loadout?: PublicLoadout | undefined;
  /**
   * How many of The Sage's hints the player has used in the round being played;
   * missing for none. Which tile was advised is nobody else's to know.
   */
  readonly hintsUsed?: number | undefined;
  /** The gifts this seat, a person's or a bot's, was given in the round being played; missing for none. */
  readonly gift?: SeatGift | undefined;
}

export interface RoomSummary {
  readonly id: string;
  readonly code: string;
  readonly visibility: RoomVisibility;
  readonly isPrivate: boolean;
  readonly status: RoomStatus;
  readonly seatsFilled: number;
  readonly seatsTotal: number;
  readonly hostDisplayId: string | undefined;
  /** What a registered host is known to others by; missing for a guest. */
  readonly hostPublicKey?: PublicKey | undefined;
  readonly createdAt: number;
  readonly expiresAt: number;
  readonly numberOfRounds: number;
  /**
   * Zelta monētu dalības maksa (Fāze 3). `0` = bezmaksas istaba (esošā uzvedība
   * nemainās). `> 0` = maksas istaba: katrs cilvēks maksā šo, ieņemot sēdvietu;
   * pods (`pot`) tiek sadalīts uzvarētājiem. Klients rāda monētas nozīmi sarakstā,
   * ja `> 0`. Aizpildīts vienmēr (aditīvs lauks; vecs klients to ignorē).
   */
  readonly entryFee: number;
}

export interface RoomView extends RoomSummary {
  readonly seats: readonly RoomSeatView[];
  /**
   * Faktiski savāktais zelta monētu pods (Fāze 3) = `entryFee` × samaksājušo cilvēku
   * skaits. `0` bezmaksas istabās. Spēles laikā rāda galda skatā (mobilais pretī
   * round skaitlim; web zem punktu tabulas). Sadala uzvarētājiem spēles beigās.
   */
  readonly pot: number;
}
