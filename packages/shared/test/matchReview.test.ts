import { tileKey, type DominoTile } from "@domino-poker/core";
import { applyCommand, autoMove, createPlayerSnapshot, createSeededRng, legalBids, legalMoves, replaySteps, type EyeSetup, type MultiplayerCommand, type MultiplayerEvent, type MultiplayerGameState } from "@domino-poker/core/multiplayer";
import { describe, expect, it } from "vitest";

import { matchReviewSchema, recentReviewsSchema, recentReviewsWithLeagueSchema, reviewDecisions, reviewRounds, reviewSummarySchema, type KeptOpening, type MatchReview, type ReviewDecision, type ReviewRound } from "../src/index.js";

const SEATS = [0, 1, 2, 3] as const;
const LEAVER = 2;
const SEED = "a-secret-no-player-may-learn";

interface Moment {
  readonly before: MultiplayerGameState;
  readonly move: { readonly tile: DominoTile; readonly declaredNumber?: number | undefined };
}

/** Two teams of two, sitting across. */
const TWO_TEAMS: EyeSetup["teams"] = [0, 1, 0, 1];

/**
 * A whole game with moves picked at random, some left to the clock; seat 2 may leave it half way, after `stays` turns. `own`: what each player chose to play.
 * `teams`: who has Crystal Eye, and presses it at some moment of most rounds. The rest of the game is the same whoever has it.
 * `lateness`: how often the clock runs out. Who lets it run out again and again has the autopilot in their seat, until they are back.
 */
function play(index: number, rounds: number, teams?: EyeSetup["teams"], stays = 20, lateness = 0.2) {
  const base = { gameId: "game-1", requestId: "r" };
  const seed = `${SEED}-${index}`;
  const lightning = index % 2 === 0 ? { seed: `${seed}:lightning`, seats: SEATS } : undefined;
  const events: MultiplayerEvent[] = [];
  const own: Moment[][] = [[], [], [], []];
  /** By seat and round: whether the player made the bid. */
  const ownBids: boolean[][] = [[], [], [], []];
  /** The same with what the clock chose for them. What the autopilot chose is only counted. */
  const counted: { readonly moves: Moment[]; readonly bids: boolean[]; byAutopilot: number }[] = SEATS.map(() => ({ moves: [], bids: [], byAutopilot: 0 }));
  const send = (from: MultiplayerGameState | undefined, command: MultiplayerCommand): MultiplayerGameState => {
    const result = applyCommand(from, command);
    if (result.nextState === undefined || result.errors.length > 0) throw new Error(JSON.stringify(result.errors));
    events.push(...result.events);
    return result.nextState;
  };
  const rng = createSeededRng(`moves-${index}`);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(rng() * from.length)]!;
  const pressing = createSeededRng(`presses-${index}`);
  const returning = createSeededRng(`returns-${index}`);
  const opened: KeptOpening[] = [];
  /** By seat: each tile of another that the player's own view came to hold, and when. */
  const shown: Shown[][] = [[], [], [], []];
  const press = (from: MultiplayerGameState, playerId: string, turnId: string): MultiplayerGameState => {
    const target = SEATS[Math.floor(pressing() * 4)]!;
    const { nextState = from, errors } = applyCommand(from, { ...base, type: "OPEN_EYE", playerId, turnId, now: 0, target, back: Math.floor(pressing() * 3) });
    if (errors.length > 0) return from;
    opened.push({ ...nextState.eye!.opened.at(-1)!, afterEvent: nextState.eventSeq });
    for (const seat of SEATS) {
      const [before, after] = [from, nextState].map((one) => createPlayerSnapshot(one, String(seat + 1)).eyeTiles ?? []) as [Shown["tiles"], Shown["tiles"]];
      const { players, completedTricks, currentTrick, currentRound } = from.coreState;
      const tiles = after.filter(({ tile }) => !before.some((one) => tileKey(one.tile) === tileKey(tile)));
      if (tiles.length > 0 && from.players[seat]!.status !== "bot") shown[seat]!.push({ round: currentRound, tiles, after: players[seat]!.bid < 0 ? null : 4 * completedTricks.length + currentTrick.length });
    }
    return nextState;
  };
  let state = send(undefined, { ...base, type: "CREATE_GAME", seed, numberOfRounds: rounds, humanSeatIndices: SEATS, ...(lightning ? { lightning } : {}), ...(teams ? { eye: { seed: `${seed}:eye`, teams } } : {}) });
  for (let turn = 1; state.coreState.phase !== "gameEnd"; turn += 1) {
    if (state.coreState.phase === "roundEnd") {
      state = send(state, { ...base, type: "START_NEXT_ROUND" });
      continue;
    }
    const turnId = `turn-${turn}`;
    state = send(state, { ...base, type: "START_TURN", turnId, now: 0 });
    const { playerId, deadlineAt, phase } = state.currentTurn!;
    // They leave in their own turn: the bot makes that very move.
    if (index % 3 === 0 && turn > stays && playerId === String(LEAVER + 1) && state.players[LEAVER]!.status !== "bot") {
      state = send(state, { ...base, type: "PLAYER_FORFEIT", playerId });
    }
    const { status, autoPlayEnabled } = state.players.find((player) => player.playerId === playerId)!;
    const left = status === "bot";
    // They come back, or take the seat back, and may let the clock run out all the same.
    const isBack = !left && autoPlayEnabled && returning() < 0.4;
    if (isBack) state = send(state, { ...base, type: returning() < 0.5 ? "PLAYER_RESUME" : "DISABLE_AUTO_PLAY", playerId });
    if (teams && !left && pressing() < 0.3) state = press(state, playerId, turnId);
    const isLate = !left && rng() < lateness;
    if (phase === "bidding") ownBids[Number(playerId) - 1]!.push(!left && !isLate);
    const before = state;
    const isByAutopilot = isLate && autoPlayEnabled && !isBack;
    const counts = !left && !isByAutopilot;
    if (isLate) state = send(state, { ...base, type: "TURN_TIMEOUT", turnId, now: deadlineAt + 1 });
    else if (phase === "bidding") state = send(state, { ...base, type: "SUBMIT_BID", playerId, turnId, now: 0, bid: pick(legalBids(state, playerId)) });
    else {
      const move = left ? autoMove(state, playerId)! : pick(legalMoves(state, playerId));
      if (!left) own[Number(playerId) - 1]!.push({ before: state, move });
      state = send(state, { ...base, type: "SUBMIT_MOVE", playerId, turnId, now: 0, tile: move.tile, declaredNumber: move.declaredNumber });
    }
    const count = counted[Number(playerId) - 1]!;
    if (isByAutopilot) count.byAutopilot += 1;
    if (phase === "bidding") count.bids.push(counts);
    else if (counts) count.moves.push({ before, move: lastMove(events) });
  }
  return { steps: replaySteps(events, seed, rounds, lightning), own, ownBids, counted, seed, opened, shown };
}

function lastMove(events: readonly MultiplayerEvent[]): Moment["move"] {
  const { tile, declaredNumber } = events.flatMap((event) => (event.type === "MOVE_ACCEPTED" ? [event] : [])).at(-1)!;
  return { tile, ...(declaredNumber === undefined ? {} : { declaredNumber }) };
}

interface Shown {
  readonly round: number;
  readonly tiles: readonly { readonly seat: number; readonly tile: DominoTile }[];
  readonly after: number | null;
}

/** Every tile face in the JSON of a value, whichever way round it is written. */
const tilesIn = (value: unknown): string[] =>
  [...JSON.stringify(value).matchAll(/"side1":(\d),"side2":(\d)/g)].map(([, side1, side2]) => tileKey({ side1: Number(side1), side2: Number(side2) }));

const DECISION: ReviewDecision = {
  round: 1,
  trick: 1,
  hand: [{ side1: 5, side2: 4 }],
  table: [{ seat: 3, tile: { side1: 5, side2: 2 }, declaredNumber: 5 }],
  bids: [1, 2, 0, 3],
  tricksWon: [0, 0, 0, 0],
  revealed: [{ seat: 1, tile: { side1: 6, side2: 3 } }],
  legal: [{ tile: { side1: 5, side2: 4 } }],
  played: { tile: { side1: 5, side2: 4 } }
};
const ROUND: ReviewRound = { round: 1, ownBid: true, plays: DECISION.table };
const EYE_TILE = { seat: 1 as const, tile: { side1: 6, side2: 3 }, after: null };
const REVIEW: MatchReview = { matchId: "m", rounds: 1, seat: 0, names: ["Marta", "#04217", null, null], decisions: [DECISION] };

describe("a player's own decisions in a finished game", () => {
  it("are what they knew and chose, move by move, in a hundred random games", () => {
    let revealed = 0;
    let chosen = 0;
    for (let index = 0; index < 100; index += 1) {
      const { steps, own } = play(index, 1 + (index % 3));
      for (const seat of SEATS) {
        const decisions = reviewDecisions(steps, String(seat + 1));
        const expected = own[seat]!.map(({ before, move }) => {
          const { coreState, lightning } = before;
          return {
            round: coreState.currentRound,
            trick: coreState.completedTricks.length + 1,
            hand: coreState.players[seat]!.hand,
            table: [...coreState.completedTricks.flat(), ...coreState.currentTrick].map(({ playerIndex, ...play }) => ({ seat: playerIndex, ...play })),
            bids: coreState.players.map(({ bid }) => bid),
            tricksWon: coreState.players.map(({ tricksWon }) => tricksWon),
            revealed: lightning?.revealed ?? [],
            legal: legalMoves(before, String(seat + 1)),
            played: move
          };
        });
        expect(decisions).toEqual(expected);
        matchReviewSchema.parse({ ...REVIEW, decisions });
        chosen += decisions.length;
        revealed += decisions.filter((decision) => decision.revealed.length > 0).length;
      }
    }
    expect(chosen).toBeGreaterThan(3_000);
    expect(revealed).toBeGreaterThan(100);
  }, 20_000);

  it("hold no tile the player could not know at that moment, and nothing of the seed", () => {
    for (let index = 0; index < 40; index += 1) {
      const { steps, own, seed } = play(index, 2);
      for (const seat of SEATS) {
        const decisions = reviewDecisions(steps, String(seat + 1));
        expect(JSON.stringify(decisions)).not.toContain(SEED);
        expect(JSON.stringify(decisions)).not.toContain(seed);
        decisions.forEach((decision, nth) => {
          const { coreState, lightning } = own[seat]![nth]!.before;
          const shown = new Set((lightning?.revealed ?? []).map(({ tile }) => tileKey(tile)));
          const hidden = coreState.players.flatMap(({ hand }, other) => (other === seat ? [] : hand.map(tileKey).filter((tile) => !shown.has(tile))));
          expect(tilesIn(decision).filter((tile) => hidden.includes(tile))).toEqual([]);
        });
      }
    }
  });

  it("stop where the player left, though a bot played on in their seat", () => {
    const { steps, own } = play(0, 3);
    const left = steps.findIndex(({ event }) => event?.type === "PLAYER_LEFT");
    const after = steps.slice(left).filter(({ event }) => event?.type === "MOVE_ACCEPTED" && event.playerId === String(LEAVER + 1));
    expect(after.length).toBeGreaterThan(5);
    expect(reviewDecisions(steps, String(LEAVER + 1))).toHaveLength(own[LEAVER]!.length);
  });
});

describe("the rounds of a finished game", () => {
  it("are told whole, with who made the bid, for as long as the player was there", () => {
    let late = 0;
    for (let index = 0; index < 30; index += 1) {
      const count = 1 + (index % 3);
      const { steps, ownBids } = play(index, count);
      const left = steps.find(({ event }) => event?.type === "PLAYER_LEFT")?.state.currentRound;
      for (const seat of SEATS) {
        const rounds = reviewRounds(steps, String(seat + 1)).filter(({ plays }) => plays.length === 28);
        expect(rounds.map(({ round }) => round)).toEqual(Array.from({ length: seat === LEAVER && left !== undefined ? left - 1 : count }, (_none, nth) => nth + 1));
        expect(rounds.map(({ ownBid }) => ownBid)).toEqual(ownBids[seat]!.slice(0, rounds.length));
        late += rounds.filter(({ ownBid }) => !ownBid).length;
        for (const { plays } of rounds) expect(new Set(plays.map(({ tile }) => tileKey(tile))).size).toBe(28);
        // Each decision lies in its round where it was made.
        for (const { round, table, played } of reviewDecisions(steps, String(seat + 1))) {
          const whole = rounds.find((one) => one.round === round);
          if (whole !== undefined) expect(whole.plays.slice(0, table.length + 1)).toEqual([...table, { seat, ...played }]);
        }
        matchReviewSchema.parse({ ...REVIEW, playedRounds: rounds });
      }
    }
    expect(late).toBeGreaterThan(10);
  }, 20_000);

  it("tell of the round the player left who made the bid too, and its tiles up to the last one they chose", () => {
    const made = { byPlayer: 0, byClock: 0 };
    for (let index = 0; index < 90; index += 3) {
      const { steps, own, ownBids } = play(index, 3, undefined, [20, 40, 60][(index / 3) % 3]);
      const left = steps.find(({ event }) => event?.type === "PLAYER_LEFT")!.state.currentRound;
      const last = reviewDecisions(steps, String(LEAVER + 1)).at(-1)!;
      const played = reviewRounds(steps, String(LEAVER + 1));
      if (!own[LEAVER]!.some(({ before }) => before.coreState.currentRound === left)) {
        expect(played.map(({ round }) => round)).not.toContain(left);
        continue;
      }
      const ownBid = ownBids[LEAVER]![left - 1]!;
      expect(played).toHaveLength(left);
      expect(played.at(-1)).toEqual({ round: left, ownBid, plays: [...last.table, { seat: LEAVER, ...last.played }] });
      made[ownBid ? "byPlayer" : "byClock"] += 1;
      matchReviewSchema.parse({ ...REVIEW, playedRounds: played });
    }
    expect(made.byPlayer).toBeGreaterThan(10);
    expect(made.byClock).toBeGreaterThan(2);
  }, 20_000);
});

describe("a finished game with what the clock chose for the player", () => {
  const CLOCK_TOO = { clockToo: true };

  it("has those bids and tiles beside the player's own, and never one of the autopilot or of a bot", () => {
    const told = { own: 0, all: 0, byAutopilot: 0 };
    for (let index = 0; index < 60; index += 1) {
      const { steps, own, counted } = play(index, 1 + (index % 3), undefined, 40, 0.5);
      for (const seat of SEATS) {
        const { moves, bids, byAutopilot } = counted[seat]!;
        const decisions = reviewDecisions(steps, String(seat + 1), undefined, CLOCK_TOO);
        expect(decisions.map(({ round, trick, hand, played }) => ({ round, trick, hand, played }))).toEqual(
          moves.map(({ before: { coreState }, move }) => ({ round: coreState.currentRound, trick: coreState.completedTricks.length + 1, hand: coreState.players[seat]!.hand, played: move }))
        );
        const rounds = reviewRounds(steps, String(seat + 1), undefined, CLOCK_TOO);
        expect(rounds.map(({ ownBid }) => ownBid)).toEqual(bids.slice(0, rounds.length));
        matchReviewSchema.parse({ ...REVIEW, rounds: 3, decisions, playedRounds: rounds });
        told.own += own[seat]!.length;
        told.all += decisions.length;
        told.byAutopilot += byAutopilot;
      }
    }
    expect(told.all - told.own).toBeGreaterThan(500);
    expect(told.byAutopilot).toBeGreaterThan(100);
  }, 20_000);

  it("tells of the round the player left up to the last tile that they or the clock chose", () => {
    let byClock = 0;
    for (let index = 0; index < 90; index += 3) {
      const { steps } = play(index, 3, undefined, [20, 40, 60][(index / 3) % 3]);
      const last = reviewDecisions(steps, String(LEAVER + 1), undefined, CLOCK_TOO).at(-1)!;
      const round = reviewRounds(steps, String(LEAVER + 1), undefined, CLOCK_TOO).find((one) => one.round === last.round)!;
      if (round.plays.length === 28) continue;
      expect(round.plays).toEqual([...last.table, { seat: LEAVER, ...last.played }]);
      const own = reviewDecisions(steps, String(LEAVER + 1)).at(-1);
      if (own?.round !== last.round || own.trick !== last.trick) byClock += 1;
    }
    expect(byClock).toBeGreaterThan(2);
  }, 20_000);
});

describe("a game with Crystal Eye", () => {
  const GAMES = Array.from({ length: 60 }, (_none, index) => ({ index, rounds: 1 + (index % 3), teams: ([TWO_TEAMS, [0, 0, null, null], [null, 0, null, 0]] as const)[index % 3]! }));

  it("lists with each choice what the player's own view held then: what Lightning turned up first, then what their team had opened", () => {
    let seen = 0;
    for (const { index, rounds, teams } of GAMES) {
      const { steps, own, opened } = play(index, rounds, teams);
      for (const seat of SEATS) {
        const expected = own[seat]!.map(({ before }) => [...(before.lightning?.revealed ?? []), ...(createPlayerSnapshot(before, String(seat + 1)).eyeTiles ?? [])]);
        const decisions = reviewDecisions(steps, String(seat + 1), { teams, opened });
        expect(decisions.map(({ revealed }) => revealed)).toEqual(expected);
        matchReviewSchema.parse({ ...REVIEW, decisions });
        // All the rest is the review of a game in which nobody opened anything.
        const plain = reviewDecisions(steps, String(seat + 1));
        expect(decisions.map((one, nth) => ({ ...one, revealed: plain[nth]!.revealed }))).toEqual(plain);
        seen += decisions.filter(({ revealed }, nth) => revealed.length > plain[nth]!.revealed.length).length;
      }
    }
    expect(seen).toBeGreaterThan(200);
  }, 20_000);

  it("tells with each round which tiles those were and when the player first saw them, before their bid too, and nothing where there were none", () => {
    const told = { beforeBid: 0, afterBid: 0, later: 0, none: 0 };
    for (const { index, rounds, teams } of GAMES) {
      const { steps, opened, shown } = play(index, rounds, teams);
      for (const seat of SEATS) {
        const played = reviewRounds(steps, String(seat + 1), { teams, opened });
        const plain = reviewRounds(steps, String(seat + 1));
        played.forEach(({ eyeTiles, ...round }: ReviewRound, nth) => {
          expect(round).toEqual(plain[nth]);
          const expected = shown[seat]!.filter((one) => one.round === round.round).flatMap(({ tiles, after }) => tiles.map((tile) => ({ ...tile, after })));
          expect(eyeTiles).toEqual(expected.length === 0 ? undefined : expected);
          if (eyeTiles === undefined) expect(Object.keys(played[nth]!)).not.toContain("eyeTiles");
          for (const { after } of eyeTiles ?? []) told[after === null ? "beforeBid" : after === 0 ? "afterBid" : "later"] += 1;
          if (eyeTiles === undefined) told.none += 1;
        });
        matchReviewSchema.parse({ ...REVIEW, playedRounds: played });
      }
    }
    for (const times of Object.values(told)) expect(times).toBeGreaterThan(10);
  }, 20_000);

  it("is for a player of no team, and of one that opened nothing, the same to the letter as a game without it", () => {
    for (const { index, rounds } of GAMES.slice(0, 20)) {
      const { steps, opened } = play(index, rounds, [0, null, 0, null]);
      expect(opened.length).toBeGreaterThan(0);
      for (const stranger of ["2", "4"]) {
        const eye = { teams: [0, null, 0, 1], opened } as const;
        expect(JSON.stringify([reviewDecisions(steps, stranger, eye), reviewRounds(steps, stranger, eye)])).toBe(JSON.stringify([reviewDecisions(steps, stranger), reviewRounds(steps, stranger)]));
      }
    }
  });
});

describe("the review of a game", () => {
  it("refuses whatever it does not name, however deep", () => {
    expect(matchReviewSchema.parse(REVIEW)).toEqual(REVIEW);
    const withEye = { ...REVIEW, playedRounds: [{ ...ROUND, eyeTiles: [EYE_TILE, { ...EYE_TILE, after: 0 }] }] };
    expect(matchReviewSchema.parse(withEye)).toEqual(withEye);
    const wrong: unknown[] = [
      { ...REVIEW, seed: "s" },
      { ...REVIEW, decisions: [{ ...DECISION, hands: [] }] },
      { ...REVIEW, decisions: [{ ...DECISION, table: [{ ...DECISION.table[0], playerId: "u1" }] }] },
      { ...REVIEW, decisions: [{ ...DECISION, revealed: [{ ...DECISION.revealed[0], from: 2 }] }] },
      { ...REVIEW, decisions: [{ ...DECISION, played: { ...DECISION.played, charged: true } }] },
      { ...REVIEW, decisions: [{ ...DECISION, hand: [{ side1: 7, side2: 0 }] }] },
      { ...REVIEW, names: ["Marta"] },
      { ...REVIEW, playedRounds: [{ ...ROUND, eyeTiles: [] }] },
      { ...REVIEW, playedRounds: [{ ...ROUND, eyeTiles: [{ ...EYE_TILE, by: 2 }] }] },
      { ...REVIEW, playedRounds: [{ ...ROUND, eyeTiles: [{ ...EYE_TILE, after: 28 }] }] },
      { ...REVIEW, playedRounds: [{ ...ROUND, eyeTiles: [{ seat: 1, tile: EYE_TILE.tile }] }] }
    ];
    expect(wrong.map((review) => matchReviewSchema.safeParse(review).success)).toEqual(wrong.map(() => false));
  });

  it("is listed by its place, its length and when it ended, and by nothing else", () => {
    const summary = { matchId: "m", finishedAt: 5, rounds: 7, placement: 2 };
    expect(reviewSummarySchema.parse(summary)).toEqual(summary);
    expect([{ ...summary, userId: "u1" }, { ...summary, placement: 5 }, { ...summary, placement: 0 }].map((one) => reviewSummarySchema.safeParse(one).success)).toEqual([false, false, false]);
  });
});

describe("the list of the latest games with those of the league", () => {
  const room = { matchId: "m1", finishedAt: 1, rounds: 7, placement: 4 };
  const ofLeague = { day: "20261230", finishedAt: 2, rounds: 7, points: -12, isDayOver: true };

  it("holds them apart, with their points; a page from before the league refuses such a list, so it is sent only to who asks", () => {
    const list = { games: [room], league: [ofLeague] };
    expect(recentReviewsWithLeagueSchema.parse(list)).toEqual(list);
    expect(recentReviewsSchema.safeParse(list).success).toBe(false);
    expect(recentReviewsSchema.safeParse({ games: [ofLeague] }).success).toBe(false);
  });

  it("is read from a server that does not know the question", () => {
    expect(recentReviewsWithLeagueSchema.parse({ games: [room] })).toEqual({ games: [room], league: [] });
  });

  it("lets nothing else of such a game through", () => {
    for (const more of [{ dealers: [0] }, { seed: "s" }, { placement: 1 }, { day: "2026-12-30" }, { day: "202612301" }]) {
      expect(recentReviewsWithLeagueSchema.safeParse({ games: [], league: [{ ...ofLeague, ...more }] }).success, JSON.stringify(more)).toBe(false);
    }
  });
});
