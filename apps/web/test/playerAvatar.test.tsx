// @vitest-environment happy-dom
import type { PublicLoadout, RoomView } from "@domino-poker/shared";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DominoPokerGame } from "../components/DominoPokerGame";
import { MpDesktopLobby } from "../components/mp/MpDesktopLobby";
import { MpPlayStage } from "../components/mp/MpPlayStage";
import { cupTableView } from "../lib/cup/table/tableView";
import { getAppStrings } from "../lib/i18n";
import type { MpTableSeat } from "../lib/mp/gameTableView";
import { LoadoutContext } from "../lib/store/LoadoutContext";
import type { AudioSettings } from "../lib/useAudioSettings";
import { seatFrame, seatsOf } from "./cup/table/messages";

const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../lib/mobileStage", async (original) => ({
  ...(await original<typeof import("../lib/mobileStage")>()),
  useIsPhonePortrait: () => phone.portrait
}));
// The bots think forever: the table stays as it was dealt.
vi.mock("../lib/bot/botBridge", () => ({
  decideBid: () => new Promise(() => undefined),
  decideMove: () => new Promise(() => undefined)
}));

const labels = getAppStrings("en");
const audio = { play: vi.fn() } as unknown as AudioSettings;
const GOLD: PublicLoadout = { frame: "frame.gold-casino" };

const all = (container: HTMLElement, selector: string) => [...container.querySelectorAll<HTMLElement>(selector)];
/** The frames' pictures; what stands around them does not matter here. */
const frames = (container: HTMLElement) => all(container, "img").filter((img) => img.getAttribute("src")!.startsWith("/assets/shop/frame/"));

/** Seat 0 is the viewer, seat 1 a bot; the other two are people. It is the turn of seat 2. */
function table(changes: Partial<Record<number, Partial<MpTableSeat>>>): HTMLElement {
  const view = cupTableView(seatFrame({ seats: seatsOf(), game: { phase: "playing", dealerIndex: 0, currentPlayerIndex: 2 } }), {
    words: { bot: "Bot", autopilot: "Autopilot" },
    moving: null,
    offset: 0,
    here: "live"
  });
  const seats = view.seats.map((seat) => ({ ...seat, ...changes[seat.gameSeatIndex] }));
  return render(
    <MpPlayStage audio={audio} labels={labels} table={{ ...view, seats }} errorToast={null} onSubmitBid={vi.fn()} onSubmitMove={vi.fn()} onShowRules={vi.fn()} onShowExit={vi.fn()} />
  ).container;
}

function singlePlayer(look?: PublicLoadout): HTMLElement {
  const game = (
    <DominoPokerGame
      audio={audio}
      difficulty="medium"
      humanProfile={{ avatarUrl: "/me.svg", displayName: "Tester", title: "King" }}
      labels={labels}
      numberOfRounds={2}
      onGameEnd={vi.fn()}
      onExitToLobby={vi.fn()}
    />
  );
  return render(look === undefined ? game : <LoadoutContext.Provider value={look}>{game}</LoadoutContext.Provider>).container;
}

function waitingRoom(loadout: unknown): HTMLElement {
  const seat = (index: number) => ({ index, kind: "human", displayId: `P${index}`, isHost: index === 0, isAI: false, avatar: "avatar-01" });
  const room = {
    id: "r1", code: "ABC123", visibility: "public", isPrivate: false, status: "WAITING", seatsFilled: 4, seatsTotal: 4,
    hostDisplayId: "P0", createdAt: 0, expiresAt: 1, numberOfRounds: 7, entryFee: 0, pot: 0,
    seats: [{ ...seat(0), loadout }, seat(1), seat(2), seat(3)]
  } as unknown as RoomView;
  const none = vi.fn();
  return render(
    <MpDesktopLobby
      labels={labels} connection="connected" onlineCount={4} chatMessages={[]} publicRooms={[]} privateRooms={[]} selfDisplayId="P0"
      activeRoomId="r1" currentRoom={room} hasHiddenRoom={false} isConnected nowMs={0} lobbyError={null} heldNote={null} chatError={null}
      lastErrorRequestId={undefined} chatDraft="" isMuted={false} onOpenRules={none} onToggleMute={none} onExit={none} onCreateRoom={none}
      onJoinWithCode={none} onOpenHiddenRoom={none} onViewRoom={none} onStartGame={none} onChatDraftChange={none} onSubmitChat={none}
      onBackToLobby={none} onChooseSeat={none} onFillBots={none} onLeave={none} onStart={none} onRequestDeleteRoom={none}
    />
  ).container;
}

afterEach(() => {
  cleanup();
  phone.portrait = false;
});

describe("the frame a player wears, around their avatar at a table", () => {
  it.each([
    ["computer", false, "/assets/shop/frame/gold-casino-192.webp"],
    ["phone", true, "/assets/shop/frame/gold-casino.webp"]
  ])("%s: beside the round picture, which would cut it, and only decoration", (_, portrait, file) => {
    phone.portrait = portrait;
    const container = table({ 2: { loadout: GOLD } });
    const [frame, ...more] = frames(container);
    expect(more).toEqual([]);
    expect(frame!.getAttribute("src")).toBe(file);
    expect(frame!.getAttribute("alt")).toBe("");
    expect(frame!.closest(".playerProfile, .mpmProfile")).toBeNull();
    expect(frame!.parentElement!.querySelector(".playerProfile img, .mpmProfile img")!.getAttribute("src")).toContain("avatar-07");
  });

  it("whoever has a look shows it, a bot too", () => {
    const container = table({ 1: { loadout: GOLD } });
    expect(frames(container)[0]!.parentElement!.textContent).toContain("Bot");
  });

  it("the frame of the one whose turn it is glows, and no other", () => {
    const container = table({ 0: { loadout: GOLD }, 2: { loadout: GOLD } });
    expect(frames(container).map((frame) => frame.classList.contains("turn")).sort()).toEqual([false, true]);
    expect(frames(container).find((frame) => frame.classList.contains("turn"))!.parentElement!.textContent).toContain("Aleks77");
  });

  it("the name and the title stand over the frame, not in the circle under it", () => {
    const container = table({ 2: { loadout: GOLD, title: "king" } });
    const seat = frames(container)[0]!.parentElement!;
    expect(seat.querySelector(".playerProfile")!.textContent).toBe("");
    expect([seat.querySelector(".profileName"), seat.querySelector(".profileTitle")].map((part) => part!.textContent)).toEqual(["Aleks77", "King"]);
  });

  it("under a name over a frame there is one line: a passing word takes the title's place", () => {
    const lost = { title: "king", connectionState: "disconnected" } as const;
    const under = (container: HTMLElement) => all(container, ".profileBottom").find((bottom) => bottom.textContent!.includes("Aleks77"))!.textContent;
    expect(under(table({ 2: { ...lost, loadout: GOLD } }))).toBe("Aleks77Disconnected");
    cleanup();
    expect(under(table({ 2: { ...lost, loadout: GOLD, note: "Autopilot" } }))).toBe("Aleks77Autopilot");
    cleanup();
    expect(under(table({ 2: lost }))).toBe("Aleks77KingDisconnected");
  });

  it.each([["no look", undefined], ["a look without a frame", { title: "title.king" }], ["a frame this version does not know", { frame: "frame.of-tomorrow" }]])(
    "%s: the seat is drawn as it always was",
    (_, loadout) => {
      const container = table({ 2: { loadout } });
      expect(frames(container)).toEqual([]);
      expect(all(container, ".playerProfile").map((circle) => circle.textContent)).toContain("Aleks77");
      expect(all(container, ".nameLayer")).toEqual([]);
    }
  );
});

describe("against bots", () => {
  it.each([["computer", false], ["phone", true]])("%s: the player wears what their account does, the bots nothing", (_, portrait) => {
    phone.portrait = portrait;
    const [frame, ...more] = frames(singlePlayer(GOLD));
    expect(more).toEqual([]);
    expect(frame!.parentElement!.querySelector('img[src="/me.svg"]')).not.toBeNull();
  });

  it("outside an account there is no frame", () => {
    expect(frames(singlePlayer())).toEqual([]);
  });
});

describe("in the waiting room the avatar is too small for the picture", () => {
  const rings = (container: HTMLElement) => all(container, ".mpSeatAvatar").map((circle) => circle.style.borderColor);

  it("a ring of the frame's colour stands for it", () => {
    const container = waitingRoom(GOLD);
    expect(frames(container)).toEqual([]);
    expect(rings(container)).toEqual(["#e5b949", "", "", ""]);
  });

  it.each([["no object", "frame.gold-casino"], ["an unknown frame", { frame: "../../evil" }], ["nothing", null]])("a look that is %s is no look", (_, loadout) => {
    expect(rings(waitingRoom(loadout))).toEqual(["", "", "", ""]);
  });
});
