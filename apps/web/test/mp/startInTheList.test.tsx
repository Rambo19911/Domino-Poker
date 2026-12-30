// @vitest-environment happy-dom
import type { RoomSummary } from "@domino-poker/shared";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MpDesktopLobby } from "../../components/mp/MpDesktopLobby";
import { MpMobileLobby } from "../../components/mp/MpMobileLobby";
import { getAppStrings } from "../../lib/i18n";

/** Start in the list of rooms, for the host of a full room. It starts the room the player sits in, whichever row it is pressed in. */

const labels = getAppStrings("en");
const none = vi.fn();
const onStartGame = vi.fn();
const room = (id: string, hostDisplayId: string, isPrivate: boolean): RoomSummary => ({
  id, code: "", visibility: isPrivate ? "private" : "public", isPrivate, status: "WAITING", seatsFilled: 4, seatsTotal: 4, hostDisplayId,
  createdAt: 0, expiresAt: 3_600_000, numberOfRounds: 7, entryFee: 0
});
const lobby = (rooms: readonly RoomSummary[], me: string, sitsIn: string | undefined) => ({
  labels, connection: "connected", onlineCount: 4, chatMessages: [], publicRooms: rooms.filter(({ isPrivate }) => !isPrivate),
  privateRooms: rooms.filter(({ isPrivate }) => isPrivate), selfDisplayId: me, activeRoomId: sitsIn, hasHiddenRoom: sitsIn !== undefined, isConnected: true,
  nowMs: 0, lobbyError: null, chatError: null, isMuted: false, onOpenRules: none, onToggleMute: none, onExit: none, onCreateRoom: none, onJoinWithCode: none,
  onOpenHiddenRoom: none, onViewRoom: none, onStartGame
}) as const;

const onComputer = (of: ReturnType<typeof lobby>) => (
  <MpDesktopLobby
    {...of} currentRoom={undefined} heldNote={null} lastErrorRequestId={undefined} chatDraft="" onChatDraftChange={none} onSubmitChat={none}
    onBackToLobby={none} onChooseSeat={none} onFillBots={none} onLeave={none} onStart={none} onRequestDeleteRoom={none}
  />
);
const onPhone = (of: ReturnType<typeof lobby>) => <MpMobileLobby {...of} onSendChat={() => true} />;
const starts = () => screen.queryAllByRole("button", { name: labels.mpStartRoom });

afterEach(() => {
  cleanup();
  onStartGame.mockClear();
});

describe.each([
  ["on a computer", onComputer],
  ["on a phone", onPhone]
])("%s", (_where, show) => {
  /** On a phone one of the two lists is open at a time. */
  const openList = (isPrivate: boolean) => {
    const title = screen.queryByRole("button", { name: new RegExp(isPrivate ? labels.mpPrivateRooms : labels.mpPublicRooms, "u"), expanded: false });
    if (title !== null) fireEvent.click(title);
  };

  it.each([["public", false], ["private", true]])("the host of a full %s room starts it from the list, by name or by number", (_kind, isPrivate) => {
    for (const me of ["AnnaHost", "#12345"]) {
      render(show(lobby([room("own", me, isPrivate)], me, "own")));
      openList(isPrivate);
      fireEvent.click(starts()[0]!);
      cleanup();
    }
    expect(onStartGame).toHaveBeenCalledTimes(2);
  });

  it.each([["public", false], ["private", true]])("a full %s room of the same account in another browser has no Start here", (_kind, isPrivate) => {
    const elsewhere = room("elsewhere", "AnnaHost", isPrivate);
    render(show(lobby([elsewhere], "AnnaHost", undefined)));
    openList(isPrivate);
    expect(starts()).toHaveLength(0);
    cleanup();
    render(show(lobby([elsewhere, room("own", "AnnaHost", isPrivate)], "AnnaHost", "own")));
    openList(isPrivate);
    expect(starts()).toHaveLength(1);
  });
});
