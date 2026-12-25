// @vitest-environment happy-dom
import type { PublicLoadout, RoomView } from "@domino-poker/shared";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DominoPokerGame } from "../components/DominoPokerGame";
import { PlayerAvatar } from "../components/PlayerAvatar";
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

describe("a bot's seat", () => {
  const robots = (container: HTMLElement) => all(container, ".playerProfile, .mpmProfile").filter((circle) => circle.querySelector(".cupSeatBot") !== null);

  it.each([["computer", false], ["phone", true]])("%s: has a robot where a person has a picture, against the computer and with others", (_, portrait) => {
    phone.portrait = portrait;
    expect(robots(singlePlayer())).toHaveLength(3);
    cleanup();
    expect(robots(table({}))).toHaveLength(1);
  });

  it("a guest without a picture is not drawn as a robot", () => {
    expect(robots(table({ 2: { avatar: undefined } }))).toHaveLength(1);
  });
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

describe("the title and the nameplate a player wears, on their avatar at a table", () => {
  const PLATED: PublicLoadout = { plate: "plate.gold" };
  const plates = (container: HTMLElement) => all(container, "[data-plate]").map((plate) => [plate.dataset.plate, plate.textContent]);
  const lines = (container: HTMLElement) => all(container, ".profileBottom").find((bottom) => bottom.textContent!.includes("Aleks77"))!.textContent;

  it.each([
    ["the title they earned, when they chose none", undefined, "Aleks77King"],
    ["the one they chose instead of it", { title: "title.trump-hunter" }, "Aleks77Trump Hunter"],
    ["the earned one for a title this version does not know", { title: "title.of-tomorrow" }, "Aleks77King"]
  ])("computer: %s", (_, loadout, words) => {
    expect(lines(table({ 2: { title: "king", loadout } }))).toBe(words);
  });

  it("phone: the title chosen is on the circle, on the nameplate if one is worn", () => {
    phone.portrait = true;
    const container = table({ 0: { title: "king", loadout: { title: "title.night-owl" } }, 2: { title: "king", loadout: PLATED } });
    expect(all(container, ".mpmProfileTitle").map((title) => [title.textContent, title.dataset.plate])).toEqual(expect.arrayContaining([["Night Owl", undefined], ["King", "gold"]]));
  });

  it("a nameplate is behind the name alone, beside the circle, which would cut it", () => {
    const container = table({ 2: { title: "king", loadout: PLATED } });
    const [plate, ...more] = all(container, ".nameLayer [data-plate]");
    expect(more).toEqual([]);
    expect([plate!.dataset.plate, plate!.textContent]).toEqual(["gold", "Aleks77"]);
    expect(plate!.closest(".playerProfile")).toBeNull();
    expect(frames(container)).toEqual([]);
    expect(container.querySelectorAll(".framedCircle")).toHaveLength(0);
  });

  it("over a frame it takes the place of the plain dark ground", () => {
    const container = table({ 0: { loadout: GOLD }, 2: { loadout: { ...GOLD, ...PLATED } } });
    expect(all(container, ".plateBox").map((plate) => plate.dataset.plate).sort()).toEqual(["gold", undefined]);
  });

  it("a bot's title is under its name; on a phone, where no name is written, only a person has one, so a bot is not taken for one", () => {
    const [bot, person] = [{ ...PLATED, title: "title.house-master" }, { ...PLATED, title: "title.golden-hand" }];
    const titles = () => all(table({ 1: { loadout: bot }, 2: { loadout: person } }), ".profileTitle, .mpmProfileTitle").map((title) => title.textContent);
    expect(titles()).toEqual(expect.arrayContaining(["House Master", "Golden Hand"]));
    cleanup();
    phone.portrait = true;
    expect(titles()).toEqual(["Golden Hand"]);
  });

  it("under a name on a nameplate there is one line too", () => {
    expect(lines(table({ 2: { title: "king", connectionState: "disconnected", loadout: PLATED } }))).toBe("Aleks77Disconnected");
  });

  it("one this version does not know is none", () => {
    const container = table({ 2: { loadout: { plate: "plate.of-tomorrow" } } });
    expect(plates(container)).toEqual([]);
    expect(all(container, ".nameLayer")).toEqual([]);
  });

  it.each([["computer", false, ".scorePlayerName"], ["phone", true, ".mpmSummaryName"]])("%s: in the table of points it is a stripe beside the name", (_, portrait, cell) => {
    phone.portrait = portrait;
    const container = table({ 2: { loadout: PLATED } });
    expect(all(container, cell).filter((name) => name.dataset.plate !== undefined).map((name) => [name.dataset.plate, name.classList.contains("plateStripe"), name.textContent])).toEqual([["gold", true, "Aleks77"]]);
  });
});

describe("against bots", () => {
  it.each([["computer", false], ["phone", true]])("%s: the player wears what their account does", (_, portrait) => {
    phone.portrait = portrait;
    const own = frames(singlePlayer(GOLD)).filter((frame) => frame.parentElement!.querySelector('img[src="/me.svg"]') !== null);
    expect(own.map((frame) => frame.getAttribute("src"))).toEqual([expect.stringContaining("/gold-casino")]);
  });

  it("the title chosen takes the earned one's place", () => {
    const written = (container: HTMLElement) => all(container, ".nameLayer").map((layer) => layer.textContent!).filter((words) => words.startsWith("Tester"));
    expect(written(singlePlayer({ title: "title.high-roller", plate: "plate.steel" }))).toEqual(["TesterHigh Roller"]);
    cleanup();
    expect(written(singlePlayer(GOLD))).toEqual(["TesterKing"]);
  });

  it.each([["computer", false, ".scorePlayerName"], ["phone", true, ".mpmSummaryName"]])("%s: the player's row in the table of points has the stripe of their nameplate", (_, portrait, cell) => {
    phone.portrait = portrait;
    expect(all(singlePlayer({ plate: "plate.aurora" }), cell).find((name) => name.textContent === "Tester")!.dataset.plate).toBe("aurora");
  });

  it("outside an account the player has no frame", () => {
    expect(frames(singlePlayer()).filter((frame) => frame.parentElement!.textContent!.includes("Tester"))).toEqual([]);
  });
});

describe("in the waiting room the avatar is too small for the picture", () => {
  const rings = (container: HTMLElement) => all(container, ".mpSeatAvatar").map((circle) => circle.style.borderColor);

  it("a ring of the frame's colour stands for it", () => {
    const container = waitingRoom(GOLD);
    expect(frames(container)).toEqual([]);
    expect(rings(container)).toEqual(["#e5b949", "", "", ""]);
  });

  it("the name stands on the nameplate its player wears", () => {
    const names = all(waitingRoom({ plate: "plate.amethyst" }), ".mpSeatInfo strong");
    expect(names.map((name) => [name.textContent, name.dataset.plate])).toEqual([["P0", "amethyst"], ["P1", undefined], ["P2", undefined], ["P3", undefined]]);
    expect(names.map((name) => name.classList.contains("plate"))).toEqual([true, false, false, false]);
  });

  it.each([["no object", "frame.gold-casino"], ["an unknown frame", { frame: "../../evil" }], ["nothing", null]])("a look that is %s is no look", (_, loadout) => {
    expect(rings(waitingRoom(loadout))).toEqual(["", "", "", ""]);
  });
});

describe("an uploaded picture", () => {
  const UPLOADED = "http://server/auth/avatar/key?v=7";
  const asked = (avatar: React.ReactElement) => render(avatar).container.querySelector("img")!.getAttribute("src");

  it("is asked for as large as the place shows it", () => {
    expect(asked(<PlayerAvatar place="leaderboard" src={UPLOADED} loadout={undefined} />)).toBe(`${UPLOADED}&s=96`);
    expect(asked(<PlayerAvatar place="cup" listSize={22} src={UPLOADED} loadout={undefined} />)).toBe(`${UPLOADED}&s=48`);
    expect(asked(<PlayerAvatar place="cup" listSize={96} src={UPLOADED} loadout={undefined} />)).toBe(UPLOADED);
    expect(asked(<PlayerAvatar place="results" src={UPLOADED} loadout={undefined} />)).toBe(`${UPLOADED}&s=96`);
    expect(asked(<PlayerAvatar place="lobby" src={UPLOADED} loadout={undefined} />)).toBe(UPLOADED);
  });
});
