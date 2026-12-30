// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { MpDesktopLobby } from "../../components/mp/MpDesktopLobby";
import { MpMobileLobby } from "../../components/mp/MpMobileLobby";
import { getAppStrings } from "../../lib/i18n";

/** How many are online, over the chat of the rooms: the green dot and the number, and the word for who hears the page. */

const labels = getAppStrings("en");
const none = vi.fn();
const rooms = {
  labels, connection: "connected", onlineCount: 4, chatMessages: [], publicRooms: [], privateRooms: [], selfDisplayId: "Marta", activeRoomId: undefined,
  hasHiddenRoom: false, isConnected: true, nowMs: 0, lobbyError: null, chatError: null, isMuted: false, onOpenRules: none, onToggleMute: none, onExit: none,
  onCreateRoom: none, onJoinWithCode: none, onOpenHiddenRoom: none, onViewRoom: none, onStartGame: none
} as const;

const expectSign = (): void => {
  const sign = screen.getByRole("img", { name: "4 online" });
  expect([sign.className, sign.textContent, sign.title]).toEqual(["onlineSign", "4", "4 online"]);
  expect(screen.queryByText(/4\s*online/u)).toBeNull();
};

afterEach(cleanup);

it("is a sign on a computer", () => {
  render(
    <MpDesktopLobby
      {...rooms} currentRoom={undefined} heldNote={null} lastErrorRequestId={undefined} chatDraft="" onChatDraftChange={none} onSubmitChat={none}
      onBackToLobby={none} onChooseSeat={none} onFillBots={none} onLeave={none} onStart={none} onRequestDeleteRoom={none}
    />
  );
  expectSign();
});

it("is the same sign on a phone, once the chat is open", () => {
  render(<MpMobileLobby {...rooms} onSendChat={() => true} />);
  fireEvent.click(screen.getByRole("button", { name: labels.mpOnlineChat }));
  expectSign();
});
