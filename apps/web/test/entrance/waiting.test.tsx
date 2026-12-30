// @vitest-environment happy-dom
import type { RoomSeatView, RoomView } from "@domino-poker/shared";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ClassicRoomsScreen } from "../../components/classic/rooms/ClassicRoomsScreen";
import { MultiplayerLobby } from "../../components/MultiplayerLobby";
import { NO_LINK } from "../../lib/friends/useFriendLink";
import { getAppStrings } from "../../lib/i18n";
import { LiveConnectionProvider } from "../../lib/live/LiveConnection";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { free, human, roomFrame } from "../classic/rooms/frames";
import { fakeConnection } from "../live/fakeServer";
import { wantMotion } from "../slam/table";
import { GRAND } from "./tables";

/** A room that waits for its players has the pictures of their gates before it begins to count: the first gate is due half a second later. */

const asked = vi.hoisted(() => [] as string[]);
vi.mock("../../lib/slam/picture", () => ({ loadPicture: async (src: string) => (asked.push(src), new Image()) }));

const noop = (): void => undefined;
const audio = { play: noop, isMuted: true, toggleMute: noop } as unknown as AudioSettings;
const t = getAppStrings("en");
const world = () => {
  const { connection, last } = fakeConnection();
  return { connection, emit: (message: object) => act(() => last().emit(message)), up: () => act(() => void last().up()) };
};
/** Another crest in each room: what has come once is not asked for again. */
const wearing = (code: string) => ({ ...GRAND, crest: { code, setting: 20 as const } });
const crestsAsked = (code: string) => asked.filter((src) => src.includes(`/teams/crest/${code}?s=256`)).length;

beforeEach(() => {
  asked.length = 0;
  wantMotion(true);
  vi.stubGlobal("fetch", async () => Response.json({ error: "unavailable" }, { status: 503 }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("a room of Domino Poker", async () => {
  const { connection, up, emit } = world();
  render(
    <LiveConnectionProvider connection={connection} token={null}>
      <MultiplayerLobby audio={audio} labels={t} invite={{ table: null, ask: noop, end: noop }} hasPlayed friendLink={NO_LINK} signIn={() => null} onPlayBots={noop} onExit={noop} authToken={null} />
    </LiveConnectionProvider>
  );
  up();
  const seats = [0, 1, 2, 3].map<RoomSeatView>((index) => ({ index, kind: index < 2 ? "human" : "empty", displayId: ["Host", "#1"][index], isHost: index === 0, isAI: false, ...(index === 0 && { loadout: wearing("1-2-1-1-9-1-v1") }) }));
  const room: RoomView = { id: "r1", code: "ABCD2345", visibility: "private", isPrivate: true, status: "WAITING", seatsFilled: 2, seatsTotal: 4, hostDisplayId: "Host", createdAt: 0, expiresAt: Date.now() + 3_600_000, numberOfRounds: 7, entryFee: 0, pot: 0, seats };
  emit({ type: "ROOM_JOINED", room });
  expect(crestsAsked("1-2-1-1-9-1-v1")).toBe(1);
});

it("a room of Classic Domino", async () => {
  const { connection, up, emit } = world();
  render(
    <LiveConnectionProvider connection={connection} token="token-1">
      <ClassicRoomsScreen account={{ identity: "u-anna", guest: false, player: { kind: "guest" }, balance: 0, refresh: noop }} labels={t} locale="en" audio={audio} onExit={noop} />
    </LiveConnectionProvider>
  );
  up();
  emit(roomFrame({ state: "WAITING", seats: [human("Anna"), human("Ben", { loadout: wearing("2-4-6-7-10-2-v1") }), free, free] }, 0));
  expect(crestsAsked("2-4-6-7-10-2-v1")).toBe(1);
});
