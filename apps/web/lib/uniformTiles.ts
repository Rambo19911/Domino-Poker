import { deviceSwitch } from "./deviceSwitch";

/** Every tile is drawn as the standard one. */
const uniformTiles = deviceSwitch("domino-poker-uniform-tiles", false);

export const useUniformTiles = uniformTiles.use;
export const setUniformTiles = uniformTiles.set;
