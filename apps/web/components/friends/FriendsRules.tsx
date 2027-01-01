import { FRIENDS_CONFIG, INVITE_COINS, LETTERS_CONFIG } from "@domino-poker/shared";

import type { FriendTexts } from "../../lib/friends/texts";
import { useAreCoinsPromised } from "../../lib/friends/useAreCoinsPromised";
import type { AppStrings } from "../../lib/i18n";
import type { LetterTexts } from "../../lib/letters/texts";
import { PRIVACY_URL } from "../../lib/site";
import { useSwitches } from "../../lib/switches/useSwitches";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { RulesFrame } from "../RulesDialog";

const { inviteDays, inviteGames, inviteDaysPlayed, paidFriends, paidDays, hostSteps } = FRIENDS_CONFIG;

/** What inviting a friend brings, and when; and who can write to whom. `letters`: null while there are none. */
export function FriendsRules({ audio, labels, words, letters, onClose }: { readonly audio: AudioSettings; readonly labels: AppStrings; readonly words: FriendTexts; readonly letters: LetterTexts | null; readonly onClose: () => void }) {
  const hasCoins = useAreCoinsPromised();
  return (
    <RulesFrame audio={audio} labels={labels} title={words("rules")} className="friendsRules" onClose={onClose}>
      <section className="rulesSection">
        <h3>{words("rulesInviteTitle")}</h3>
        {hasCoins ? (
          <>
            <p>{words("rulesInvite", { days: inviteDays, welcome: INVITE_COINS.joined })}</p>
            <p>{words("rulesInvitePlayed", { games: inviteGames, played: inviteDaysPlayed, friend: INVITE_COINS.played, you: INVITE_COINS.inviter, paid: paidFriends, days: paidDays })}</p>
          </>
        ) : (
          <p>{words("rulesInvitePlain", { days: inviteDays })}</p>
        )}
        <p>{words("rulesInviteEarned", hostSteps)}</p>
      </section>
      {letters === null ? null : <LettersRules t={letters} privacy={labels.privacy} />}
    </RulesFrame>
  );
}

function LettersRules({ t, privacy }: { readonly t: LetterTexts; readonly privacy: string }) {
  const { isSettled, isOn } = useSwitches();
  return (
    <section className="rulesSection">
      <h3>{t("tab")}</h3>
      <p>{t("rulesWho", { hours: LETTERS_CONFIG.meetingHours, max: LETTERS_CONFIG.strangersADay })}</p>
      <p>{t("rulesKept", { days: LETTERS_CONFIG.keptDays, count: LETTERS_CONFIG.reportedLetters })}</p>
      {isSettled && isOn("privateTranslate") ? <p>{t("rulesTranslate")}</p> : null}
      <p>
        <a className="shopLink" href={PRIVACY_URL} target="_blank" rel="noopener">
          {privacy}
        </a>
      </p>
    </section>
  );
}
