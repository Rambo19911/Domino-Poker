import { buildSwitch } from "../buildSwitch";

/**
 * Whether this build of the client has Classic Domino: the client's twin of the
 * server's `CLASSIC_MODE`, set when the client is built
 * (`NEXT_PUBLIC_CLASSIC_MODE=on`). Off, nothing of Classic is reachable or drawn.
 */
export const CLASSIC_ON = buildSwitch(process.env.NEXT_PUBLIC_CLASSIC_MODE);
