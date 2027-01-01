"use client";

import type { FriendLists, social } from "@domino-poker/shared";
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";

import type { Asked } from "../../lib/friends/guestAsks";
import type { FriendTexts } from "../../lib/friends/texts";
import { ownCodeIn, useFriendLists } from "../../lib/friends/useFriendLists";
import { useFriendWords } from "../../lib/friends/useFriendWords";
import { useInvited } from "../../lib/friends/useInvited";
import type { AppStrings, Locale } from "../../lib/i18n";
import type { OpenedTalk, ReportedTalk } from "../../lib/letters/openedTalk";
import { useIsPhonePortrait } from "../../lib/mobileStage";
import type { Table } from "../../lib/shell/useInviteLink";
import { useSwitches } from "../../lib/switches/useSwitches";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { Dialog } from "../Dialog";
import { PlayerWindows } from "../profile/PlayerWindows";
import { HelpIcon } from "../RulesDialog";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { panelId, tabId } from "../ui/Tabs";
import { Presence } from "../usePresence";
import { AskFirst, type AskedDeed, type AskFirstProps } from "./AskFirst";
import { BlockedWindow } from "./BlockedWindow";
import { FriendList, type FriendRowWays } from "./FriendList";
import { FriendsRules } from "./FriendsRules";
import { FRIENDS_TABS, FriendsTabs, type FriendsTab } from "./FriendsTabs";
import { Invited } from "./Invited";
import { NotLoaded } from "./NotLoaded";
import { useOwnLink } from "./OwnLink";
import { useLettersCode, type LettersCode } from "./useLettersCode";

export interface FriendsWindowProps {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly token: string | null;
  /** The player's own picture. */
  readonly ownAvatar: string | null;
  /** What came of an ask that was made on the way here. */
  readonly askedBefore?: Asked | null;
  /** Goes to a friend's table; undefined: the reader has one of their own to be at. */
  readonly onJoin: ((table: Table) => void) | undefined;
  readonly onClose: () => void;
}

/**
 * One's friends: who is here and where, a way to the table of who waits at one, who asks to be one, and the own link for who
 * is not here yet. Beside them, while letters are on, the player's letters.
 */
export function FriendsWindow(props: FriendsWindowProps) {
  const words = useFriendWords(true, props.locale);
  const { isSettled, isOn } = useSwitches();
  const code = useLettersCode(props.token !== null && isSettled && isOn("letters"));
  // It opens with its tabs, not without them for a moment; one that is open already stays when letters come on.
  const isOpen = useRef(false);
  isOpen.current ||= words !== null && code !== "coming";
  return words === null || !isOpen.current ? null : <Friends {...props} words={words} code={code === "coming" ? null : code} />;
}

/** The window while there are letters: which part of it is open, and whose letters. It outlives the window while a card stands in its place. */
function useParts(token: string | null, code: LettersCode | null, locale: Locale, playClick: () => void) {
  const [tab, setTab] = useState<FriendsTab>("friends");
  const [talk, setTalk] = useState<OpenedTalk | null>(null);
  const [reported, setReported] = useState<ReportedTalk | null>(null);
  const t = useMemo(() => code?.letterTexts(locale) ?? null, [code, locale]);
  const click = useRef(playClick);
  click.current = playClick;
  const writeTo = useCallback((person: social.Person): void => {
    click.current();
    setTalk({ person, toWrite: true });
    setTab("letters");
  }, []);
  const letters = useMemo<FriendRowWays["letters"]>(() => t && { label: (name) => t("startWith", { name }), open: writeTo }, [t, writeTo]);
  const choose = (next: FriendsTab): void => {
    playClick();
    setTab(next);
  };
  return { letters, parts: token !== null && code && t ? { token, LettersTab: code.LettersTab, ReportWindow: code.ReportWindow, t, tab, choose, talk, setTalk, reported, setReported } : null } as const;
}

function Friends({ audio, labels, locale, token, ownAvatar, askedBefore = null, words, code, onJoin, onClose }: FriendsWindowProps & { readonly words: FriendTexts; readonly code: LettersCode | null }) {
  const { lists, hasFailed, refresh } = useFriendLists(token);
  const [isRulesOpen, setIsRulesOpen] = useState(false);
  const [asked, setAsked] = useState<Pick<AskFirstProps, "deed" | "person"> | null>(null);
  const [isBlockedOpen, setIsBlockedOpen] = useState(false);
  const askFirst = useCallback((deed: AskedDeed, person: social.Person) => setAsked({ deed, person }), []);
  const showBlocked = useCallback(() => setIsBlockedOpen(true), []);
  const hideBlocked = useCallback(() => setIsBlockedOpen(false), []);
  const isPhone = useIsPhonePortrait();
  const playClick = (): void => audio.play("uiClick");
  const press = (go: () => void) => (): void => {
    playClick();
    go();
  };
  const showRules = press(() => setIsRulesOpen(true));
  const { parts, letters } = useParts(token, code, locale, playClick);
  const ways = useRowWays({ letters, labels, locale, words, token, ownAvatar, isPhone, onJoin, playClick, askFirst, showBlocked });
  const { said: invited, hasFailed: isInvitedUnknown } = useInvited(token);
  const link = useOwnLink({ code: ownCodeIn(lists), audio, labels, locale, words, invited: <Invited now={invited} hasFailed={isInvitedUnknown} locale={locale} words={words} ownAvatar={ownAvatar} /> });

  return (
    <>
      <PlayerWindows labels={labels} playClick={playClick} inPlace>
        <Dialog ariaLabelledBy="friends-title" className="friendsDialog" onEscape={press(onClose)}>
          <header className="friendsHead">
            <Title parts={parts} words={words} />
            <IconButton label={words("rulesFirst")} onClick={showRules}>
              <HelpIcon />
            </IconButton>
            <IconButton label={labels.close} onClick={press(onClose)}>
              <CloseIcon />
            </IconButton>
          </header>
          {parts?.tab === "letters" ? (
            <div {...panelOf("letters")} className="friendsPanel">
              <parts.LettersTab token={parts.token} opened={parts.talk} onOpen={parts.setTalk} lists={lists} t={parts.t} ways={ways} onReport={parts.setReported} onRules={showRules} />
            </div>
          ) : (
            <div {...(parts && panelOf("friends"))} className="friendsPane">
              <FriendsPane lists={lists} hasFailed={hasFailed} askedBefore={askedBefore} link={link.part} ways={ways} onAgain={press(refresh)} />
            </div>
          )}
        </Dialog>
      </PlayerWindows>
      {link.window}
      <Presence open={isRulesOpen}>
        <FriendsRules audio={audio} labels={labels} words={words} letters={parts && parts.t} onClose={() => setIsRulesOpen(false)} />
      </Presence>
      <Presence open={asked !== null}>
        {asked && <AskFirst {...asked} token={token} labels={labels} words={words} playClick={playClick} onClose={() => setAsked(null)} />}
      </Presence>
      {parts && (
        <Presence open={parts.reported !== null}>
          {parts.reported && <parts.ReportWindow {...parts.reported} token={parts.token} labels={labels} t={parts.t} playClick={playClick} onClose={() => parts.setReported(null)} />}
        </Presence>
      )}
      <Presence open={isBlockedOpen}>
        <BlockedWindow blocked={lists?.blocked ?? []} token={token} labels={labels} words={words} playClick={playClick} onClose={hideBlocked} />
      </Presence>
    </>
  );
}

/** The window's name; with letters its two tabs stand in the name's place. */
function Title({ parts, words }: { readonly parts: ReturnType<typeof useParts>["parts"]; readonly words: FriendTexts }) {
  return (
    <>
      <h2 id="friends-title" className={parts ? "srOnly" : undefined}>{words("titleFirst")}</h2>
      {parts && <FriendsTabs selected={parts.tab} words={words} t={parts.t} onSelect={parts.choose} />}
    </>
  );
}

interface FriendsPaneProps {
  /** Null: not known. */
  readonly lists: FriendLists | null;
  readonly hasFailed: boolean;
  readonly askedBefore: Asked | null;
  readonly link: ReactNode;
  readonly ways: FriendRowWays;
  readonly onAgain: () => void;
}

/** The friends, and the own link beside them; on a phone over them. */
function FriendsPane({ lists, hasFailed, askedBefore, link, ways, onAgain }: FriendsPaneProps) {
  const { isPhone, words, labels } = ways;
  return (
    <>
      {isPhone ? link : null}
      <section className="friendsList" aria-busy={lists === null && !hasFailed}>
        {lists !== null ? (
          <FriendList lists={lists} askedBefore={askedBefore} ways={ways} />
        ) : hasFailed ? (
          <div className="friendsSaid">
            <NotLoaded said={words("loadFailed")} again={labels.leaderboardRetry} onAgain={onAgain} />
          </div>
        ) : null}
      </section>
      {isPhone ? null : link}
    </>
  );
}

const panelOf = (tab: FriendsTab) => ({ id: panelId(FRIENDS_TABS, tab), role: "tabpanel", "aria-labelledby": tabId(FRIENDS_TABS, tab) }) as const;

/** The rows are drawn again only when one of these is another: what is pressed is asked for at the press. */
function useRowWays({ letters, labels, locale, words, token, ownAvatar, isPhone, onJoin, playClick, askFirst, showBlocked }: FriendRowWays): FriendRowWays {
  const latest = useRef({ onJoin, playClick });
  latest.current = { onJoin, playClick };
  const click = useCallback((): void => latest.current.playClick(), []);
  const join = useCallback((table: Table): void => {
    latest.current.playClick();
    latest.current.onJoin?.(table);
  }, []);
  const canJoin = onJoin !== undefined;
  return useMemo(
    () => ({ labels, locale, words, token, ownAvatar, isPhone, onJoin: canJoin ? join : undefined, playClick: click, askFirst, showBlocked, letters }),
    [letters, labels, locale, words, token, ownAvatar, isPhone, canJoin, join, click, askFirst, showBlocked]
  );
}
