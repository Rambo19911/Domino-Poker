import { cup } from "@domino-poker/shared";

/** What an account is by its donations to cups: told from `cup_donations` (migration 0028), and written nowhere else. */
export interface PatronStore {
  /** Whether the account gave to a cup that was played and paid. Once it is so it stays so. */
  isClubPatron(userId: string): Promise<boolean>;
}

export function isPatronStore(value: unknown): value is PatronStore {
  return typeof value === "object" && value !== null && typeof (value as PatronStore).isClubPatron === "function";
}

/** Whether something of `user` is in the fund of a cup that is in one of `states`; with `cupId`, of that cup. The same in both dialects. */
function gaveSql(user: string, states: readonly cup.CupState[], cupId?: string): string {
  const list = states.map((state) => `'${state}'`).join(", ");
  return `EXISTS (SELECT 1 FROM cup_donations d JOIN cups k ON k.id = d.cup_id
                   WHERE d.user_id = ${user} AND d.state = 'confirmed' AND k.state IN (${list})${cupId === undefined ? "" : ` AND k.id = ${cupId}`})`;
}

/** Whether the account wears the badge of a patron now, as an expression; with `cupId`, among the people of that cup. */
export const patronBadgeSql = (user: string, cupId?: string): string => gaveSql(user, cup.PATRON_BADGE_STATES, cupId);

/** The one statement of `isClubPatron`. */
export const clubPatronSql = (parameter: "$1" | "?"): string => `SELECT ${gaveSql(parameter, ["paid"])} AS patron`;

/** PostgreSQL gives a truth value, SQLite 0 or 1. */
export interface ClubPatronRow {
  readonly patron: boolean | number;
}
