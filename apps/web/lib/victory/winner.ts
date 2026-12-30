import { getWinner, type GameState } from "@domino-poker/core";
import { DEFAULT_AVATAR_ID, type PublicLoadout } from "@domino-poker/shared";

import { avatarUrl } from "../auth/avatarUrl";
import type { Place, TableScene } from "../classic/scene";
import type { AppStrings } from "../i18n";
import type { MpGameTableView } from "../mp/gameTableView";
import { seatLabel } from "../mp/seatLabel";
import type { SeatFaces, SeatLooks } from "../seatLooks";
import { victoryFx } from "./effects";
import type { VictoryFx } from "./effects/victoryFx";

/** Who has won a match, as every table shows them. */
export interface VictoryWinner {
  readonly name: string;
  /** Null: a bot without a face. */
  readonly avatarSrc: string | null;
  readonly loadout: PublicLoadout | undefined;
  /** Missing: they are the match's winner, in the effect they wear. */
  readonly honour?: Honour;
}

/** What is given only where it is earned, in place of what is worn: no loadout can ask for it. */
export interface Honour {
  readonly fx: VictoryFx;
  /** What the one who has it is called. */
  readonly title: string;
}

/** The effect a winner is shown in. */
export const fxOf = ({ honour, loadout }: Pick<VictoryWinner, "honour" | "loadout">): VictoryFx => honour?.fx ?? victoryFx(loadout?.victory);

/** A person always has a picture: a guest the one every guest has. */
const faceOf = (src: string | null, isBot: boolean): string | null => src ?? (isBot ? null : avatarUrl(DEFAULT_AVATAR_ID));

/** The one whom the result calls the winner, also where the points are even; null before the end. */
export function spWinner(game: GameState, faces: SeatFaces, looks: SeatLooks): VictoryWinner | null {
  const winner = game.phase === "gameEnd" ? getWinner(game) : undefined;
  if (!winner) return null;
  const seat = game.players.findIndex(({ id }) => id === winner.id);
  return { name: winner.name, avatarSrc: faceOf(faces[seat] ?? null, winner.isAI), loadout: looks[seat] };
}

export function roomWinner({ victor, seats, winnerSeatIndex }: MpGameTableView, labels: AppStrings): VictoryWinner | null {
  if (victor !== undefined) return victor;
  const seat = seats.find(({ gameSeatIndex }) => gameSeatIndex === winnerSeatIndex);
  if (seat === undefined) return null;
  return { name: seatLabel(seat.displayId, seat.isAI, seat.gameSeatIndex, labels), avatarSrc: faceOf(seat.avatar === undefined ? null : avatarUrl(seat.avatar), seat.isAI), loadout: seat.loadout };
}

/** At a table of Classic Domino or All Fives. `places`: the match's, once they are known. */
export function classicWinner(scene: Pick<TableScene, "seats"> | null, places: readonly Place[] | null): VictoryWinner | null {
  const first = places?.[0];
  if (scene === null || first === undefined) return null;
  const { person, isBot } = scene.seats[first.seat];
  return { name: person.name, avatarSrc: faceOf(person.avatarUrl, isBot), loadout: person.loadout };
}
