import type { TicketStoreState } from "../../lib/boss/ticketStore";
import type { BossTickets } from "../../lib/boss/useBossTickets";

/** An account's boss tickets as the arena is handed them; without changes, as a server that has none answers. */
export function bossTickets(changes: Partial<BossTickets> = {}): BossTickets {
  const nothing: TicketStoreState = { list: { kind: "absent" }, busy: null, pending: false, problem: null, result: null };
  return { ...nothing, load: async () => undefined, buy: async () => true, start: async () => undefined, finish: () => undefined, ...changes };
}
