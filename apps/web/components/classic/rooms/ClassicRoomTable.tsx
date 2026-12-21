"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { legalPlays, type End, type Tile } from "@domino-poker/core/classic";
import { tileEquals } from "@domino-poker/core";

import type { ClassicLive } from "../../../lib/classic/rooms/classicLive";
import { resultShown, roomPlaces, roomScene, type SeatWords } from "../../../lib/classic/rooms/roomScene";
import { roomScreen, type LeaveKind, type RoomScreen, type SeatSlot } from "../../../lib/classic/rooms/roomScreen";
import type { HeldRoom } from "../../../lib/classic/rooms/roomsState";
import { namesOf, type TableScene } from "../../../lib/classic/scene";
import { tapOutcome } from "../../../lib/classic/tap";
import type { TablePlaces } from "../../../lib/classic/tableLayout";
import type { SeatNames } from "../../../lib/classic/tableWords";
import type { ClassicTexts } from "../../../lib/classic/texts";
import type { AppStrings, Locale } from "../../../lib/i18n";
import type { LinkState } from "../../../lib/live/sharedConnection";
import type { AudioSettings } from "../../../lib/useAudioSettings";
import { Dialog } from "../../Dialog";
import { TableChat } from "../../TableChat";
import { ChatIcon } from "../../ui/ChatIcon";
import { Presence } from "../../usePresence";
import { box, Profile } from "../ClassicSeats";
import { CLASSIC_EMBLEM_SRC, Standings, TableContent, TableShell, useTablePlaces, winnerLine } from "../ClassicTable";

/** Where the chat sits on the computer's stage: in the side panel's column, under the panel during a match, the whole column before one. */
const CHAT_DOCK = { x: 1360, w: 500, bottom: 1040, underPanel: 640, alone: 128 };

/**
 * A room's table in every state (design 05, "Saskarne"): the seats before a
 * match, with what the player may do at each, and the room's moments in the
 * middle; the match itself on the Classic table; its result with the owner's
 * choice; the table's chat. What to draw is `roomScreen`'s and `roomScene`'s;
 * this draws it and sends what the player does.
 */
export function ClassicRoomTable({
  room,
  now,
  link,
  live,
  guest,
  balance,
  words,
  t,
  labels,
  locale,
  audio,
  chatProblem
}: {
  readonly room: HeldRoom;
  readonly now: number;
  readonly link: LinkState;
  readonly live: ClassicLive;
  readonly guest: boolean;
  readonly balance: number | null;
  readonly words: SeatWords;
  readonly t: ClassicTexts;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly audio: AudioSettings;
  /** Why the last chat line did not go, in words. */
  readonly chatProblem: string | null;
}) {
  const { viewport, at } = useTablePlaces();
  const [leaving, setLeaving] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const screen = roomScreen(room, now, { guest, words });
  const scene = screen.stage === "match" && room.table !== null ? roomScene(room, room.table, now, words) : null;
  const roomId = room.view.id;
  const phone = viewport.phone;
  useTableSounds(scene, screen, audio);
  useLeaveWarning(room.you !== null);

  const leaveNow = () => {
    setLeaving(false);
    if (room.you === null) live.unview();
    else live.leave(roomId);
  };
  const askToLeave = () => {
    audio.play("uiClick");
    if (screen.leave === "none") leaveNow();
    else setLeaving(true);
  };
  const tap = (tile: Tile) => {
    const phase = room.table?.view.phase;
    if (phase?.kind !== "playing" || phase.hand === undefined) return;
    const outcome = tapOutcome(
      legalPlays(phase.hand, phase.line).filter((play) => tileEquals(play.tile, tile)),
      phase.line
    );
    if (outcome.kind === "play") live.play(roomId, outcome.play.tile, outcome.play.end);
    else if (outcome.kind === "choose") live.local({ type: "pick", tile });
  };
  const end = (side: End) => {
    if (room.picked !== null) live.play(roomId, room.picked, side);
  };
  const send = (text: string) => {
    live.chat(roomId, text.trim());
    setDraft("");
  };

  const readOnly = guest ? t("chatGuest") : null;
  const chat = (
    <TableChat
      labels={labels}
      title={t("chat")}
      lines={room.chat.map((line) => ({
        id: line.id,
        author: line.author.name,
        tag: line.author.seat === null ? t("chatWatcher") : undefined,
        text: line.text
      }))}
      empty={t("chatEmpty")}
      draft={draft}
      sending={link !== "open"}
      problem={chatProblem}
      readOnly={readOnly}
      onDraft={setDraft}
      onSend={send}
    />
  );
  const showResult = scene !== null && resultShown(room, now);
  const exitLabel = screen.owner ? t("closeRoom") : room.you === null ? t("backToRooms") : t("leaveRoom");

  return (
    <TableShell
      viewport={viewport}
      at={at}
      label={t("tableLabel")}
      room="mp"
      exitLabel={exitLabel}
      onExit={askToLeave}
      outside={
        <>
          {phone && chatOpen ? (
            <div className="cupTableChatSheet" role="dialog" aria-label={t("chat")}>
              <button className="cupTableChatClose" type="button" aria-label={labels.close} onClick={() => setChatOpen(false)}>
                ×
              </button>
              {chat}
            </div>
          ) : null}
          <Presence open={leaving}>
            <LeaveDialog kind={screen.leave} fee={room.view.entryFee} t={t} onStay={() => setLeaving(false)} onLeave={leaveNow} />
          </Presence>
          <Presence open={showResult}>
            {scene === null ? null : (
              <ResultDialog
                room={room}
                scene={scene}
                screen={screen}
                balance={guest ? null : balance}
                t={t}
                onPlayAgain={() => live.playAgain(roomId)}
                onLeave={leaveNow}
              />
            )}
          </Presence>
        </>
      }
    >
      {scene !== null && room.you === null ? (
        <p className="classicWatchPill" style={{ left: at.width / 2, top: phone ? at.height - 34 * at.k : 20 }}>
          {t("watching")}
        </p>
      ) : null}
      {scene !== null ? (
        <TableContent
          scene={scene}
          at={at}
          t={t}
          locale={locale}
          phone={phone}
          onTap={tap}
          onEnd={end}
          onNext={() => live.local({ type: "seeResult" })}
        />
      ) : (
        <SeatsStage room={room} screen={screen} at={at} phone={phone} t={t} live={live} />
      )}
      {phone ? (
        <button
          className="classicChatToggle glass"
          type="button"
          style={box({ x: at.width - 52 * at.k, y: 52 * at.k, w: 44 * at.k, h: 40 * at.k })}
          aria-label={t("chatOpen")}
          aria-expanded={chatOpen}
          onClick={() => setChatOpen(!chatOpen)}
        >
          <ChatIcon dots />
        </button>
      ) : (
        <div className="classicChatDock" style={box(chatDock(scene !== null))}>
          {chat}
        </div>
      )}
    </TableShell>
  );
}

function chatDock(match: boolean) {
  const y = match ? CHAT_DOCK.underPanel : CHAT_DOCK.alone;
  return { x: CHAT_DOCK.x, y, w: CHAT_DOCK.w, h: CHAT_DOCK.bottom - y };
}

/** The table before a match: each seat with what it offers, and the room's moment in the middle. */
function SeatsStage({
  room,
  screen,
  at,
  phone,
  t,
  live
}: {
  readonly room: HeldRoom;
  readonly screen: RoomScreen;
  readonly at: TablePlaces;
  readonly phone: boolean;
  readonly t: ClassicTexts;
  readonly live: ClassicLive;
}) {
  const place = (shown: number) => (shown === 0 ? at.me : at.seats[shown as 1 | 2 | 3].profile);
  return (
    <>
      <img className="classicEmblem classicEmblemDim" src={CLASSIC_EMBLEM_SRC} alt="" aria-hidden="true" style={box(at.emblem)} />
      {screen.seats.map((slot, shown) => (
        <SeatSpot key={slot.seat} slot={slot} at={place(shown)} t={t} roomId={room.view.id} live={live} />
      ))}
      <RoomMoment room={room} screen={screen} at={at} phone={phone} t={t} />
    </>
  );
}

/** A seat before a match: the person or bot on it, or the free seat with what it offers. */
function SeatSpot({
  slot,
  at,
  t,
  roomId,
  live
}: {
  readonly slot: SeatSlot;
  readonly at: TablePlaces["me"];
  readonly t: ClassicTexts;
  readonly roomId: string;
  readonly live: ClassicLive;
}) {
  if (slot.kind === "person") {
    const chip = slot.pending ? <span className="classicChip">{t("joining")}</span> : null;
    return <Profile person={slot.look.person} place={at} active={false} chip={chip} count={null} auto={slot.look.auto} />;
  }
  if (slot.kind === "bot") {
    return (
      <>
        <Profile person={slot.look.person} place={at} active={false} chip={null} count={null} />
        {slot.removable ? (
          <button
            className="classicSeatRemove"
            type="button"
            style={box({ x: at.x + at.w * 0.78, y: at.y - at.w * 0.02, w: at.w * 0.24, h: at.w * 0.24 })}
            aria-label={t("removeBot", { name: slot.look.person.name })}
            onClick={() => live.removeBot(roomId, slot.seat)}
          >
            ×
          </button>
        ) : null}
      </>
    );
  }
  const seatNo = slot.seat + 1;
  const action = slot.action;
  const words =
    action === "sit"
      ? { label: t("sitAt", { seat: seatNo }), text: t("sitHere") }
      : action === "addBot"
        ? { label: t("addBotAt", { seat: seatNo }), text: t("addBot") }
        : action === "signIn"
          ? { label: t("signInToSit"), text: t("signInToSit") }
          : { label: t("seatFree"), text: t("seatFree") };
  const onClick = action === "sit" ? () => live.sit(roomId, slot.seat) : action === "addBot" ? () => live.addBot(roomId, slot.seat) : undefined;
  return (
    <button
      className="classicFreeSeat"
      type="button"
      style={box(at)}
      data-action={action ?? "none"}
      disabled={onClick === undefined}
      aria-label={words.label}
      onClick={onClick}
    >
      <span className="classicFreeSeatPlus" aria-hidden="true">
        +
      </span>
      <span className="classicFreeSeatText" aria-hidden="true">
        {words.text}
      </span>
    </button>
  );
}

/** In the middle of the table before a match: the room, and what it waits for. */
function RoomMoment({
  room,
  screen,
  at,
  phone,
  t
}: {
  readonly room: HeldRoom;
  readonly screen: RoomScreen;
  readonly at: TablePlaces;
  readonly phone: boolean;
  readonly t: ClassicTexts;
}) {
  const { view } = room;
  const owner = view.ownerSeat === null ? null : view.seats[view.ownerSeat];
  const ownerName = owner?.kind === "human" ? owner.name : null;
  const big = screen.countdown === null ? null : view.state === "REMATCH" ? t("rematchIn", { seconds: screen.countdown }) : t("startsIn", { seconds: screen.countdown });
  const line = at.line;
  return (
    <section
      className="classicMoment glass"
      data-phone={phone || undefined}
      style={{ left: (line.x0 + line.x1) / 2, top: (line.y0 + line.y1) / 2 }}
      aria-live="polite"
    >
      {ownerName === null ? null : <h2>{t("roomOf", { name: ownerName })}</h2>}
      <p className="classicMomentFacts">
        <span>{t("toPoints", { target: view.target })}</span>
        <span>{view.entryFee > 0 ? t("fee", { count: view.entryFee }) : t("free")}</span>
        {room.you === null ? <span>{t("watching")}</span> : null}
      </p>
      {big === null ? null : (
        <p className="classicMomentBig" role="timer">
          {big}
        </p>
      )}
      {view.state === "WAITING" ? (
        <>
          <p className="classicMomentLine">{t("waitingPlayers", { count: 4 - screen.filled })}</p>
          {screen.owner ? <p className="classicMomentHint">{t("ownerHint")}</p> : null}
          {screen.expires === null ? null : <p className="classicMomentHint">{t("closesIn", { time: clock(screen.expires) })}</p>}
        </>
      ) : null}
      {screen.ownerAway === null ? null : (
        <p className="classicMomentWarn" role="status">
          {t("ownerAway", { seconds: screen.ownerAway })}
        </p>
      )}
    </section>
  );
}

/** Seconds as minutes and seconds: "59:08". */
function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

const LEAVE_WORDS: { readonly [K in Exclude<LeaveKind, "none">]: { readonly paid: "leaveRefund" | "leaveForfeit" | "closeWarn" | "closeForfeit"; readonly free: "leaveFree" | "leaveBot" | "closeFree" | "closeBot" } } = {
  refund: { paid: "leaveRefund", free: "leaveFree" },
  forfeit: { paid: "leaveForfeit", free: "leaveBot" },
  close: { paid: "closeWarn", free: "closeFree" },
  forfeitClose: { paid: "closeForfeit", free: "closeBot" }
};

/** Leaving asks first, saying what it costs. */
function LeaveDialog({
  kind,
  fee,
  t,
  onStay,
  onLeave
}: {
  readonly kind: LeaveKind;
  readonly fee: number;
  readonly t: ClassicTexts;
  readonly onStay: () => void;
  readonly onLeave: () => void;
}) {
  if (kind === "none") return null;
  const words = LEAVE_WORDS[kind];
  return (
    <Dialog ariaLabelledBy="classic-leave-title" className="alertDialog classicLeaveDialog" onEscape={onStay}>
      <h2 id="classic-leave-title">{t("leaveTitle")}</h2>
      <p>{t(fee > 0 ? words.paid : words.free)}</p>
      <div className="dialogActions">
        <button className="textButton" type="button" onClick={onStay}>
          {t("stay")}
        </button>
        <button className="primaryButton" type="button" onClick={onLeave}>
          {kind === "close" || kind === "forfeitClose" ? t("closeRoom") : t("leave")}
        </button>
      </div>
    </Dialog>
  );
}

/** The match's places, what was at stake, and what next: the owner's choice, or waiting for it. */
function ResultDialog({
  room,
  scene,
  screen,
  balance,
  t,
  onPlayAgain,
  onLeave
}: {
  readonly room: HeldRoom;
  readonly scene: TableScene;
  readonly screen: RoomScreen;
  readonly balance: number | null;
  readonly t: ClassicTexts;
  readonly onPlayAgain: () => void;
  readonly onLeave: () => void;
}) {
  const standings = roomPlaces(room) ?? [];
  const who: SeatNames = { names: namesOf(scene), self: scene.self };
  const fee = room.view.entryFee;
  const seconds = screen.decide ?? 0;
  let next: ReactNode;
  if (screen.owner) {
    next = (
      <>
        <p className="classicResultAsk">{t("ownerChoice")}</p>
        <p className="classicResultHint" role="timer">
          {t("ownerDecideIn", { seconds })}
        </p>
        <div className="dialogActions">
          <button className="textButton" type="button" onClick={onLeave}>
            {t("closeRoom")}
          </button>
          <button className="primaryButton" type="button" onClick={onPlayAgain}>
            {t("playAgain")}
          </button>
        </div>
      </>
    );
  } else {
    next = (
      <>
        {room.view.ownerSeat === null ? null : (
          <p className="classicResultHint" role="timer">
            {t("waitingOwner", { seconds })}
          </p>
        )}
        <div className="dialogActions">
          <button className="primaryButton" type="button" onClick={onLeave}>
            {room.you === null ? t("backToRooms") : t("leaveRoom")}
          </button>
        </div>
      </>
    );
  }
  return (
    <Dialog ariaLabelledBy="classic-result-title" className="alertDialog summaryDialog classicResult">
      <h2 id="classic-result-title">{t("resultTitle")}</h2>
      <div className="winnerBanner">{winnerLine(standings, who, t)}</div>
      <Standings standings={standings} who={who} />
      <p className="classicResultMoney">{fee > 0 ? t("resultPot", { coins: t("fee", { count: fee }) }) : t("resultFree")}</p>
      {fee > 0 && balance !== null && room.you !== null ? (
        <p className="classicResultMoney">{t("resultBalance", { coins: t("balance", { count: balance }) })}</p>
      ) : null}
      {next}
    </Dialog>
  );
}

/** The table's sounds: a tile put down, a round's end, the last seconds before a start. */
function useTableSounds(scene: TableScene | null, screen: RoomScreen, audio: AudioSettings): void {
  const tiles = scene?.view.line.length ?? 0;
  const over = scene?.verdict !== null && scene !== null;
  const countdown = screen.countdown;
  const seen = useRef({ tiles, over, countdown });
  useEffect(() => {
    const before = seen.current;
    if (tiles > before.tiles) audio.play("tilePlaced");
    if (over && !before.over) audio.play("roundWin");
    if (countdown !== null && countdown <= 3 && countdown > 0 && countdown !== before.countdown) audio.play("bidClick");
    seen.current = { tiles, over, countdown };
  }, [tiles, over, countdown, audio]);
}

/** While the player has a seat, closing or reloading the page asks first: the seat would be lost. */
function useLeaveWarning(seated: boolean): void {
  useEffect(() => {
    if (!seated) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [seated]);
}

