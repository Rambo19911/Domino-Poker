import { describe, expect, it } from "vitest";

import { tileKey, type DominoTile, type EyedTile } from "../../src";
import { SEATS, type Seat } from "../../src/classic";
import {
  applyCommand,
  createEye,
  createPlayerSnapshot,
  createPublicSnapshot,
  createSeededRng,
  parseEyeSetup,
  replayEvents,
  type EyeSetup,
  type MultiplayerApplyResult,
  type MultiplayerGameState,
  type PlayerSnapshot,
  type PublicSnapshot
} from "../../src/multiplayer";
import { playDominoPoker } from "../lightning/games";
import { create, EYE, playAgain, step, TEAMS, type GameOptions } from "./eyeGames";

/** Crystal Eye in a game: a pressed back in, and out what each of the four, and who only watches, is told. */

const BASE = { gameId: "game-1", requestId: "request" };
const TURN = "turn-1";

/** Seat 0 is to bid, and its turn runs. */
function dealt(options: Parameters<typeof create>[0] = {}): MultiplayerGameState {
  const { nextState } = create({ dealerIndex: 3, eye: EYE, ...options });
  return step(nextState, { ...BASE, type: "START_TURN", turnId: TURN, now: 0 }).nextState;
}

function press(
  state: MultiplayerGameState,
  seat: Seat,
  target: Seat,
  back: number,
  wrong: { readonly turnId?: string; readonly now?: number; readonly playerId?: string } = {}
): MultiplayerApplyResult {
  const { playerId } = state.players[seat]!;
  const { turnId } = state.currentTurn ?? { turnId: TURN };
  return applyCommand(state, { ...BASE, type: "OPEN_EYE", playerId, turnId, now: 0, target, back, ...wrong });
}

/** The state after a press that is allowed. */
function opened(state: MultiplayerGameState, seat: Seat, target: Seat, back: number): MultiplayerGameState {
  const { nextState, errors } = press(state, seat, target, back);
  if (nextState === undefined || errors.length > 0) throw new Error(`refused: ${JSON.stringify(errors)}`);
  return nextState;
}

const viewOf = (state: MultiplayerGameState, seat: Seat): PlayerSnapshot => createPlayerSnapshot(state, state.players[seat]!.playerId);
const lastOpened = (state: MultiplayerGameState): EyedTile => state.eye!.opened.at(-1)!;

/** The same table with these uses, whoever's turn it was. */
const withUses = (state: MultiplayerGameState, ...uses: readonly EyedTile[]): MultiplayerGameState => ({
  ...state,
  eye: { ...state.eye!, opened: uses }
});

const EYE_FIELDS = ["eyed", "eyeTiles", "ownEyed", "ownEye"] as const;

/** Only what the view says of the Eye. */
const eyeOf = (view: PublicSnapshot | PlayerSnapshot): Partial<PlayerSnapshot> =>
  Object.fromEntries(Object.entries(view).filter(([key]) => (EYE_FIELDS as readonly string[]).includes(key)));

/** All that the view says beside the Eye. */
const restOf = (view: PublicSnapshot | PlayerSnapshot): object =>
  Object.fromEntries(Object.entries(view).filter(([key]) => !(EYE_FIELDS as readonly string[]).includes(key)));

/** Every tile face written anywhere in a value. */
function tilesIn(value: unknown): Set<string> {
  const keys = new Set<string>();
  JSON.stringify(value, (_key, held: unknown) => {
    if (typeof held === "object" && held !== null && "side1" in held) keys.add(tileKey(held as DominoTile));
    return held;
  });
  return keys;
}

describe("who is told what of an opened tile", () => {
  const before = dealt();
  const after = opened(before, 0, 2, 3);
  const { tile } = lastOpened(after);

  it("the opener and a team mate see it, the stranger and who watches learn only that one of the seat is open", () => {
    expect(after.coreState.players[2]!.hand).toContainEqual(tile);
    expect(eyeOf(viewOf(after, 0))).toStrictEqual({ eyed: [0, 0, 1, 0], eyeTiles: [{ seat: 2, tile }], ownEye: "spent" });
    expect(eyeOf(viewOf(after, 1))).toStrictEqual({ eyed: [0, 0, 1, 0], eyeTiles: [{ seat: 2, tile }], ownEye: "waiting" });
    for (const view of [viewOf(after, 3), createPublicSnapshot(after)]) {
      expect(eyeOf(view)).toStrictEqual({ eyed: [0, 0, 1, 0] });
      expect(tilesIn(view)).not.toContain(tileKey(tile));
    }
  });

  it("its owner learns which of the own tiles is open", () => {
    expect(eyeOf(viewOf(after, 2))).toStrictEqual({ eyed: [0, 0, 1, 0], ownEyed: [tile], ownEye: "waiting" });
  });

  it("the owner is not told whether a stranger or a mate has it open", () => {
    const mine = after.coreState.players[1]!.hand[0]!;
    const byMate = withUses(after, { round: 1, by: 0, target: 1, tile: mine });
    const byStranger = withUses(after, { round: 1, by: 2, target: 1, tile: mine });
    expect(eyeOf(viewOf(byMate, 1))).toStrictEqual({ eyed: [0, 1, 0, 0], ownEyed: [mine], ownEye: "waiting" });
    expect(viewOf(byMate, 1)).toStrictEqual(viewOf(byStranger, 1));
  });

  it("a stranger is told the same whichever back was pressed and whoever pressed it", () => {
    const states = [0, 1, 2, 3, 4, 5, 6].map((back) => opened(before, 0, 2, back));
    expect(new Set(states.map((state) => tileKey(lastOpened(state).tile))).size).toBe(7);
    const byMate = states.map((state) => withUses(state, { ...lastOpened(state), by: 1 }));
    expect(new Set([...states, ...byMate].map((state) => JSON.stringify(viewOf(state, 3)))).size).toBe(1);
    expect(new Set([...states, ...byMate].map((state) => JSON.stringify(createPublicSnapshot(state)))).size).toBe(1);
  });

  it("until one is used, nobody can tell that somebody else at the table has the Eye", () => {
    const { eye: _eye, ...without } = before;
    expect(createPublicSnapshot(before)).toStrictEqual(createPublicSnapshot(without));
    expect(SEATS.map((seat) => eyeOf(viewOf(before, seat)))).toStrictEqual([{ ownEye: "ready" }, { ownEye: "waiting" }, { ownEye: "waiting" }, {}]);
    for (const seat of SEATS) {
      expect(restOf(viewOf(before, seat))).toStrictEqual(viewOf(without, seat));
    }
  });

  it("a tile two teams have open is one sign and not two", () => {
    const both = withUses(after, lastOpened(after), { round: 1, by: 2, target: 3, tile: after.coreState.players[3]!.hand[1]! }, {
      round: 1,
      by: 1,
      target: 3,
      tile: after.coreState.players[3]!.hand[1]!
    });
    expect(createPublicSnapshot(both).eyed).toEqual([0, 0, 1, 1]);
    expect(viewOf(both, 3).ownEyed).toEqual([after.coreState.players[3]!.hand[1]]);
  });

  it("nothing is told any more once Lightning has turned the tile up, and nothing in the next round", () => {
    const struck = { ...after, lightning: { seed: "s", charges: [], revealed: [{ seat: 2 as const, tile }] } };
    const next = { ...after, coreState: { ...after.coreState, currentRound: 2 } };
    for (const [state, opener] of [[struck, "spent"], [next, "ready"]] as const) {
      expect(eyeOf(createPublicSnapshot(state))).toStrictEqual({});
      expect(SEATS.map((seat) => eyeOf(viewOf(state, seat)))).toStrictEqual([{ ownEye: opener }, { ownEye: "waiting" }, { ownEye: "waiting" }, {}]);
    }
  });
});

describe("how the own Eye stands", () => {
  const ready = dealt();
  const used = opened(ready, 0, 2, 0);
  const inPhase = (state: MultiplayerGameState, phase: "roundEnd" | "gameEnd"): MultiplayerGameState => ({
    ...state,
    coreState: { ...state.coreState, phase },
    currentTurn: undefined
  });

  it("is ready in the own running turn, and waits before it", () => {
    expect(viewOf(create({ dealerIndex: 3, eye: EYE }).nextState!, 0).ownEye).toBe("waiting");
    expect(viewOf(ready, 0).ownEye).toBe("ready");
  });

  it("is spent from the use on, also in the turns of others, and waits again as soon as the round is over", () => {
    const bid = { ...BASE, type: "SUBMIT_BID", playerId: ready.players[0]!.playerId, turnId: TURN, now: 0, bid: 1 } as const;
    expect([used, step(used, bid).nextState].map((state) => viewOf(state, 0).ownEye)).toEqual(["spent", "spent"]);
    expect([inPhase(used, "roundEnd"), inPhase(used, "gameEnd")].map((state) => viewOf(state, 0).ownEye)).toEqual(["waiting", "waiting"]);
  });

  it("waits in the own turn too where no back is left to open", () => {
    const revealed = ([1, 2, 3] as const).flatMap((seat) => ready.coreState.players[seat]!.hand.map((tile) => ({ seat, tile })));
    expect(viewOf({ ...ready, lightning: { seed: "s", charges: [], revealed } }, 0).ownEye).toBe("waiting");
  });

  it("is not there for a seat without the Eye, nor in a game without it", () => {
    expect(viewOf(used, 3)).not.toHaveProperty("ownEye");
    const { eye: _eye, ...without } = ready;
    for (const seat of SEATS) expect(viewOf(without, seat)).not.toHaveProperty("ownEye");
  });
});

describe("the command OPEN_EYE", () => {
  const ready = dealt();

  it("tells no event, takes no number of one, and leaves the turn as it was: the player still bids", () => {
    const { nextState, events, errors } = press(ready, 0, 2, 0);
    expect({ events, errors }).toEqual({ events: [], errors: [] });
    expect({ ...nextState, eye: undefined }).toStrictEqual({ ...ready, eye: undefined });
    const { playerId } = ready.players[0]!;
    const bid = step(nextState, { ...BASE, type: "SUBMIT_BID", playerId, turnId: TURN, now: 0, bid: 1 });
    expect(bid.events.map((event) => event.eventSeq)).toEqual([ready.eventSeq + 1]);
    expect(viewOf(bid.nextState, 1).eyeTiles).toHaveLength(1);
  });

  it("is refused with a reason and changes nothing", () => {
    const turnOf3 = dealt({ dealerIndex: 2 });
    const noTurn = create({ dealerIndex: 3, eye: EYE }).nextState!;
    const { deadlineAt } = ready.currentTurn!;
    const refusals: readonly [string, MultiplayerGameState, MultiplayerApplyResult][] = [
      ["turn_not_started", noTurn, press(noTurn, 0, 2, 0)],
      ["turn_id_mismatch", ready, press(ready, 0, 2, 0, { turnId: "turn-0" })],
      ["invalid_now", ready, press(ready, 0, 2, 0, { now: Number.NaN })],
      ["ACTION_TOO_LATE", ready, press(ready, 0, 2, 0, { now: deadlineAt + 1 })],
      ["wrong_player", ready, press(ready, 1, 2, 0)],
      ["wrong_player", ready, press(ready, 0, 2, 0, { playerId: "nobody" })],
      ["no_eye", turnOf3, press(turnOf3, 3, 2, 0)],
      ["no_such_back", ready, press(ready, 0, 2, 7)],
      ["no_such_back", ready, press(ready, 0, 0, 0)]
    ];
    const used = opened(ready, 0, 2, 0);
    for (const [code, state, result] of [...refusals, ["used", used, press(used, 0, 3, 0)] as const]) {
      expect(result.errors.map((error) => error.code)).toEqual([code]);
      expect(result.errors[0]!.message).not.toContain(EYE.seed);
      expect(result.nextState).toBe(state);
      expect(result.events).toEqual([]);
    }
    expect(press(ready, 0, 2, 0, { now: deadlineAt }).errors).toEqual([]);
  });

  it("needs a game", () => {
    const command = { ...BASE, type: "OPEN_EYE", playerId: "1", turnId: TURN, now: 0, target: 2, back: 0 } as const;
    expect(applyCommand(undefined, command).errors.map((error) => error.code)).toEqual(["game_not_created"]);
  });
});

describe("a game begins with the Eye", () => {
  it("as the teams at the table are named, also when they were kept as text", () => {
    expect(create({ eye: EYE }).nextState!.eye).toEqual({ ...EYE, opened: [] });
    const kept = parseEyeSetup(JSON.parse(JSON.stringify(EYE)));
    expect(kept).toEqual(EYE);
    expect(opened(dealt({ eye: kept }), 0, 2, 3).eye).toEqual(opened(dealt(), 0, 2, 3).eye);
    expect(parseEyeSetup({ ...EYE, opened: [1] })).toStrictEqual(EYE);
    expect(parseEyeSetup(undefined)).toBeUndefined();
  });

  it("not at all where no seat has a team", () => {
    const nobody = { seed: "s", teams: [null, null, null, null] } as const;
    expect(createEye(undefined)).toBeUndefined();
    expect(createEye(nobody)).toBeUndefined();
    expect(create({ eye: nobody }).nextState).not.toHaveProperty("eye");
    expect(createEye({ seed: "s", teams: [null, null, null, 0] })).toEqual({ seed: "s", teams: [null, null, null, 0], opened: [] });
  });

  it("is refused for a bot's seat and for teams that make no sense, without a word of the seed", () => {
    expect(create({ humanSeatIndices: [0, 1, 2], eye: EYE }).errors).toEqual([]);
    expect(create({ humanSeatIndices: [0, 1], eye: EYE }).errors[0]!.message).toBe("Crystal Eye can only belong to a person's seat.");
    const wrong: readonly unknown[] = [
      { seed: "", teams: TEAMS },
      { seed: " ", teams: TEAMS },
      { seed: 7, teams: TEAMS },
      { seed: EYE.seed },
      { seed: EYE.seed, teams: "0011" },
      { seed: EYE.seed, teams: [0, 0, 1] },
      { seed: EYE.seed, teams: [0, 0, 1, null, null] },
      { seed: EYE.seed, teams: [0, 0, 1, undefined] },
      { seed: EYE.seed, teams: [0, 0, 1, Number.NaN] },
      { seed: EYE.seed, teams: [0, 0, 1, "1"] },
      null,
      "eye"
    ];
    for (const eye of wrong) {
      expect(parseEyeSetup(eye)).toBeUndefined();
      const { nextState, errors } = create({ eye: eye as EyeSetup });
      expect(nextState).toBeUndefined();
      expect(errors.map((error) => error.code)).toEqual(["create_game_failed"]);
      expect(errors[0]!.message).toContain("Crystal Eye needs");
      expect(errors[0]!.message).not.toContain(EYE.seed);
    }
  });
});

/**
 * Whole games with Lightning at every seat, in which whoever may opens a back
 * now and then. What each seat has seen is written down here by hand.
 */
describe("in whole games", () => {
  interface Moment {
    readonly state: MultiplayerGameState;
    /** For each seat the tiles it has been shown in this round, by itself or by a mate. */
    readonly seen: readonly ReadonlySet<string>[];
    readonly hasUsed: ReadonlySet<Seat>;
  }

  const isMate = (one: Seat, other: Seat): boolean => TEAMS[one] !== null && TEAMS[one] === TEAMS[other];
  const GAMES = Array.from({ length: 10 }, (_unused, index): GameOptions => ({
    seed: `eye-game-${index}`,
    numberOfRounds: 3,
    lightning: { seed: `lightning-${index}`, seats: SEATS },
    eye: EYE
  }));

  function play(options: GameOptions) {
    const rng = createSeededRng(`eye:${options.seed}`);
    const below = (count: number): number => Math.floor(rng() * count);
    const moments: Moment[] = [];
    let seen: ReadonlySet<string>[] = SEATS.map(() => new Set());
    let hasUsed: ReadonlySet<Seat> = new Set();
    let round = 0;
    const game = playAgain(options, (state) => {
      if (state.coreState.currentRound !== round) {
        round = state.coreState.currentRound;
        seen = SEATS.map(() => new Set());
        hasUsed = new Set();
      }
      moments.push({ state, seen, hasUsed });
      const seat = state.coreState.currentPlayerIndex as Seat;
      const { nextState, errors } = press(state, seat, below(4) as Seat, below(7));
      if (below(3) !== 0 || errors.length > 0) return state;
      const { tile } = lastOpened(nextState!);
      seen = seen.map((keys, other) => (isMate(other as Seat, seat) ? new Set([...keys, tileKey(tile)]) : keys));
      hasUsed = new Set([...hasUsed, seat]);
      moments.push({ state: nextState!, seen, hasUsed });
      return nextState!;
    });
    return { ...game, moments };
  }

  const PLAYED = GAMES.map((options) => ({ options, ...play(options) }));
  const MOMENTS = PLAYED.flatMap(({ moments }) => moments);

  const handOf = ({ state }: Moment, seat: Seat): string[] => state.coreState.players[seat]!.hand.map(tileKey);
  const struckIn = ({ state }: Moment): string[] => state.lightning!.revealed.map(({ tile }) => tileKey(tile));

  it("each view holds, of the tiles in the hands, the own ones, Lightning's and the own team's, and no others", () => {
    let shown = 0;
    for (const moment of MOMENTS) {
      const held = SEATS.flatMap((seat) => handOf(moment, seat));
      const heldIn = (value: unknown): string[] => [...tilesIn(value)].filter((key) => held.includes(key)).sort();
      const struck = struckIn(moment);
      expect(heldIn(createPublicSnapshot(moment.state))).toEqual([...struck].sort());
      for (const seat of SEATS) {
        const team = [...moment.seen[seat]!].filter((key) => held.includes(key));
        const known = new Set([...handOf(moment, seat), ...struck, ...team]);
        const view = viewOf(moment.state, seat);
        expect(heldIn(view)).toEqual([...known].sort());
        const others = team.filter((key) => !struck.includes(key) && !handOf(moment, seat).includes(key));
        expect((view.eyeTiles ?? []).map(({ tile }) => tileKey(tile)).sort()).toEqual(others.sort());
        for (const one of view.eyeTiles ?? []) expect(handOf(moment, one.seat)).toContain(tileKey(one.tile));
        shown += others.length;
      }
    }
    expect(shown).toBeGreaterThan(500);
  });

  it("everybody is told how many tiles of each seat are open, and each owner which", () => {
    let most = 0;
    for (const moment of MOMENTS) {
      const open = new Set(moment.seen.flatMap((keys) => [...keys]));
      const signs = SEATS.map((seat) => handOf(moment, seat).filter((key) => open.has(key) && !struckIn(moment).includes(key)));
      const counts = signs.map((keys) => keys.length);
      const expected = counts.some((count) => count > 0) ? counts : undefined;
      expect(createPublicSnapshot(moment.state).eyed).toEqual(expected);
      for (const seat of SEATS) {
        const view = viewOf(moment.state, seat);
        expect(view.eyed).toEqual(expected);
        expect((view.ownEyed ?? []).map(tileKey).sort()).toEqual([...signs[seat]!].sort());
      }
      most = Math.max(most, ...counts);
    }
    expect(most).toBeGreaterThan(1);
  });

  it("no view names the seed, a team, or who opened; the Eye's fields are all that is new, and none is empty", () => {
    for (const { state } of MOMENTS) {
      const { eye: _eye, ...without } = state;
      const pairs = [
        [createPublicSnapshot(state), createPublicSnapshot(without)] as const,
        ...SEATS.map((seat) => [viewOf(state, seat), viewOf(without, seat)] as const)
      ];
      for (const [view, plain] of pairs) {
        expect(JSON.stringify(view)).not.toMatch(/eye-secret|"(eye|seed|teams|opened|by|target|round)":/);
        expect(restOf(view)).toStrictEqual(plain);
        for (const value of Object.values(eyeOf(view))) {
          expect(value).not.toHaveLength(0);
        }
      }
    }
  });

  it("each seat is told how its own Eye stands, as the rule has it: ready exactly when a press is taken", () => {
    const told = { ready: 0, spent: 0, waiting: 0, none: 0 };
    let restored = 0;
    for (const { state, hasUsed } of MOMENTS) {
      const isOver = state.coreState.phase === "roundEnd" || state.coreState.phase === "gameEnd";
      for (const seat of SEATS) {
        const { ownEye } = viewOf(state, seat);
        const answers = SEATS.map((target) => press(state, seat, target, 0));
        const isTaken = answers.some(({ errors }) => errors.length === 0);
        const isRefusedAsUsed = answers.some(({ errors }) => errors[0]?.code === "used");
        const isSpent = hasUsed.has(seat) && !isOver;
        expect(ownEye === "ready").toBe(isTaken);
        expect(ownEye === "spent").toBe(isSpent);
        expect(ownEye === undefined).toBe(TEAMS[seat] === null);
        if (isRefusedAsUsed) expect(ownEye).toBe("spent");
        if (hasUsed.has(seat) && isOver) restored += 1;
        told[ownEye ?? "none"] += 1;
      }
    }
    expect(Math.min(told.ready, told.spent, told.waiting, told.none)).toBeGreaterThan(300);
    expect(restored).toBeGreaterThan(20);
  });

  it("nobody is told how the Eye of another seat stands, nor that it has one before it is used", () => {
    let hidden = 0;
    for (const { state, hasUsed } of MOMENTS) {
      for (const view of [createPublicSnapshot(state), viewOf(state, 3)]) {
        expect(JSON.stringify(view)).not.toMatch(/"ownEye"|"(waiting|ready|spent)"/);
      }
      /** The same moment, had no seat the Eye but `viewer` and those that have used it in this round. */
      const without = (viewer?: Seat): MultiplayerGameState => {
        const teamOf = (seat: Seat): number | null => (seat === viewer || hasUsed.has(seat) ? TEAMS[seat] : null);
        return { ...state, eye: { ...state.eye!, teams: [teamOf(0), teamOf(1), teamOf(2), teamOf(3)] } };
      };
      expect(createPublicSnapshot(state)).toStrictEqual(createPublicSnapshot(without()));
      for (const seat of SEATS) {
        expect(viewOf(state, seat)).toStrictEqual(viewOf(without(seat), seat));
      }
      hidden += 3 - hasUsed.size;
    }
    expect(hidden).toBeGreaterThan(300);
  });

  it("the backs a page draws are those the rule counts: the hand without what the own view shows of it", () => {
    let withOpenOnes = 0;
    for (const moment of MOMENTS) {
      const { state } = moment;
      const seat = state.coreState.currentPlayerIndex as Seat;
      const view = viewOf(state, seat);
      if (view.ownEye !== "ready") continue;
      for (const target of SEATS.filter((other) => other !== seat)) {
        const open = [...(view.revealed ?? []), ...(view.eyeTiles ?? [])].filter((one) => one.seat === target);
        const backs = view.players[target]!.handCount - open.length;
        const found = Array.from({ length: backs }, (_unused, back) => tileKey(lastOpened(opened(state, seat, target, back)).tile));
        const hidden = handOf(moment, target).filter((key) => !open.some(({ tile }) => tileKey(tile) === key));
        expect(found.sort()).toEqual(hidden.sort());
        expect(press(state, seat, target, backs).errors.map((error) => error.code)).toEqual(["no_such_back"]);
        withOpenOnes += (view.eyeTiles ?? []).some((one) => one.seat === target) ? 1 : 0;
      }
    }
    expect(withOpenOnes).toBeGreaterThan(20);
  });

  it("the events and the course of the game are the same to the byte as without the Eye, and so is its replay", () => {
    for (const { options, events, end } of PLAYED) {
      const { eye: _eye, ...plain } = options;
      const without = playDominoPoker({ humanSeatIndices: [...SEATS], ...plain });
      expect(end.eye!.opened.length).toBeGreaterThan(0);
      expect(JSON.stringify(events)).toBe(JSON.stringify(without.events));
      const { eye: _uses, ...rest } = end;
      expect(rest).toStrictEqual(without.states.at(-1));
      const replayed = replayEvents(events, options.seed, options.numberOfRounds, options.lightning);
      expect(replayed.players.map(({ totalScore }) => totalScore)).toEqual(end.coreState.players.map(({ totalScore }) => totalScore));
    }
  });
});
