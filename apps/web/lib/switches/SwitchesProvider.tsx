"use client";

import { useContext, useEffect, useState, type ReactNode } from "react";

import { watchBrowserConnectivity } from "../mp/browserConnectivity";
import { SocialLineContext, useSocialNews } from "../social/useSocial";
import { SwitchBoard } from "./SwitchBoard";
import { fetchSwitchedOff } from "./switchesApi";
import { SwitchesContext } from "./useSwitches";

/**
 * Learns which parts of the game are on: asks as the page loads, and hears of changes on the social line around it.
 * Whatever is inside reads it with `useSwitches`.
 */
export function SwitchesProvider({ children }: { readonly children: ReactNode }) {
  const [board] = useState(() => new SwitchBoard(fetchSwitchedOff));
  const line = useContext(SocialLineContext);

  useSocialNews((message) => {
    if (message.type === "SOCIAL_SWITCHES") board.told(message.off);
    // From here on the line tells every change, and none from before it opened: neither the first time nor any other.
    if (message.type === "SOCIAL_STATE") void board.ask();
  });
  useEffect(
    () =>
      line?.onEnd(() => {
        // Its own part was switched off while it was away. Where that was told, every page would ask at the same moment.
        if (board.get().isOn("social")) void board.ask();
      }),
    [line, board]
  );
  useEffect(
    () =>
      line?.comeBackWhen(async () => {
        await board.ask();
        return board.get().isOn("social");
      }),
    [line, board]
  );
  useEffect(() => {
    board.askIfOld();
    return watchBrowserConnectivity({ onOnline: board.askIfOld, onVisible: board.askIfOld });
  }, [board]);

  return <SwitchesContext.Provider value={board}>{children}</SwitchesContext.Provider>;
}
