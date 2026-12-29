import type { TeamOnCard } from "@domino-poker/shared";

import { TEAMS_NAME } from "../../lib/teams/brand";
import { Crest } from "../teams/LobbyCrest";

/** As wide as the crest stands on a computer's card (profile-card.css); in a low window and on a phone it is smaller. */
const CREST_WIDTH = 58;

/** The team of a player, by their name; nothing for who is in none. It is told and leads nowhere: what a team has inside is its members' alone. */
export function CardTeam({ team }: { readonly team: TeamOnCard | undefined }) {
  if (team === undefined) return null;
  return (
    <div className="cardTeam" role="group" aria-label={TEAMS_NAME}>
      <Crest code={team.crest} width={CREST_WIDTH} />
      <p>
        <b>{team.name}</b> <small>[{team.tag}]</small>
      </p>
    </div>
  );
}
