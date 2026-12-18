import { describe, expect, it } from "vitest";

import {
  act,
  FOUR,
  MOVE_CLOCK,
  openTable,
  PACE,
  playOut,
  playWith,
  TIMED_OUT,
  turnOf,
  userAt,
  type World
} from "./tableWorld.js";

type GameEvent = World["updates"][number]["events"][number]["event"];

const eventsOf = (world: World, from = 0): GameEvent[] =>
  world.updates.slice(from).flatMap((update) => update.events.map((entry) => entry.event));
const typesOf = (world: World, from = 0): string[] => eventsOf(world, from).map((event) => event.type);

function started(options: Parameters<typeof openTable>[0] = {}): World {
  const world = openTable(options);
  world.table.start();
  world.clock.advance(PACE.botPaceMs);
  return world;
}

function seatOf(world: World, userId: string) {
  const seat = world.table.publicView().seats.find((candidate) => candidate.kind === "user" && candidate.userId === userId);
  if (seat?.kind !== "user") {
    throw new Error(`${userId} is not at the table.`);
  }
  return seat;
}

const controlOf = (world: World, userId: string): string => seatOf(world, userId).control;

/** Everything a caller can see of a table, to prove that something changed nothing. */
function sightOf(world: World): string {
  return JSON.stringify({
    state: world.table.state(),
    public: world.table.publicView(),
    seats: FOUR.map((userId) => world.table.seatView(userId)),
    updates: world.updates.length,
    timers: world.clock.pendingTimers(),
    nextTimer: world.clock.nextFireAt()
  });
}

/** Lets the open turn's clock run out and runs on to the next open turn of a seat that is waited for. */
function letTimeOut(world: World): void {
  world.clock.advance(TIMED_OUT);
  world.clock.runUntil(() => turnOf(world) !== undefined && controlOf(world, userAt(world, turnOf(world)!.seat)!) === "player");
}

/**
 * Runs to the next open turn of `userId`, with the other three acting at once.
 * `userId`'s own turn is left open.
 */
function toTurnOf(world: World, userId: string): void {
  const others = FOUR.filter((other) => other !== userId);
  playWith(world, others, () => {
    const turn = turnOf(world);
    return turn !== undefined && userAt(world, turn.seat) === userId;
  });
}

describe("control: who makes a seat's moves", () => {
  it("every person's seat starts under its player's control, online or not", () => {
    const world = openTable();

    expect(FOUR.map((userId) => controlOf(world, userId))).toEqual(["player", "player", "player", "player"]);
    expect(FOUR.map((userId) => seatOf(world, userId).presence)).toEqual(["offline", "offline", "offline", "offline"]);
  });

  it("one timeout leaves the seat with its player", () => {
    const world = started();
    const userId = userAt(world, turnOf(world)!.seat)!;

    world.clock.advance(TIMED_OUT);

    expect(controlOf(world, userId)).toBe("player");
  });

  it("two timeouts in a row hand the seat to the autopilot", () => {
    const world = started();
    toTurnOf(world, "cid");
    world.clock.advance(TIMED_OUT);
    expect(controlOf(world, "cid")).toBe("player");
    toTurnOf(world, "cid");

    world.clock.advance(TIMED_OUT);

    expect(controlOf(world, "cid")).toBe("autopilot");
    expect(FOUR.filter((userId) => controlOf(world, userId) === "autopilot")).toEqual(["cid"]);
  });

  it("an autopilot seat is played at bot tempo with the bot's moves, not by letting the clock run out", () => {
    const world = started();
    toTurnOf(world, "cid");
    world.clock.advance(TIMED_OUT);
    toTurnOf(world, "cid");
    world.clock.advance(TIMED_OUT);
    const others = FOUR.filter((userId) => userId !== "cid");
    const cidSeat = seatOf(world, "cid").seat;

    playWith(world, others, () => turnOf(world)?.seat === cidSeat);
    const opened = world.clock.now();
    const from = world.updates.length;
    world.clock.advance(PACE.botPaceMs * 0.4 - 1);
    expect(typesOf(world, from)).toEqual([]);
    world.clock.advance(1);

    expect(world.clock.now() - opened).toBe(320);
    expect(typesOf(world, from)[0]).toBe("MOVE_ACCEPTED");
    expect(typesOf(world, from)).not.toContain("TURN_TIMEOUT");
    expect(controlOf(world, "cid")).toBe("autopilot");
  });

  it("the move clock is shown for a seat until it is handed over, and not for its turns after that", () => {
    const world = started();
    const others = FOUR.filter((userId) => userId !== "cid");
    const cidSeat = seatOf(world, "cid").seat;
    const shown = (): number | undefined => world.table.publicView().game.deadlineAt;

    toTurnOf(world, "cid");
    expect(shown()).toBe(world.clock.now() + MOVE_CLOCK);
    world.clock.advance(TIMED_OUT);
    toTurnOf(world, "cid");
    expect(shown()).toBe(world.clock.now() + MOVE_CLOCK);
    world.clock.advance(TIMED_OUT);
    expect(controlOf(world, "cid")).toBe("autopilot");

    playWith(world, others, () => turnOf(world)?.seat === cidSeat);
    expect(turnOf(world)!.turnId).toEqual(expect.any(String));
    expect(world.table.publicView().game).not.toHaveProperty("deadlineAt");
    expect(JSON.stringify(world.table.seatView("ann"))).not.toContain("deadlineAt");
    // The others are still waited for: their clock is shown.
    world.clock.runUntil(() => turnOf(world) !== undefined && turnOf(world)!.seat !== cidSeat);
    expect(shown()).toBe(world.clock.now() + MOVE_CLOCK);
  });

  it("one timeout followed by a move of the player's own does not: the count starts again", () => {
    const world = started();
    toTurnOf(world, "cid");
    world.clock.advance(TIMED_OUT);
    toTurnOf(world, "cid");
    expect(act(world, "cid")).toBe(true);
    toTurnOf(world, "cid");

    world.clock.advance(TIMED_OUT);

    expect(controlOf(world, "cid")).toBe("player");
    toTurnOf(world, "cid");
    world.clock.advance(TIMED_OUT);
    expect(controlOf(world, "cid")).toBe("autopilot");
  });

  it("the timeouts of other seats do not count against a seat", () => {
    const world = started();
    letTimeOut(world);
    letTimeOut(world);
    letTimeOut(world);

    expect(FOUR.map((userId) => controlOf(world, userId))).toEqual(["player", "player", "player", "player"]);
  });

  it("a gone player costs the table two move clocks, then the seat moves at bot tempo", () => {
    const world = started();
    const others = FOUR.filter((userId) => userId !== "cid");
    const startedAt = world.clock.now();

    playWith(world, others, () => world.table.state() === "complete");

    const waitedForCid = eventsOf(world).filter((event) => event.type === "TURN_TIMEOUT");
    expect(waitedForCid).toHaveLength(2);
    expect(world.clock.now() - startedAt).toBeLessThan(2 * TIMED_OUT + 5 * 60_000);
  });
});

describe("getting control back", () => {
  /** A table where cid is on autopilot and the other three act at once. */
  function withCidAway(): World {
    const world = started();
    toTurnOf(world, "cid");
    world.clock.advance(TIMED_OUT);
    toTurnOf(world, "cid");
    world.clock.advance(TIMED_OUT);
    expect(controlOf(world, "cid")).toBe("autopilot");
    return world;
  }

  it("asking to resume returns control at once, turn or no turn, and tells the table", () => {
    const world = withCidAway();
    const updates = world.updates.length;

    expect(world.table.resumeControl("cid")).toEqual({ ok: true });

    expect(controlOf(world, "cid")).toBe("player");
    expect(world.updates.slice(updates)).toEqual([{ events: [] }]);
  });

  it("after resuming, the seat is waited for with the move clock again", () => {
    const world = withCidAway();
    world.table.resumeControl("cid");

    toTurnOf(world, "cid");
    const turn = turnOf(world)!;
    world.clock.advance(MOVE_CLOCK);

    expect(turnOf(world)).toEqual(turn);
    expect(act(world, "cid")).toBe(true);
  });

  it("resuming while the autopilot is about to move leaves the move to the player, on the turn's own clock", () => {
    const world = withCidAway();
    const cidSeat = seatOf(world, "cid").seat;
    playWith(world, FOUR.filter((userId) => userId !== "cid"), () => turnOf(world)?.seat === cidSeat);
    const turn = turnOf(world)!;
    // The turn's clock started when it opened, though nobody was shown it then.
    const deadlineAt = world.clock.now() + MOVE_CLOCK;
    expect(world.table.publicView().game).not.toHaveProperty("deadlineAt");
    expect(world.table.seatView("cid")!.game).not.toHaveProperty("deadlineAt");
    world.clock.advance(100);

    const resumedAt = world.updates.length;
    world.table.resumeControl("cid");
    expect(world.table.publicView().game.deadlineAt).toBe(deadlineAt);
    expect(world.table.seatView("cid")!.game.deadlineAt).toBe(deadlineAt);
    expect(world.table.seatView("ann")!.game.deadlineAt).toBe(deadlineAt);
    world.clock.advance(PACE.botPaceMs);

    expect(turnOf(world)).toEqual(turn);
    expect(world.updates.slice(resumedAt)).toEqual([{ events: [] }]);
    expect(world.clock.pendingTimers()).toBe(1);
    expect(world.table.publicView().game.deadlineAt).toBe(deadlineAt);
    world.clock.advance(deadlineAt - world.clock.now());
    expect(turnOf(world)).toEqual(turn);
    const from = world.updates.length;
    world.clock.advance(1);
    expect(typesOf(world, from)[0]).toBe("TURN_TIMEOUT");
    expect(controlOf(world, "cid")).toBe("player");
  });

  it("a valid command returns control: the player's move is the one that is made", () => {
    const world = withCidAway();
    const cidSeat = seatOf(world, "cid").seat;
    playWith(world, FOUR.filter((userId) => userId !== "cid"), () => turnOf(world)?.seat === cidSeat);
    const before = world.table.seatView("cid")!.you.hand.length;

    expect(act(world, "cid")).toBe(true);

    expect(controlOf(world, "cid")).toBe("player");
    expect(world.table.seatView("cid")!.you.hand).toHaveLength(before - 1);
    world.clock.advance(PACE.botPaceMs);
    expect(turnOf(world)?.seat).not.toBe(cidSeat);
  });

  it("resuming a seat that already has control says so to nobody", () => {
    const world = started();
    const before = sightOf(world);

    expect(world.table.resumeControl("ann")).toEqual({ ok: true });

    expect(sightOf(world)).toBe(before);
  });

  it("resuming forgets a timeout: the next one alone does not hand the seat over", () => {
    const world = started();
    toTurnOf(world, "cid");
    world.clock.advance(TIMED_OUT);
    world.table.resumeControl("cid");
    toTurnOf(world, "cid");

    world.clock.advance(TIMED_OUT);

    expect(controlOf(world, "cid")).toBe("player");
  });
});

describe("commands that change nothing", () => {
  /** cid on autopilot, and the turn open for ann. */
  function annToMoveCidAway(): World {
    const world = started();
    toTurnOf(world, "cid");
    world.clock.advance(TIMED_OUT);
    toTurnOf(world, "cid");
    world.clock.advance(TIMED_OUT);
    playWith(world, ["ben", "dan"], () => turnOf(world)?.seat === seatOf(world, "ann").seat);
    return world;
  }

  it("an out-of-turn command is refused, changes nothing and does not return control", () => {
    const world = annToMoveCidAway();
    const turnId = turnOf(world)!.turnId;
    const tile = world.table.seatView("cid")!.you.hand[0]!;
    const before = sightOf(world);

    const outcome = world.table.command("cid", { type: "move", requestId: "r1", turnId, tile, declaredNumber: tile.side1 });

    expect(outcome).toEqual({ ok: false, reason: "rejected", code: "wrong_player" });
    expect(sightOf(world)).toBe(before);
    expect(controlOf(world, "cid")).toBe("autopilot");
  });

  it("a command for a turn that is over is refused and changes nothing", () => {
    const world = annToMoveCidAway();
    const before = sightOf(world);

    const outcome = world.table.command("ann", { type: "bid", requestId: "r1", turnId: "0.0.0", bid: 1 });

    expect(outcome).toEqual({ ok: false, reason: "rejected", code: "turn_id_mismatch" });
    expect(sightOf(world)).toBe(before);
  });

  it("an illegal move in one's own turn is refused, changes nothing and leaves the clock running", () => {
    const world = annToMoveCidAway();
    const turn = turnOf(world)!;
    const notMine = world.table.seatView("ben")!.you.hand[0]!;
    const before = sightOf(world);

    const outcome = world.table.command("ann", { type: "move", requestId: "r1", turnId: turn.turnId, tile: notMine });

    expect(outcome.ok).toBe(false);
    expect(sightOf(world)).toBe(before);
    const from = world.updates.length;
    world.clock.advance(world.table.publicView().game.deadlineAt! + 1 - world.clock.now());
    expect(typesOf(world, from)[0]).toBe("TURN_TIMEOUT");
  });

  it("a refused command does not count as the player's own move between two timeouts", () => {
    const world = started();
    toTurnOf(world, "cid");
    world.clock.advance(TIMED_OUT);
    toTurnOf(world, "cid");
    const turn = turnOf(world)!;

    world.table.command("cid", { type: "bid", requestId: "r1", turnId: turn.turnId, bid: 99 });
    world.table.command("cid", { type: "move", requestId: "r2", turnId: "stale", tile: { side1: 0, side2: 0 } });
    world.clock.advance(TIMED_OUT);

    expect(controlOf(world, "cid")).toBe("autopilot");
  });

  it("a request id that looks like one of the server's own is still the person's own request", () => {
    const world = annToMoveCidAway();
    const cidPlayer = String(seatOf(world, "cid").seat + 1);
    const madeForCid = (): number =>
      eventsOf(world).filter(
        (event) => (event.type === "MOVE_ACCEPTED" || event.type === "BID_ACCEPTED") && event.playerId === cidPlayer
      ).length;
    // Two of cid's actions were made by the clock; let the autopilot make three more.
    playWith(world, ["ann", "ben", "dan"], () => madeForCid() === 5);
    world.table.resumeControl("cid");
    toTurnOf(world, "cid");
    const turnId = turnOf(world)!.turnId;
    const notMine = world.table.seatView("ann")!.you.hand[0]!;

    // The director numbers its own requests "dir-<n>:bot-bid" / "dir-<n>:bot-move", and it made some for cid's seat.
    const answers = Array.from({ length: 300 }, (_, n) => n + 1).flatMap((n) =>
      ["bot-bid", "bot-move"].map((label) =>
        world.table.command("cid", { type: "move", requestId: `dir-${n}:${label}`, turnId, tile: notMine }).ok
      )
    );

    expect(typesOf(world).filter((type) => type === "TURN_TIMEOUT")).toHaveLength(2);
    expect(answers.filter((ok) => ok)).toEqual([]);
  });

  it("the same request sent twice is made once: the copy is accepted and changes nothing", () => {
    const world = started();
    const turn = turnOf(world)!;
    const userId = userAt(world, turn.seat)!;
    const command = { type: "bid", requestId: "once", turnId: turn.turnId, bid: 2 } as const;
    expect(world.table.command(userId, command)).toEqual({ ok: true });
    world.clock.advance(100);
    const before = sightOf(world);

    expect(world.table.command(userId, command)).toEqual({ ok: true });

    expect(sightOf(world)).toBe(before);
    expect(typesOf(world).filter((type) => type === "BID_ACCEPTED")).toHaveLength(1);
  });

  it("a copy of an old request does not return control from the autopilot", () => {
    const world = started();
    toTurnOf(world, "cid");
    const command = { type: "bid", requestId: "once", turnId: turnOf(world)!.turnId, bid: 2 } as const;
    expect(world.table.command("cid", command)).toEqual({ ok: true });
    toTurnOf(world, "cid");
    world.clock.advance(TIMED_OUT);
    toTurnOf(world, "cid");
    world.clock.advance(TIMED_OUT);
    expect(controlOf(world, "cid")).toBe("autopilot");

    expect(world.table.command("cid", command)).toEqual({ ok: true });

    expect(controlOf(world, "cid")).toBe("autopilot");
  });
});

describe("an account that is not at the table", () => {
  it("is refused whatever it sends, and nothing changes", () => {
    const world = started();
    const turn = turnOf(world)!;
    const before = sightOf(world);

    expect(world.table.command("eve", { type: "bid", requestId: "r1", turnId: turn.turnId, bid: 1 })).toEqual({
      ok: false,
      reason: "not_seated"
    });
    expect(world.table.resumeControl("eve")).toEqual({ ok: false, reason: "not_seated" });
    expect(world.table.setPresence("eve", "online")).toEqual({ ok: false, reason: "not_seated" });
    expect(world.table.seatView("eve")).toBeUndefined();

    expect(sightOf(world)).toBe(before);
  });

  it("a bot's seat has no account: nobody can command it", () => {
    const world = started({ people: ["ann", "ben", "cid", null] });

    for (const name of ["", "bot", "null", "undefined", "4", "filler"]) {
      expect(world.table.resumeControl(name)).toEqual({ ok: false, reason: "not_seated" });
      expect(world.table.seatView(name)).toBeUndefined();
    }
  });
});

describe("presence: whether the account is connected", () => {
  it("is shown to the table and told as an update", () => {
    const world = started();
    const updates = world.updates.length;

    expect(world.table.setPresence("ben", "online")).toEqual({ ok: true });

    expect(seatOf(world, "ben").presence).toBe("online");
    expect(FOUR.filter((userId) => seatOf(world, userId).presence === "online")).toEqual(["ben"]);
    expect(world.updates.slice(updates)).toEqual([{ events: [] }]);
  });

  it("saying what is already known tells nobody", () => {
    const world = started();
    world.table.setPresence("ben", "online");
    const before = sightOf(world);

    world.table.setPresence("ben", "online");
    world.table.setPresence("ann", "offline");

    expect(sightOf(world)).toBe(before);
  });

  it("going offline in one's own turn changes nothing in play: the clock runs on and makes the move", () => {
    const world = started();
    const turn = turnOf(world)!;
    const userId = userAt(world, turn.seat)!;
    world.table.setPresence(userId, "online");
    const deadlineAt = world.table.publicView().game.deadlineAt;

    world.table.setPresence(userId, "offline");

    expect(turnOf(world)).toEqual(turn);
    expect(world.table.publicView().game.deadlineAt).toBe(deadlineAt);
    expect(controlOf(world, userId)).toBe("player");
    world.clock.advance(MOVE_CLOCK);
    expect(turnOf(world)).toEqual(turn);
    world.clock.advance(1);
    expect(typesOf(world).slice(-2)).toEqual(["TURN_TIMEOUT", "BID_ACCEPTED"]);
  });

  it("an offline account that still moves in time keeps control; coming online does not return it", () => {
    const world = started();
    toTurnOf(world, "cid");
    world.clock.advance(TIMED_OUT);
    toTurnOf(world, "cid");
    expect(act(world, "cid")).toBe(true);
    expect(controlOf(world, "cid")).toBe("player");
    expect(seatOf(world, "cid").presence).toBe("offline");

    toTurnOf(world, "cid");
    world.clock.advance(TIMED_OUT);
    toTurnOf(world, "cid");
    world.clock.advance(TIMED_OUT);
    world.table.setPresence("cid", "online");

    expect(controlOf(world, "cid")).toBe("autopilot");
  });

  it("a match plays out the same whoever is online: presence never reaches the game", () => {
    const quiet = openTable();
    const noisy = openTable();
    quiet.table.start();
    noisy.table.start();
    let flips = 0;
    const flip = (): void => {
      const userId = FOUR[flips % 4]!;
      noisy.table.setPresence(userId, flips % 3 === 0 ? "offline" : "online");
      flips += 1;
    };

    playWith(quiet, ["ann", "ben"], () => quiet.table.state() === "complete");
    playWith(noisy, ["ann", "ben"], () => {
      flip();
      return noisy.table.state() === "complete";
    });

    expect(flips).toBeGreaterThan(100);
    expect(noisy.table.result()).toEqual(quiet.table.result());
    expect(eventsOf(noisy)).toEqual(eventsOf(quiet));
    expect(noisy.clock.now()).toBe(quiet.clock.now());
  });

  it("with all four offline from the first second the table still gives its result", () => {
    const world = openTable();
    FOUR.forEach((userId) => world.table.setPresence(userId, "offline"));
    world.table.start();

    const result = playOut(world);

    expect(result.rounds).toHaveLength(3);
    expect(result.ranking.filter((seat) => seat.kind === "user")).toHaveLength(4);
  });
});

describe("a seat is never given away", () => {
  it("after any number of timeouts the account still holds its seat, sees its hand and can move", () => {
    const world = started();
    playWith(world, ["ann", "ben", "dan"], () => world.table.publicView().game.currentRound === 2 && turnOf(world) !== undefined);

    expect(controlOf(world, "cid")).toBe("autopilot");
    expect(seatOf(world, "cid")).toMatchObject({ kind: "user", userId: "cid", displayName: "CID!" });
    expect(world.table.seatView("cid")!.you.hand.length).toBeGreaterThan(0);
    world.table.resumeControl("cid");
    toTurnOf(world, "cid");
    expect(act(world, "cid")).toBe(true);
    expect(playOutWith(world).seats.map((seat) => seat.kind === "user" && seat.userId)).toEqual([...FOUR]);
  });

  function playOutWith(world: World) {
    playWith(world, [...FOUR], () => world.table.state() === "complete");
    return world.table.result()!;
  }
});
