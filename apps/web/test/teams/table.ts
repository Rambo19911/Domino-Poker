import type { TeamTable } from "@domino-poker/shared";

/** What a server says of the table of the teams, for tests. */

export type TableRow = TeamTable["teams"][number];

const NAMES = ["Night Owls", "Foxes", "Bears of the North 20", "Wolves", "Ravens"] as const;
const CRESTS = ["3-7-12-4-11-2-v1", "1-2-11-7-9-1-v1", "2-1-8-1-3-3-v1", "5-9-7-6-2-4-v1", "8-4-12-10-5-5-v1"] as const;

/** So many rows, the best first. The first three are those of Monday too. */
export const teamsOf = (many: number): TableRow[] =>
  Array.from({ length: many }, (_, nth) => ({
    teamId: `team-${nth + 1}`,
    name: NAMES[nth] ?? `Team ${nth + 1}`,
    tag: `T${String.fromCharCode(65 + (nth % 26))}`,
    crest: CRESTS[nth % CRESTS.length]!,
    level: Math.max(0, 24 - nth),
    members: 10 - (nth % 8),
    rating: 1_240 - nth * 7,
    rank: nth + 1
  }));

/** For a guest, if no team is named as the reader's own. */
export const tableOf = (teams: readonly TableRow[], own: TeamTable["own"] = null): TeamTable => ({ teams: [...teams], own });
