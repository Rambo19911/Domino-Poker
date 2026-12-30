"use client";

import { TEAM_CONFIG } from "@domino-poker/shared";
import { useId, useLayoutEffect, useRef, useState, type FocusEvent, type ReactNode, type RefObject } from "react";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import { useSteadyHand } from "../../lib/friends/useSteadyOrder";
import { accountOf } from "../../lib/profile/player";
import { OverLayer } from "../../lib/teams/overLayer";
import type { InTeam, PartProps } from "../../lib/teams/parts";
import { notDoneText } from "../../lib/teams/refusals";
import { freeCoins, isAnswered, sumOf, whoWaits, type Applicant, type CoinRequest, type RequestEnd, type WaitingRow } from "../../lib/teams/requests";
import type { TeamTexts } from "../../lib/teams/texts";
import { useDeeds, type Deeds, type NotDone } from "../../lib/teams/useDeeds";
import { useOneWindow } from "../../lib/teams/useOneWindow";
import type { Press } from "../../lib/teams/useTeam";
import { useCalm, useWaiting } from "../../lib/teams/useWaiting";
import { useWhen, type When } from "../../lib/teams/useWhen";
import { formatNumber } from "../../lib/text/format";
import { CoinIcon } from "../CoinIcon";
import { Sign } from "../friends/YesNo";
import { PlayerAvatar } from "../PlayerAvatar";
import { PlayerName } from "../PlayerName";
import { OpenPlayer, type PlayerOpener } from "../profile/OpenPlayer";
import { usePlayerOpener } from "../profile/PlayerWindows";
import { Button } from "../ui/Button";
import { Presence } from "../usePresence";
import { GrantDialog } from "./GiveDialog";
import { DeclineDialog, RequestWords } from "./RequestDialog";

// ---- answers to requests for coins, in this list and wherever else a request stands ----

export interface RequestDeeds {
  /** So many coins the bank still has for the next yes. */
  readonly free: number;
  readonly isOnWay: (request: CoinRequest) => boolean;
  /** Each gets what they asked for, or nobody gets anything. */
  readonly approve: (requests: readonly CoinRequest[]) => void;
  readonly takeBack: (request: CoinRequest) => void;
  /** Opens the window in which the leader may say why not. */
  readonly decline: (request: CoinRequest) => void;
  /** Opens the window in which the leader gives less. */
  readonly giveLess: (request: CoinRequest) => void;
  /** Those windows, to be drawn once beside the requests. */
  readonly windows: ReactNode;
}

/** Requests that were ended here, and how each of them was. */
type Ended = (requests: readonly CoinRequest[], endOf: (request: CoinRequest) => RequestEnd) => void;

/** What can be done about the requests of the team, once for all that stand together. The presses are those of the list they stand in; `onEnd` hears what came of them. */
export function useRequestDeeds(props: PartProps<InTeam>, { act }: Pick<Deeds, "act">, onEnd: Ended = () => undefined): RequestDeeds {
  const { state, onWay } = props;
  const { teamId } = state;
  return {
    free: freeCoins(state, onWay),
    isOnWay: (request) => isAnswered(request, onWay),
    approve: async (all) => {
      const items = all.map(({ requestId, amount }) => ({ requestId, amount }));
      if (await act("grant", { teamId, items }, all.length === 1 ? all[0]!.player.name : "")) onEnd(all, ({ amount }) => ({ state: "approved", granted: amount }));
    },
    takeBack: async (request) => {
      if (await act("request/cancel", { teamId, requestId: request.requestId }, request.player.name)) onEnd([request], () => ({ state: "cancelled" }));
    },
    ...useRequestWindows(props, onEnd)
  };
}

const WINDOWS = { decline: DeclineDialog, less: GrantDialog } as const;

/** The windows of one request. They close by themselves when it is over: somebody else has ended it, or leads now. */
function useRequestWindows(props: PartProps<InTeam>, onEnd: Ended): Pick<RequestDeeds, "decline" | "giveLess" | "windows"> {
  const { state, playClick } = props;
  const { open, nth, openWith, close } = useOneWindow<{ readonly deed: keyof typeof WINDOWS; readonly requestId: string }>();
  const asked = state.role === "leader" ? state.requests.find(({ requestId }) => requestId === open?.requestId) : undefined;
  const openFor = (deed: keyof typeof WINDOWS) => ({ requestId }: CoinRequest): void => {
    playClick();
    openWith({ deed, requestId });
  };
  const done = (request: CoinRequest) => (end: RequestEnd): void => {
    onEnd([request], () => end);
    close();
  };
  const closeByHand = (): void => {
    playClick();
    close();
  };
  const windowFor = (deed: keyof typeof WINDOWS): ReactNode => {
    const Window = WINDOWS[deed];
    return <Presence open={open?.deed === deed && asked !== undefined}>{asked === undefined ? null : <Window key={nth} {...props} request={asked} onDone={done(asked)} onClose={closeByHand} />}</Presence>;
  };
  return {
    decline: openFor("decline"),
    giveLess: openFor("less"),
    windows: (
      <OverLayer>
        {windowFor("decline")}
        {windowFor("less")}
      </OverLayer>
    )
  };
}

/** Whether the leader can give what was asked for, as far as the page knows. */
export const canPay = (state: InTeam): boolean => state.role === "leader" && state.may.pay;

/** So many coins the bank has too few for this one; the leader reads that, and nobody else. */
export const missingFor = (state: InTeam, { amount }: CoinRequest, free: number): number => (canPay(state) ? Math.max(0, amount - free) : 0);

type SignsProps = Pick<PartProps<InTeam>, "state" | "t" | "labels"> & {
  readonly request: CoinRequest;
  readonly deeds: RequestDeeds;
  /** The element, or several, that say whose request it is. */
  readonly nameId: string;
};

/** The cross and the tick beside a request, as far as they are the player's: the leader answers it, and whoever asked takes it back. */
export function RequestSigns({ request, deeds, state, t, labels, nameId }: SignsProps) {
  if (state.role !== "leader" && !request.isMine) return null;
  const isBusy = deeds.isOnWay(request);
  const [no, noWord] = request.isMine ? [deeds.takeBack, labels.cancel] : [deeds.decline, t("decline")];
  return (
    <span className="tmSigns">
      <Sign is="no" label={noWord} nameId={nameId} isBusy={isBusy} onPress={unless(isBusy, () => no(request))} />
      {state.role === "leader" ? <ApproveSign request={request} deeds={deeds} state={state} t={t} nameId={nameId} isBusy={isBusy} /> : null}
    </span>
  );
}

function ApproveSign({ request, deeds, state, t, nameId, isBusy }: Omit<SignsProps, "labels"> & { readonly isBusy: boolean }) {
  const isOff = isBusy || !canPay(state) || missingFor(state, request, deeds.free) > 0;
  return <Sign is="yes" label={t("approve")} nameId={nameId} isBusy={isOff} onPress={unless(isOff, () => deeds.approve([request]))} />;
}

/** A sign that can not be pressed keeps the keyboard's place, so it is pressed all the same. */
const unless = (isOff: boolean, act: () => void) => (): void => {
  if (!isOff) act();
};

/** What became of a request, in a word. */
export function endWords(t: TeamTexts, { amount }: Pick<CoinRequest, "amount">, end: RequestEnd): string {
  switch (end.state) {
    case "approved":
      return end.granted < amount ? t("requestLess", { coins: end.granted }) : t("requestApproved");
    case "declined":
      return t("requestDeclined");
    case "cancelled":
      return t("requestCancelled");
    case "expired":
      return t("requestExpired");
  }
}

// ---- the list ----

const TITLE_ID = "teams-requests";
/** As wide as a face is on a phone, the largest of its places (teams.css). */
const FACE = 34;

/** So long a leader may take over the next one before what is answered makes room: rows that rise as the hand comes down take the press with them. */
const READS_MS = 3_000;

/** What waits for the leader: who wants to join, and who asks for coins. All members see it, and whoever asked reads the answer here. */
export function Requests(props: PartProps<InTeam>) {
  const { state, t, locale } = props;
  const { isBusy, hand } = useSteadyHand(READS_MS);
  const { rows, endOf, tell, putAway } = useWaiting(state, isBusy);
  const [said, setSaid] = useState("");
  const presses = useDeeds(props);
  const deeds = useRequestDeeds(props, presses, (ended, endFor) => {
    ended.forEach((request) => tell(request.requestId, endFor(request)));
    setSaid(endedWords(t, ended, endFor));
  });
  const joining = useApplicants(props, presses, setSaid);
  const when = useWhen(locale);
  const { part, isInUse, keeps } = useKeepsFocus();
  // A line that comes or goes in a row moves what is under it.
  const calm = useCalm(rows.map((row) => `${row.id} ${"asks" in row && missingFor(state, row.asks, deeds.free) > 0}`).join());
  const calmDeeds: RequestDeeds = { ...deeds, approve: calm(deeds.approve), takeBack: calm(deeds.takeBack), decline: calm(deeds.decline), giveLess: calm(deeds.giveLess) };

  const waiting = rows.filter(({ isOver }) => !isOver);
  const { notDone } = presses;
  const refusedRow = rowOf(notDone, waiting);
  return (
    <>
      {rows.length === 0 && !isInUse ? null : (
        <section ref={part} className="tmRequests" aria-labelledby={TITLE_ID} tabIndex={-1} {...hand} {...keeps}>
          <Head {...props} deeds={calmDeeds} count={waiting.length} asking={asksIn(waiting)} />
          {notDone === null || refusedRow !== undefined ? null : <Problem {...props} notDone={notDone} />}
          {rows.length === 0 ? <p className="tmQuietLine">{t("noRequests")}</p> : null}
          <ul>
            {rows.map((row) => {
              const { id, isOver } = row;
              const shared = { ...props, isOver, notDone: row === refusedRow ? notDone : null };
              if ("joins" in row) return <JoinRow key={id} {...shared} joins={row.joins} joining={{ ...joining, answer: calm(joining.answer) }} />;
              return <CoinRow key={id} {...shared} asks={row.asks} deeds={calmDeeds} when={when} end={endOf(id)} onPutAway={putAway(row)} />;
            })}
          </ul>
          <p className="srOnly" role="status">
            {said}
          </p>
        </section>
      )}
      {deeds.windows}
    </>
  );
}

const rowOf = (notDone: NotDone | null, waiting: readonly WaitingRow[]): WaitingRow | undefined => waiting.find((row) => whoWaits(row).name === notDone?.about);
const asksIn = (waiting: readonly WaitingRow[]): readonly CoinRequest[] => waiting.flatMap((row) => ("asks" in row ? [row.asks] : []));

/** For who can not see it: whose request was ended, and how; of several, how many coins went. */
const endedWords = (t: TeamTexts, ended: readonly CoinRequest[], endOf: (request: CoinRequest) => RequestEnd): string =>
  ended.length > 1 ? t("requestLess", { coins: sumOf(ended) }) : ended.map((request) => `${request.player.name}: ${endWords(t, request, endOf(request))}`).join("");

/** Whoever used the list goes on from it when what they had pressed is gone: not on what comes next, which would be a yes to somebody else. */
function useKeepsFocus(): { readonly part: RefObject<HTMLElement | null>; readonly isInUse: boolean; readonly keeps: object } {
  const part = useRef<HTMLElement>(null);
  const [isInUse, setIsInUse] = useState(false);
  useLayoutEffect(() => {
    if (isInUse && document.activeElement === document.body) part.current?.focus({ preventScroll: true });
  });
  const keeps = {
    onFocus: () => setIsInUse(true),
    onBlur: ({ relatedTarget: next, currentTarget }: FocusEvent<HTMLElement>) => {
      // From one of its windows the player comes back.
      if (next !== null && !currentTarget.contains(next) && next.closest('[role="dialog"]') === null) setIsInUse(false);
    }
  };
  return { part, isInUse, keeps };
}

type HeadProps = PartProps<InTeam> & { readonly deeds: RequestDeeds; readonly count: number; readonly asking: readonly CoinRequest[] };

/** How many wait; and what is left in the bank when all of them get what they ask for. */
function Head({ count, ...props }: HeadProps) {
  const { state, t, locale, deeds, asking } = props;
  const leftId = useId();
  const left = deeds.free - sumOf(asking);
  return (
    <header>
      <h3>
        <span id={TITLE_ID}>{t("requests")}</span>
        {state.role === "leader" && count > 0 ? <span className="tmNumber">{count}</span> : null}
      </h3>
      {canPay(state) ? (
        <>
          {asking.length > 1 ? <ApproveAll {...props} left={left} leftId={leftId} /> : null}
          {asking.length > 1 || (asking.length === 1 && left >= 0) ? <Left id={leftId} left={left} t={t} locale={locale} /> : null}
        </>
      ) : null}
    </header>
  );
}

/** One yes for all who ask for coins. */
function ApproveAll({ t, locale, deeds, asking, left, leftId }: Omit<HeadProps, "count"> & { readonly left: number; readonly leftId: string }) {
  const isOnWay = asking.some(deeds.isOnWay);
  const isOff = isOnWay || left < 0;
  const coins = sumOf(asking);
  const words = t("approveAll", { coins });
  return (
    <Button variant="secondary" size="sm" className="tmApproveAll" title={words} aria-label={words} aria-describedby={leftId} aria-disabled={isOff || undefined} aria-busy={isOnWay || undefined} onClick={unless(isOff, () => deeds.approve(asking))}>
      {t("allRequests")}
      <span className="tmCoins">
        <CoinIcon />
        {formatNumber(locale, coins)}
      </span>
      <svg className="iconSvg" viewBox="0 0 24 24" aria-hidden="true">
        <path d="m5 12.5 4.6 4.6L19 7.5" />
      </svg>
    </Button>
  );
}

function Left({ id, left, t, locale }: Pick<PartProps<unknown>, "t" | "locale"> & { readonly id: string; readonly left: number }) {
  return left < 0 ? (
    <p id={id} className="tmLeft" data-short>
      {t("bankMissing", { missing: -left })}
    </p>
  ) : (
    <p id={id} className="tmLeft">
      {t("leftAfter")} <b>{formatNumber(locale, left)}</b>
    </p>
  );
}

function Problem({ notDone, locale, state }: Pick<PartProps<InTeam>, "locale" | "state"> & { readonly notDone: NotDone }) {
  return (
    <p className="tmProblem" role="alert">
      {notDoneText(locale, notDone, state.payoutsFrom)}
    </p>
  );
}

interface RowProps extends PartProps<InTeam> {
  readonly isOver: boolean;
  /** Why the last press on this row was not done. */
  readonly notDone: NotDone | null;
}

/** The face of whoever stands in a row, and the way to their card. */
function useCard(player: Applicant, state: InTeam) {
  const loadout = state.members.find((mate) => mate.player.u === player.u)?.loadout;
  const avatarSrc = avatarUrl(player.avatar);
  return { avatarSrc, loadout, card: usePlayerOpener()(accountOf(player.u, { name: player.name, avatarSrc, loadout })) };
}

// ---- who wants to join ----

interface Joining {
  readonly isOnWay: (who: Applicant) => boolean;
  /** There may be no place for one more. */
  readonly isFull: boolean;
  readonly answer: (yesTo: { readonly who: Applicant; readonly accept: boolean }) => void;
  readonly endOf: (who: Applicant) => string | undefined;
}

function useApplicants({ state, t, onWay }: PartProps<InTeam>, { act }: Pick<Deeds, "act">, say: (words: string) => void): Joining {
  const [ends, setEnds] = useState<ReadonlyMap<string, string>>(new Map());
  const letsIn = (press: Press): boolean => press.deed === "applications/answer" && press.body.accept;
  return {
    isOnWay: ({ u }) => onWay.some(({ deed, body }) => deed === "applications/answer" && body.player === u),
    isFull: state.members.length + onWay.filter(letsIn).length >= TEAM_CONFIG.maxMembers,
    answer: async ({ who: { u, name }, accept }) => {
      if (!(await act("applications/answer", { teamId: state.teamId, player: u, accept }, name))) return;
      const end = accept ? t("eventJoined", { name }) : t("requestDeclined");
      setEnds((before) => new Map(before).set(u, end));
      say(accept ? end : `${name}: ${end}`);
    },
    endOf: ({ u }) => ends.get(u)
  };
}

function JoinRow({ joins, joining, isOver, notDone, ...props }: RowProps & { readonly joins: Applicant; readonly joining: Joining }) {
  const { state, t } = props;
  const nameId = useId();
  const { avatarSrc, loadout, card } = useCard(joins, state);
  const isTeamFull = state.members.length >= TEAM_CONFIG.maxMembers;
  return (
    <li data-over={isOver || undefined}>
      <PlayerAvatar place="cup" src={avatarSrc} loadout={loadout} listSize={FACE} />
      <div>
        <p className="tmAskName">
          <b id={nameId}>{joins.name}</b>
        </p>
        {isOver ? <p>{joining.endOf(joins)}</p> : <p data-short={isTeamFull || undefined}>{t(isTeamFull ? "refusedFull" : "wantsToJoin")}</p>}
        {notDone === null ? null : <Problem {...props} notDone={notDone} />}
      </div>
      {isOver ? null : (
        <>
          {card === undefined ? null : <OpenPlayer {...card} />}
          <JoinSigns joins={joins} joining={joining} t={t} nameId={nameId} />
        </>
      )}
    </li>
  );
}

function JoinSigns({ joins, joining, t, nameId }: { readonly joins: Applicant; readonly joining: Joining; readonly t: TeamTexts; readonly nameId: string }) {
  const isBusy = joining.isOnWay(joins);
  const isOff = isBusy || joining.isFull;
  const answer = (accept: boolean) => (): void => joining.answer({ who: joins, accept });
  return (
    <span className="tmSigns">
      <Sign is="no" label={t("decline")} nameId={nameId} isBusy={isBusy} onPress={unless(isBusy, answer(false))} />
      <Sign is="yes" label={t("accept")} nameId={nameId} isBusy={isOff} onPress={unless(isOff, answer(true))} />
    </span>
  );
}

// ---- who asks for coins ----

interface CoinRowProps extends RowProps {
  readonly asks: CoinRequest;
  readonly deeds: RequestDeeds;
  readonly when: (at: number) => When;
  /** `undefined`: how it ended was not told. */
  readonly end: RequestEnd | undefined;
  /** For the player's own that was answered: they have read it. */
  readonly onPutAway: (() => void) | null;
}

/** A press on the row, but not on its signs, is for the leader the way to give less, and for the others that to the card of whoever asks. */
function CoinRow(props: CoinRowProps) {
  const { asks, isOver, onPutAway, deeds, when, state, t, locale } = props;
  const { player, reason, at, isMine } = asks;
  const [nameId, sumId, whyId] = [useId(), useId(), useId()];
  const { avatarSrc, loadout, card } = useCard(player, state);
  const missing = isOver ? 0 : missingFor(state, asks, deeds.free);
  const asked = when(at);
  const less: PlayerOpener = { openLabel: `${t("lessInstead")}: ${player.name}`, onOpen: unless(deeds.isOnWay(asks), () => deeds.giveLess(asks)) };
  const opener = canPay(state) && deeds.free > 0 ? less : card;
  const isGone = isOver && onPutAway === null;
  return (
    <li data-request={asks.requestId} data-over={isGone || undefined} title={reason}>
      <PlayerAvatar place="cup" src={avatarSrc} loadout={loadout} listSize={FACE} isOwn={isMine} />
      <div>
        <p className="tmAskName">
          <PlayerName as="strong" id={nameId} variant="compact" loadout={loadout}>
            {player.name}
          </PlayerName>
          <time dateTime={new Date(at).toISOString()} aria-label={asked.said}>
            {asked.short}
          </time>
        </p>
        <RequestWords request={asks} locale={locale} sumId={sumId} />
        <UnderRequest {...props} missing={missing} whyId={whyId} />
      </div>
      {isGone || opener === undefined ? null : <OpenPlayer {...opener} />}
      <BesideRequest {...props} nameId={nameId} saysId={missing > 0 ? `${nameId} ${sumId} ${whyId}` : `${nameId} ${sumId}`} />
    </li>
  );
}

/** How it stands with a request: what is in its way, or the leader's answer for whoever asked. */
function UnderRequest({ asks, isOver, onPutAway, end, notDone, missing, whyId, ...props }: CoinRowProps & { readonly missing: number; readonly whyId: string }) {
  const { state, t } = props;
  if (isOver) return onPutAway === null || end === undefined ? null : <OwnEnd words={endWords(t, asks, end)} end={end} />;
  return (
    <>
      {asks.isMine && state.role === "member" ? <p className="tmQuietLine">{t("waitingForLeader")}</p> : null}
      {missing > 0 ? (
        <p id={whyId} data-short>
          {t("bankMissing", { missing })}
        </p>
      ) : null}
      {notDone === null ? null : <Problem {...props} notDone={notDone} />}
    </>
  );
}

/** The answer, with what the leader has written to it. */
function OwnEnd({ words, end }: { readonly words: string; readonly end: RequestEnd }) {
  const why = end.state === "declined" ? end.answer : null;
  return (
    <p className="tmOwnEnd">
      <span data-end={end.state}>{words}</span>
      {why === null ? null : <q>{why}</q>}
    </p>
  );
}

/** The signs; or what became of the request where they were, so that the row keeps its height. */
function BesideRequest({ asks, isOver, onPutAway, end, deeds, state, t, labels, playClick, nameId, saysId }: CoinRowProps & { readonly nameId: string; readonly saysId: string }) {
  if (!isOver) return <RequestSigns request={asks} deeds={deeds} state={state} t={t} labels={labels} nameId={saysId} />;
  if (onPutAway === null) return <span className="tmEnd" data-end={end?.state}>{end === undefined ? null : endWords(t, asks, end)}</span>;
  const putAway = (): void => {
    playClick();
    onPutAway();
  };
  return (
    <span className="tmSigns">
      <Sign is="no" label={labels.close} nameId={nameId} isBusy={false} onPress={putAway} />
    </span>
  );
}
