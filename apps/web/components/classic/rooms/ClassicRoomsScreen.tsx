"use client";

import { useEffect, useState } from "react";
import type { Rules } from "@domino-poker/core/classic";
import type { classic } from "@domino-poker/shared";

import { GAME_BRANDS } from "../../../lib/classic/brand";
import { roomOf, useRoomsInvite } from "../../../lib/classic/rooms/roomsInvite";
import { noticeWords } from "../../../lib/classic/rooms/roomWords";
import { opensRooms, type HeldRoom, type Notice } from "../../../lib/classic/rooms/roomsState";
import { seatKnown } from "../../../lib/classic/rooms/seatHold";
import { useClassicRooms, type ClassicRooms } from "../../../lib/classic/rooms/useClassicRooms";
import { classicTexts, type ClassicTexts } from "../../../lib/classic/texts";
import type { TutorialPlayer } from "../../../lib/classic/tutorial/experience";
import type { AppStrings, Locale } from "../../../lib/i18n";
import { NOWHERE, type InviteLink, type InviteWord } from "../../../lib/shell/useInviteLink";
import { useUpdateState } from "../../../lib/update/UpdateContext";
import { useHeldNote } from "../../../lib/update/useHeldStart";
import type { AudioSettings } from "../../../lib/useAudioSettings";
import { Dialog } from "../../Dialog";
import { PlayerWindows } from "../../profile/PlayerWindows";
import { InviteWindows } from "../../share/InviteWindows";
import { Presence } from "../../usePresence";
import { ClassicRulesDialog } from "../ClassicRulesDialog";
import { ClassicLobby } from "./ClassicLobby";
import { ClassicRoomTable } from "./ClassicRoomTable";
import { CreateRoomDialog } from "./CreateRoomDialog";

/** Refusals told beside the chat, not over the table. */
const CHAT_CODES: ReadonlySet<classic.ClassicErrorCode> = new Set(["guests_cannot_chat", "chat_rate_limited", "chat_busy", "chat_bad_text"]);

export interface ClassicAccount {
  /** Who the connection speaks for: the account, or the guest's own token. */
  readonly identity: string | null;
  readonly guest: boolean;
  /** Who plays, as the first game's tutorial asks: an account by its id, a guest, or not known yet. */
  readonly player: TutorialPlayer;
  readonly balance: number | null;
  /** Asks the server for the account's coins again. */
  readonly refresh: () => void;
}

export interface ComingToRoom {
  /** The table the player is on the way to; one of another game is not looked at here. */
  readonly invite: InviteLink;
  /** Leaves for a match against bots. */
  readonly onPlayBots: (rules: Rules) => void;
}
const NOBODY_COMES: ComingToRoom = { invite: NOWHERE, onPlayBots: () => undefined };

/**
 * The open rooms of Classic Domino or of All Fives: their lobby, and the table
 * of the room the player sits at or watches, on the app's one connection. Why
 * the server refused or closed a room is told in plain words over either.
 */
export function ClassicRoomsScreen({
  game = "classic",
  account,
  labels,
  locale,
  audio,
  coming = NOBODY_COMES,
  onExit,
  onSeated
}: {
  /** The game whose rooms are listed and created. */
  readonly game?: Rules;
  readonly account: ClassicAccount;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly audio: AudioSettings;
  /** The way to a friend's room, and where to play instead. */
  readonly coming?: ComingToRoom;
  readonly onExit: () => void;
  /** Told whether the server seats the player, and in a room of which game, each time it says so (see `seatHold`). */
  readonly onSeated?: (seated: boolean, rules: Rules) => void;
}) {
  const rooms = useClassicRooms({ enabled: true, identity: account.identity });
  const seated = rooms === null ? null : seatKnown(rooms.snapshot.state);
  const seatRules = rooms?.snapshot.state.room?.view.rules ?? "classic";
  useEffect(() => {
    if (seated !== null) onSeated?.(seated, seatRules);
  }, [seated, seatRules, onSeated]);
  if (rooms === null) return null;
  return <RoomsScreen game={game} rooms={rooms} account={account} labels={labels} locale={locale} audio={audio} coming={coming} onExit={onExit} />;
}

function RoomsScreen({
  game,
  rooms,
  account,
  labels,
  locale,
  audio,
  coming,
  onExit
}: {
  readonly game: Rules;
  readonly rooms: ClassicRooms;
  readonly account: ClassicAccount;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly audio: AudioSettings;
  readonly coming: ComingToRoom;
  readonly onExit: () => void;
}) {
  const t = classicTexts(locale);
  const { live, snapshot, now } = rooms;
  const { room, notice, list } = snapshot.state;
  // One thing at a time over the lobby: the form of a new room, or the game's rules.
  const [dialog, setDialog] = useState<"create" | "rules" | null>(null);
  const canOpen = opensRooms(snapshot.state, game);
  const words = { bot: labels.mpBot };
  useBalanceRefresh(room, account);
  useRefreshOnClose(notice, account.refresh);
  const inRoom = room !== null;
  useEffect(() => {
    if (inRoom) setDialog(null);
  }, [inRoom]);
  // Asked here and not in the windows: they come anew when the room does, and what was asked for has to outlive that.
  const what = useRoomsInvite(coming.invite, rooms, account);
  const told = noticesOf(notice, inRoom);
  useAskAfterRefusal(notice);
  // Drawn inside the screen they are over: the theme's colours are the screen's.
  const windowsOver = <WindowsOver notice={told.shown} what={what} coming={coming} game={game} rooms={rooms} account={account} labels={labels} t={t} audio={audio} onExit={onExit} />;

  if (room === null) {
    return (
      <PlayerWindows labels={labels} playClick={() => audio.play("uiClick")}>
        <ClassicLobby
          game={game}
          canOpen={canOpen}
          rooms={list === null ? null : list.rooms}
          link={snapshot.link}
          guest={account.guest}
          balance={account.balance}
          words={words}
          t={t}
          locale={locale}
          onCreate={() => {
            audio.play("uiClick");
            setDialog("create");
          }}
          onRules={() => {
            audio.play("uiClick");
            setDialog("rules");
          }}
          onSit={(roomId, seat) => live.sit(roomId, seat)}
          onWatch={(roomId) => live.view(roomId)}
          onBack={onExit}
        >
          <Presence open={dialog === "create" && canOpen}>
            <CreateRoomDialog
              game={game}
              balance={account.balance}
              busy={snapshot.state.asked?.kind === "create"}
              t={t}
              onCreate={(target, entryFee) => live.create(game, target, entryFee)}
              onCancel={() => setDialog(null)}
            />
          </Presence>
          <Presence open={dialog === "rules"}>
            <ClassicRulesDialog rules={game} audio={audio} labels={labels} locale={locale} onClose={() => setDialog(null)} />
          </Presence>
          {windowsOver}
        </ClassicLobby>
      </PlayerWindows>
    );
  }
  return (
    <ClassicRoomTable
      room={room}
      now={now}
      link={snapshot.link}
      live={live}
      guest={account.guest}
      player={account.player}
      balance={account.balance}
      words={words}
      t={t}
      labels={labels}
      locale={locale}
      audio={audio}
      chatProblem={told.chat === null ? null : noticeWords(told.chat, t)}
    >
      {windowsOver}
    </ClassicRoomTable>
  );
}

/** Why there is no seat in a friend's room, on the way there; else what the rooms themselves have to tell. */
function WindowsOver({ notice, what, coming: { invite, onPlayBots }, game, rooms: { live, snapshot }, account, labels, t, audio, onExit }: {
  readonly notice: Notice | null;
  readonly what: InviteWord | null;
  readonly coming: ComingToRoom;
  readonly game: Rules;
  readonly rooms: ClassicRooms;
  readonly account: ClassicAccount;
  readonly labels: AppStrings;
  readonly t: ClassicTexts;
  readonly audio: AudioSettings;
  readonly onExit: () => void;
}) {
  const { room } = snapshot.state;
  const isOnTheWay = roomOf(invite.table) !== null;
  const shown = isOnTheWay ? null : notice;
  const dismiss = () => live.local({ type: "dismiss" });
  const playClick = () => audio.play("uiClick");
  const stay = () => {
    invite.end();
    dismiss();
  };
  const leave = () => {
    stay();
    if (room !== null) live.unview();
  };
  return (
    <>
      <Presence open={shown !== null}>
        {shown === null ? null : <NoticeDialog notice={shown} game={game} t={t} onClose={dismiss} />}
      </Presence>
      <InviteWindows
        what={what}
        title={GAME_BRANDS[game].name}
        fee={room?.view.entryFee ?? 0}
        purse={account.balance ?? 0}
        token={account.guest ? null : account.identity}
        isOnTheWay={isOnTheWay}
        labels={labels}
        playClick={playClick}
        onStay={stay}
        onRooms={leave}
        onLobby={onExit}
        onPlayBots={() => {
          leave();
          playClick();
          onPlayBots(game);
        }}
      />
    </>
  );
}

/** A refusal of a chat line is told beside the chat while a room shows; every other notice over the screen. */
function noticesOf(notice: Notice | null, inRoom: boolean): { readonly chat: Notice | null; readonly shown: Notice | null } {
  const chat = notice !== null && notice.kind === "refused" && CHAT_CODES.has(notice.code) ? notice : null;
  return { chat, shown: chat === null || !inRoom ? notice : null };
}

/** Why a room was closed, or why the server said no. */
function NoticeDialog({ notice, game, t, onClose }: { readonly notice: Notice; readonly game: Rules; readonly t: ClassicTexts; readonly onClose: () => void }) {
  const heldNote = useHeldNote();
  // A start refused during an update's countdown is refused for it, whatever else the code could mean.
  const held = notice.kind === "refused" && notice.code === "wrong_state";
  return (
    <Dialog ariaLabelledBy="classic-notice-title" className="alertDialog classicNotice" onEscape={onClose}>
      <h2 id="classic-notice-title">{notice.kind === "closed" ? GAME_BRANDS[game].name : t("errTitle")}</h2>
      <p role="alert">{(held ? heldNote : null) ?? noticeWords(notice, t)}</p>
      <div className="dialogActions">
        <button className="primaryButton" type="button" onClick={onClose}>
          {t("ok")}
        </button>
      </div>
    </Dialog>
  );
}

/**
 * The coins are the server's: they are asked for again whenever the room's state
 * or the player's seat changes in a room with a fee (a fee taken, given back, a
 * pot paid), never counted here.
 */
function useBalanceRefresh(room: HeldRoom | null, account: ClassicAccount): void {
  const { refresh, guest } = account;
  const key = room === null || room.view.entryFee === 0 || guest ? null : `${room.view.id}:${room.view.state}:${room.you}`;
  useEffect(() => {
    if (key !== null) refresh();
  }, [key, refresh]);
}

/** A refusal may be an update's first word to this client: it asks at once. */
function useAskAfterRefusal(notice: Notice | null): void {
  const { checkNow } = useUpdateState();
  const refused = notice?.kind === "refused";
  useEffect(() => {
    if (refused) checkNow();
  }, [notice, refused, checkNow]);
}

/** A room closed, or gone since the server started again, may have given coins back: they are asked for again. */
function useRefreshOnClose(notice: Notice | null, refresh: () => void): void {
  const closed = notice !== null && (notice.kind === "closed" || notice.code === "room_not_found");
  useEffect(() => {
    if (closed) refresh();
  }, [notice, closed, refresh]);
}
