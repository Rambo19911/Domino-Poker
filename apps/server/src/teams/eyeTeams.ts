import { SEATS, type Seat } from "@domino-poker/core/classic";
import type { EyeSetup } from "@domino-poker/core/multiplayer";
import { crystalBonus, type EyeErrorCode } from "@domino-poker/shared";

import { failureKind } from "../cup/failureKind.js";
import type { SeatedAccounts } from "../store/lightning.js";
import type { TeamFacts } from "./TeamFacts.js";

/**
 * Who plays with Crystal Eye, the same for every kind of table: asked once as a
 * game starts and kept with it. Whoever leaves the team during the game keeps the
 * Eye to its end, and so do the mates what is open.
 */

const EYE_LEVEL = crystalBonus("reward.eye.crystal")!.level;

/** Why the game opened nothing, as every page is told it: by the game's own word for it. */
const REFUSALS: Readonly<Record<string, EyeErrorCode>> = { no_eye: "eye_not_owned", used: "eye_used", no_such_back: "eye_no_such_back" };
/** `undefined`: it was refused for something else than the Eye. */
export const eyeRefusal = (code: string): EyeErrorCode | undefined => REFUSALS[code];

/** With which team each of these accounts has the Eye; who has none is missing. It always answers: if it cannot be read, nobody has it. */
export type EyeOwners = (userIds: readonly string[]) => Promise<ReadonlyMap<string, string>>;

export const NO_TEAMS: ReadonlyMap<string, string> = new Map();

export interface EyeOwnersOptions {
  readonly facts: Pick<TeamFacts, "teamsWith">;
  /** The switch `crystalEye`: while it is off, no new game has the Eye. */
  readonly isOn: () => boolean;
  readonly log?: (line: string) => void;
}

export function eyeOwners({ facts, isOn, log = (line) => console.error(line) }: EyeOwnersOptions): EyeOwners {
  return async (userIds) => {
    if (!isOn()) return NO_TEAMS;
    try {
      return await facts.teamsWith(userIds, EYE_LEVEL);
    } catch (error) {
      log(`[eye] a game starts without it: who has it could not be read (${failureKind(error)})`);
      return NO_TEAMS;
    }
  };
}

/**
 * The seats of a table that play with the Eye. A team's number is its place among those at this table, so nothing in the
 * game says which team it is. An account in two seats has one use a round: it plays with the Eye in its first seat.
 */
export function eyeTeams(accounts: SeatedAccounts, teamOf: ReadonlyMap<string, string>): EyeSetup["teams"] {
  const teams = SEATS.map((seat) => {
    const userId = accounts[seat];
    return userId !== undefined && accounts.indexOf(userId) === seat ? teamOf.get(userId) : undefined;
  });
  const atTable = [...new Set(teams.filter((team) => team !== undefined))];
  const numberOf = (seat: Seat): number | null => {
    const team = teams[seat];
    return team === undefined ? null : atTable.indexOf(team);
  };
  return [numberOf(0), numberOf(1), numberOf(2), numberOf(3)];
}

/** What a room's game draws the order of the backs from. As secret as the game's own seed; replays of the game derive it the same way. */
export function eyeSeed(gameSeed: string): string {
  return `${gameSeed}:eye`;
}
