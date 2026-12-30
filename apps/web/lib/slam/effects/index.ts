import { crystal } from "./crystal";
import { emeraldWave } from "./emeraldWave";
import { frost } from "./frost";
import { goldenSparks } from "./goldenSparks";
import { lightning } from "./lightning";
import { nebula } from "./nebula";
import { phoenix } from "./phoenix";
import type { SlamFx } from "./slamFx";

const EFFECTS: ReadonlyMap<string, SlamFx> = new Map([
  ["slam.emerald-wave", emeraldWave],
  ["slam.gold-sparks", goldenSparks],
  ["slam.lightning", lightning],
  ["slam.frost", frost],
  ["slam.phoenix", phoenix],
  ["slam.nebula", nebula],
  ["reward.slam.crystal", crystal]
]);

/** The effect of a store item. None for a player who wears none, or one this version cannot draw yet: their tiles only knock. */
export const slamFx = (item: string | null | undefined): SlamFx | undefined => (item ? EFFECTS.get(item) : undefined);
