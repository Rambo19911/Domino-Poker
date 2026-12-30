import { openTile, tileEquals, tileKey, type DominoTile } from "@domino-poker/core";
import { SEATS, type Seat } from "@domino-poker/core/classic";
import { applyCommand, autoMove, createPlayerSnapshot, type EyeSetup, type MultiplayerCommand, type MultiplayerGameState } from "@domino-poker/core/multiplayer";
import { legalMoves, type PlayerView } from "@domino-poker/engine";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { toTileIndex } from "../../lib/bot/playerView";
import { computeMpHint } from "../../lib/mp/botView";

/** What The Sage goes by in a room where some play with Crystal Eye: what the player at that seat has seen, and no more. */

type Asked = { readonly id: number; readonly view: PlayerView; readonly revealed: readonly { readonly seat: number; readonly tile: number }[] };
type Listener = ((event: { readonly data: unknown }) => void) | null;
const asked: Asked[] = [];
/** Whether The Sage thinks as in the game. Else the first move the rules allow is the answer, and what was asked is all there is to see. */
let isThinking = false;

/** The page's own worker, in this very thread. */
const inside = { onmessage: null as Listener, postMessage: (data: unknown) => Sage.latest!.onmessage?.({ data }) };
class Sage {
  static latest: Sage | null = null;
  onmessage: Listener = null;
  postMessage(data: Asked): void {
    Sage.latest = this;
    asked.push(data);
    if (isThinking) inside.onmessage!({ data });
    else this.onmessage!({ data: { id: data.id, move: legalMoves(data.view.hand, data.view.trick)[0] } });
  }
}

beforeAll(async () => {
  vi.stubGlobal("self", inside);
  vi.stubGlobal("Worker", Sage);
  await import("../../lib/bot/botWorker");
});
afterAll(() => vi.unstubAllGlobals());

const BASE = { gameId: "room", requestId: "r" };
function send(state: MultiplayerGameState | undefined, command: MultiplayerCommand): MultiplayerGameState {
  const { nextState, errors } = applyCommand(state, command);
  if (nextState === undefined || errors.length > 0) throw new Error(JSON.stringify(errors));
  return nextState;
}

/** Seats 0 and 2 are of one team, 1 of another, and 3 plays without the Eye. */
const TEAMS: EyeSetup["teams"] = [0, 1, 0, null];

/** A round in a room, turn by turn, each time before that player acts. What `press` answers takes the place of the state. */
function* turns(seed: string, bids: readonly number[], press: (state: MultiplayerGameState, seat: Seat) => MultiplayerGameState = (state) => state): Generator<{ readonly state: MultiplayerGameState; readonly seat: Seat }> {
  const lightning = { seed: `${seed}:lightning`, seats: [0] } as const;
  let state = send(undefined, { ...BASE, type: "CREATE_GAME", seed, numberOfRounds: 1, humanSeatIndices: [0, 1, 2, 3], lightning, eye: { seed: `${seed}:eye`, teams: TEAMS } });
  for (let turn = 1; state.coreState.phase === "bidding" || state.coreState.phase === "playing"; turn += 1) {
    const turnId = `turn-${turn}`;
    state = send(state, { ...BASE, type: "START_TURN", turnId, now: 0 });
    const seat = state.coreState.currentPlayerIndex as Seat;
    state = press(state, seat);
    yield { state, seat };
    const { playerId, phase } = state.currentTurn!;
    if (phase === "bidding") state = send(state, { ...BASE, type: "SUBMIT_BID", playerId, turnId, now: 0, bid: bids[seat]! });
    else state = send(state, { ...BASE, type: "SUBMIT_MOVE", ...autoMove(state, playerId)!, turnId, now: 0 });
  }
}

/** `seat`, whose turn it is, presses the back of `target` with this number. */
const pressed = (state: MultiplayerGameState, target: Seat, back: number): MultiplayerGameState => {
  const { playerId, turnId } = state.currentTurn!;
  return send(state, { ...BASE, type: "OPEN_EYE", playerId, turnId, now: 0, target, back });
};
/** Which back that tile lies under, for who looks from `seat`. */
function backOf(state: MultiplayerGameState, seat: Seat, target: Seat, tile: DominoTile): number {
  return [0, 1, 2, 3, 4, 5, 6].find((back) => {
    const answer = openTile(state, seat, target, back);
    return answer.ok && tileEquals(answer.opened.tile, tile);
  })!;
}
const adviceFor = async (state: MultiplayerGameState, seat: Seat): Promise<string> => tileKey((await computeMpHint(createPlayerSnapshot(state, String(seat + 1)))).tile);

const NAUGHT: DominoTile = { side1: 0, side2: 0 };

/**
 * The player at seat 0 bid 3 and holds 1-1, the second best of all tiles. A trump was led, and the player after them has the
 * one that beats it: 0-0.
 */
describe("the advice of The Sage", () => {
  const SEED = "sage-108";
  const BIDS = [3, 1, 1, 2];
  const HOLDER = 1;
  const TURN = 9;
  beforeAll(() => void (isThinking = true));
  afterAll(() => void (isThinking = false));

  /** That moment, after `opener` has opened 0-0 as soon as it could: a mate before the first tile, the player just now. */
  function moment(opener: Seat | null): MultiplayerGameState {
    let isOpen = false;
    const open = (state: MultiplayerGameState, seat: Seat): MultiplayerGameState => {
      const isNow = seat === opener && !isOpen && (opener !== 0 || state.coreState.currentTrick.length === 1);
      if (!isNow) return state;
      isOpen = true;
      return pressed(state, HOLDER, backOf(state, seat, HOLDER, NAUGHT));
    };
    const { state, seat } = [...turns(SEED, BIDS, open)][TURN]!;
    expect([seat, state.coreState.isTrumpLead, state.coreState.currentTrick.length]).toEqual([0, true, 1]);
    expect(state.coreState.players[HOLDER]!.hand).toContainEqual(NAUGHT);
    expect(isOpen).toBe(opener !== null);
    return state;
  }

  it("keeps 1-1 from an opened 0-0 that is still to come, and would play it not knowing where 0-0 is", async () => {
    expect(await adviceFor(moment(null), 0)).toBe("1-1");
    expect(await adviceFor(moment(0), 0)).toBe("1-5");
  }, 60_000);

  it("is the same when a mate at the table has opened it", async () => {
    expect(await adviceFor(moment(2), 0)).toBe("1-5");
  }, 60_000);
});

describe("what The Sage is told in a room", () => {
  const nameOf = ({ seat, tile }: { readonly seat: number; readonly tile: DominoTile }): string => `${seat} ${toTileIndex(tile)}`;

  it("is what lies open to that player: Lightning's tiles, and what they or a mate at the table opened, from then on until it is played", async () => {
    const told = { own: 0, byMate: 0, together: 0, lightningOnly: 0 };
    for (let nth = 0; nth < 20; nth += 1) {
      /** Each opens a tile in the first turn they may after so many tiles of the round. */
      const press = (state: MultiplayerGameState, seat: Seat): MultiplayerGameState => {
        const { completedTricks, players } = state.coreState;
        const isTime = TEAMS[seat] !== null && !state.eye!.opened.some(({ by }) => by === seat) && completedTricks.length === (nth + seat) % 4;
        const target = ((seat + 1 + (nth % 3)) % 4) as Seat;
        return isTime && players[target]!.hand.length > 2 ? pressed(state, target, 0) : state;
      };
      for (const { state } of turns(`told-${nth}`, [2, 1, 2, 1], press)) {
        if (state.coreState.phase !== "playing") continue;
        const struck = state.lightning!.revealed;
        const isHidden = ({ target, tile }: { readonly target: Seat; readonly tile: DominoTile }): boolean =>
          state.coreState.players[target]!.hand.some((held) => tileEquals(held, tile)) && !struck.some((one) => tileEquals(one.tile, tile));
        for (const seat of SEATS.filter((one) => state.coreState.players[one]!.hand.length > 0)) {
          asked.length = 0;
          await adviceFor(state, seat);
          const open = state.eye!.opened.filter((one) => TEAMS[seat] !== null && TEAMS[one.by] === TEAMS[seat] && one.target !== seat && isHidden(one));
          const expected = new Set([...struck.map(nameOf), ...open.map(({ target, tile }) => nameOf({ seat: target, tile }))]);
          expect(asked[0]!.revealed.map(({ seat: holder, tile }) => `${holder} ${tile}`).sort()).toEqual([...expected].sort());
          if (open.some(({ by }) => by === seat)) told.own += 1;
          if (open.some(({ by }) => by !== seat)) told.byMate += 1;
          if (open.length > 0 && struck.length > 0) told.together += 1;
          if (open.length === 0 && struck.length > 0 && state.eye!.opened.some(isHidden)) told.lightningOnly += 1;
        }
      }
    }
    for (const [what, times] of Object.entries(told)) expect(times, what).toBeGreaterThan(20);
  }, 30_000);
});
