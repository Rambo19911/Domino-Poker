"use client";

import { LETTERS_CONFIG, type social } from "@domino-poker/shared";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";

import { whereWords } from "../../lib/friends/places";
import { useViewer } from "../../lib/friends/viewer";
import { sendWords } from "../../lib/effects/sendLetter";
import { footOf, type Foot } from "../../lib/letters/footOf";
import type { ReportedTalk } from "../../lib/letters/openedTalk";
import { notSentText } from "../../lib/letters/refusals";
import { TalkOfTwo } from "../../lib/letters/TalkOfTwo";
import type { LetterTexts } from "../../lib/letters/texts";
import { useTalkOnScreen } from "../../lib/notices/talkOnScreen";
import { accountOf } from "../../lib/profile/player";
import { avatarUrl } from "../../lib/auth/avatarUrl";
import { useSocial, useSocialNews } from "../../lib/social/useSocial";
import { useSwitches } from "../../lib/switches/useSwitches";
import type { FriendRowWays } from "../friends/FriendList";
import { MoreMenu } from "../friends/MoreMenu";
import { NotLoaded } from "../friends/NotLoaded";
import { OpenPlayer } from "../profile/OpenPlayer";
import { usePlayerOpener } from "../profile/PlayerWindows";
import { TalkFeed, type TalkView } from "../social/TalkFeed";
import { IconButton } from "../ui/IconButton";
import { LetterFace } from "./LetterFace";
import { RequestFoot } from "./RequestFoot";

export interface TalkPaneProps {
  readonly token: string;
  readonly person: social.Person;
  /** As the player's list has it, if it is there. */
  readonly thread: social.ThreadRow | undefined;
  readonly toWrite: boolean;
  readonly t: LetterTexts;
  readonly ways: FriendRowWays;
  /** Back to the list, where the talk has its place. */
  readonly onBack: () => void;
  /** It has left the player's list. */
  readonly onGone: () => void;
  readonly onReport: (talk: ReportedTalk) => void;
}

/** The letters of the player and one other. */
export function TalkPane({ token, person, thread, toWrite, t, ways, onBack, onGone, onReport }: TalkPaneProps) {
  const { labels, locale, isPhone, playClick } = ways;
  const { talk, now } = useTalk(token, person, thread, onGone);
  useTalkOnScreen(person.u);
  const foot = footOf(now);
  const pane = useFirstFocus(isPhone, toWrite);
  useFocusAtFoot(pane, foot, isPhone);
  const me = useViewer()?.key ?? "";
  const words = useMemo(
    () => ({ label: `${t("tab")}: ${person.name}`, placeholder: t("write"), empty: t("empty"), isNew: t("newLetters"), below: (count: number) => t("newBelow", { count }), gone: t("noAccount") }),
    [t, person.name]
  );
  const send = async (text: string, id: string): Promise<string | null> => {
    const { letters, threadId } = talk.get();
    const isFirst = letters !== null && threadId === null;
    const why = await talk.say(text, id);
    if (why !== null) return notSentText(why, person.name, t);
    if (isFirst && pane.current !== null) void sendWords(text, pane.current);
    return null;
  };
  const askAgain = (): void => {
    playClick();
    void talk.ask();
  };
  return (
    <section ref={pane} className="ltTalk" aria-label={person.name}>
      <TalkHead person={person} threadId={now.threadId} t={t} ways={ways} onBack={onBack} onReport={onReport} />
      <TalkFeed
        talk={`letters ${me} ${person.u}`}
        lines={now.letters}
        failed={now.hasFailed ? <NotLoaded said={t("loadFailed")} again={labels.leaderboardRetry} onAgain={askAgain} /> : null}
        readSeq={now.readSeq}
        onRead={(seq) => void talk.read(seq)}
        onEarly={() => void talk.turnBack()}
        view={useView(talk, person, ways)}
        foot={footFor(foot, talk, person, t, ways)}
        send={send}
        maxLength={LETTERS_CONFIG.letterLength}
        words={words}
        labels={labels}
        locale={locale}
      />
    </section>
  );
}

/** Null: the field to write in. */
function footFor(foot: Foot, talk: TalkOfTwo, person: social.Person, t: LetterTexts, ways: FriendRowWays): ReactNode {
  if (foot === "field") return null;
  if (foot === "answer") return <RequestFoot talk={talk} person={person} t={t} ways={ways} />;
  return <p className="ltFoot">{notSentText(foot, person.name, t)}</p>;
}

function useTalk(token: string, { u }: social.Person, thread: social.ThreadRow | undefined, onGone: () => void) {
  const [talk] = useState(() => new TalkOfTwo(token, u, thread));
  useSocialNews((message) => talk.hear(message));
  useEffect(() => void talk.ask(), [talk]);
  const now = useSyncExternalStore(talk.subscribe, talk.get, talk.get);
  const isGone = now.state === "gone";
  const gone = useRef(onGone);
  gone.current = onGone;
  useEffect(() => {
    if (isGone) gone.current();
  }, [isGone]);
  return { talk, now };
}

/** On a phone the pane takes the place of what was pressed: the focus is on the way back, and no keyboard comes over the letters. */
function useFirstFocus(isPhone: boolean, toWrite: boolean) {
  const pane = useRef<HTMLElement>(null);
  const first = isPhone ? ".ltBack" : toWrite ? ".talkFoot input" : null;
  useEffect(() => {
    if (first !== null) pane.current!.querySelector<HTMLElement>(first)?.focus({ preventScroll: true });
  }, [first]);
  return pane;
}

/** What had the focus may go as the foot of the talk becomes another: whoever has said yes can write, and who has written their one letter is among the lines. A phone opens no keyboard by itself. */
function useFocusAtFoot(pane: RefObject<HTMLElement | null>, foot: Foot, isPhone: boolean): void {
  const before = useRef(foot);
  useLayoutEffect(() => {
    if (before.current === foot) return;
    before.current = foot;
    if (document.activeElement !== document.body) return;
    pane.current!.querySelector<HTMLElement>(foot === "field" && !isPhone ? ".talkFoot input" : ".talkFeed")?.focus({ preventScroll: true });
  }, [pane, foot, isPhone]);
}

/** With whom it is, where they are, the way to their card, and what can be done about them. `threadId`: null while there is nothing to report. */
function TalkHead({ person, threadId, t, ways: { words, locale, isPhone, playClick, askFirst }, onBack, onReport }: Pick<TalkPaneProps, "person" | "t" | "ways" | "onBack" | "onReport"> & { readonly threadId: string | null }) {
  const opener = usePlayerOpener()(accountOf(person.u, { name: person.name, avatarSrc: avatarUrl(person.avatar), loadout: undefined }));
  const where = useSocial((line) => whereWords(line?.online.get(person.u) ?? null, words, locale));
  return (
    <header className="ltHead">
      {isPhone ? (
        <IconButton className="ltBack" label={t("allLetters")} title={t("allLetters")} onClick={onBack}>
          <svg className="iconSvg" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </IconButton>
      ) : null}
      <div className="ltWith">
        <LetterFace person={person} size={40} words={words} />
        <span className="personWords">
          <b>{person.name}</b>
          {where === null ? null : (
            <small>
              <span>{where}</span>
            </small>
          )}
        </span>
        {opener === undefined ? null : <OpenPlayer {...opener} />}
      </div>
      <MoreMenu
        label={t("more", { name: person.name })}
        items={[
          ...(threadId === null ? [] : [{ label: t("report"), onPress: () => onReport({ person, threadId }) }]),
          { label: t("block"), isDanger: true, onPress: () => askFirst("block", person) }
        ]}
        playClick={playClick}
      />
    </header>
  );
}

/** What the lines are. It stays the same as long as they are drawn the same way. */
function useView(talk: TalkOfTwo, { u, name, avatar }: social.Person, { labels }: FriendRowWays): TalkView<social.Letter> {
  const { isSettled, isOn } = useSwitches();
  const canTranslate = isSettled && isOn("privateTranslate");
  const { you, localeCode } = labels;
  return useMemo(() => {
    const [me, other] = [{ u: null, name: you, avatar: null }, { u, name, avatar }];
    return {
      isOwn: ({ mine }) => mine,
      said: ({ mine, text }) => ({ by: mine ? me : other, text }),
      other: () => null,
      translate: canTranslate ? ({ seq }) => talk.translate(seq, localeCode) : null
    };
  }, [talk, u, name, avatar, you, localeCode, canTranslate]);
}
