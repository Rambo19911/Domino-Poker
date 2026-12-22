import { applyClassicCommand, startClassicMatch } from "./applyClassicCommand";
import type { ClassicEvent, ClassicStartResult } from "./types";

/**
 * Atjauno spēli no tās sākuma iestatījumiem (sēkla, mērķis un zibens īpašnieki) un pieņemtajām komandām:
 * strīdiem un `classic_matches.moves`. Izdales nāk no `seed:round`, tāpēc pietiek ar komandām.
 * Komanda, ko dzīvā spēle būtu atteikusi, aptur atkārtošanu, un kļūdā ir tās numurs.
 */
export function replayClassic(setup: unknown, commands: readonly unknown[]): ClassicStartResult {
  const start = startClassicMatch(setup);
  if (!start.ok) {
    return start;
  }
  let state = start.state;
  const events: ClassicEvent[] = [...start.events];
  for (const [index, command] of commands.entries()) {
    const result = applyClassicCommand(state, command);
    if (result.errors.length > 0) {
      return { ok: false, errors: result.errors.map((e) => ({ ...e, message: `Command ${index}: ${e.message}` })) };
    }
    state = result.state;
    events.push(...result.events);
  }
  return { ok: true, state, events };
}
