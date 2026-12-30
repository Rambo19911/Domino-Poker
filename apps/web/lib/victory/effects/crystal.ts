import { crystalMoves } from "../../crystal/motion";
import { askFor, isHere } from "../../crystal/pictures";
import { CRYSTAL_ICE_PICTURES, CRYSTAL_VICTORY_SHEET } from "../../store/shopArt";
import { crestAddress } from "../../teams/crest";
import { SHOWN_MS, type BuiltFx } from "./victoryFx";

/** The crest over the crown, in the effect's units: at a table on a computer about as many pixels. */
const CREST = 252;

/** The scene is as large as all other effects together, and comes with its pictures only where it is worn. */
type Scene = typeof import("../../crystal/victoryScene");
let scene: Scene | null = null;
const askForScene = (): Promise<void> => import("../../crystal/victoryScene").then((come) => void (scene = come), () => undefined);

/** The still picture has no ice in it. */
const pictures = (): readonly string[] => (crystalMoves() ? [CRYSTAL_VICTORY_SHEET, ...CRYSTAL_ICE_PICTURES] : [CRYSTAL_VICTORY_SHEET]);

/** The whole table freezes, it is silent, the ice breaks, and the crest of the winner's team rises on a crown of crystals. */
export const crystal: BuiltFx = {
  id: "victory.crystal",
  ms: SHOWN_MS,
  sounds: [{ name: "crystalVictoryFrost", at: 0 }, { name: "crystalVictory", at: 1_180 }],
  load: async () => void (await Promise.all([askForScene(), ...pictures().map(askFor)])),
  isHere: () => scene !== null && pictures().every(isHere),
  crest: async (code) => {
    const address = crestAddress(code, CREST);
    await askFor(address);
    return isHere(address) ? address : null;
  },
  build: (stage) => scene!.buildVictory(stage)
};
