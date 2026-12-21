import type { MultiplayerRng } from "../../multiplayer/determinism";
import type { Play } from "../types";
import { hardMove } from "./hard";
import { normalMove } from "./normal";
import type { ClassicBotView } from "./view";

/** Bota līmenis (03. daļa): SP "Easy" / "Normal" / "Hard". */
export type BotLevel = "easy" | "normal" | "hard";

/**
 * Bota gājiens: tīra funkcija, tā pati serverī un pārlūkā. `rng` lieto tikai `easy` un `hard`;
 * `normal` ir deterministisks, tāpēc to drīkst saukt pats kodols (R13).
 */
export function chooseMove(view: ClassicBotView, level: BotLevel, rng: MultiplayerRng): Play {
  if (level === "easy") {
    const pick = Math.floor(rng() * view.plays.length);
    return view.plays.reduce((chosen, play, index) => (index === pick ? play : chosen));
  }
  return level === "normal" ? normalMove(view) : hardMove(view, rng);
}
