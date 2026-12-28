import { FRIENDS_CONFIG, INVITE_COINS } from "@domino-poker/shared";

import type { FriendTexts } from "../../lib/friends/texts";
import { useAreCoinsPromised } from "../../lib/friends/useAreCoinsPromised";
import type { AppStrings } from "../../lib/i18n";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { RulesFrame } from "../RulesDialog";

const { inviteDays, inviteGames, inviteDaysPlayed, paidFriends, paidDays, hostSteps } = FRIENDS_CONFIG;

/** What inviting a friend brings, and when. */
export function FriendsRules({ audio, labels, words, onClose }: { readonly audio: AudioSettings; readonly labels: AppStrings; readonly words: FriendTexts; readonly onClose: () => void }) {
  const hasCoins = useAreCoinsPromised();
  return (
    <RulesFrame audio={audio} labels={labels} title={words("rulesFirst")} onClose={onClose}>
      <section className="rulesSection">
        <h3>{words("rulesInviteTitle")}</h3>
        {hasCoins ? (
          <>
            <p>{words("rulesInvite", { days: inviteDays, welcome: INVITE_COINS.joined })}</p>
            <p>{words("rulesInvitePlayedFirst", { games: inviteGames, played: inviteDaysPlayed, friend: INVITE_COINS.played, you: INVITE_COINS.inviter, paid: paidFriends, days: paidDays })}</p>
          </>
        ) : (
          <p>{words("rulesInvitePlain", { days: inviteDays })}</p>
        )}
        <p>{words("rulesInviteEarned", hostSteps)}</p>
      </section>
    </RulesFrame>
  );
}
