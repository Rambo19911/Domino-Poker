import { describe, expect, it } from "vitest";

import { roomsInviteStep, type RoomsInviteSight } from "../../../lib/classic/rooms/roomsInvite";
import { EMPTY_ROOMS, reduceRooms, type RoomsState } from "../../../lib/classic/rooms/roomsState";
import { closedFrame, errorFrame, free, human, listFrame, OTHER, ROOM, roomFrame, roomView } from "./frames";

/** What the page does for a player on the way to a friend's room, for everything the server may have said of it. */

type Frame = Parameters<typeof roomFrame>[0] | ReturnType<typeof roomFrame>;
const FEE = 200;

/** The rooms' state after the list has come, the room was asked for, and these frames came. */
const after = (...frames: readonly Frame[]): RoomsState =>
  [listFrame([]), ...(frames as ReturnType<typeof roomFrame>[])].reduce<RoomsState>(
    (state, message) => reduceRooms(state, { type: "frame", message, now: 10_000 }),
    { ...EMPTY_ROOMS, opening: ROOM }
  );
const sat = (state: RoomsState): RoomsState => reduceRooms(state, { type: "sit", roomId: ROOM, seat: 1 });
const told = (state: RoomsState, ...frames: readonly Frame[]): RoomsState =>
  (frames as ReturnType<typeof roomFrame>[]).reduce((now, message) => reduceRooms(now, { type: "frame", message, now: 10_000 }), state);

const step = ({ state = after(), link = "open", ...more }: Partial<Omit<RoomsInviteSight, "snapshot">> & { state?: RoomsState; link?: "open" | "connecting" } = {}) =>
  roomsInviteStep({ roomId: ROOM, snapshot: { link, state }, asked: true, tried: null, guest: false, balance: 1_000, startsHeld: false, ...more });

const say = (what: string) => ({ kind: "say", what });
const WAIT = { kind: "wait" };
const watched = (more: Parameters<typeof roomView>[0] = {}) => roomFrame(more, null);
const FULL = [human("Anna"), human("Ben"), human("Carl"), human("Dora")] as const;
/** The same room, looked at, and a seat asked for in it. */
const waiting = after(watched());
const tried = waiting.room!.view;

describe("who comes to a friend's room of Classic Domino or All Fives", () => {
  const rows: readonly (readonly [name: string, sight: Parameters<typeof step>[0], step: object])[] = [
    ["is on the way to none", { roomId: null }, WAIT],
    ["waits for the connection", { link: "connecting", asked: false }, WAIT],
    ["waits until the server has said whether they sit somewhere", { asked: false, state: EMPTY_ROOMS }, WAIT],
    ["looks at the room first", { asked: false, state: told(EMPTY_ROOMS, listFrame([])) }, { kind: "look" }],
    ["looks at it from another one they watch", { asked: false, state: told({ ...EMPTY_ROOMS, opening: OTHER }, listFrame([]), watched({ id: OTHER })) }, { kind: "look" }],
    ["is not told of an answer to something older", { asked: false, state: { ...told(EMPTY_ROOMS, listFrame([]), errorFrame("room_not_found")) } }, { kind: "look" }],
    ["looks but once", {}, WAIT],
    ["looks again when what was held is forgotten, as for another account", { state: told(EMPTY_ROOMS, listFrame([])) }, { kind: "look" }],
    ["sits at the first free seat", { state: waiting }, { kind: "sit", seat: 1 }],
    ["sits beside who came before", { state: after(watched({ seats: [human("Anna"), human("Ben"), free, free] })) }, { kind: "sit", seat: 2 }],
    ["waits for the answer", { state: sat(waiting), tried }, WAIT],
    ["has the seat, and that is all", { state: after(roomFrame({}, 1)) }, { kind: "over" }],
    ["sits at another table, which is shown", { asked: false, state: after(roomFrame({ id: OTHER }, 0)) }, say("other")],
    ["sits at a table of another game", { state: told(sat(waiting), errorFrame("busy_elsewhere", ROOM)), tried }, say("other")],
    ["was not as fast as somebody else, and has not heard who it is", { state: told(sat(waiting), errorFrame("seat_taken", ROOM)), tried }, WAIT],
    ["takes the next free seat then", { state: told(sat(waiting), errorFrame("seat_taken", ROOM), watched({ seats: [human("Anna"), human("Ben"), free, free] })), tried }, { kind: "sit", seat: 2 }],
    ["finds none left", { state: told(sat(waiting), errorFrame("seat_taken", ROOM), watched({ seats: FULL, state: "COUNTDOWN" })), tried }, say("full")],
    ["finds four people", { state: after(watched({ seats: FULL, state: "COUNTDOWN" })) }, say("full")],
    ["finds the game begun", { state: after(watched({ seats: FULL, state: "PLAYING" })) }, say("begun")],
    ["finds no room", { state: after(errorFrame("room_not_found", ROOM)) }, say("gone")],
    ["sees it close", { state: after(watched(), closedFrame("owner_left")) }, say("gone")],
    ["comes as an update holds every start", { state: told(sat(waiting), errorFrame("wrong_state", ROOM)), tried, startsHeld: true }, say("later")],
    ["is refused as the room moves on, which is on its way", { state: told(sat(waiting), errorFrame("wrong_state", ROOM)), tried }, WAIT],
    ["is refused for a reason the rooms tell themselves", { state: after(errorFrame("rate_limited", ROOM)) }, { kind: "over" }],
    ["is only shown a room that costs coins, to the last one they have", { state: after(watched({ entryFee: FEE })), balance: FEE }, { kind: "over" }],
    ["has a coin too few", { state: after(watched({ entryFee: FEE })), balance: FEE - 1 }, say("tooDear")],
    ["waits until it is known what they have", { state: after(watched({ entryFee: FEE })), balance: null }, WAIT],
    ["is a guest, whom the room itself asks to sign in", { state: after(watched({ entryFee: FEE })), balance: null, guest: true }, { kind: "over" }]
  ];
  for (const [name, sight, next] of rows) it(name, () => expect(step(sight)).toEqual(next));
});
