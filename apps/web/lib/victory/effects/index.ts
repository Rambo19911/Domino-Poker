import { coinRain } from "./coinRain";
import { crystal } from "./crystal";
import { fireworks } from "./fireworks";
import { plain } from "./plain";
import type { VictoryFx } from "./victoryFx";

/** Those a player can wear, by their item: the store's, and that of a team's crystal. The laurel of a cup is not one of them: no loadout can ask for it. */
const WORN: ReadonlyMap<string, VictoryFx> = new Map<string, VictoryFx>([
  ["victory.coin-rain", coinRain],
  ["victory.fireworks", fireworks],
  ["reward.victory.crystal", crystal]
]);

/** The effect of an item; the plain one for a player who wears none, or one this version cannot draw. */
export const victoryFx = (item: string | null | undefined): VictoryFx => (item ? WORN.get(item) : undefined) ?? plain;
