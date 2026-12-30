"use client";

import { loadoutPlace, TEAM_CONFIG, type PublicKey, type social } from "@domino-poker/shared";
import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";

import { useSocialNews } from "../../lib/social/useSocial";
import { shopTexts } from "../../lib/store/texts";
import { useSwitches } from "../../lib/switches/useSwitches";
import type { RingBonus } from "../../lib/teams/bonuses";
import { ChatOfTeam, type ChatNow } from "../../lib/teams/chatOfTeam";
import { eventWords, isOwnLine, openedBy, openedWords } from "../../lib/teams/lines";
import type { InTeam, PartProps } from "../../lib/teams/parts";
import { notDoneText, refusalText } from "../../lib/teams/refusals";
import type { CoinRequest, RequestEnd } from "../../lib/teams/requests";
import type { TeamTexts } from "../../lib/teams/texts";
import { ChatFilmContext } from "../../lib/teams/useChatFilm";
import { useDeeds, type NotDone } from "../../lib/teams/useDeeds";
import type { Flights } from "../../lib/teams/useFlights";
import { useNewLeader } from "../../lib/teams/useNewLeader";
import { useCalm } from "../../lib/teams/useWaiting";
import { useWearing } from "../../lib/teams/wardrobe";
import { formatNumber } from "../../lib/text/format";
import { CoinIcon } from "../CoinIcon";
import { OpenPlayer } from "../profile/OpenPlayer";
import { PlayIcon } from "../shop/PlayIcon";
import { TalkFeed, type Speaker, type TalkView } from "../social/TalkFeed";
import { Button } from "../ui/Button";
import { BonusFilm, bonusFilmsPlay, WearIt } from "./BonusRing";
import { canPay, endWords, missingFor, RequestSigns, useRequestDeeds, type RequestDeeds } from "./Requests";

type Line = social.TeamLine;
type RequestLine = Extract<Line, { readonly kind: "request" }>;

/** What the team writes, and what happens in it. It has the whole height of the screen, and scrolls in itself. `isHidden`: another tab is seen. */
export function TeamChat({ isHidden = false, onNewLeader, ...props }: PartProps<InTeam> & Partial<Pick<Flights, "onNewLeader">> & { readonly isHidden?: boolean }) {
  const { state, t, labels, locale, playClick } = props;
  const me = state.members.find(({ isMe }) => isMe)?.player.u;
  const { chat, now } = useChat(state.teamId);
  const onRead = useNewLeader(chat, now, me, onNewLeader);
  const { cards, shape, windows } = useCards(props, { me, chat }, now);
  const view = useView(props, { me, chat, faces: useFaces(state, now.lines) });
  const words = useMemo(
    () => ({ label: t("chat"), placeholder: t("writeToTeam"), empty: t("chatEmpty"), isNew: t("newLines"), below: (count: number) => t("newBelow", { count }), gone: t("formerMember") }),
    [t]
  );
  const send = async (text: string, id: string): Promise<string | null> => {
    const refused = await chat.say(text, id);
    return refused === null ? null : refusalText(locale, "chat", refused);
  };
  const askAgain = (): void => {
    playClick();
    void chat.ask();
  };
  return (
    <section className="tmChat" aria-label={t("chat")} hidden={isHidden}>
      <CardsContext.Provider value={cards}>
        <TalkFeed
          talk={`${state.teamId} ${me ?? ""}`}
          lines={now.lines}
          failed={now.hasFailed ? <Failed t={t} retry={labels.leaderboardRetry} onRetry={askAgain} /> : null}
          readSeq={now.readSeq}
          onRead={onRead}
          view={view}
          shape={shape}
          send={send}
          maxLength={TEAM_CONFIG.messageLength}
          words={words}
          labels={labels}
          locale={locale}
        />
      </CardsContext.Provider>
      {windows}
    </section>
  );
}

function Failed({ t, retry, onRetry }: { readonly t: TeamTexts; readonly retry: string; readonly onRetry: () => void }) {
  return (
    <>
      <p role="alert">{t("noConnection")}</p>
      <Button className="cupAction" variant="secondary" onClick={onRetry}>
        {retry}
      </Button>
    </>
  );
}

function useChat(teamId: string): { readonly chat: ChatOfTeam; readonly now: ChatNow } {
  const [chat] = useState(() => new ChatOfTeam(teamId));
  useSocialNews((message) => chat.hear(message));
  useEffect(() => void chat.ask(), [chat]);
  return { chat, now: useSyncExternalStore(chat.subscribe, chat.get, chat.get) };
}

type Faces = ReadonlyMap<PublicKey, string>;

/** The pictures of all who were seen here: an event brings none, and whoever leaves meanwhile keeps theirs. The same map until one is another. */
function useFaces({ members }: InTeam, lines: ChatNow["lines"]): Faces {
  const [faces, setFaces] = useState<Faces>(new Map());
  const authors = (lines ?? []).flatMap((line) => (line.kind === "text" && line.author !== null ? [line.author] : []));
  // A member as they are now, before what they looked like when they wrote.
  const seen = new Map([...authors, ...members.map(({ player }) => player)].map(({ u, avatar }) => [u, avatar]));
  if ([...seen].some(([u, avatar]) => faces.get(u) !== avatar)) setFaces(new Map([...faces, ...seen]));
  return faces;
}

interface Seen {
  readonly me: PublicKey | undefined;
  readonly chat: ChatOfTeam;
  readonly faces: Faces;
}

/** What the lines are. It stays the same as long as they are drawn the same way. */
function useView({ t, labels, locale }: PartProps<InTeam>, { me, chat, faces }: Seen): TalkView<Line> {
  const { isSettled, isOn } = useSwitches();
  const canTranslate = isSettled && isOn("privateTranslate");
  const language = labels.localeCode;
  return useMemo(() => {
    const speaker = ({ u, name }: RequestLine["player"]): Speaker => ({ u, name, avatar: u === null ? null : (faces.get(u) ?? null) });
    return {
      isOwn: (line) => isOwnLine(line, me),
      said: (line) => {
        if (line.kind === "text") return { by: line.author && speaker(line.author), text: line.text };
        if (line.kind !== "request") return null;
        return { by: speaker(line.player), after: t("asksFor"), before: <Asked line={line} />, text: line.reason, under: <UnderCard line={line} />, answer: <Answer line={line} /> };
      },
      other: (line) => {
        const opened = openedBy(line);
        return opened === undefined ? eventWords(t, locale, line) : <Opened seq={line.seq} opened={opened} />;
      },
      translate: canTranslate ? ({ seq }) => chat.translate(seq, language) : null
    };
  }, [t, locale, language, canTranslate, me, chat, faces]);
}

// ---- what the crystal has opened ----

/** Its film's picture, which plays there once when it is pressed; what it is; and the way to put it on. None of that changes the height of the line. */
function Opened({ seq, opened }: { readonly seq: number; readonly opened: RingBonus }) {
  const { state, t, locale, playClick } = useContext(CardsContext)!;
  const { bonus, film } = opened;
  const chatFilm = useContext(ChatFilmContext);
  const plays = chatFilm.seq === seq;
  const [level, has, team] = openedWords(t, opened, state.name);
  const pressed = (go: () => void) => (): void => {
    playClick();
    go();
  };
  const picture = <BonusFilm {...film} plays={plays} onEnd={() => chatFilm.play(null)} />;
  return (
    <div className="talkOpened" role="group" aria-label={bonus.name}>
      {bonusFilmsPlay() ? (
        <button type="button" aria-label={bonus.name} aria-pressed={plays} title={bonus.name} onClick={pressed(() => chatFilm.play(plays ? null : seq))}>
          {picture}
          {plays ? null : <PlayIcon />}
        </button>
      ) : (
        picture
      )}
      <b>{level}</b>
      <p>{has}</p>
      <p>{team}</p>
      {loadoutPlace(bonus.kind) === undefined ? null : <PutOn bonus={bonus} locale={locale} pressed={pressed} />}
    </div>
  );
}

/** Its place is there before it is known whether the player has it. */
function PutOn({ bonus, locale, pressed }: Pick<RingBonus, "bonus"> & Pick<Cards, "locale"> & { readonly pressed: (go: () => void) => () => void }) {
  const wearing = useWearing(bonus, true);
  return (
    <div className="talkOpenedDeed">
      {wearing.hasFailed ? <p role="alert">{shopTexts(locale)("saveFailed")}</p> : null}
      <WearIt wearing={wearing} locale={locale} onWear={pressed(wearing.wear)} />
    </div>
  );
}

// ---- requests for coins ----

/** What is so now with the requests in the chat: the lines that tell of them stay the same. */
interface Cards extends Pick<PartProps<InTeam>, "state" | "t" | "labels" | "locale" | "playClick">, Pick<Seen, "me"> {
  readonly ends: ChatNow["ends"];
  readonly deeds: RequestDeeds;
  readonly notDone: NotDone | null;
}
const CardsContext = createContext<Cards | null>(null);

function useCards(props: PartProps<InTeam>, { me, chat }: Pick<Seen, "me" | "chat">, { lines, ends }: ChatNow): { readonly cards: Cards; readonly shape: string; readonly windows: ReactNode } {
  const { state } = props;
  const presses = useDeeds(props);
  const deeds = useRequestDeeds(props, presses, (ended, endFor) => ended.forEach((request) => chat.end(request.requestId, endFor(request))));
  const { notDone } = presses;
  const shape = JSON.stringify([[...ends.keys()], state.requests.map((request) => [request.requestId, missingFor(state, request, deeds.free)]), notDone]);
  const calm = useCalm(`${lines?.at(-1)?.seq} ${shape}`);
  const calmDeeds: RequestDeeds = { ...deeds, approve: calm(deeds.approve), takeBack: calm(deeds.takeBack), decline: calm(deeds.decline), giveLess: calm(deeds.giveLess) };
  return { cards: { ...props, me, ends, deeds: calmDeeds, notDone }, shape, windows: deeds.windows };
}

interface Card extends Cards {
  /** As long as it waits. */
  readonly waits: CoinRequest | undefined;
  /** As far as anybody has told. */
  readonly end: RequestEnd | undefined;
  /** The elements that say of whom it is, and how much is asked for. */
  readonly ids: { readonly name: string; readonly sum: string };
}

function useCard({ seq, requestId }: RequestLine): Card {
  const cards = useContext(CardsContext)!;
  const end = cards.ends.get(requestId);
  const waits = end === undefined ? cards.state.requests.find((request) => request.requestId === requestId) : undefined;
  return { ...cards, waits, end, ids: { name: `team-asks-${seq}`, sum: `team-sum-${seq}` } };
}

/** How much is asked for. For the leader the whole card is the way to give less. */
function Asked({ line }: { readonly line: RequestLine }) {
  const { state, t, locale, deeds, waits, ids } = useCard(line);
  const { name } = line.player;
  const canGive = waits !== undefined && canPay(state) && deeds.free > 0;
  return (
    <>
      <span id={ids.name} hidden>
        {name}
      </span>
      <span className="tmCoins" data-request={line.requestId}>
        <CoinIcon />
        <span id={ids.sum}>{formatNumber(locale, line.amount)}</span>
      </span>
      {canGive ? <OpenPlayer openLabel={`${t("lessInstead")}: ${name}`} onOpen={() => (deeds.isOnWay(waits) ? undefined : deeds.giveLess(waits))} /> : null}
    </>
  );
}

/** What is in the way of a request, or why the leader said no: that is for whoever asked. */
function UnderCard({ line }: { readonly line: RequestLine }) {
  const { me, state, t, locale, deeds, waits, end, notDone } = useCard(line);
  if (waits === undefined) {
    return isOwnLine(line, me) && end?.state === "declined" && end.answer !== null ? <q className="tmWhyNot">{end.answer}</q> : null;
  }
  const missing = missingFor(state, waits, deeds.free);
  return (
    <>
      {missing > 0 ? (
        <p className="tmUnder" data-short>
          {t("bankMissing", { missing })}
        </p>
      ) : null}
      {notDone?.about === waits.player.name ? (
        <p className="tmUnder tmProblem" role="alert">
          {notDoneText(locale, notDone, state.payoutsFrom)}
        </p>
      ) : null}
    </>
  );
}

/** The signs of whoever can answer; and then, for all, what became of it. */
function Answer({ line }: { readonly line: RequestLine }) {
  const { state, t, labels, deeds, waits, end, ids } = useCard(line);
  if (waits !== undefined) return <RequestSigns request={waits} deeds={deeds} state={state} t={t} labels={labels} nameId={`${ids.name} ${ids.sum}`} />;
  return end === undefined ? null : (
    <span className="tmEnd" data-end={end.state}>
      {endWords(t, line, end)}
    </span>
  );
}
