import {
  applyClassicCommand,
  legalPlays,
  startClassicMatch,
  type ClassicEvent,
  type ClassicState
} from "../../src/classic";
import {
  applyCommand,
  createSeededRng,
  legalBids,
  legalMoves,
  type MultiplayerCommand,
  type MultiplayerEvent,
  type MultiplayerGameState
} from "../../src/multiplayer";

/**
 * Whole games of both kinds, played the way the server plays them: one command
 * after another. The moves are picked from a fixed stream, so the same options
 * always give the same game, and every fifth turn or so is left to the clock.
 */

/** Every state a game went through, first to last, and everything it told. */
export interface Played<TState, TEvent> {
  readonly states: readonly TState[];
  readonly events: readonly TEvent[];
  /** What each command told, in the order of `states`. */
  readonly steps: readonly { readonly state: TState; readonly events: readonly TEvent[] }[];
}

type CreateOptions = Partial<Extract<MultiplayerCommand, { readonly type: "CREATE_GAME" }>>;

const TIMEOUT_SHARE = 0.2;

function played<TState, TEvent>(steps: Played<TState, TEvent>["steps"]): Played<TState, TEvent> {
  return { steps, states: steps.map((step) => step.state), events: steps.flatMap((step) => step.events) };
}

export function playDominoPoker(options: CreateOptions = {}): Played<MultiplayerGameState, MultiplayerEvent> {
  const steps: { state: MultiplayerGameState; events: readonly MultiplayerEvent[] }[] = [];
  const base = { gameId: "game-1", requestId: "request" };
  const send = (command: MultiplayerCommand): MultiplayerGameState => {
    const result = applyCommand(steps.at(-1)?.state, command);
    if (result.nextState === undefined || result.errors.length > 0 || result.invariantViolations.length > 0) {
      throw new Error(`${command.type} was refused: ${JSON.stringify(result.errors)}`);
    }
    steps.push({ state: result.nextState, events: result.events });
    return result.nextState;
  };

  const seed = options.seed ?? "game-seed";
  const rng = createSeededRng(`moves:${seed}`);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(rng() * from.length)]!;
  let state = send({ ...base, type: "CREATE_GAME", seed, numberOfRounds: 2, ...options });

  for (let turn = 1; state.coreState.phase !== "gameEnd"; turn += 1) {
    if (state.coreState.phase === "roundEnd") {
      state = send({ ...base, type: "START_NEXT_ROUND" });
      continue;
    }
    const turnId = `turn-${turn}`;
    state = send({ ...base, type: "START_TURN", turnId, now: 0 });
    const { playerId, deadlineAt } = state.currentTurn!;
    if (rng() < TIMEOUT_SHARE) {
      state = send({ ...base, type: "TURN_TIMEOUT", turnId, now: deadlineAt + 1 });
    } else if (state.coreState.phase === "bidding") {
      state = send({ ...base, type: "SUBMIT_BID", playerId, turnId, now: 0, bid: pick(legalBids(state, playerId)) });
    } else {
      state = send({ ...base, type: "SUBMIT_MOVE", playerId, turnId, now: 0, ...pick(legalMoves(state, playerId)) });
    }
  }
  return played(steps);
}

export interface PlayedClassic extends Played<ClassicState, ClassicEvent> {
  /** Every command the match took: what `replayClassic` needs. */
  readonly commands: readonly unknown[];
}

/** `setup` is `startClassicMatch`'s; the target is 50 unless it says otherwise. */
export function playClassic(setup: { readonly seed: string } & Record<string, unknown>): PlayedClassic {
  const started = startClassicMatch({ target: 50, ...setup });
  if (!started.ok) {
    throw new Error(`The match did not start: ${JSON.stringify(started.errors)}`);
  }
  const rng = createSeededRng(`moves:${setup.seed}`);
  const steps: { state: ClassicState; events: readonly ClassicEvent[] }[] = [{ state: started.state, events: started.events }];
  const commands: unknown[] = [];
  let state = started.state;
  while (state.phase.kind !== "matchOver") {
    const command = nextClassicCommand(state, rng);
    const result = applyClassicCommand(state, command);
    if (result.errors.length > 0) {
      throw new Error(`The command was refused: ${JSON.stringify(result.errors)}`);
    }
    state = result.state;
    commands.push(command);
    steps.push({ state, events: result.events });
  }
  return { ...played(steps), commands };
}

function nextClassicCommand(state: ClassicState, rng: () => number): unknown {
  if (state.phase.kind !== "playing") {
    return { type: "NEXT_ROUND" };
  }
  const { turn: seat, hands, line } = state.phase;
  if (rng() < TIMEOUT_SHARE) {
    return { type: "TIMEOUT", seat, turnId: state.turnId };
  }
  const plays = legalPlays(hands[seat], line);
  return { type: "PLAY", seat, turnId: state.turnId, ...plays[Math.floor(rng() * plays.length)] };
}
