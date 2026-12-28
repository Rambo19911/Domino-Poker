"use client";

import { useCallback, useMemo, useRef, useState } from "react";

import type { FriendTexts } from "../../lib/friends/texts";
import { ownCodeIn, useFriendLists } from "../../lib/friends/useFriendLists";
import { useFriendWords } from "../../lib/friends/useFriendWords";
import type { AppStrings, Locale } from "../../lib/i18n";
import { useIsPhonePortrait } from "../../lib/mobileStage";
import type { Table } from "../../lib/shell/useInviteLink";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { Dialog } from "../Dialog";
import { PlayerWindows } from "../profile/PlayerWindows";
import { HelpIcon } from "../RulesDialog";
import { Button } from "../ui/Button";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { Presence } from "../usePresence";
import { FriendList, type FriendRowWays } from "./FriendList";
import { FriendsRules } from "./FriendsRules";
import { useOwnLink } from "./OwnLink";

export interface FriendsWindowProps {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly token: string | null;
  /** Goes to a friend's table; undefined: the reader has one of their own to be at. */
  readonly onJoin: ((table: Table) => void) | undefined;
  readonly onClose: () => void;
}

/** One's friends: who is here and where, a way to the table of who waits at one, and the own link for who is not here yet. */
export function FriendsWindow(props: FriendsWindowProps) {
  const words = useFriendWords(true, props.locale);
  return words === null ? null : <Friends {...props} words={words} />;
}

function Friends({ audio, labels, locale, token, words, onJoin, onClose }: FriendsWindowProps & { readonly words: FriendTexts }) {
  const { lists, hasFailed, refresh } = useFriendLists(token);
  const [isRulesOpen, setIsRulesOpen] = useState(false);
  const isPhone = useIsPhonePortrait();
  const playClick = (): void => audio.play("uiClick");
  const press = (go: () => void) => (): void => {
    playClick();
    go();
  };
  const ways = useRowWays({ labels, locale, words, onJoin, playClick });
  const link = useOwnLink({ code: ownCodeIn(lists), audio, labels, locale, words });

  return (
    <>
      <PlayerWindows labels={labels} playClick={playClick} inPlace>
        <Dialog ariaLabelledBy="friends-title" className="friendsDialog" onEscape={press(onClose)}>
          <header className="friendsHead">
            <h2 id="friends-title">{words("titleFirst")}</h2>
            <IconButton label={words("rulesFirst")} onClick={press(() => setIsRulesOpen(true))}>
              <HelpIcon />
            </IconButton>
            <IconButton label={labels.close} onClick={press(onClose)}>
              <CloseIcon />
            </IconButton>
          </header>
          <div className="friendsPane">
            {isPhone ? link.part : null}
            <section className="friendsList" aria-busy={lists === null && !hasFailed}>
              {lists !== null ? (
                <FriendList friends={lists.friends} ways={ways} />
              ) : hasFailed ? (
                <div className="friendsSaid">
                  <p role="alert">{words("loadFailed")}</p>
                  <Button variant="secondary" onClick={press(refresh)}>{labels.leaderboardRetry}</Button>
                </div>
              ) : null}
            </section>
            {isPhone ? null : link.part}
          </div>
        </Dialog>
      </PlayerWindows>
      {link.window}
      <Presence open={isRulesOpen}>
        <FriendsRules audio={audio} labels={labels} words={words} onClose={() => setIsRulesOpen(false)} />
      </Presence>
    </>
  );
}

/** The rows are drawn again only when one of these is another: what is pressed is asked for at the press. */
function useRowWays({ labels, locale, words, onJoin, playClick }: FriendRowWays & { readonly playClick: () => void }): FriendRowWays {
  const latest = useRef({ onJoin, playClick });
  latest.current = { onJoin, playClick };
  const join = useCallback((table: Table): void => {
    latest.current.playClick();
    latest.current.onJoin?.(table);
  }, []);
  const canJoin = onJoin !== undefined;
  return useMemo(() => ({ labels, locale, words, onJoin: canJoin ? join : undefined }), [labels, locale, words, canJoin, join]);
}
