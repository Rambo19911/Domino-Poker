import { myTeamSchema, type MyTeam } from "@domino-poker/shared";

import { LatestAnswer } from "../friends/latestAnswer";

/** What the server says the account is to a team. One for the page: the crest in the lobby and the screen of Teams never show two different answers. */
export const mine = new LatestAnswer<MyTeam>("/teams/mine", myTeamSchema);
