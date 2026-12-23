import { coinRain } from "./coinRain";
import { fireworks } from "./fireworks";
import { plain } from "./plain";
import type { VictoryFx } from "./victoryFx";

/** Those a player can wear. What is only earned is not one of them: no loadout can ask for it. */
const WORN: ReadonlyMap<string, VictoryFx> = new Map([coinRain, fireworks].map((fx) => [fx.id, fx]));

/** The effect of a store item; the plain one for a player who wears none, or one this version cannot draw. */
export const victoryFx = (item: string | null | undefined): VictoryFx => (item ? WORN.get(item) : undefined) ?? plain;
