import { act, render } from "@testing-library/react";

import { MultiplayerLobby } from "../../components/MultiplayerLobby";
import { getAppStrings } from "../../lib/i18n";
import { LiveConnectionProvider } from "../../lib/live/LiveConnection";
import { NOWHERE } from "../../lib/shell/useInviteLink";
import { UpdateContext } from "../../lib/update/UpdateContext";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { fakeConnection } from "../live/fakeServer";
import recorded from "./live/table.json";

/** The multiplayer page in Latvian, signed in, over a connection the test plays the server of. */

export type Frame = { readonly type: string; readonly [key: string]: unknown };
/** A room that waits, the same with its game on, and the table of it. */
export const [waiting, inGame, table] = recorded as unknown as [Frame, Frame, Frame];
export const ME = "#83892";
const audio = { play: () => undefined, isMuted: true, toggleMute: () => undefined } as unknown as AudioSettings;

export function mountLobby() {
  const world = fakeConnection();
  render(
    <UpdateContext.Provider value={{ stage: { kind: "none" }, startsHeld: false, checkNow: () => undefined, locale: "lv" }}>
      <LiveConnectionProvider connection={world.connection} token="token-1">
        <MultiplayerLobby audio={audio} labels={getAppStrings("lv")} invite={NOWHERE} hasPlayed signIn={() => null} onPlayBots={() => undefined} onExit={() => undefined} />
      </LiveConnectionProvider>
    </UpdateContext.Provider>
  );
  const emit = (...frames: object[]): void => act(() => frames.forEach((frame) => world.last().emit(frame)));
  const welcome = (displayId: string): void => {
    act(() => world.last().open());
    emit({ type: "WELCOME", sessionId: "s", playerId: "c", displayId, reconnectToken: "t", serverNow: 1 });
  };
  welcome(ME);
  return { world, emit, welcome };
}
