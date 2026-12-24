import { applyClassicCommand, startClassicMatch } from "./applyClassicCommand";
import type { ClassicError, ClassicStartResult } from "./types";

/** What an engine answers to a command. With an error the state is the one it was given. */
export interface Applied<TState, TEvent> {
  readonly state: TState;
  readonly events: readonly TEvent[];
  readonly errors: readonly ClassicError[];
}

/** A match that has begun, or why it can not. */
export type Start<TState, TEvent> =
  | { readonly ok: true; readonly state: TState; readonly events: readonly TEvent[] }
  | { readonly ok: false; readonly errors: readonly ClassicError[] };

/** Gives a match that has begun its commands again, one by one. The first one refused ends it, and the error says its number. */
export function replay<TState, TEvent>(
  start: Start<TState, TEvent>,
  apply: (state: TState, command: unknown) => Applied<TState, TEvent>,
  commands: readonly unknown[]
): Start<TState, TEvent> {
  if (!start.ok) {
    return start;
  }
  let state = start.state;
  const events: TEvent[] = [...start.events];
  for (const [index, command] of commands.entries()) {
    const result = apply(state, command);
    if (result.errors.length > 0) {
      return { ok: false, errors: result.errors.map((e) => ({ ...e, message: `Command ${index}: ${e.message}` })) };
    }
    state = result.state;
    events.push(...result.events);
  }
  return { ok: true, state, events };
}

/**
 * Atjauno spēli no tās sākuma iestatījumiem (sēkla, mērķis un zibens īpašnieki) un pieņemtajām komandām:
 * strīdiem un `classic_matches.moves`. Izdales nāk no `seed:round`, tāpēc pietiek ar komandām.
 * Komanda, ko dzīvā spēle būtu atteikusi, aptur atkārtošanu, un kļūdā ir tās numurs.
 */
export function replayClassic(setup: unknown, commands: readonly unknown[]): ClassicStartResult {
  return replay(startClassicMatch(setup), applyClassicCommand, commands);
}
