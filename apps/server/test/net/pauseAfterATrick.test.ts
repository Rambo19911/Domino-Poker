import { autoMove, type MultiplayerEvent } from "@domino-poker/core/multiplayer";
import { describe, expect, it } from "vitest";

import { RoomWorld, type Player } from "../lightning/wholeGames.js";

/** The tempo of the real server, which `RoomWorld` has. */
const STEP_MS = 800;
const TRICK_MS = 1_700;

/** What a seat did: who made the move, whether it ended a trick, and how long the table rested before the next step. */
interface Deed {
  readonly by: "person" | "clock" | "bot";
  readonly what: "bid" | "tile" | "last tile";
  readonly rest: number;
  readonly next: MultiplayerEvent["type"];
}

interface Table {
  readonly world: RoomWorld;
  readonly people: readonly Player[];
  readonly deeds: () => readonly Deed[];
}

/** A room behind the real gateway with `names` in the first seats and bots in the rest. */
async function tableOf(...names: string[]): Promise<Table> {
  const world = new RoomWorld();
  const steps: { readonly at: number; readonly events: readonly MultiplayerEvent[] }[] = [];
  world.events.push = (...events) => steps.push({ at: world.clock.now(), events: events.map(({ event }) => event) });
  const people: Player[] = [];
  for (const name of names) people.push(await world.connect(name));
  await world.seat(people);
  await world.start(people[0]!);

  const deeds = (): readonly Deed[] =>
    steps.slice(0, -1).flatMap(({ at, events }, nth): readonly Deed[] => {
      const deed = events.find((event) => event.type === "BID_ACCEPTED" || event.type === "MOVE_ACCEPTED");
      if (deed === undefined) return [];
      const types = events.map(({ type }) => type);
      const after = steps[nth + 1]!;
      return [
        {
          by: types.includes("TURN_TIMEOUT") ? "clock" : Number(deed.playerId) <= names.length ? "person" : "bot",
          what: deed.type === "BID_ACCEPTED" ? "bid" : types.includes("TRICK_COMPLETED") ? "last tile" : "tile",
          rest: after.at - at,
          next: after.events[0]!.type
        }
      ];
    });
  return { world, people, deeds };
}

/** Plays the match to its end; whoever of the people is not in `awake` lets the clock run out. */
function playOut({ world }: Table, awake: readonly Player[]): void {
  while (world.state() !== undefined) world.step(awake);
}

const different = <T>(values: readonly T[]): readonly T[] => [...new Set(values)].sort();

describe("how long the table of a room rests after what a seat did", () => {
  it("a finished trick stays as long whoever laid its last tile: a person, the clock for them, or a bot", async () => {
    const table = await tableOf("ann", "ben", "cid");
    playOut(table, table.people.slice(0, 2));

    const rests = (by: Deed["by"]) => different(table.deeds().filter((deed) => deed.by === by && deed.what === "last tile").map(({ rest }) => rest));
    expect({ person: rests("person"), clock: rests("clock"), bot: rests("bot") }).toEqual({ person: [TRICK_MS], clock: [TRICK_MS], bot: [TRICK_MS] });
  });

  it("at a table of four people so do the last tricks of a round and of the match", async () => {
    const table = await tableOf("ann", "ben", "cid", "dan");
    playOut(table, table.people);

    const lastTiles = table.deeds().filter(({ what }) => what === "last tile");
    expect(lastTiles).toHaveLength(3 * 7);
    expect(different(lastTiles.map(({ next }) => next))).toEqual(["ROUND_RESULT", "TURN_STARTED"]);
    expect(different(lastTiles.map(({ rest }) => rest))).toEqual([TRICK_MS]);
  });

  it("a bid, and a tile that ends no trick, get no longer a rest than before", async () => {
    const table = await tableOf("ann", "ben", "cid");
    playOut(table, table.people.slice(0, 2));

    const others = table.deeds().filter(({ what }) => what !== "last tile");
    expect(different(others.map(({ by, what }) => `${by}: ${what}`))).toEqual(["bot: bid", "bot: tile", "clock: bid", "clock: tile", "person: bid", "person: tile"]);
    expect(different(others.map(({ rest }) => rest))).toEqual([STEP_MS]);
  });

  it("the same request sent once more in the middle of the rest does not begin it anew", async () => {
    const table = await tableOf("ann", "ben", "cid", "dan");
    const { world, people } = table;
    while (world.state()!.coreState.phase !== "playing" || world.state()!.coreState.currentTrick.length < 3 || world.state()!.currentTurn === undefined) world.step(people);

    const { turnId, playerId } = world.state()!.currentTurn!;
    const last = people[Number(playerId) - 1]!;
    const request = { type: "SUBMIT_MOVE", roomId: world.roomId, turnId, requestId: "the-last-tile", move: autoMove(world.state()!, playerId) };
    world.say(last, request);
    world.clock.advance(1_000);
    world.say(last, request);
    world.step(people);

    expect(table.deeds().at(-1)).toEqual({ by: "person", what: "last tile", rest: TRICK_MS, next: "TURN_STARTED" });
  });
});
