import { describe, expect, it } from "vitest";

import { tileKey, type DominoTile, type GameState, type LightningSetup } from "../../src";
import {
  applyCommand,
  createPlayerSnapshot,
  createPublicSnapshot,
  getInvariantViolations,
  replayEvents,
  type MultiplayerEvent,
  type MultiplayerGameState
} from "../../src/multiplayer";
import { playDominoPoker } from "./games";

const SEED = "lightning-secret";
const ALL: LightningSetup = { seed: SEED, seats: [0, 1, 2, 3] };
const HUMANS = [0, 1, 2, 3];
const GAMES = Array.from({ length: 25 }, (_unused, index) => `game-${index}`);

function play(seed: string, lightning: LightningSetup = ALL, numberOfRounds = 2) {
  return playDominoPoker({ seed, numberOfRounds, humanSeatIndices: HUMANS, lightning });
}

function chargeOf(state: MultiplayerGameState, seat: number): DominoTile | undefined {
  return state.lightning?.charges.find((charge) => charge.seat === seat)?.tile;
}

/** Every tile face in the JSON of a value, whichever way round it is written. */
function tilesIn(value: unknown): Set<string> {
  const found = JSON.stringify(value).matchAll(/"side1":(\d),"side2":(\d)/g);
  return new Set([...found].map(([, side1, side2]) => tileKey({ side1: Number(side1), side2: Number(side2) })));
}

describe("Lightning in Domino Poker", () => {
  it("strikes when, and only when, a charged tile is played, right after the move", () => {
    let strikes = 0;
    let byTheClock = 0;
    for (const seed of GAMES) {
      const { steps } = play(seed);
      steps.forEach(({ state, events }, index) => {
        const move = events.findIndex((event) => event.type === "MOVE_ACCEPTED");
        const reveals = events.filter((event) => event.type === "TILE_REVEALED");
        const played = events[move];
        if (played?.type !== "MOVE_ACCEPTED") {
          expect(reveals).toEqual([]);
          return;
        }
        const before = steps[index - 1]!.state;
        const seat = before.coreState.currentPlayerIndex;
        const charged = chargeOf(before, seat);
        const shown = new Set(before.lightning!.revealed.map(({ tile }) => tileKey(tile)));
        const hidden = state.coreState.players.flatMap((player, other) =>
          other === seat ? [] : player.hand.map(tileKey).filter((key) => !shown.has(key))
        );
        if (charged === undefined || tileKey(charged) !== tileKey(played.tile) || hidden.length === 0) {
          expect(reveals).toEqual([]);
          return;
        }
        const reveal = events[move + 1];
        if (reveal?.type !== "TILE_REVEALED") throw new Error("no strike right after the charged tile");
        expect(reveals).toEqual([reveal]);
        expect(reveal.seat).toBe(seat);
        expect(hidden).toContain(tileKey(reveal.tile));
        expect(state.coreState.players[reveal.targetSeat]!.hand).toContainEqual(reveal.tile);
        strikes += 1;
        byTheClock += events[0]!.type === "TURN_TIMEOUT" ? 1 : 0;
      });
    }
    expect(strikes).toBeGreaterThan(GAMES.length * 3);
    expect(byTheClock).toBeGreaterThan(0);
  });

  it("gives four owners four strikes in a game, and spends every charge", () => {
    const { events, states } = play("four-owners");
    const reveals = events.filter((event) => event.type === "TILE_REVEALED");
    expect(reveals.map((reveal) => reveal.seat).sort()).toEqual([0, 1, 2, 3]);
    for (const seed of GAMES) {
      expect(play(seed).states.at(-1)!.lightning).toMatchObject({ charges: [], revealed: [] });
    }
    expect(states.at(-1)!.lightning).toMatchObject({ charges: [], revealed: [] });
  });

  it("charges within the rounds the game has, however many they are", () => {
    for (const rounds of [1, 3]) {
      const { steps } = play("rounds", ALL, rounds);
      const roundsCharged = new Set(
        steps.flatMap(({ state }) =>
          HUMANS.some((seat) => chargeOf(state, seat) !== undefined) ? [state.coreState.currentRound] : []
        )
      );
      expect(roundsCharged.size).toBeGreaterThan(0);
      expect(Math.max(...roundsCharged)).toBeLessThanOrEqual(rounds);
      expect(steps.at(-1)!.state.lightning!.charges).toEqual([]);
    }
  });

  it("numbers its events in one row and keeps every state sound", () => {
    const { events, states } = play("sound");
    expect(events.map((event) => event.eventSeq)).toEqual(events.map((_event, index) => index + 1));
    // After the last round there are no tiles left to count, with Lightning or without.
    for (const state of states.filter((state) => state.coreState.phase !== "gameEnd")) {
      expect(getInvariantViolations(state)).toEqual([]);
    }
  });

  it("an unsound state is told by the invariants: a revealed tile nobody holds", () => {
    const { states } = play("sound");
    const state = states.find(({ lightning }) => lightning!.revealed.length > 0)!;
    const { seat, tile } = state.lightning!.revealed[0]!;
    const elsewhere = { seat: ((seat + 1) % 4) as typeof seat, tile };
    const broken = { ...state, lightning: { ...state.lightning!, revealed: [elsewhere] } };
    expect(getInvariantViolations(broken)).toEqual([`a revealed tile of seat ${elsewhere.seat} is not in its hand.`]);
  });

  it("stays with the seat of a player who left", () => {
    const start = play("leaver", { seed: SEED, seats: [2] }, 1).states[0]!;
    const { playerId } = start.players[2]!;
    const left = applyCommand(start, { type: "PLAYER_FORFEIT", gameId: "game-1", requestId: "r", playerId }).nextState!;
    expect(left.players[2]!.status).toBe("bot");
    expect(chargeOf(left, 2)).toEqual(chargeOf(start, 2));
    expect(chargeOf(left, 2)).toBeDefined();
  });

  it("is refused for a bot's seat and for owners that make no sense, without a word of the seed", () => {
    const create = (lightning: unknown) =>
      applyCommand(undefined, {
        type: "CREATE_GAME",
        gameId: "game-1",
        requestId: "r",
        seed: "s",
        humanSeatIndices: [0, 1],
        lightning: lightning as LightningSetup
      });
    expect(create({ seed: SEED, seats: [0, 1] }).errors).toEqual([]);
    for (const wrong of [{ seed: SEED, seats: [2] }, { seed: SEED, seats: [7] }, { seed: "", seats: [0] }]) {
      const { nextState, errors } = create(wrong);
      expect(nextState).toBeUndefined();
      expect(errors.map((error) => error.code)).toEqual(["create_game_failed"]);
      expect(JSON.stringify(errors)).not.toContain(SEED);
    }
  });
});

describe("a replay with Lightning", () => {
  const { events, states } = play("replayed");
  const score = (state: GameState) => state.players.map(({ id, totalScore }) => ({ id, totalScore }));

  it("strikes the same tiles again, so the recorded events fit", () => {
    const replayed = replayEvents(events, "replayed", 2, ALL);
    expect(replayed.phase).toBe("gameEnd");
    expect(score(replayed)).toEqual(score(states.at(-1)!.coreState));
    expect(play("replayed").events).toEqual(events);
  });

  it("stops where the owners, the seed or a recorded strike differ", () => {
    const mismatch = "Replay reveal mismatch at eventSeq";
    expect(() => replayEvents(events, "replayed", 2)).toThrow(mismatch);
    expect(() => replayEvents(events, "replayed", 2, { seed: SEED, seats: [0] })).toThrow(mismatch);
    expect(() => replayEvents(events, "replayed", 2, { ...ALL, seed: "another" })).toThrow(mismatch);
    const first = events.find((event) => event.type === "TILE_REVEALED")!;
    const other = events.find((event) => event.type === "MOVE_ACCEPTED" && tileKey(event.tile) !== tileKey(first.tile));
    for (const wrong of [
      { seat: (first.seat + 1) % 4 },
      { targetSeat: (first.targetSeat + 1) % 4 },
      { tile: other?.type === "MOVE_ACCEPTED" ? other.tile : undefined }
    ]) {
      const forged = events.map((event) => (event === first ? { ...event, ...wrong } : event) as MultiplayerEvent);
      expect(() => replayEvents(forged, "replayed", 2, ALL)).toThrow(`${mismatch} ${first.eventSeq}.`);
    }
    const silent = events
      .filter((event) => event.type !== "TILE_REVEALED")
      .map((event, index): MultiplayerEvent => ({ ...event, eventSeq: index + 1 }));
    expect(() => replayEvents(silent, "replayed", 2, ALL)).toThrow(mismatch);
    expect(replayEvents(silent, "replayed", 2).phase).toBe("gameEnd");
  });
});

describe("what a screen is told of Lightning in Domino Poker", () => {
  it("shows the revealed tiles to everyone and a charged tile to its owner alone", () => {
    let secretsWatched = 0;
    for (const seed of GAMES.slice(0, 8)) {
      for (const { state, events } of play(seed).steps) {
        const open = createPublicSnapshot(state);
        const { revealed } = state.lightning!;
        expect(open.revealed ?? []).toEqual(revealed);
        expect(open).not.toHaveProperty("chargedTile");
        const views = state.players.map((player) => createPlayerSnapshot(state, player.playerId));
        views.forEach((view, seat) => {
          expect(view.revealed).toEqual(open.revealed);
          expect(view.chargedTile).toEqual(chargeOf(state, seat));
        });

        for (const told of [open, ...views, events]) {
          expect(JSON.stringify(told)).not.toMatch(new RegExp(`${SEED}|fromRound|charges|"lightning"`));
        }
        const shown = new Set(revealed.map(({ tile }) => tileKey(tile)));
        for (const { seat, tile } of state.lightning!.charges) {
          if (tile === undefined || shown.has(tileKey(tile))) continue;
          const others = views.filter((_view, viewer) => viewer !== seat);
          for (const told of [open, ...others, events]) {
            expect(tilesIn(told)).not.toContain(tileKey(tile));
            secretsWatched += 1;
          }
        }
      }
    }
    expect(secretsWatched).toBeGreaterThan(1000);
  });
});
