"use client";

import type { ReactNode } from "react";

import type { AppStrings } from "../../lib/i18n";
import type { Leader } from "../../lib/teams/model";
import { OverLayer } from "../../lib/teams/overLayer";
import { teamLink } from "../../lib/teams/teamLink";
import type { TeamTexts } from "../../lib/teams/texts";
import { Crest } from "../teams/LobbyCrest";
import { Places } from "../teams/TeamList";
import { TitledDialog } from "../TitledDialog";
import { Presence } from "../usePresence";
import { ShareLink } from "./ShareLink";
import { useShare } from "./useShare";

export interface TeamInviteProps {
  readonly team: Pick<Leader, "name" | "tag" | "crest" | "members" | "inviteCode">;
  readonly t: TeamTexts;
  readonly labels: AppStrings;
  readonly playClick: () => void;
}

/** Inviting players to a team with its leader's link: by the phone's own list of apps, or by a window with the ways to give it on. */
export function useTeamInvite({ team, t, labels, playClick }: TeamInviteProps): { readonly invite: () => void; readonly window: ReactNode } {
  const { share, isOpen, close } = useShare();
  const { name, tag, crest, members, inviteCode } = team;
  const shared = { sentence: t("teamLinkSentence", { team: name }), address: teamLink(inviteCode) };
  return {
    invite: () => share(shared),
    window: (
      <OverLayer>
        <Presence open={isOpen}>
          <TitledDialog audio={{ play: playClick }} labels={labels} titleId="team-invite-title" icon={null} title={t("inviteToTeam")} className="shareDialog teamInvite" onClose={close}>
            <div className="teamInviteWho">
              <Crest code={crest} width={132} />
              <b>
                {name}
                <small>[{tag}]</small>
              </b>
              <Places team={{ members: members.length }} t={t} />
            </div>
            <ShareLink {...shared} written={shared.address.replace("https://", "")} addressName={t("teamLink")} labels={labels} playClick={playClick} />
          </TitledDialog>
        </Presence>
      </OverLayer>
    )
  };
}
