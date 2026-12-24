import { buildSwitch } from "../buildSwitch";
import { CLASSIC_ON } from "../classic/classicSwitch";

/**
 * Whether this build of the client has All Fives: the client's twin of the
 * server's `CLASSIC_FIVES`, set when the client is built
 * (`NEXT_PUBLIC_CLASSIC_FIVES=on`). It is a game of Classic Domino's module, so
 * without Classic it means nothing. Off, nothing of All Fives is reachable or drawn.
 */
export const FIVES_ON = CLASSIC_ON && buildSwitch(process.env.NEXT_PUBLIC_CLASSIC_FIVES);
