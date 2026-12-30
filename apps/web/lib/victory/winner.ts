import { getWinner, type GameState } from "@domino-poker/core";
import { DEFAULT_AVATAR_ID, type PublicLoadout } from "@domino-poker/shared";

import { avatarUrl } from "../auth/avatarUrl";
import type { Place, TableScene } from "../classic/scene";
import type { AppStrings } from "../i18n";
import type { MpGameTableView } from "../mp/gameTableView";
import { seatLabel } from "../mp/seatLabel";
import type { SeatFaces, SeatLooks } from "../seatLooks";
import { victoryFx } from "./effects";
import { plain } from "./effects/plain";
import type { VictoryFx } from "./effects/victoryFx";

/** Who has won a match, as every table shows them. */
export interface VictoryWinner {
  readonly name: string;
  /** Null: a bot without a face. */
  readonly avatarSrc: string | null;
  readonly loadout: PublicLoadout | undefined;
  /** Which of the players they are, in the order in which the table draws them; -1 or missing where that is not known. */
  readonly nth?: number;
  /** Missing: they are the match's winner, in the effect they wear. */
  readonly honour?: Honour;
}

/** What is given only where it is earned, in place of what is worn: no loadout can ask for it. */
export interface Honour {
  readonly fx: VictoryFx;
  /** What the one who has it is called. */
  readonly title: string;
}

/** The effect a winner has. */
export const fxOf = ({ honour, loadout }: Pick<VictoryWinner, "honour" | "loadout">): VictoryFx => honour?.fx ?? victoryFx(loadout?.victory);

/** What can be shown now: nobody waits for an effect whose pictures have not come, the plain one takes its place. */
export const readyFx = (fx: VictoryFx): VictoryFx => ("isHere" in fx && !fx.isHere() ? plain : fx);

/** A person always has a picture: a guest the one every guest has. */
const faceOf = (src: string | null, isBot: boolean): string | null => src ?? (isBot ? null : avatarUrl(DEFAULT_AVATAR_ID));

/** Tables that draw the others first, and the player at the bottom after them. */
const ownLast = (seat: number): number => (seat + 3) % 4;

/** The one whom the result calls the winner, also where the points are even; null before the end. `phone`: the table as an upright phone has it. */
export function spWinner(game: GameState, faces: SeatFaces, looks: SeatLooks, phone: boolean): VictoryWinner | null {
  const winner = game.phase === "gameEnd" ? getWinner(game) : undefined;
  if (!winner) return null;
  const seat = game.players.findIndex(({ id }) => id === winner.id);
  return { name: winner.name, avatarSrc: faceOf(faces[seat] ?? null, winner.isAI), loadout: looks[seat], nth: phone ? seat : ownLast(seat) };
}

export function roomWinner({ victor, seats, winnerSeatIndex }: MpGameTableView, labels: AppStrings): VictoryWinner | null {
  // A cup's server tells of them by their name, which is theirs alone.
  if (victor !== undefined) return victor && { ...victor, nth: seats.findIndex(({ displayId }) => displayId === victor.name) };
  const nth = seats.findIndex(({ gameSeatIndex }) => gameSeatIndex === winnerSeatIndex);
  const seat = seats[nth];
  if (seat === undefined) return null;
  return { nth, name: seatLabel(seat.displayId, seat.isAI, seat.gameSeatIndex, labels), avatarSrc: faceOf(seat.avatar === undefined ? null : avatarUrl(seat.avatar), seat.isAI), loadout: seat.loadout };
}

/** At a table of Classic Domino or All Fives. `places`: the match's, once they are known. */
export function classicWinner(scene: Pick<TableScene, "seats"> | null, places: readonly Place[] | null): VictoryWinner | null {
  const first = places?.[0];
  if (scene === null || first === undefined) return null;
  const { person, isBot } = scene.seats[first.seat];
  return { name: person.name, avatarSrc: faceOf(person.avatarUrl, isBot), loadout: person.loadout, nth: ownLast(first.seat) };
}
