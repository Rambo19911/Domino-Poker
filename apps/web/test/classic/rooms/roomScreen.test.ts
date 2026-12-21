import { describe, expect, it } from "vitest";

import { EMPTY_ROOMS, reduceRooms, type HeldRoom, type RoomsAction } from "../../../lib/classic/rooms/roomsState";
import { roomScreen } from "../../../lib/classic/rooms/roomScreen";
import { bot, human, free, leaverBot, matchOverTable, playingTable, roomFrame, stateFrame } from "./frames";

type Frame = Extract<RoomsAction, { type: "frame" }>["message"];
type View = Parameters<typeof roomFrame>[0];
const WORDS = { bot: "AI" };

/** The room as held after these frames; each comes at its server time, so this device's clock is the server's. */
function held(view: View, you: 0 | 1 | 2 | 3 | null, ...frames: Frame[]): HeldRoom {
  const actions: RoomsAction[] = [
    { type: "view", roomId: "room-1" },
    { type: "frame", message: roomFrame(view, you), now: 10_000 },
    ...frames.map((message): RoomsAction => ({ type: "frame", message, now: "serverNow" in message ? message.serverNow : 0 }))
  ];
  return actions.reduce(reduceRooms, EMPTY_ROOMS).room!;
}

const screen = (room: HeldRoom, now = 10_000, guest = false) => roomScreen(room, now, { guest, words: WORDS });

describe("the seats before a match", () => {
  it("offers a watcher the free seats, and a seated player none but their own", () => {
    const watching = screen(held({}, null));
    expect(watching.seats.map((slot) => slot.kind)).toEqual(["person", "free", "free", "free"]);
    expect(watching.seats.slice(1).map((slot) => (slot.kind === "free" ? slot.action : null))).toEqual(["sit", "sit", "sit"]);
    const seated = screen(held({ seats: [human("Anna"), human("Ben"), free, free], ownerSeat: 0 }, 1));
    expect(seated.seats.map((slot) => (slot.kind === "free" ? slot.action : "-"))).toEqual(["-", null, null, "-"]);
  });

  it("turns the seats so the player's own is at the bottom", () => {
    const seated = screen(held({ seats: [human("Anna"), human("Ben"), bot, free] }, 1));
    expect(seated.seats.map((slot) => slot.seat)).toEqual([1, 2, 3, 0]);
    expect(seated.seats[0]).toMatchObject({ kind: "person", look: { person: { name: "Ben" } } });
  });

  it("lets the owner add a bot to a free seat and take a bot away while the room has not started", () => {
    const owner = screen(held({ seats: [human("Anna"), bot, free, free] }, 0));
    expect(owner.owner).toBe(true);
    expect(owner.seats[1]).toMatchObject({ kind: "bot", removable: true });
    expect(owner.seats[2]).toMatchObject({ kind: "free", action: "addBot" });
    const counting = screen(held({ state: "COUNTDOWN", startsAt: 20_000, seats: [human("Anna"), bot, bot, bot] }, 0));
    expect(counting.seats[1]).toMatchObject({ kind: "bot", removable: true });
    const other = screen(held({ seats: [human("Anna"), bot, human("Ben"), free] }, 2));
    expect(other.owner).toBe(false);
    expect(other.seats.find((slot) => slot.kind === "bot")).toMatchObject({ removable: false });
  });

  it("tells a guest that a room with a fee is not for them, and offers the seat in a free room", () => {
    expect(screen(held({ entryFee: 50 }, null), 10_000, true).seats[1]).toMatchObject({ kind: "free", action: "signIn" });
    expect(screen(held({ entryFee: 1 }, null), 10_000, true).seats[1]).toMatchObject({ kind: "free", action: "signIn" });
    expect(screen(held({ entryFee: 0 }, null), 10_000, true).seats[1]).toMatchObject({ kind: "free", action: "sit" });
  });

  it("offers nothing on a free seat once the room is past waiting", () => {
    const result = screen(held({ state: "RESULT", decideBy: 40_000, seats: [human("Anna"), free, bot, bot] }, null));
    expect(result.seats[1]).toMatchObject({ kind: "free", action: null });
  });

  it("shows a seat whose fee is still being taken as being taken, and how many seats are filled", () => {
    const room = screen(held({ seats: [human("Anna"), human("Ben", { pending: true }), bot, free] }, 0));
    expect(room.seats[1]).toMatchObject({ kind: "person", pending: true });
    expect(room.filled).toBe(3);
  });
});

describe("the room's clocks", () => {
  it("counts down to the start, the rematch and the owner's choice, and to the close of an empty wait or an absent owner", () => {
    expect(screen(held({ state: "COUNTDOWN", startsAt: 17_100, expiresAt: undefined }, 0)).countdown).toBe(8);
    expect(screen(held({ state: "REMATCH", startsAt: 30_000, expiresAt: undefined }, 0)).countdown).toBe(20);
    expect(screen(held({ state: "RESULT", decideBy: 40_000, expiresAt: undefined }, 0)).after).toEqual({ kind: "choice", seconds: 30 });
    expect(screen(held({ expiresAt: 3_610_000 }, 0)).expires).toBe(3_600);
    expect(screen(held({ ownerAwayUntil: 19_000 }, 1)).ownerAway).toBe(9);
    expect(screen(held({}, 0))).toMatchObject({ countdown: null, after: null, ownerAway: null });
  });

  it("after a match its owner left, counts down to the room's close: there is no owner to choose", () => {
    const view = { state: "RESULT", ownerSeat: null, decideBy: 40_000, expiresAt: undefined, seats: [leaverBot, human("Ben"), human("Cleo"), free] } as const;
    const player = screen(held(view, 1), 15_000);
    expect(player.after).toEqual({ kind: "closing", seconds: 25 });
    expect(player.owner).toBe(false);
    expect(screen(held(view, null)).after).toEqual({ kind: "closing", seconds: 30 });
    expect(screen(held({ ...view, ownerSeat: 0, seats: [human("Anna"), human("Ben"), human("Cleo"), free] }, 1)).after).toEqual({ kind: "choice", seconds: 30 });
  });

  it("never counts below zero", () => {
    expect(screen(held({ state: "COUNTDOWN", startsAt: 5_000, expiresAt: undefined }, 0)).countdown).toBe(0);
  });
});

describe("what the table shows", () => {
  it("shows the seats while the room waits, counts down or waits for a rematch, and the match while one is on or just over", () => {
    expect(screen(held({}, 0)).stage).toBe("seats");
    expect(screen(held({ state: "PLAYING", pot: 0, seats: [human("Anna"), bot, bot, bot] }, 0)).stage).toBe("seats");
    expect(screen(held({ state: "PLAYING", seats: [human("Anna"), bot, bot, bot] }, 0, stateFrame(playingTable()))).stage).toBe("match");
    expect(screen(held({ state: "RESULT", decideBy: 40_000, seats: [human("Anna"), bot, bot, bot] }, 0, stateFrame(matchOverTable()))).stage).toBe("match");
    expect(screen(held({ state: "REMATCH", startsAt: 30_000, seats: [human("Anna"), bot, bot, bot] }, 0, stateFrame(matchOverTable()))).stage).toBe("seats");
  });
});

describe("leaving", () => {
  it("asks first, saying what leaving costs: the owner closes the room, a player gets the fee back before the match and loses it during it", () => {
    expect(screen(held({}, 0)).leave).toBe("close");
    expect(screen(held({ seats: [human("Anna"), human("Ben"), free, free] }, 1)).leave).toBe("refund");
    expect(screen(held({ state: "PLAYING", seats: [human("Anna"), human("Ben"), bot, bot] }, 1)).leave).toBe("forfeit");
    expect(screen(held({ state: "PLAYING", seats: [human("Anna"), human("Ben"), bot, bot] }, 0)).leave).toBe("forfeitClose");
  });

  it("does not ask a watcher or a player after the match; the owner is still asked, as leaving closes the room", () => {
    expect(screen(held({}, null)).leave).toBe("none");
    expect(screen(held({ state: "RESULT", decideBy: 40_000, seats: [human("Anna"), human("Ben"), bot, bot] }, 1)).leave).toBe("none");
    expect(screen(held({ state: "RESULT", decideBy: 40_000, seats: [human("Anna"), human("Ben"), bot, bot] }, 0)).leave).toBe("close");
  });

  it("asks nobody who leaves the result of a match its owner left: the fees are settled and nobody's leaving closes the room for the rest", () => {
    const view = { state: "RESULT", ownerSeat: null, decideBy: 40_000, seats: [leaverBot, human("Ben"), human("Cleo"), bot] } as const;
    expect(screen(held(view, 1)).leave).toBe("none");
    expect(screen(held(view, 2)).leave).toBe("none");
    expect(screen(held(view, null)).leave).toBe("none");
  });
});
