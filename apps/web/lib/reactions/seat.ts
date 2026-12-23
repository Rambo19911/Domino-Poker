import type { SeatGift } from "@domino-poker/shared";

import type { Player } from "../profile/player";
import type { TableSide } from "./bubblePlaces";

/** Who sits at a table, as its reactions need to know them. */
export interface ReactionSeat {
  /** The game's number of the seat: reactions come with it. */
  readonly seat: number;
  readonly at: TableSide;
  readonly name: string;
  /** Null: an account whose key this server does not tell. */
  readonly player: Player | null;
  /** The player at this screen. */
  readonly self: boolean;
  /** What they were given in the round being played. */
  readonly gift?: SeatGift | undefined;
  /** What stands on the top edge of their avatar: the server plays for them (left), a rank (right). A phone's avatar has little room between the two. */
  readonly marks?: "left" | "right" | "both" | undefined;
}
