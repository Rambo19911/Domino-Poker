"use client";

import { LETTERS_CONFIG, type social } from "@domino-poker/shared";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { whereWords } from "../../lib/friends/places";
import { useViewer } from "../../lib/friends/viewer";
import { notSentText } from "../../lib/letters/refusals";
import { TalkOfTwo } from "../../lib/letters/TalkOfTwo";
import type { LetterTexts } from "../../lib/letters/texts";
import { accountOf } from "../../lib/profile/player";
import { avatarUrl } from "../../lib/auth/avatarUrl";
import { useSocial, useSocialNews } from "../../lib/social/useSocial";
import { useSwitches } from "../../lib/switches/useSwitches";
import type { FriendRowWays } from "../friends/FriendList";
import { NotLoaded } from "../friends/NotLoaded";
import { OpenPlayer } from "../profile/OpenPlayer";
import { usePlayerOpener } from "../profile/PlayerWindows";
import { TalkFeed, type TalkView } from "../social/TalkFeed";
import { IconButton } from "../ui/IconButton";
import { LetterFace } from "./LetterFace";

export interface TalkPaneProps {
  readonly token: string;
  readonly person: social.Person;
  readonly toWrite: boolean;
  readonly t: LetterTexts;
  readonly ways: FriendRowWays;
  /** Back to the list, where the talk has its place. */
  readonly onBack: () => void;
}

/** The letters of the player and one other. */
export function TalkPane({ token, person, toWrite, t, ways, onBack }: TalkPaneProps) {
  const { labels, locale, isPhone, playClick } = ways;
  const { talk, now } = useTalk(token, person);
  const pane = useFirstFocus(isPhone, toWrite);
  const me = useViewer()?.key ?? "";
  const words = useMemo(
    () => ({ label: `${t("tab")}: ${person.name}`, placeholder: t("write"), empty: t("empty"), isNew: t("newLetters"), below: (count: number) => t("newBelow", { count }), gone: t("noAccount") }),
    [t, person.name]
  );
  const send = async (text: string, id: string): Promise<string | null> => {
    const why = await talk.say(text, id);
    return why === null ? null : notSentText(why, person.name, t);
  };
  const askAgain = (): void => {
    playClick();
    void talk.ask();
  };
  return (
    <section ref={pane} className="ltTalk" aria-label={person.name}>
      <TalkHead person={person} t={t} ways={ways} onBack={onBack} />
      <TalkFeed
        talk={`letters ${me} ${person.u}`}
        lines={now.letters}
        failed={now.hasFailed ? <NotLoaded said={t("loadFailed")} again={labels.leaderboardRetry} onAgain={askAgain} /> : null}
        readSeq={now.readSeq}
        onRead={(seq) => void talk.read(seq)}
        onEarly={() => void talk.turnBack()}
        view={useView(talk, person, ways)}
        send={send}
        maxLength={LETTERS_CONFIG.letterLength}
        words={words}
        labels={labels}
        locale={locale}
      />
    </section>
  );
}

function useTalk(token: string, { u }: social.Person) {
  const [talk] = useState(() => new TalkOfTwo(token, u));
  useSocialNews((message) => talk.hear(message));
  useEffect(() => void talk.ask(), [talk]);
  return { talk, now: useSyncExternalStore(talk.subscribe, talk.get, talk.get) };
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

/** With whom it is, where they are, and the way to their card. */
function TalkHead({ person, t, ways: { words, locale, isPhone }, onBack }: Pick<TalkPaneProps, "person" | "t" | "ways" | "onBack">) {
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
