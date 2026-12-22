import { deviceSwitch } from "./uniformTiles";

/** A tile hits the table: off, it is only laid down. A device that asks for less motion has it before this switch. */
export const tableEffects = deviceSwitch("domino-poker-table-effects", true);

/** Of the table's effects, the one that shakes the whole picture. */
export const screenShake = deviceSwitch("domino-poker-screen-shake", true);
