"use client";

import { TEAM_CONFIG } from "@domino-poker/shared";
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import type { Closing } from "../../lib/teams/model";
import { backToTitle, OverLayer } from "../../lib/teams/overLayer";
import { crystalGoes, fine, loss, shareOfEach, type Term } from "../../lib/teams/parting";
import type { InTeam, PartProps } from "../../lib/teams/parts";
import { notDoneText } from "../../lib/teams/refusals";
import type { Body, Deed } from "../../lib/teams/teamsApi";
import { useDeeds } from "../../lib/teams/useDeeds";
import { useOneWindow } from "../../lib/teams/useOneWindow";
import { withNodes } from "../../lib/teams/withNodes";
import { formatInstant, formatNumber } from "../../lib/text/format";
import { CoinIcon } from "../CoinIcon";
import { Dialog } from "../Dialog";
import { PlayerAvatar } from "../PlayerAvatar";
import { firstClick, firstPress } from "../shop/ItemOffer";
import { Button } from "../ui/Button";
import { Presence } from "../usePresence";
import { Crest } from "./LobbyCrest";

export interface AskProps<D extends Deed> {
  readonly part: PartProps<InTeam>;
  /** The question, with a hole for the name in it. */
  readonly question: string;
  /** What the deed comes to, said first and largest. */
  readonly about: ReactNode;
  readonly terms: readonly Term[];
  /** What is asked besides. */
  readonly children?: ReactNode;
  readonly deed: D;
  readonly body: Body<D>;
  /** The name of the team or the member it is about. */
  readonly whom: string;
  /** The words of the button that does nothing, on which the keyboard stands at first, and of the one that does it. */
  readonly stay: string;
  readonly go: string;
  /** It can not be undone, and somebody loses by it. */
  readonly isLoss?: boolean;
  readonly onDone: () => void;
  readonly onClose: () => void;
}

/** The member a press is about, if it is about one. */
const memberOf = (body: object): unknown => ("player" in body ? body.player : null);

/** The deed of a window that asks. `own` lies round what is in the window. */
function useAsked<D extends Deed>({ part, deed, body, whom, onDone }: Pick<AskProps<D>, "part" | "deed" | "body" | "whom" | "onDone">) {
  const own = useRef<HTMLDivElement>(null);
  const { notDone, isOnWay, act } = useDeeds(part);
  const isBusy = isOnWay((press) => press.deed === deed && memberOf(press.body) === memberOf(body));
  const doIt = async (): Promise<void> => {
    if (isBusy || !(await act(deed, body, whom))) return;
    // It may be done later than they closed the window, and they are elsewhere by then.
    const isHere = own.current?.contains(document.activeElement) ?? false;
    onDone();
    // The row, the notice or the whole team the window was opened from goes with it, now or a moment later.
    if (isHere) backToTitle();
  };
  return { own, notDone, isBusy, doIt };
}

/** Asks before something after which nothing is as it was: what is lost, what stays and what each gets stand over the button that does it. Lies in a window whose title is `titleId`. */
export function Ask<D extends Deed>({ titleId, question, about, terms, children, stay, go, isLoss = false, onClose, ...asked }: AskProps<D> & { readonly titleId: string }) {
  const { part, whom } = asked;
  const toldId = useId();
  const { own, notDone, isBusy, doIt } = useAsked(asked);
  return (
    <div ref={own} className="dialogScroll">
      <Question id={titleId} words={question} name={whom} />
      <div id={toldId}>
        {about}
        <ul className="cupConfirmTerms">
          {terms.map(({ words, isLoss: warns }) => (
            <li key={words} data-warn={warns || undefined}>
              {words}
            </li>
          ))}
        </ul>
      </div>
      {children}
      {notDone === null ? null : (
        <p className="cupProblem" role="alert">
          {notDoneText(part.locale, notDone, part.state.payoutsFrom)}
        </p>
      )}
      <div className="dialogActions">
        <Button variant="secondary" data-autofocus="" onClick={onClose}>
          {stay}
        </Button>
        <Button variant={isLoss ? "danger" : "primary"} aria-busy={isBusy || undefined} aria-describedby={toldId} onKeyDown={firstPress} onClick={firstClick(() => void doIt())}>
          {go}
        </Button>
      </div>
    </div>
  );
}

/** The same in a window of its own. */
export function AskDialog<D extends Deed>(props: AskProps<D>) {
  const titleId = useId();
  return (
    <Dialog ariaLabelledBy={titleId} className={ASK} onEscape={props.onClose}>
      <Ask {...props} titleId={titleId} />
    </Dialog>
  );
}
export const ASK = "alertDialog cupConfirm tmAsking";

/** A title that asks, with a name in it: a long one is cut with dots, and the question stays whole. The style sheet is told how many letters must have room beside the name: all after it, and the sign that opens it. */
export function Question({ id, words, name }: { readonly id: string; readonly words: string; readonly name: string }) {
  const [hole] = /\{\w+\}/u.exec(words) ?? [""];
  const row = words.slice(words.lastIndexOf(" ", words.indexOf(hole)) + 1);
  const cut = (
    <span className="tmCut" title={name} style={{ "--beside": row.length - hole.length } as CSSProperties}>
      {name}
    </span>
  );
  return (
    // Read aloud in one piece: a box of its own would be parted from the sign after it.
    <h2 id={id} aria-label={words.replace(hole, () => name)}>
      {withNodes(words, { name: cut, team: cut })}
    </h2>
  );
}

/** Who or what it is about, and beside it the sentence that counts most. */
export function About({ picture, children }: { readonly picture: ReactNode; readonly children: ReactNode }) {
  return (
    <div className="tmWhoAsks tmAbout">
      {picture}
      <p>{children}</p>
    </div>
  );
}

export const Coins = ({ coins, locale }: Pick<PartProps<unknown>, "locale"> & { readonly coins: number }) => (
  <span className="tmCoins">
    <CoinIcon />
    {formatNumber(locale, coins)}
  </span>
);

interface EndProps {
  readonly part: PartProps<InTeam>;
  readonly onDone: () => void;
  readonly onClose: () => void;
}

/** As wide as a face is among them (teams.css). */
const FACE = 40;

/** The leader ends the team: on which day, what is in the bank, what each gets of it then, and that the crystal goes. */
export function Disband({ part, titleId, ...ways }: EndProps & { readonly titleId: string }) {
  const { state, t, locale } = part;
  // The day is counted from when they were asked: it does not walk on while they read.
  const [closesAt] = useState(() => Date.now() + TEAM_CONFIG.disbandDays * 86_400_000);
  const share = shareOfEach(state);
  const about = (
    <>
      <dl className="tmSums">
        <div>
          <dt>{t("closes")}</dt>
          <dd className="tmDate">{formatInstant(locale, closesAt, "full")}</dd>
        </div>
        <div>
          <dt>{t("bankNow")}</dt>
          <dd>{formatNumber(locale, state.bank)}</dd>
        </div>
      </dl>
      <div className="tmFaces">
        {state.members.map(({ player, loadout }) => (
          <PlayerAvatar key={player.u} place="cup" src={avatarUrl(player.avatar)} loadout={loadout} listSize={FACE} />
        ))}
      </div>
      {share === 0 ? null : (
        <dl className="tmSums tmShare">
          <div>
            <dt>{t("forEach")}</dt>
            <dd>
              <Coins coins={share} locale={locale} />
            </dd>
          </div>
        </dl>
      )}
    </>
  );
  return (
    <Ask
      part={part}
      titleId={titleId}
      question={t("disbandAsk")}
      about={about}
      terms={[fine(t("disbandUntil")), loss(t("disbandKeep")), ...crystalGoes(state, t)]}
      deed="disband"
      body={{ teamId: state.teamId, on: true }}
      whom={state.name}
      stay={t("keepTeam")}
      go={t("disband")}
      isLoss
      {...ways}
    />
  );
}

/** What stays where it is when the team is kept. */
const bankStays = ({ state: { bank }, t }: PartProps<InTeam>): readonly Term[] => (bank === 0 ? [] : [fine(t("bankStays", { coins: bank }))]);

/** The leader takes the end back. */
function TakeBackDialog({ part, ...ways }: EndProps) {
  const { state, t, labels } = part;
  return (
    <AskDialog
      part={part}
      question={t("takeBackAsk")}
      about={<About picture={<Crest code={state.crest} width={96} />}>{t("takeBackMeans")}</About>}
      terms={bankStays(part)}
      deed="disband"
      body={{ teamId: state.teamId, on: false }}
      whom={state.name}
      stay={labels.cancel}
      go={t("takeBack")}
      {...ways}
    />
  );
}

/** A member keeps the team, from which whoever wanted its end is gone then. */
function SaveDialog({ part, closes: { at, by }, ...ways }: EndProps & { readonly closes: Closing }) {
  const { state, t, labels, locale } = part;
  const leads = state.members.some(({ player, isLeader }) => isLeader && player.u === by?.u);
  return (
    <AskDialog
      part={part}
      question={t("saveAsk")}
      about={<About picture={<Crest code={state.crest} width={96} />}>{by === null ? t("takeBackMeans") : withNodes(t("saveMeans"), { name: <b>{by.name}</b> })}</About>}
      terms={[...(leads ? [fine(t("saveLeader"))] : []), ...bankStays(part), loss(t("payoutsWait", { when: formatInstant(locale, at, "full") }))]}
      deed="keep"
      body={{ teamId: state.teamId }}
      whom={state.name}
      stay={labels.cancel}
      go={t("saveTeam")}
      {...ways}
    />
  );
}

type WayToStop = NonNullable<Closing["way"]>;
const WAYS = { takeBack: "takeBack", save: "saveTeam" } as const satisfies Record<WayToStop, string>;

/** The end of the team, for as long as it is coming, and the one way in which this player can stop it. */
export function Ends(part: PartProps<InTeam>) {
  const { playClick } = part;
  const { closes } = part.state;
  const { open, nth, openWith, close } = useOneWindow<WayToStop>();
  // Somebody else was faster, or another leads now.
  const isOver = open !== null && open !== closes?.way;
  useEffect(() => {
    if (isOver) close();
  });
  const withClick = (go: () => void) => (): void => {
    playClick();
    go();
  };
  const ways = { part, onDone: close, onClose: withClick(close) };
  return (
    <>
      {closes === null ? null : <EndNotice {...part} closes={closes} onStop={(way) => withClick(() => openWith(way))} />}
      <OverLayer>
        <Presence open={open !== null && !isOver}>
          {open === null || closes === null ? null : open === "save" ? <SaveDialog key={nth} closes={closes} {...ways} /> : <TakeBackDialog key={nth} {...ways} />}
        </Presence>
      </OverLayer>
    </>
  );
}

/** On which day the team closes. */
function EndNotice({ t, locale, closes: { at, days, way }, onStop }: Pick<PartProps<InTeam>, "t" | "locale"> & { readonly closes: Closing; readonly onStop: (way: WayToStop) => () => void }) {
  return (
    <div className="tmEnds">
      <p role="status">
        <b>{days === 0 ? t("closesToday") : t("closesIn", { count: days })}</b>
        <small>{formatInstant(locale, at, "full")}</small>
      </p>
      {way === null ? null : (
        <Button className="cupAction" variant="secondary" onClick={onStop(way)}>
          {t(WAYS[way])}
        </Button>
      )}
    </div>
  );
}
