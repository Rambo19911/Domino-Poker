"use client";

import { useContext, useEffect, useMemo, useRef, useState } from "react";

import { CUP_EMBLEM_SRC } from "../../../lib/cup/emblem";
import { cupFormat, type CupFormat } from "../../../lib/cup/format";
import type { CupModel } from "../../../lib/cup/model";
import { ownTable } from "../../../lib/cup/ownTable";
import { stageName } from "../../../lib/cup/stageText";
import { cupVictory, finalHonour } from "../../../lib/cup/table/cupVictory";
import { fateAt, matchOutcome, rankingRows, type MatchOutcome } from "../../../lib/cup/table/matchOutcome";
import { minutesToNextStage, tableCup, type TableScreen } from "../../../lib/cup/table/tableScreen";
import { nextTablePlays, nextTableWaits, tableName, unreadLines, type HeldTable, type TableMessage } from "../../../lib/cup/table/tableState";
import { cupTableView } from "../../../lib/cup/table/tableView";
import { chatProblemText, turnProblemText } from "../../../lib/cup/table/tableWords";
import type { CupTableApi } from "../../../lib/cup/table/useCupTable";
import { cupTexts, type CupTexts } from "../../../lib/cup/texts";
import type { UseCup } from "../../../lib/cup/useCup";
import { cupOpening } from "../../../lib/entrance/opening";
import type { AppStrings, Locale } from "../../../lib/i18n";
import { clockOf, playOf, reactionSeats } from "../../../lib/mp/tablePlayers";
import { useGivingWay } from "../../../lib/profile/useGivingWay";
import { useIsPhonePortrait } from "../../../lib/mobileStage";
import { TileDown } from "../../../lib/slam/useLanding";
import { tableEmblem } from "../../../lib/store/tableEmblem";
import { tableEffects } from "../../../lib/tableEffects";
import type { AudioSettings } from "../../../lib/useAudioSettings";
import { loadLaurel } from "../../../lib/victory/effects/laurelArt";
import { AroundCup } from "../../around/AroundCup";
import { BackgroundMotion } from "../../background/BackgroundMotion";
import { Decor } from "../../decor/Decor";
import { Dialog } from "../../Dialog";
import { Entrances } from "../../entrance/Entrances";
import { ChatIcon } from "../../ui/ChatIcon";
import { RulesDialog } from "../../RulesDialog";
import { Presence } from "../../usePresence";
import { EndWindow } from "../../mp/EndWindow";
import { MpPlayStage } from "../../mp/MpPlayStage";
import { PlayerWindows } from "../../profile/PlayerWindows";
import { ReactionMenu } from "../../reactions/ReactionMenu";
import { TableReactions } from "../../reactions/TableReactions";
import { Atmosphere } from "../../season/Atmosphere";
import { countdownClock } from "../../../lib/text/format";
import { useCountedGame } from "../../../lib/visits/useCountedGame";
import { Countdown } from "../../Countdown";

import { CupTableChat } from "./CupTableChat";
import { CupTableEnd, localNow, secondsOf } from "./CupTableEnd";

/** Every table of the tournament has it: a cup has no host. */
const CUP_EMBLEM = tableEmblem(CUP_EMBLEM_SRC);

type Shown = Extract<TableScreen, { kind: "table" }>;

/**
 * A cup table on the whole screen: the multiplayer table drawn from the cup's
 * view, the cup's moments over it, its chat, and how it ended. What to draw
 * is `tableScreen`'s; this only draws it.
 */
export function CupTableScreen({
  api,
  cup: cupApi,
  locale,
  audio,
  labels,
  viewerId
}: {
  readonly api: CupTableApi;
  readonly cup: UseCup;
  readonly locale: Locale;
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly viewerId: string | null;
}) {
  const t = useMemo(() => cupTexts(locale), [locale]);
  const f = useMemo(() => cupFormat(locale), [locale]);
  const screen = api.screen;
  if (screen.kind === "none") return null;
  if (screen.kind === "opening") {
    return (
      <main className="gameShell mpRoomBg cupTableShell">
        <BackgroundMotion screen="mp-room" />
        <Atmosphere place="table" />
        <div className="cupTableOpening" role="status">
          <span>{t("ttOpening")}</span>
          <button className="mpPrimaryButton" type="button" onClick={api.leave}>
            {t("ttBackToCup")}
          </button>
        </div>
      </main>
    );
  }
  return <ShownTable api={api} cupApi={cupApi} screen={screen} t={t} f={f} locale={locale} audio={audio} labels={labels} viewerId={viewerId} />;
}

function ShownTable({
  api,
  cupApi,
  screen,
  t,
  f,
  locale,
  audio,
  labels,
  viewerId
}: {
  readonly api: CupTableApi;
  readonly cupApi: UseCup;
  readonly screen: Shown;
  readonly t: CupTexts;
  readonly f: CupFormat;
  readonly locale: Locale;
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly viewerId: string | null;
}) {
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [rules, setRules] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  /** When the last line the player saw in the phone's chat sheet was written. */
  const [chatSeenAt, setChatSeenAt] = useState<number | null>(null);
  /** The last model seen of the table's own cup, for once the server shows the next one. */
  const seen = useRef<CupModel | null>(null);
  const phone = useIsPhonePortrait();
  const { held, role } = screen;
  const { view } = held.message;
  useCountedGame("online", role === "watch" ? null : `${view.cupId}:${view.stage}:${view.tableNo}`, screen.ending?.kind === "result");
  const showChat = (open: boolean): void => {
    setChatOpen(open);
    setChatSeenAt(held.chat.at(-1)?.at ?? null);
  };
  const unread = chatOpen ? 0 : unreadLines(held.chat, chatSeenAt);
  const model = tableCup(view.cupId, cupApi.data.status === "ready" ? cupApi.data.cup : null, seen.current);
  useEffect(() => {
    seen.current = model;
  }, [model]);
  const live = cupApi.live;
  const stageRow = model?.stages[view.stage];
  const shownName = t("ttTableName", { stage: stageRow === undefined ? "" : stageName(stageRow.stage, t), table: view.tableNo });
  const isFinal = stageRow?.stage.rule === "final";
  useEffect(() => {
    if (isFinal && tableEffects.on()) void loadLaurel();
  }, [isFinal]);
  const played = screen.ending === null && !screen.restoring && held.closedAt === null;
  const table = {
    ...cupTableView(held.message, {
      words: { bot: t("botLabel"), autopilot: t("ttSeatAutopilot") },
      moving: api.state.moving,
      offset: held.offset,
      here: !played ? "gone" : api.link === "open" ? "live" : "offline"
    }),
    victor:
      screen.ending?.kind === "result" && !nextTablePlays(api.state)
        ? cupVictory(screen.ending.result, view.seats, viewerId, isFinal ? (place) => finalHonour(place, t, labels.localeCode) : null)
        : null
  };

  const clock = clockOf(table, labels);
  const play = { ...playOf(table), over: screen.ending !== null };
  useGivingWay(phone && chatOpen, play, () => showChat(false));

  const outcome = screen.ending?.kind === "result" && model !== null ? outcomeOf(screen.ending.result, held, model, live, viewerId) : null;
  const prizes = model === null ? null : prizesOf(model);
  const rows =
    screen.ending?.kind === "result" ? rankingRows(screen.ending.result, view.seats, t("botLabel"), viewerId, isFinal ? prizes : null) : [];
  const winnerName = rows.find((row) => row.place === 1)?.name ?? null;

  const askLeave = (): void => {
    audio.play("uiClick");
    if (role === "watch" || screen.ending !== null) api.leave();
    else setConfirmLeave(true);
  };

  const chat = (
    <CupTableChat
      labels={labels}
      t={t}
      lines={held.chat}
      draft={api.state.draft}
      sending={api.state.sending !== null}
      problem={screen.chatProblem === null ? null : chatProblemText(screen.chatProblem, t)}
      onDraft={api.draft}
      onSend={api.chat}
    />
  );

  const overlay = (
    <div className="cupTableLayer" data-phone={phone || undefined}>
      <div className="cupTableTop">
        {role === "watch" ? (
          <span className="cupTablePill" data-kind="watch">
            {t("ttWatchingLabel", { table: shownName })}
          </span>
        ) : (
          <span className="cupTablePill">{shownName}</span>
        )}
        {phone ? (
          <span className="cupTablePill" data-kind="round">
            {t("ttRoundOf", { round: view.game.currentRound, rounds: view.game.totalRounds })}
          </span>
        ) : null}
        {screen.recovered !== null ? (
          <span className="cupTablePill" data-kind="recovered" role="status">
            {t("ttRecovered", { round: screen.recovered })}
          </span>
        ) : null}
      </div>

      <div className="cupTableBanners">
        {screen.paused ? (
          <div className="cupTableBanner glass" data-kind="paused" role="status">
            <b>{t("ttPausedTitle")}</b>
            <span>{t("ttPausedLine")}</span>
          </div>
        ) : null}
        <LinkBanner api={api} t={t} role={role} />
      </div>

      {screen.autopilot && played && api.link === "open" ? (
        <div className="cupTableAutopilot glass" role="status">
          <b>{t("ttAutopilotNotice")}</b>
          <button className="mpPrimaryButton" type="button" onClick={api.resume}>
            {t("ttImBack")}
          </button>
        </div>
      ) : null}

      <MomentCard screen={screen} t={t} f={f} role={role} />

      {screen.restoring ? (
        <div className="mpPreGameOverlay cupTableMoment" role="status">
          <div className="mpPreGameCard glass">
            <span className="mpPreGameLabel">{t("ttRestoringTitle")}</span>
            <span className="cupTableMomentLine">{t("ttRestoringLine")}</span>
          </div>
        </div>
      ) : null}

      {phone ? (
        <button
          className="cupTableChatToggle glass"
          type="button"
          aria-label={t("ttChatOpen")}
          aria-expanded={chatOpen}
          data-unread={unread > 0 || undefined}
          onClick={() => showChat(!chatOpen)}
        >
          <ChatIcon />
          {/* Keyed by the count: each new line brings the badge in again. */}
          {unread > 0 ? (
            <i className="cupTableChatCount" key={unread} aria-hidden="true">
              {unread}
            </i>
          ) : null}
        </button>
      ) : null}
    </div>
  );

  return (
    <main className="gameShell mpRoomBg cupTableShell" data-role={role}>
      <BackgroundMotion screen="mp-room" />
      <Atmosphere place="table" />
      <Decor place="table" full={false} />
      <TableReactions labels={labels} room={tableName(view)} on={played && screen.moment.kind !== "countdown"} seats={reactionSeats(table, labels)} line={api.reactions} clock={clock}>
        <PlayerWindows
          labels={labels}
          playClick={() => audio.play("uiClick")}
          table={{ play, clock }}
        >
          <MpPlayStage
            // Another table is not the next moment of this one.
            key={tableName(view)}
            audio={audio}
            labels={labels}
            table={table}
            live={api.link === "open"}
            errorToast={screen.turnProblem === null ? null : turnProblemText(screen.turnProblem, t)}
            stageOverlay={overlay}
            reactionSide="right"
            showsWinner
            infoPanelBelow={
              phone ? undefined : (
                <>
                  <AroundCup live={live?.state ?? null} at={view} round={view.game.currentRound} rounds={view.game.totalRounds} isTurn={table.isViewerTurn} locale={locale} t={t} />
                  <div className="cupTableChatDock" data-frame="corners">{chat}</div>
                </>
              )
            }
            emblem={CUP_EMBLEM}
            onSubmitBid={api.bid}
            onSubmitMove={api.move}
            onOpenEye={api.openEye}
            eyeRefusal={api.state.eyeRefusal ?? undefined}
            onShowRules={() => setRules(true)}
            onShowExit={askLeave}
          >
            <EndWindow open={screen.ending !== null}>
              {screen.ending !== null ? (
                <CupTableEnd
                  ending={screen.ending}
                  outcome={outcome}
                  rows={rows}
                  winnerName={winnerName}
                  entryFee={model?.entryFee ?? 0}
                  backAt={screen.backAt}
                  nextTable={nextTableWaits(api.state)}
                  t={t}
                  f={f}
                  onBack={api.leave}
                />
              ) : null}
            </EndWindow>
          </MpPlayStage>

          {phone && chatOpen ? (
            <div className="cupTableChatSheet glass" data-frame="off" role="dialog" aria-label={t("ttChat")}>
              <button className="cupTableChatClose" type="button" aria-label={labels.close} onClick={() => showChat(false)}>
                ×
              </button>
              {chat}
            </div>
          ) : null}
        </PlayerWindows>
        <ReactionMenu />
      </TableReactions>

      <Entrances opening={cupOpening(held, table)} seats={table.seats.map(({ visualSeat }) => visualSeat)} />

      <Presence open={confirmLeave && screen.ending === null}>
        <Dialog ariaLabelledBy="cup-table-leave-title" className="alertDialog" onEscape={() => setConfirmLeave(false)}>
          <h2 id="cup-table-leave-title">{t("ttLeaveTitle")}</h2>
          <p>{t("ttLeaveLine")}</p>
          <div className="dialogActions">
            <button className="textButton" type="button" onClick={() => setConfirmLeave(false)} autoFocus>
              {t("ttLeaveStay")}
            </button>
            <button
              className="primaryButton"
              type="button"
              onClick={() => {
                setConfirmLeave(false);
                api.leave();
              }}
            >
              {t("ttLeaveGo")}
            </button>
          </div>
        </Dialog>
      </Presence>

      <Presence open={rules}>
        <RulesDialog audio={audio} labels={labels} onClose={() => setRules(false)} />
      </Presence>
    </main>
  );
}

function MomentCard({ screen, t, f, role }: { readonly screen: Shown; readonly t: CupTexts; readonly f: CupFormat; readonly role: "seat" | "watch" }) {
  const { moment } = screen;
  const { game } = screen.held.message.view;
  const down = useContext(TileDown);
  if (screen.ending !== null || screen.restoring) return null;
  switch (moment.kind) {
    case "countdown":
      return (
        <div className="mpPreGameOverlay cupTableMoment" role="timer">
          <div className="mpPreGameCard glass">
            <span className="mpPreGameLabel">{role === "seat" ? t("ttStartsIn") : t("ttWatchStartsIn")}</span>
            <strong className="mpPreGameSeconds">
              <Countdown until={moment.until} now={localNow}>
                {countdownClock}
              </Countdown>
            </strong>
            <span className="cupTableMomentLine">{t("ttRoundOf", { round: 1, rounds: game.totalRounds })}</span>
          </div>
        </div>
      );
    case "dealing":
      return (
        <div className="cupTableCenterCard glass" role="status">
          <b>{t("ttDealing", { round: game.currentRound, rounds: game.totalRounds })}</b>
        </div>
      );
    case "roundResult":
      return !down ? null : (
        <div className="cupTableCenterCard glass" data-kind="roundResult" role="status">
          <b>{t("ttRoundOver", { round: moment.round, rounds: game.totalRounds })}</b>
          {moment.round >= game.totalRounds ? (
            <span>{t("ttLastRound")}</span>
          ) : moment.until !== null ? (
            <span>
              <Countdown until={moment.until} now={localNow}>
                {(parts) => t("ttNextRoundIn", { seconds: f.seconds(secondsOf(parts) * 1000) })}
              </Countdown>
            </span>
          ) : null}
        </div>
      );
    case "play":
    case "over":
      return null;
  }
}

function LinkBanner({ api, t, role }: { readonly api: CupTableApi; readonly t: CupTexts; readonly role: "seat" | "watch" }) {
  if (api.link === "stopped") {
    return (
      <div className="cupTableBanner glass" data-kind="elsewhere" role="status">
        <span>{t("ttOtherTab")}</span>
        <button className="mpPrimaryButton" type="button" onClick={api.playHere}>
          {t("ttPlayHere")}
        </button>
      </div>
    );
  }
  if (api.link === "lost" || api.link === "connecting") {
    return (
      <div className="cupTableBanner glass" data-kind="link" role="status">
        <span>{role === "seat" ? t("ttReconnecting") : t("liveOff")}</span>
      </div>
    );
  }
  return null;
}

function outcomeOf(
  result: NonNullable<TableMessage["result"]>,
  held: HeldTable<TableMessage>,
  model: NonNullable<Extract<UseCup["data"], { status: "ready" }>["cup"]>,
  live: UseCup["live"],
  viewerId: string | null
): MatchOutcome {
  const { view } = held.message;
  const stageRow = model.stages[view.stage];
  const own = live === null ? null : ownTable(model, live.state);
  const topic = live?.state.stages[view.stage]?.data ?? null;
  return matchOutcome({
    result,
    viewerId,
    final: stageRow?.stage.rule === "final",
    fate: "you" in view && view.you !== undefined ? fateAt(topic, view.cupId, view.tableNo, view.you.seat) : null,
    race: own?.race ?? null,
    next: model.stages[view.stage + 1]?.stage ?? null,
    minutes: topic === null ? 0 : minutesToNextStage(topic, stageRow?.stage.rounds ?? view.game.totalRounds),
    prizes: prizesOf(model)
  });
}

/** The cup's prizes, first place first. */
function prizesOf(model: NonNullable<Extract<UseCup["data"], { status: "ready" }>["cup"]>): readonly number[] {
  return [...model.prizes].sort((a, b) => a.place - b.place).map((prize) => prize.amount);
}
