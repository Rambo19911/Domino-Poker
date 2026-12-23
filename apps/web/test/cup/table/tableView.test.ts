import { describe, expect, it } from "vitest";

import { cupTableView, type CupSeatWords } from "../../../lib/cup/table/tableView";

import { HAND, publicFrame, seatFrame, seatsOf } from "./messages";
import { keyOf } from "../../publicKey";

const WORDS: CupSeatWords = { bot: "Bot", autopilot: "Autopilot" };

describe("a cup table drawn by the multiplayer table", () => {
  it("puts the account's seat at the bottom with its hand and the others around it", () => {
    const view = cupTableView(seatFrame({ seat: 2, seats: seatsOf({ 0: { publicKey: keyOf("u-x") }, 2: { publicKey: keyOf("u-marta"), displayName: "Marta" } }) }), { words: WORDS, moving: null, offset: 0, here: "live" });
    expect(view.seats.map((seat) => [seat.gameSeatIndex, seat.visualSeat])).toEqual([[2, 0], [3, 1], [0, 2], [1, 3]]);
    expect(view.viewerSeat?.gameSeatIndex).toBe(2);
    expect(view.seats.filter((seat) => seat.isViewer).map((seat) => seat.gameSeatIndex)).toEqual([2]);
    expect(view.viewerHand).toEqual(HAND);
  });

  it("names the frozen names, calls a bot Bot, and tells a seat that is away or on autopilot", () => {
    const view = cupTableView(seatFrame({ seats: seatsOf({ 2: { control: "autopilot" } }) }), { words: WORDS, moving: null, offset: 0, here: "live" });
    const byGame = (index: number) => view.seats.find((seat) => seat.gameSeatIndex === index)!;
    expect(byGame(0)).toMatchObject({ displayId: "Marta", isAI: false, connectionState: "connected", note: undefined });
    expect(byGame(1)).toMatchObject({ displayId: "Bot", isAI: true, note: undefined });
    expect(byGame(2)).toMatchObject({ displayId: "Aleks77", note: "Autopilot" });
    expect(byGame(3)).toMatchObject({ displayId: "Cids", connectionState: "disconnected" });
  });

  it("gives each person the avatar key the multiplayer seat draws, and a bot none", () => {
    const view = cupTableView(seatFrame(), { words: WORDS, moving: null, offset: 0, here: "live" });
    const byGame = (index: number) => view.seats.find((seat) => seat.gameSeatIndex === index)!;
    expect([0, 1, 2, 3].map((index) => byGame(index).avatar)).toEqual(["custom:u-marta:1734567", undefined, "avatar-07", "avatar-12"]);
  });

  it("hands on what each person wears; a bot, and a person the server says nothing of, have no look", () => {
    const loadout = { frame: "frame.brushed-steel" };
    const view = cupTableView(publicFrame({ seats: seatsOf({ 2: { loadout } }) }), { words: WORDS, moving: null, offset: 0, here: "live" });
    expect([0, 1, 2, 3].map((index) => view.seats.find((seat) => seat.gameSeatIndex === index)!.loadout)).toEqual([undefined, undefined, loadout, undefined]);
  });

  it("hands on who is a patron of the cup, and says nothing of the others", () => {
    const view = cupTableView(seatFrame({ seats: seatsOf({ 2: { patron: true } }) }), { words: WORDS, moving: null, offset: 0, here: "live" });
    expect([0, 1, 2, 3].map((index) => view.seats.find((seat) => seat.gameSeatIndex === index)!.patron)).toEqual([undefined, undefined, true, undefined]);
  });

  it("tells the multiplayer seat which seat the autopilot plays, as the multiplayer game says it, and a bot is a bot", () => {
    const view = cupTableView(seatFrame({ seats: seatsOf({ 2: { control: "autopilot" } }) }), { words: WORDS, moving: null, offset: 0, here: "live" });
    const byGame = (index: number) => view.seats.find((seat) => seat.gameSeatIndex === index)!;
    expect([0, 1, 2, 3].map((index) => byGame(index).status)).toEqual(["active", "bot", "auto_play", "active"]);
  });

  it("asks for a bid on the account's own open turn while the table plays, and not once the bid is on its way", () => {
    const turn = seatFrame({ game: { phase: "bidding", currentPlayerIndex: 0, turnId: "t-1", deadlineAt: 1_030_000 } });
    expect(cupTableView(turn, { words: WORDS, moving: null, offset: 0, here: "live" })).toMatchObject({ isViewerTurn: true, turnAction: "bid", turnId: "t-1" });
    expect(cupTableView(turn, { words: WORDS, moving: "t-1", offset: 0, here: "live" })).toMatchObject({ isViewerTurn: false, turnAction: "none" });
    const dealing = seatFrame({ moment: { kind: "dealing", until: 1_003_000 }, game: { phase: "bidding", turnId: "t-1" } });
    expect(cupTableView(dealing, { words: WORDS, moving: null, offset: 0, here: "live" }).turnAction).toBe("none");
    expect(cupTableView(turn, { words: WORDS, moving: null, offset: 0, here: "offline" }).turnAction).toBe("none");
    const others = seatFrame({ game: { phase: "bidding", currentPlayerIndex: 1, turnId: "t-2" } });
    expect(cupTableView(others, { words: WORDS, moving: null, offset: 0, here: "live" }).turnAction).toBe("none");
  });

  it("offers only the tiles the rules let the account play", () => {
    const following = seatFrame({
      game: {
        phase: "playing",
        currentPlayerIndex: 0,
        turnId: "t-3",
        currentTrick: [{ tile: { side1: 5, side2: 2 }, playerIndex: 3, declaredNumber: 5 }],
        leadTile: { side1: 5, side2: 2 },
        requiredNumber: 5
      }
    });
    expect(cupTableView(following, { words: WORDS, moving: null, offset: 0, here: "live" })).toMatchObject({ turnAction: "move", viewerValidTileKeys: ["3-5"] });
  });

  it("puts the move clock on this device's clock", () => {
    const view = cupTableView(seatFrame({ game: { turnId: "t-1", deadlineAt: 1_030_000 } }), { words: WORDS, moving: null, offset: 996_000, here: "live" });
    expect(view.deadlineAt).toBe(34_000);
  });

  it("keeps the move clock while the socket is down, and stops it once the table is no longer played here", () => {
    const turn = seatFrame({ game: { turnId: "t-1", deadlineAt: 1_030_000 } });
    expect(cupTableView(turn, { words: WORDS, moving: null, offset: 0, here: "offline" }).deadlineAt).toBe(1_030_000);
    expect(cupTableView(turn, { words: WORDS, moving: null, offset: 0, here: "gone" }).deadlineAt).toBeUndefined();
  });

  it("shows a watched table from seat 1 at the bottom, with no hand and no turn", () => {
    const view = cupTableView(publicFrame({ game: { phase: "bidding", currentPlayerIndex: 0, turnId: "t-1" } }), { words: WORDS, moving: null, offset: 0, here: "live" });
    expect(view.viewerSeat).toBeUndefined();
    expect(view.viewerHand).toEqual([]);
    expect(view.seats[0]).toMatchObject({ gameSeatIndex: 0, visualSeat: 0, isViewer: false });
    expect(view.turnAction).toBe("none");
  });

  it("keeps the trick, the last trick and its winner, with seats turned", () => {
    const trick = [{ tile: { side1: 6, side2: 6 }, playerIndex: 1 }];
    const done = [
      { tile: { side1: 1, side2: 1 }, playerIndex: 0 },
      { tile: { side1: 2, side2: 1 }, playerIndex: 1 },
      { tile: { side1: 3, side2: 1 }, playerIndex: 2 },
      { tile: { side1: 4, side2: 1 }, playerIndex: 3 }
    ];
    const view = cupTableView(seatFrame({ seat: 1, game: { phase: "playing", currentTrick: trick, completedTricks: [done], trickWinners: [3] } }), { words: WORDS, moving: null, offset: 0, here: "live" });
    expect(view.trick).toEqual([{ gameSeatIndex: 1, visualSeat: 0, displayId: "Bot", isAI: true, tile: { side1: 6, side2: 6 }, declaredNumber: undefined }]);
    expect(view.completedTrickCount).toBe(1);
    expect(view.lastCompletedTrick?.map((play) => play.visualSeat)).toEqual([3, 0, 1, 2]);
    expect(view.lastTrickWinnerSeatIndex).toBe(3);
  });
});
