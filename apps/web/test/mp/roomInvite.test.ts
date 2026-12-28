import type { RoomView } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { readInvitation } from "../../app/(link)/invitation";
import { inviteStep, seatsOffered, seatsToInvite, tableLink, type InviteSight, type InviteStep } from "../../lib/mp/roomInvite";

/** What the page does for a player who comes by a table's code, for everything it may see of that table. */

const CODE = "ABCD2345";
const ME = "#04217";
const FEE = 200;

/** A room by who sits in its four seats: "empty", "bot", or a person's name. */
const room = (seats: readonly string[], more: Partial<RoomView> = {}): RoomView => ({
  id: "room-1",
  code: CODE,
  visibility: "private",
  isPrivate: true,
  status: "WAITING",
  seatsFilled: seats.filter((who) => who !== "empty").length,
  seatsTotal: 4,
  hostDisplayId: seats[0],
  createdAt: 0,
  expiresAt: 1,
  numberOfRounds: 7,
  entryFee: 0,
  pot: 0,
  seats: seats.map((who, index) => ({
    index,
    kind: who === "empty" || who === "bot" ? who : "human",
    displayId: who === "empty" ? undefined : who,
    isHost: index === 0,
    isAI: who === "bot"
  })),
  ...more
});

const identity = { sessionId: "s", playerId: "p", displayId: ME, reconnectToken: "t" };
type Seen = Partial<Omit<InviteSight, "view" | "table">> & Partial<InviteSight["view"]>;
/** Asked over a good connection, and nothing answered yet, but for what a row says. */
const stepAt = ({ asked = true, refusal, ...view }: Seen, table: InviteSight["table"]): InviteStep =>
  inviteStep({ table, asked, refusal, view: { connection: "connected", identity, room: undefined, wallet: undefined, ...view } });

const say = (what: string) => ({ kind: "say", what });
const OTHER = { id: "room-2", code: "WXYZ2345" };
const HOST_ALONE = ["Host", "empty", "empty", "empty"];
const paid = (more: Partial<RoomView> = {}, seats = HOST_ALONE) => room(seats, { entryFee: FEE, pot: FEE, ...more });
const purse = (balance: number) => ({ balance });

describe("who comes to a table by its code, or to a friend's by its id", () => {
  const rows: readonly (readonly [name: string, seen: Seen, step: object])[] = [
    ["waits for the connection", { connection: "connecting", identity: undefined, asked: false }, { kind: "wait" }],
    ["waits while it is lost, whatever was seen before", { connection: "reconnecting", room: paid(), wallet: purse(FEE) }, { kind: "wait" }],
    ["asks for a seat at once", { asked: false }, { kind: "ask" }],
    ["asks but once", {}, { kind: "wait" }],
    ["sits, and that is all", { room: room(["Host", ME, "empty", "empty"]) }, { kind: "seated" }],
    ["sits already, in the game that is on: it is shown, and nothing asked", { asked: false, room: room([ME, "bot", "bot", "bot"], { status: "IN_GAME" }) }, { kind: "seated" }],
    ["sits at another table: that one is shown, and nothing asked", { asked: false, room: room([ME, "empty", "empty", "empty"], OTHER) }, say("other")],
    ["hears of a seat before the table itself comes", { refusal: "ALREADY_IN_ROOM" }, { kind: "wait" }],
    ["finds four people", { refusal: "ROOM_FULL" }, say("full")],
    ["finds the game begun", { refusal: "GAME_ALREADY_STARTED" }, say("begun")],
    ["finds no table", { refusal: "ROOM_NOT_FOUND" }, say("gone")],
    ["has tried too many codes", { refusal: "RATE_LIMITED" }, { kind: "askLater" }],
    ["is a guest at a table with a fee", { room: paid() }, say("fee")],
    ["has the coins for the fee, to the last one", { room: paid(), wallet: purse(FEE) }, { kind: "choose" }],
    ["has a coin too few", { room: paid(), wallet: purse(FEE - 1) }, say("tooDear")],
    ["had the coins a moment ago", { room: paid(), wallet: purse(FEE), refusal: "INSUFFICIENT_FUNDS" }, say("tooDear")],
    ["can have a bot's seat for the fee", { room: paid({}, ["Host", "bot", "bot", "bot"]), wallet: purse(FEE) }, { kind: "choose" }],
    ["finds four people at a table with a fee", { room: paid({}, ["Host", "Ann", "Ben", "Eve"]), wallet: purse(FEE) }, say("full")],
    ["finds the game with a fee begun, a guest too", { room: paid({ status: "IN_GAME" }, ["Host", "bot", "bot", "bot"]) }, say("begun")],
    ["is shown a table with a fee whose game is over", { room: paid({ status: "FINISHED" }), wallet: purse(FEE) }, say("gone")],
    ["is shown a table with a fee that is closed, a guest too", { room: paid({ status: "DESTROYED" }) }, say("gone")],
    ["pressed a seat somebody else has just taken: looks at the table again", { room: paid(), wallet: purse(FEE), refusal: "ROOM_FULL" }, { kind: "ask" }],
    ["pressed a seat as the game began", { room: paid(), wallet: purse(FEE), refusal: "GAME_ALREADY_STARTED" }, say("begun")],
    ["is shown a table that was looked at before", { room: room(HOST_ALONE, OTHER) }, { kind: "wait" }]
  ];
  for (const [name, seen, step] of rows) {
    it(name, () => {
      expect(stepAt(seen, { game: "poker", code: CODE })).toEqual(step);
      expect(stepAt(seen, { game: "poker", roomId: "room-1" })).toEqual(step);
    });
  }

  it("hears of a table that is over, or of a server that stops: by a code the next connection asks anew", () => {
    const seen = { refusal: "FORBIDDEN" };
    expect(stepAt(seen, { game: "poker", roomId: "room-1" })).toEqual(say("gone"));
    expect(stepAt(seen, { game: "poker", code: CODE })).toEqual({ kind: "wait" });
  });

  it("does nothing here for a table of another game", () => {
    expect(stepAt({ asked: false }, { game: "classic", roomId: "room-1" })).toEqual({ kind: "wait" });
  });
});

describe("the seats a person may press", () => {
  const offered = (seats: readonly string[], isInvited: boolean) => seatsOffered(room(seats).seats, isInvited);

  it("are the empty ones", () => {
    expect(offered(["Host", "empty", "bot", "empty"], true)).toEqual([1, 3]);
    expect(offered(["Host", "empty", "bot", "empty"], false)).toEqual([1, 3]);
  });

  it("are the bots' for a friend when no other is left, and never for a stranger", () => {
    expect(offered(["Host", "bot", "Ann", "bot"], true)).toEqual([1, 3]);
    expect(offered(["Host", "bot", "Ann", "bot"], false)).toEqual([]);
    expect(offered(["Host", "Ben", "Ann", "Eve"], true)).toEqual([]);
  });
});

describe("the seats a friend can be invited to", () => {
  const free = (seats: readonly string[], more: Partial<RoomView> = {}) => seatsToInvite(room(seats, more), ME);

  it("are the empty ones and the bots', for whoever sits at a table that waits", () => {
    expect(free([ME, "empty", "bot", "Ann"])).toEqual([1, 2]);
    expect(free(["Host", ME, "bot", "bot"])).toEqual([2, 3]);
    expect(free([ME, "Ben", "Ann", "Eve"])).toEqual([]);
    expect(free(["Host", "empty", "bot", "Ann"])).toEqual([]);
    expect(free([ME, "empty", "bot", "Ann"], { status: "IN_GAME" })).toEqual([]);
  });
});

describe("the link to a table", () => {
  it("leads to it, with who invites if that is known, and ends with the code", () => {
    expect([tableLink(CODE, null), tableLink(CODE, "K7QM2X")]).toEqual([`https://domino-poker.com/j/${CODE}`, `https://domino-poker.com/j/${CODE}/K7QM2X`]);
    const [, kind, ...codes] = new URL(tableLink(CODE, "K7QM2X")).pathname.split("/");
    expect(kind).toBe("j");
    expect(readInvitation("j", codes).goesTo).toBe(`/#join=${CODE}&friend=K7QM2X`);
  });
});
