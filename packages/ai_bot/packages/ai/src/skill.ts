// The playouts know a round's beginning well, but where their tree ends they go on by what was learned
// from good moves (policy.ts), and good players do somewhat better than that. By how much was measured:
// rounds really played out, with The Sage in the player's seat against the bots, beside what the playouts
// had told of the same hands (tools/bot-benchmark/src/measureSkill.ts). What is told is put right by it here.

import type { PlayerView, Seat } from "@domino-poker/engine";
import { score } from "@domino-poker/engine";
import type { Outlook, ToldOfBid } from "./analysis.js";

// How often a bid is really made, from how often the playouts made it: a line between their log odds.
// Who bid 0 or 1 gives the bid up more gladly, for one more trick is worth more to them than the bid.
const MADE_WITH_0 = { from: -0.2, slope: 1.1 };
const MADE_WITH_1 = { from: -0.3, slope: 1 };
const MADE_WITH_MORE = { from: 0.6, slope: 0.95 };
// What that brings a player with a bid of 0 or 1, in points.
const MORE_WITH_0_OR_1 = 0.4;
// The others play better too, whatever the player bids: in points of each, on average.
const MORE_FOR_OTHERS = 5.5;

// `told`: what the playouts made of the bid.
export function bidPlayedWell({ placeWhenMade, ...told }: ToldOfBid, bid: number, seat: Seat): Outlook {
  const line = bid === 0 ? MADE_WITH_0 : bid === 1 ? MADE_WITH_1 : MADE_WITH_MORE;
  const before = told.makes[seat];
  const odds = Math.min(0.995, Math.max(0.002, before));
  const after = 1 / (1 + Math.exp(-line.from - line.slope * Math.log(odds / (1 - odds))));
  // A round in which the bid is made after all is one less of those in which it was missed.
  const missed = before === 1 ? 0 : (told.points - before * score(bid, bid)) / (1 - before);
  const more = bid < 2 ? MORE_WITH_0_OR_1 : (after - before) * (score(bid, bid) - missed);
  const makes: Outlook["makes"] = [...told.makes];
  makes[seat] = after;
  return { ...told, points: told.points + more, ahead: told.ahead + more - MORE_FOR_OTHERS, makes, ...(told.place === undefined ? {} : { place: placePlayedWell(told.place) }) };

  // The place moves as the points do. Who bid 0 or 1 gives the bid up for what is better, so theirs stays.
  function placePlayedWell(place: number): number {
    if (bid < 2 || placeWhenMade === undefined || before === 1) return place;
    return place + ((after - before) * (placeWhenMade - place)) / (1 - before);
  }
}

// How much of a difference between two tiles is still there at the end for one who needs tricks for the
// bid: a good player makes up for some of it later. To all others it is there nearly whole. One number for
// the whole round is rough: of 1500 rounds it was about half in the first two tricks and nearly all in the
// last three, but another sample did not show the same.
const LASTS_WHO_NEEDS_TRICKS = 0.8;

export function differenceThatLasts({ seat, bids, taken, history }: PlayerView): number {
  const trick = Math.floor(history.length / 4);
  const needed = bids[seat] - taken[seat];
  return needed > 0 && needed <= 7 - trick ? LASTS_WHO_NEEDS_TRICKS : 1;
}
