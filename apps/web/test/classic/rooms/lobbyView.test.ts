import { describe, expect, it } from "vitest";

import { lobbyRows } from "../../../lib/classic/rooms/lobbyView";
import { bot, free, human, summary } from "./frames";

const WORDS = { bot: "AI" };

describe("the lobby's rows", () => {
  const rooms = [
    summary({ id: "a", entryFee: 0, owner: { name: "Anna", avatar: "avatar-02", publicKey: null }, seats: [human("Anna", { avatar: "avatar-02" }), bot, free, free] }),
    summary({ id: "b", entryFee: 100, state: "PLAYING", seats: [human("Ben"), human("Cleo", { away: true }), { kind: "leaverBot" }, bot] }),
    summary({ id: "c", entryFee: 50, seats: [human("Dan"), free, free, free] })
  ];

  it("lists every room in the server's order, with its owner, target, fee and state, and each seat as the room shows it", () => {
    const { rows } = lobbyRows(rooms, "all", { game: "classic", guest: false, words: WORDS });
    expect(rows.map((row) => row.id)).toEqual(["a", "b", "c"]);
    expect(rows[0]).toMatchObject({ owner: { name: "Anna", avatarUrl: "/assets/avatars/avatar-02.svg" }, target: 100, fee: 0, state: "WAITING" });
    expect(rows[0]!.seats).toEqual([
      { kind: "person", person: { name: "Anna", avatarUrl: "/assets/avatars/avatar-02.svg", title: null }, away: false },
      { kind: "bot", name: "AI 2" },
      { kind: "free", action: "sit" },
      { kind: "free", action: "sit" }
    ]);
    expect(rows[1]!.seats.map((seat) => seat.kind)).toEqual(["person", "person", "bot", "bot"]);
    expect(rows[1]!.seats[1]).toMatchObject({ away: true });
  });

  it("keeps the free rooms or the rooms with a fee, and counts each", () => {
    expect(lobbyRows(rooms, "free", { game: "classic", guest: false, words: WORDS }).rows.map((row) => row.id)).toEqual(["a"]);
    expect(lobbyRows(rooms, "paid", { game: "classic", guest: false, words: WORDS }).rows.map((row) => row.id)).toEqual(["b", "c"]);
    expect(lobbyRows(rooms, "all", { game: "classic", guest: false, words: WORDS }).counts).toEqual({ all: 3, free: 1, paid: 2 });
  });

  it("lists and counts the rooms of one game only; a room that names none is Classic's", () => {
    const both = [...rooms, summary({ id: "d", rules: "fives" }), summary({ id: "e", rules: "classic" })];
    const listed = (game: "classic" | "fives") => lobbyRows(both, "all", { game, guest: false, words: WORDS });
    expect(listed("classic").rows.map((row) => row.id)).toEqual(["a", "b", "c", "e"]);
    expect(listed("fives").rows.map((row) => row.id)).toEqual(["d"]);
    expect(listed("fives").counts).toEqual({ all: 1, free: 1, paid: 0 });
  });

  it("offers a guest the seats of free rooms only", () => {
    const { rows } = lobbyRows(rooms, "all", { game: "classic", guest: true, words: WORDS });
    expect(rows[0]!.seats[2]).toEqual({ kind: "free", action: "sit" });
    expect(rows[2]!.seats[1]).toEqual({ kind: "free", action: "signIn" });
    const oneCoin = lobbyRows([summary({ entryFee: 1, seats: [human("Anna"), free, free, free] })], "all", { game: "classic", guest: true, words: WORDS });
    expect(oneCoin.rows[0]!.seats[1]).toEqual({ kind: "free", action: "signIn" });
  });

  it("offers no seat of a room past waiting", () => {
    const { rows } = lobbyRows([summary({ state: "RESULT", seats: [human("Anna"), free, bot, bot] })], "all", { game: "classic", guest: false, words: WORDS });
    expect(rows[0]!.seats[1]).toEqual({ kind: "free", action: null });
  });
});
