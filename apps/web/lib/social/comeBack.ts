import { social } from "@domino-poker/shared";

import type { LinkState, SharedConnection } from "../live/sharedConnection";
import { watchBrowserConnectivity } from "../mp/browserConnectivity";
import { jitteredDelay } from "../mp/MultiplayerClient";
import { RECONNECT_DELAYS_MS } from "./socialConnection";

/** The long ones of the line's own waits. */
const WAITS_MS = RECONNECT_DELAYS_MS.slice(-2);

/**
 * Opens the line anew once its part, which was switched off, is on again; until the returned function is called.
 *
 * Nobody can tell a page without a line, so it asks `isOnAgain`, and stays away from the line itself until the answer
 * is yes. Its waits are cut by chance: pages that lost the line in one moment come back one by one. A page nobody
 * looks at waits until somebody does.
 */
export function comeBackOnce(connection: SharedConnection, isOnAgain: () => Promise<boolean>): () => void {
  /** How many waits have begun since the line was last open. */
  let waits = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isDue = false;

  const wait = (): void => {
    const longest = WAITS_MS[Math.min(waits, WAITS_MS.length - 1)]!;
    waits += 1;
    timer = setTimeout(() => {
      isDue = true;
      void look();
    }, jitteredDelay(longest, Math.random()));
  };
  const look = async (): Promise<void> => {
    if (!isDue || document.visibilityState === "hidden") return;
    isDue = false;
    const asked = timer;
    const isOn = await isOnAgain();
    // Meanwhile the account has signed out, or has another line.
    if (asked !== timer) return;
    if (isOn) connection.retry();
    else wait();
  };
  const giveUp = (): void => {
    clearTimeout(timer);
    timer = undefined;
    isDue = false;
  };
  const follow = (link: LinkState): void => {
    giveUp();
    if (link === "open") waits = 0;
    if (link === "stopped" && connection.gameView().endedWith === social.FINAL_CLOSE_CODES.switchedOff) wait();
  };

  const seen = (): void => void look();

  const stops = [connection.onLink(follow), watchBrowserConnectivity({ onOnline: seen, onVisible: seen }), giveUp];
  return () => stops.forEach((stop) => stop());
}
