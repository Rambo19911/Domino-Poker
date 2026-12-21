import { buildSwitch } from "../buildSwitch";

/**
 * Whether this build of the client has the Weekly Cup: the client's twin of
 * the server's `CUP_MODE`, set when the client is built
 * (`NEXT_PUBLIC_CUP_MODE=on`).
 *
 * The client cannot find out by asking. A server without the cup answers 404
 * to `/cup/current`, and a browser writes every 404 to its console as an error;
 * between two origins it also fails the request's preflight. So a client that
 * was not told the cup is on never asks for it.
 */
export function cupSwitch(value: string | undefined): boolean {
  return buildSwitch(value);
}

export const CUP_ON = cupSwitch(process.env.NEXT_PUBLIC_CUP_MODE);
