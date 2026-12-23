import type { cup } from "@domino-poker/shared";

import { avatarUrl } from "../../auth/avatarUrl";
import { finalistText } from "../../store/texts";
import { championLaurel, finalistLaurel } from "../../victory/effects/laurel";
import type { Honour, VictoryWinner } from "../../victory/winner";
import type { CupTexts } from "../texts";

/** What a cup's final gives, and nothing else does: by the place in it. */
export function finalHonour(place: number, t: CupTexts, localeCode: string): Honour {
  return place === 1 ? { fx: championLaurel, title: t("ovChampion") } : { fx: finalistLaurel, title: finalistText(localeCode) };
}

/**
 * Who is shown as a match at a cup's table ends, by the places the server gave. Whoever looks sees the first of the
 * people in what that one wears; in the final (`honourOf`) who came 2nd to 4th sees themselves, and the champion is
 * told of in the result. Null: only bots have a place, or the table has no result.
 */
export function cupVictory(result: cup.TableResultView, seats: cup.SeatTableMessage["view"]["seats"], viewerId: string | null, honourOf: ((place: number) => Honour) | null): VictoryWinner | null {
  const people = result.ranking.flatMap((row) => (row.kind === "user" ? [row] : []));
  const own = honourOf === null ? undefined : people.find(({ publicKey }) => publicKey === viewerId);
  const row = own ?? people.find(({ place }) => place === 1);
  const seat = row && seats[row.seat];
  if (row === undefined || seat?.kind !== "user") return null;
  return { name: seat.displayName, avatarSrc: avatarUrl(seat.avatar), loadout: seat.loadout, ...(honourOf && { honour: honourOf(row.place) }) };
}
