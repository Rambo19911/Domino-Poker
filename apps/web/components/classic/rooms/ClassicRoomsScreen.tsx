"use client";

import { useEffect, useState } from "react";
import type { classic } from "@domino-poker/shared";

import { noticeWords } from "../../../lib/classic/rooms/roomWords";
import type { Notice } from "../../../lib/classic/rooms/roomsState";
import { useClassicRooms } from "../../../lib/classic/rooms/useClassicRooms";
import { classicTexts, type ClassicTexts } from "../../../lib/classic/texts";
import type { AppStrings, Locale } from "../../../lib/i18n";
import type { AudioSettings } from "../../../lib/useAudioSettings";
import { Dialog } from "../../Dialog";
import { Presence } from "../../usePresence";
import { CLASSIC_NAME, ClassicLobby } from "./ClassicLobby";
import { ClassicRoomTable } from "./ClassicRoomTable";
import { CreateRoomDialog } from "./CreateRoomDialog";

/** Refusals told beside the chat, not over the table. */
const CHAT_CODES: ReadonlySet<classic.ClassicErrorCode> = new Set(["guests_cannot_chat", "chat_rate_limited", "chat_busy", "chat_bad_text"]);

export interface ClassicAccount {
  /** Who the connection speaks for: the account, or the guest's own token. */
  readonly identity: string | null;
  readonly guest: boolean;
  readonly balance: number | null;
  /** Asks the server for the account's coins again. */
  readonly refresh: () => void;
}

/**
 * Classic Domino's open rooms: their lobby, and the table of the room the
 * player sits at or watches, on the app's one connection. Why the server
 * refused or closed a room is told in plain words over either.
 */
export function ClassicRoomsScreen({
  account,
  labels,
  locale,
  audio,
  onExit
}: {
  readonly account: ClassicAccount;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly audio: AudioSettings;
  readonly onExit: () => void;
}) {
  const t = classicTexts(locale);
  const rooms = useClassicRooms({ enabled: true, identity: account.identity });
  const [creating, setCreating] = useState(false);
  const state = rooms?.snapshot.state ?? null;
  const room = state?.room ?? null;
  const notice = state?.notice ?? null;
  const words = { bot: labels.mpBot };
  useBalanceRefresh(room === null ? null : `${room.view.id}:${room.view.state}:${room.you}`, (room?.view.entryFee ?? 0) > 0, account);
  const { refresh } = account;
  useEffect(() => {
    if (notice?.kind === "closed") refresh();
  }, [notice, refresh]);
  const inRoom = room !== null;
  useEffect(() => {
    if (inRoom) setCreating(false);
  }, [inRoom]);

  if (rooms === null || state === null) return null;
  const { live, snapshot, now } = rooms;
  const chatNotice = notice?.kind === "refused" && CHAT_CODES.has(notice.code) ? notice : null;
  const shownNotice = chatNotice === null || room === null ? notice : null;

  return (
    <>
      {room === null ? (
        <ClassicLobby
          rooms={state.list?.rooms ?? null}
          link={snapshot.link}
          guest={account.guest}
          balance={account.balance}
          words={words}
          t={t}
          onCreate={() => {
            audio.play("uiClick");
            setCreating(true);
          }}
          onSit={(roomId, seat) => live.sit(roomId, seat)}
          onWatch={(roomId) => live.view(roomId)}
          onBack={onExit}
        />
      ) : (
        <ClassicRoomTable
          room={room}
          now={now}
          link={snapshot.link}
          live={live}
          guest={account.guest}
          balance={account.balance}
          words={words}
          t={t}
          labels={labels}
          locale={locale}
          audio={audio}
          chatProblem={chatNotice === null ? null : noticeWords(chatNotice, t)}
        />
      )}
      <Presence open={creating && room === null}>
        <CreateRoomDialog
          balance={account.balance}
          busy={state.asked?.kind === "create"}
          t={t}
          onCreate={(target, entryFee) => live.create(target, entryFee)}
          onCancel={() => setCreating(false)}
        />
      </Presence>
      <Presence open={shownNotice !== null}>
        {shownNotice === null ? null : <NoticeDialog notice={shownNotice} t={t} onClose={() => live.local({ type: "dismiss" })} />}
      </Presence>
    </>
  );
}

/** Why a room was closed, or why the server said no. */
function NoticeDialog({ notice, t, onClose }: { readonly notice: Notice; readonly t: ClassicTexts; readonly onClose: () => void }) {
  return (
    <Dialog ariaLabelledBy="classic-notice-title" className="alertDialog classicNotice" onEscape={onClose}>
      <h2 id="classic-notice-title">{notice.kind === "closed" ? CLASSIC_NAME : t("errTitle")}</h2>
      <p role="alert">{noticeWords(notice, t)}</p>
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
function useBalanceRefresh(key: string | null, paid: boolean, account: ClassicAccount): void {
  const { refresh, guest } = account;
  useEffect(() => {
    if (key !== null && paid && !guest) refresh();
  }, [key, paid, guest, refresh]);
}
