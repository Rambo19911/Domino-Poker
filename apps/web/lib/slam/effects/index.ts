import { emeraldWave } from "./emeraldWave";
import { goldenSparks } from "./goldenSparks";
import type { SlamFx } from "./slamFx";

const EFFECTS: ReadonlyMap<string, SlamFx> = new Map([
  ["slam.emerald-wave", emeraldWave],
  ["slam.gold-sparks", goldenSparks]
]);

/** The effect of a store item. None for a player who wears none, or one this version cannot draw yet: their tiles only knock. */
export const slamFx = (item: string | null | undefined): SlamFx | undefined => (item ? EFFECTS.get(item) : undefined);
