import { multiplayerEventTypes, type MultiplayerEvent } from "@domino-poker/core/multiplayer";
import type { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { tableEventsOf } from "../../src/cup/tableEvents.js";
import { openTable, playWith } from "./tableWorld.js";
import { publicKeyOf } from "./keys.js";

/** The game's ids for its players are its own; here they are far from "seat + 1" on purpose. */
const SEAT_OF: Readonly<Record<string, cup.SeatNo>> = { north: 0, east: 1, south: 2, west: 3 };
const seatOf = (playerId: string): cup.SeatNo | undefined => SEAT_OF[playerId];

const base = { gameId: "cup-2026-W51:0:7", eventSeq: 9 } as const;
const turn = { turnId: "0.4", playerId: "east", startedAt: 1, deadlineAt: 30_001, allowedActionTypes: ["SUBMIT_BID"], phase: "bidding" } as const;
const player = { playerId: "west", seatIndex: 3, status: "active", inactiveScore: 0, autoPlayEnabled: false, connectionState: "connected" } as const;

/** One of every event the game can tell, each about another seat where it names one. */
const ONE_OF_EACH: readonly MultiplayerEvent[] = [
  { ...base, type: "TURN_STARTED", turn },
  { ...base, type: "BID_ACCEPTED", playerId: "south", turnId: "0.4", bid: 3 },
  { ...base, type: "MOVE_ACCEPTED", playerId: "west", turnId: "0.9", tile: { side1: 2, side2: 6 }, declaredNumber: 6 },
  { ...base, type: "MOVE_ACCEPTED", playerId: "north", turnId: "0.10", tile: { side1: 0, side2: 0 } },
  { ...base, type: "TURN_TIMEOUT", turnId: "0.11", playerId: "east" },
  { ...base, type: "TRICK_COMPLETED", winnerPlayerId: "south" },
  { ...base, type: "ROUND_RESULT", round: 1, winnerPlayerId: "north", playerResults: [{ playerId: "north", bid: 1, tricksWon: 1 }] },
  { ...base, type: "GAME_OVER", winnerPlayerId: "north" },
  { ...base, type: "PLAYER_JOINED", player },
  { ...base, type: "PLAYER_LEFT", playerId: "west" },
  { ...base, type: "PLAYER_DISCONNECTED", playerId: "west" },
  { ...base, type: "PLAYER_RESUMED", playerId: "west" },
  { ...base, type: "AUTO_PLAY_ENABLED", playerId: "east", phase: "playing" },
  { ...base, type: "AUTO_PLAY_DISABLED", playerId: "east" },
  { ...base, type: "AUTO_MOVE_FALLBACK", playerId: "east", turnId: "0.12", reason: "NO_LEGAL_MOVE" }
];

describe("tableEventsOf: what a screen is told of what the game told", () => {
  it("the list above has every event of the game", () => {
    expect([...new Set(ONE_OF_EACH.map((event) => event.type))].sort()).toEqual([...multiplayerEventTypes].sort());
  });

  it("tells a turn, a bid, a move, a timeout and a trick by seat number, in the game's order", () => {
    expect(tableEventsOf(ONE_OF_EACH, seatOf)).toEqual([
      { type: "turn", seat: 1 },
      { type: "bid", seat: 2, bid: 3 },
      { type: "move", seat: 3, tile: { side1: 2, side2: 6 }, declaredNumber: 6 },
      { type: "move", seat: 0, tile: { side1: 0, side2: 0 } },
      { type: "timeout", seat: 1 },
      { type: "trick", seat: 2 }
    ]);
  });

  it("carries no id of the game's own and nothing about inactivity, a round's result or the end", () => {
    const told = JSON.stringify(tableEventsOf(ONE_OF_EACH, seatOf));

    for (const word of ["playerId", "turnId", "gameId", "eventSeq", "north", "east", "south", "west", "AUTO", "PLAYER", "ROUND", "GAME", "deadlineAt"]) {
      expect(told, word).not.toContain(word);
    }
  });

  it("a move without a declared number has no such field, not an empty one", () => {
    const [plain] = tableEventsOf([ONE_OF_EACH[3]!], seatOf);

    expect(plain).toEqual({ type: "move", seat: 0, tile: { side1: 0, side2: 0 } });
    expect(plain && "declaredNumber" in plain).toBe(false);
  });

  it("tells nothing of a player it cannot seat, and nothing of nothing", () => {
    expect(tableEventsOf([{ ...base, type: "BID_ACCEPTED", playerId: "nobody", turnId: "0.4", bid: 3 }], seatOf)).toEqual([]);
    expect(tableEventsOf([], seatOf)).toEqual([]);
  });
});

describe("CupTableHost.hints: an update as a screen is told it", () => {
  /** Plays a whole table in which ann plays, ben never does and a bot fills seat 3; checks every hint against the view of the same instant. */
  function playAndCheck(): { readonly kinds: Set<string>; readonly rawKinds: Set<string>; readonly seats: Set<number> } {
    const kinds = new Set<string>();
    const rawKinds = new Set<string>();
    const seats = new Set<number>();
    const world = openTable({
      people: ["ann", "ben", "cid", null],
      rounds: 2,
      atUpdate: (table, update) => {
        const { game, seats: seated } = table.publicView();
        const played = [...game.completedTricks.flat(), ...game.currentTrick];
        const hints = table.hints(update);
        update.events.forEach(({ event }) => rawKinds.add(event.type));
        hints.forEach((hint, index) => {
          kinds.add(hint.type);
          seats.add(hint.seat);
          switch (hint.type) {
            case "turn":
              expect(game.currentPlayerIndex).toBe(hint.seat);
              break;
            case "bid":
              expect(seated[hint.seat].bid).toBe(hint.bid);
              break;
            case "move":
              expect(played.filter((tile) => tile.playerIndex === hint.seat).map((tile) => tile.tile)).toContainEqual(hint.tile);
              break;
            case "timeout":
              expect(hints[index + 1]).toMatchObject({ seat: hint.seat });
              expect(seated[hint.seat]).toMatchObject({ kind: "user", publicKey: publicKeyOf("ben") });
              break;
            case "trick":
              expect(game.trickWinners.at(-1)).toBe(hint.seat);
              break;
          }
        });
      }
    });
    playWith(world, ["ann", "cid"], () => world.table.state() === "complete");
    // The table hands what its listener throws to its error handler: a check that failed above is here.
    expect(world.listenerErrors.map(({ error }) => String(error))).toEqual([]);
    return { kinds, rawKinds, seats };
  }

  it("names every seat, a bot's too, as the views number them, through a whole match", () => {
    const { kinds, rawKinds, seats } = playAndCheck();

    expect([...kinds].sort()).toEqual(["bid", "move", "timeout", "trick", "turn"]);
    expect([...seats].sort()).toEqual([0, 1, 2, 3]);
    // The game told more than that, and none of it was passed on.
    expect([...rawKinds]).toEqual(expect.arrayContaining(["ROUND_RESULT", "GAME_OVER"]));
  });

  it("an update that tells no event has no hint", () => {
    const world = openTable();

    expect(world.table.hints({ events: [] })).toEqual([]);
  });
});
