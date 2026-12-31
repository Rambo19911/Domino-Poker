"use client";

import { hintsPerRound } from "@domino-poker/shared";
import { useContext, useMemo, useState, type ReactNode } from "react";

import type { UseAuthUser } from "../../lib/auth/useAuthUser";
import { cupTexts } from "../../lib/cup/texts";
import type { AppStrings, Locale } from "../../lib/i18n";
import type { LeagueState, LeagueTable } from "../../lib/league/gameState";
import { ALONE, leagueOpening, leagueTable, personOf, type LeaguePerson } from "../../lib/league/tableView";
import { leagueTexts, type LeagueTexts } from "../../lib/league/texts";
import type { LeagueSeat } from "../../lib/league/useLeagueGame";
import { useLeagueHint } from "../../lib/league/useLeagueHint";
import type { LinkState } from "../../lib/live/sharedConnection";
import { useIsPhonePortrait } from "../../lib/mobileStage";
import type { ConnectionStatus } from "../../lib/mp/clientView";
import type { MpGameTableView } from "../../lib/mp/gameTableView";
import { playOf, reactionSeats } from "../../lib/mp/tablePlayers";
import { useTurnErrorToast } from "../../lib/mp/useTurnErrorToast";
import { LOGO_SRC } from "../../lib/site";
import { TileDown } from "../../lib/slam/useLanding";
import { useLoadout } from "../../lib/store/LoadoutContext";
import { tableEmblem } from "../../lib/store/tableEmblem";
import { useOwned } from "../../lib/store/useOwned";
import { useSteadyEmblem } from "../../lib/store/useSteadyEmblem";
import { formatInstant, formatNumber } from "../../lib/text/format";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { useCountedGame } from "../../lib/visits/useCountedGame";
import { AroundLeague } from "../around/AroundLeague";
import { BackgroundMotion } from "../background/BackgroundMotion";
import { Decor } from "../decor/Decor";
import { Dialog } from "../Dialog";
import { Entrances } from "../entrance/Entrances";
import { ConnectionBanner } from "../mp/ConnectionBanner";
import { EndWindow } from "../mp/EndWindow";
import { MpPlayStage } from "../mp/MpPlayStage";
import { PlayerWindows } from "../profile/PlayerWindows";
import { ReactionMenu } from "../reactions/ReactionMenu";
import { TableReactions } from "../reactions/TableReactions";
import { RulesDialog } from "../RulesDialog";
import { Atmosphere } from "../season/Atmosphere";
import { Presence } from "../usePresence";
import { LeagueEnd } from "./LeagueEnd";

interface Screen {
  readonly seat: LeagueSeat;
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  /** Away from the table. The game waits until its day ends. */
  readonly onLeave: () => void;
}
export interface LeagueTableScreenProps extends Screen {
  readonly auth: Pick<UseAuthUser, "user" | "stats" | "rankBadge" | "token" | "getToken">;
}

/** The day's game of the weekly league: the multiplayer table with one person at it, no clock, no chat and no gifts. */
export function LeagueTableScreen({ auth, ...screen }: LeagueTableScreenProps) {
  const { seat: { state }, audio, labels, locale, onLeave } = screen;
  const t = useMemo(() => leagueTexts(locale), [locale]);
  const loadout = useLoadout();
  const { user, stats, rankBadge } = auth;
  const me = useMemo(() => personOf({ user, stats, rankBadge }, loadout), [user, stats, rankBadge, loadout]);
  const table = useMemo(() => leagueTable(state, me), [state, me]);
  const owned = useOwned(auth.token, auth.getToken);
  const leave = (): void => {
    audio.play("uiClick");
    onLeave();
  };
  return (
    <main className="gameShell mpRoomBg">
      <BackgroundMotion screen="mp-room" />
      <Atmosphere place="table" />
      {state.table !== null && table !== null ? (
        // The game of another day is not the next moment of this one.
        <Table key={state.table.day} {...screen} t={t} me={me} held={state.table} table={table} hints={hintsPerRound(owned ?? [])} token={auth.token} onLeave={leave} />
      ) : (
        <BeforeTable {...screen} t={t} onLeave={leave} />
      )}
      <Presence open={state.over !== null && table === null}>
        {state.over && <LeagueEnd over={state.over} day={state.over.day} table={null} token={auth.token} labels={labels} locale={locale} t={t} onClose={leave} />}
      </Presence>
    </main>
  );
}

interface TableProps extends Screen {
  readonly t: LeagueTexts;
  readonly me: LeaguePerson;
  readonly token: string | null;
  readonly held: LeagueTable;
  readonly table: MpGameTableView;
  /** How many hints of the Sage the player has in a round. */
  readonly hints: number;
}

function Table({ seat, audio, labels, locale, t, me, held, table, hints, token, onLeave }: TableProps) {
  const { state, game } = seat;
  const { link, over } = state;
  const isOver = isEnded(state, table);
  const [opened, setOpen] = useState<"rules" | "leave" | null>(null);
  const open = stillOpen(opened, isOver);
  const isPhone = useIsPhonePortrait();
  const hint = useLeagueHint(seat, hints);
  const problem = useProblem(state, t);
  const emblem = useSteadyEmblem(tableEmblem(LOGO_SRC, me.loadout), held.day);
  // Against bots, as the visits count games: `online` is a table with other people.
  useCountedGame("poker", held.day, isOver);

  const click = (): void => audio.play("uiClick");
  const show = (window: typeof opened): void => {
    click();
    setOpen(window);
  };
  // Only the player's own seat: a bot would be offered gifts.
  const reacting = reactionSeats(table, labels).filter(({ self }) => self);
  return (
    <>
      <Decor place="table" full={false} />
      <TableReactions labels={labels} room={held.view.gameId} on={!isOver} seats={reacting} line={ALONE} clock={null}>
        <PlayerWindows labels={labels} playClick={click} table={{ play: { ...playOf(table), over: isOver }, clock: null }}>
          <MpPlayStage
            audio={audio}
            labels={labels}
            table={table}
            live={link === "open"}
            errorToast={problem}
            hint={hint}
            ownsBot={hints > 0}
            emblem={emblem}
            showsWinner
            stageOverlay={<OverTable table={table} isPhone={isPhone} t={t} locale={locale} isElsewhere={link === "stopped" && !isOver} onPlayHere={() => game?.playHere()} />}
            infoPanelBelow={isPhone ? undefined : <AroundLeague token={token} table={table} locale={locale} t={t} />}
            onSubmitBid={(bid) => game?.bid(bid)}
            onSubmitMove={(move) => game?.move(move)}
            onOpenEye={(press) => game?.openEye(press) ?? false}
            eyeRefusal={state.eyeRefusal ?? undefined}
            onShowRules={() => show("rules")}
            onShowExit={isOver ? onLeave : () => show("leave")}
          >
            <EndWindow open={isOver}>
              <LeagueEnd over={over} day={held.day} table={table} token={token} labels={labels} locale={locale} t={t} onClose={onLeave} />
            </EndWindow>
          </MpPlayStage>
        </PlayerWindows>
        <ReactionMenu />
      </TableReactions>
      <Entrances opening={leagueOpening(held, me, isPhone)} seats={table.seats.map(({ visualSeat }) => visualSeat)} />

      <Line link={link} labels={labels} />
      <Presence open={open === "rules"}>
        <RulesDialog audio={audio} labels={labels} onClose={() => setOpen(null)} />
      </Presence>
      <Presence open={open === "leave"}>
        <LeaveQuestion t={t} locale={locale} onStay={() => show(null)} onLeave={onLeave} />
      </Presence>
    </>
  );
}

/** There is nothing to leave any more once the game is over. */
const stillOpen = (window: "rules" | "leave" | null, isOver: boolean) => (window === "leave" && isOver ? null : window);

/** A game without a result is over too, once its day is. */
const isEnded = ({ over }: LeagueState, { phase }: MpGameTableView): boolean => over !== null || phase === "gameEnd";

const STATUS: Readonly<Record<Exclude<LinkState, "stopped">, ConnectionStatus>> = { idle: "connecting", connecting: "connecting", open: "connected", lost: "reconnecting" };

/** How the line is. Where it was taken by another tab the table says so itself. */
function Line({ link, labels }: { readonly link: LinkState; readonly labels: AppStrings }) {
  if (link === "stopped") return null;
  return (
    <div className="mpGameConnection">
      <ConnectionBanner status={STATUS[link]} floating labels={labels} />
    </div>
  );
}

/** Says for a moment that a bid, a tile or a question to the Sage was not taken. */
function useProblem({ refusal }: LeagueState, t: LeagueTexts): string | null {
  return useTurnErrorToast(useMemo(() => (refusal === null ? undefined : { code: refusal.code, message: t("failed") }), [refusal, t]));
}

/** What only this table says, on the stage over the multiplayer table. Its places are those of a table of the cup. */
function OverTable({ table, isPhone, isElsewhere, t, locale, onPlayHere }: Pick<TableProps, "table" | "t" | "locale"> & { readonly isPhone: boolean; readonly isElsewhere: boolean; readonly onPlayHere: () => void }) {
  const { phase, currentRound: round, totalRounds: rounds, viewerSeat } = table;
  const down = useContext(TileDown);
  return (
    <div className="cupTableLayer" data-phone={isPhone || undefined}>
      {isPhone ? (
        <div className="cupTableTop leagueTop">
          <span className="cupTablePill">{t("roundOf", { round, rounds })}</span>
          <span className="cupTablePill">
            {t("pointsToday")} <b>{formatNumber(locale, viewerSeat?.totalScore ?? 0)}</b>
          </span>
        </div>
      ) : null}
      {isElsewhere ? (
        <div className="cupTableBanners">
          <div className="cupTableBanner glass" role="status">
            <Elsewhere t={t} onPlayHere={onPlayHere} />
          </div>
        </div>
      ) : null}
      {phase === "roundEnd" && down ? (
        <div className="cupTableCenterCard glass" role="status">
          <b>{cupTexts(locale)("ttRoundOver", { round, rounds })}</b>
        </div>
      ) : null}
    </div>
  );
}

function Elsewhere({ t, onPlayHere }: { readonly t: LeagueTexts; readonly onPlayHere: () => void }) {
  return (
    <>
      <span>{t("elsewhere")}</span>
      <button className="mpPrimaryButton" type="button" onClick={onPlayHere}>
        {t("playHere")}
      </button>
    </>
  );
}

/** The game has not come yet, or cannot. */
function BeforeTable({ seat: { state, game }, labels, t, onLeave }: Screen & { readonly t: LeagueTexts }) {
  if (state.over !== null) return null;
  return (
    <div className="cupTableOpening" role="status">
      {state.link === "stopped" ? <Elsewhere t={t} onPlayHere={() => game?.playHere()} /> : <span>{waitingWords(state, labels, t)}</span>}
      <button className="mpPrimaryButton" type="button" onClick={onLeave}>
        {t("leave")}
      </button>
    </div>
  );
}

const WHY_NONE: Readonly<Partial<Record<NonNullable<LeagueState["problem"]>, "counting" | "leagueOff">>> = { counting: "counting", switched_off: "leagueOff" };

function waitingWords({ link, problem }: LeagueState, labels: AppStrings, t: LeagueTexts): ReactNode {
  if (link === "lost") return labels.mpConnReconnecting;
  if (problem === null) return labels.mpConnConnecting;
  return t(WHY_NONE[problem] ?? "loadFailed");
}

/** Every day of the league ends at this hour. */
const MIDNIGHT = 0;

function LeaveQuestion({ t, locale, onStay, onLeave }: { readonly t: LeagueTexts; readonly locale: Locale; readonly onStay: () => void; readonly onLeave: () => void }) {
  return (
    <Dialog ariaLabelledBy="league-leave-title" className="alertDialog" onEscape={onStay}>
      <h2 id="league-leave-title">{t("leaveAsk")}</h2>
      <p>{t("leaveMeans", { clock: formatInstant(locale, MIDNIGHT, "time", "UTC") })}</p>
      <div className="dialogActions">
        <button className="textButton" type="button" onClick={onStay} autoFocus>
          {t("stay")}
        </button>
        <button className="primaryButton" type="button" onClick={onLeave}>
          {t("leave")}
        </button>
      </div>
    </Dialog>
  );
}
