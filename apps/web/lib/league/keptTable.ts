import type { LeagueState } from "./gameState";

/**
 * How the tab remembers that its player is at the league's table, so that a page that is loaded again comes back there. It
 * holds until the day of that game ends: to come back later would begin the game of another day.
 */
const NAME = "league-table";

/** Null: there is no table to come back to yet, or the player goes to another. */
export const keptTable = ({ table, otherTable }: LeagueState): string | null => (table === null || otherTable !== null ? null : `${NAME} ${table.endsAt}`);

export function isTableKept(kept: string | null, now: number): boolean {
  const [name, endsAt] = (kept ?? "").split(" ");
  return name === NAME && now < Number(endsAt);
}
