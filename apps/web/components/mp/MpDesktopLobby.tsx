"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import type {
  ChatMessage,
  RoomSeatView,
  RoomSummary,
  RoomView
} from "@domino-poker/shared";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import type { AppStrings } from "../../lib/i18n";
import type { ConnectionStatus } from "../../lib/mp/clientView";
import { seatLoadout } from "../../lib/mp/gameTableView";
import { seatsOffered } from "../../lib/mp/roomInvite";
import { Decor } from "../decor/Decor";
import { RoomFeeChip } from "./RoomFeeChip";
import { PlayerAvatar } from "../PlayerAvatar";
import { PlayerName } from "../PlayerName";
import { PersonName } from "../profile/PersonName";
import { usePlayerOpener } from "../profile/PlayerWindows";
import { accountOf } from "../../lib/profile/player";
import { ExitIcon } from "../GameDialogs";
import { HelpIcon } from "../RulesDialog";
import { useTableInvite, type Inviting } from "../share/TableInvite";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { OnlineSign } from "../ui/OnlineSign";
import { ReliefIcon } from "../ui/ReliefIcon";
import { MpChatFeed } from "./MpChatFeed";
import { ConnectionBanner } from "./ConnectionBanner";
import { MpEmojiPicker } from "./MpEmojiPicker";

const CHAT_MAX_LENGTH = 200;

/**
 * Desktop (un planšešu) MP LOBBY izkārtojums — header + (gaidīšanas istaba VAI istabu
 * saraksti + čats). Blakus `MpMobileLobby` portrēta variantam. Visu stāvokli un darbības
 * tur īpašnieks (router `MultiplayerLobby`); šis ir tīrs prezentācijas komponents —
 * uzvedība nemainās. `chatDraft` ir router-owned (saglabājas pāri lobby/waiting maiņām).
 */
export function MpDesktopLobby({
  labels: t,
  connection,
  onlineCount,
  chatMessages,
  publicRooms,
  privateRooms,
  selfDisplayId,
  activeRoomId,
  currentRoom,
  isInvited = false,
  inviting,
  hasHiddenRoom,
  isConnected,
  nowMs,
  lobbyError,
  isPhone = false,
  heldNote,
  chatError,
  lastErrorRequestId,
  chatDraft,
  isMuted,
  onOpenRules,
  onToggleMute,
  onExit,
  onCreateRoom,
  onJoinWithCode,
  onOpenHiddenRoom,
  onViewRoom,
  onStartGame,
  onChatDraftChange,
  onSubmitChat,
  onBackToLobby,
  onChooseSeat,
  onFillBots,
  onLeave,
  onStart,
  onRequestDeleteRoom
}: {
  readonly labels: AppStrings;
  readonly connection: ConnectionStatus;
  readonly onlineCount: number;
  readonly chatMessages: readonly ChatMessage[];
  readonly publicRooms: readonly RoomSummary[];
  readonly privateRooms: readonly RoomSummary[];
  readonly selfDisplayId: string | undefined;
  readonly activeRoomId: string | undefined;
  readonly currentRoom: RoomView | undefined;
  /** The player came to `currentRoom` by its code, and did not find it in the list. */
  readonly isInvited?: boolean;
  /** What it takes to invite a friend to `currentRoom`; without it nobody can. */
  readonly inviting?: Inviting | undefined;
  readonly hasHiddenRoom: boolean;
  readonly isConnected: boolean;
  readonly nowMs: number;
  /** The line of the list of rooms, or of the open room. */
  readonly lobbyError: string | null;
  /** A phone shows this open room too, and has a place of its own for the line. */
  readonly isPhone?: boolean;
  /** Why no game starts now, beside the room's Start; `null` when one can. */
  readonly heldNote: string | null;
  readonly chatError: string | null;
  readonly lastErrorRequestId: string | undefined;
  readonly chatDraft: string;
  readonly isMuted: boolean;
  readonly onOpenRules: () => void;
  readonly onToggleMute: () => void;
  readonly onExit: () => void;
  readonly onCreateRoom: () => void;
  readonly onJoinWithCode: () => void;
  readonly onOpenHiddenRoom: () => void;
  readonly onViewRoom: (roomId: string) => void;
  readonly onStartGame: () => void;
  readonly onChatDraftChange: (value: string) => void;
  readonly onSubmitChat: (event: React.FormEvent) => void;
  readonly onBackToLobby: () => void;
  readonly onChooseSeat: (seatIndex: number) => void;
  readonly onFillBots: () => void;
  readonly onLeave: () => void;
  readonly onStart: () => void;
  readonly onRequestDeleteRoom: () => void;
}) {
  const chatInputRef = useRef<HTMLInputElement>(null);
  /** What stands behind the rooms, once it is known whether there are any: the server says it with how many people are online, the player among them. */
  const decorOf = (place: "mpShell" | "mpPublic" | "mpPrivate", rooms: number): ReactNode => onlineCount > 0 && <Decor place={place} full={rooms > 0} />;

  return (
    <>
      <header className="mpLobbyHeader">
        <h1 className="mpLobbyTitle">
          {t.mpLobbyTitle}
          <span className="mpLobbyTitleTag"> {t.mpLobbyLabel}</span>
        </h1>
        <div className="mpLobbyHeaderActions">
          <ConnectionBanner status={connection} labels={t} />
          <IconButton
            className="mpHeaderIconButton mpHelpButton"
            label={t.rules}
            title={t.rules}
            onClick={onOpenRules}
          >
            <HelpIcon />
          </IconButton>
          <IconButton
            className="mpHeaderIconButton mpSoundButton"
            label={isMuted ? t.mutedSoundSettings : t.soundSettings}
            aria-pressed={isMuted}
            title={isMuted ? t.mutedSoundSettings : t.soundSettings}
            onClick={onToggleMute}
          >
            <ReliefIcon name={isMuted ? "sound_off" : "sound"} />
          </IconButton>
          <IconButton
            className="mpHeaderIconButton mpExitButton"
            label={t.exit}
            title={t.exit}
            onClick={onExit}
          >
            <ExitIcon />
          </IconButton>
        </div>
      </header>

      {currentRoom ? (
        <WaitingRoom
          isConnected={isConnected}
          labels={t}
          room={currentRoom}
          isInvited={isInvited}
          inviting={inviting}
          selfDisplayId={selfDisplayId}
          onBackToLobby={onBackToLobby}
          onChooseSeat={onChooseSeat}
          onFillBots={onFillBots}
          onLeave={onLeave}
          onStart={onStart}
          heldNote={heldNote}
          note={lobbyError}
          isPhone={isPhone}
          onRequestDeleteRoom={onRequestDeleteRoom}
        />
      ) : (
        <>
          <div className="mpLobbyActionRow">
            <Button variant="primary" disabled={hasHiddenRoom} onClick={onCreateRoom}>
              + {t.mpCreateRoom}
            </Button>
            <Button
              variant="secondary"
              disabled={connection !== "connected" || hasHiddenRoom}
              onClick={onJoinWithCode}
            >
              {t.mpJoinWithCode}
            </Button>
            {hasHiddenRoom ? (
              <Button variant="secondary" onClick={onOpenHiddenRoom}>
                {t.mpOpenRoom}
              </Button>
            ) : null}
            <p className="mpPreviewNote" role="note">{t.mpPreviewNote}</p>
            {hasHiddenRoom ? (
              <p className="mpPreviewNote" role="note">{t.mpActiveRoomNote}</p>
            ) : null}
            {lobbyError ? (
              <p className="mpErrorNote" role="alert" key={lobbyError}>{lobbyError}</p>
            ) : null}
          </div>

          <div className="mpLobbyColumns">
            <section className="mpColumn" data-frame="corners" aria-labelledby="mp-public-heading">
              <header className="mpColumnHead">
                <h2 id="mp-public-heading">{t.mpPublicRooms}</h2>
                <span className="mpChip">{publicRooms.length}</span>
              </header>
              <div className="mpColumnBody">
                {publicRooms.length === 0 ? (
                  <p className="mpHint">{t.mpEmptyRooms}</p>
                ) : (
                  publicRooms.map((room) => (
                    <PublicRoomRow
                      key={room.id}
                      activeRoomId={activeRoomId}
                      isAlreadyInRoom={hasHiddenRoom}
                      isConnected={isConnected}
                      selfDisplayId={selfDisplayId}
                      labels={t}
                      nowMs={nowMs}
                      room={room}
                      onJoin={() => onViewRoom(room.id)}
                      onOpenRoom={onOpenHiddenRoom}
                      onStart={onStartGame}
                    />
                  ))
                )}
                <p className="mpHint">{t.mpPublicRoomsHint}</p>
              </div>
              {decorOf("mpPublic", publicRooms.length)}
            </section>

            <section className="mpColumn" data-frame="corners" aria-labelledby="mp-private-heading">
              <header className="mpColumnHead">
                <h2 id="mp-private-heading">{t.mpPrivateRooms}</h2>
                <span className="mpChip">{privateRooms.length}</span>
              </header>
              <div className="mpColumnBody">
                {privateRooms.length === 0 ? (
                  <p className="mpHint">{t.mpEmptyRooms}</p>
                ) : (
                  privateRooms.map((room) => (
                    <PrivateRoomRow
                      key={room.id}
                      activeRoomId={activeRoomId}
                      isAlreadyInRoom={hasHiddenRoom}
                      isConnected={isConnected}
                      selfDisplayId={selfDisplayId}
                      labels={t}
                      nowMs={nowMs}
                      room={room}
                      onJoinWithCode={onJoinWithCode}
                      onOpenRoom={onOpenHiddenRoom}
                      onStart={onStartGame}
                    />
                  ))
                )}
                <p className="mpHint">{t.mpPrivateRoomsHint}</p>
              </div>
              {decorOf("mpPrivate", privateRooms.length)}
            </section>

            <section className="mpColumn" data-frame="corners" aria-labelledby="mp-chat-heading">
              <header className="mpColumnHead">
                <h2 id="mp-chat-heading">{t.mpOnlineChat}</h2>
                <span className="mpChip mpChipOnline">
                  <OnlineSign said={`${onlineCount} ${t.mpOnlineCount}`}>{onlineCount}</OnlineSign>
                </span>
              </header>
              <div className="mpColumnBody mpChatBody">
                <MpChatFeed
                  labels={t}
                  lines={chatMessages.map((message) => ({ id: message.id, author: message.authorDisplayId, authorKey: message.publicKey, text: message.text }))}
                  empty={t.mpEmptyChat}
                />
                {chatError ? (
                  <p className="mpChatError" role="alert" key={chatError + String(lastErrorRequestId ?? "")}>
                    {chatError}
                  </p>
                ) : null}
                <form className="mpChatFoot" onSubmit={onSubmitChat}>
                  <MpEmojiPicker
                    inputRef={chatInputRef}
                    value={chatDraft}
                    maxLength={CHAT_MAX_LENGTH}
                    label={t.mpEmojiPicker}
                    insertLabel={t.mpEmojiInsert}
                    onChange={onChatDraftChange}
                  />
                  <input
                    ref={chatInputRef}
                    className="mpChatInput"
                    type="text"
                    maxLength={CHAT_MAX_LENGTH}
                    placeholder={t.mpChatPlaceholder}
                    aria-label={t.mpOnlineChat}
                    value={chatDraft}
                    onChange={(event) => onChatDraftChange(event.currentTarget.value)}
                  />
                  <button className="mpPrimaryButton mpChatSend" type="submit">
                    {t.mpSend}
                  </button>
                </form>
                <p className="mpChatLimitHint" role="note">{t.mpChatLimitHint}</p>
              </div>
            </section>
          </div>
        </>
      )}
      {decorOf("mpShell", publicRooms.length + privateRooms.length)}
    </>
  );
}

function WaitingRoom({
  isConnected,
  labels: t,
  room,
  isInvited,
  inviting,
  selfDisplayId,
  onBackToLobby,
  onChooseSeat,
  onFillBots,
  onLeave,
  onStart,
  heldNote,
  note,
  isPhone,
  onRequestDeleteRoom
}: {
  readonly isConnected: boolean;
  readonly labels: AppStrings;
  readonly room: RoomView;
  readonly isInvited: boolean;
  readonly inviting: Inviting | undefined;
  readonly selfDisplayId: string | undefined;
  readonly onBackToLobby: () => void;
  readonly onChooseSeat: (seatIndex: number) => void;
  readonly onFillBots: () => void;
  readonly onLeave: () => void;
  readonly onStart: () => void;
  readonly heldNote: string | null;
  /** What was refused here, or why nobody can sit down any more. */
  readonly note: string | null;
  readonly isPhone: boolean;
  readonly onRequestDeleteRoom: () => void;
}) {
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied">("idle");
  const copyTimerRef = useRef<number | undefined>(undefined);
  const isHost = room.seats.some((seat) => seat.isHost && seat.displayId === selfDisplayId);
  const isSeated = room.seats.some((seat) => seat.kind === "human" && seat.displayId === selfDisplayId);
  const emptySeats = room.seats.filter((seat) => seat.kind === "empty").length;
  const offered = seatsOffered(room.seats, isInvited);
  const invite = useTableInvite(inviting, { room, me: selfDisplayId, labels: t });
  const canManageWaitingRoom = isConnected && isHost && room.status === "WAITING";
  // Hosts drīkst dzēst savu istabu, kamēr tā vēl gaida (arī ar pievienotiem cilvēkiem —
  // serveris tos atgriež lobby). Neatkarīgs no sēdvietu skaita (atšķiras no canStart).
  const canDeleteRoom = canManageWaitingRoom;
  const canFillBots = canManageWaitingRoom && emptySeats > 0;
  // Serveris prasa visas 4 sēdvietas aizpildītas (ar ≥1 cilvēku); citādi NOT_ENOUGH_PLAYERS.
  const canStart = canManageWaitingRoom && emptySeats === 0;
  const exitLabel = isHost ? t.mpBackToLobby : t.mpLeaveRoom;
  const exitRoom = isHost ? onBackToLobby : onLeave;

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== undefined) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const copyRoomCode = async () => {
    if (!navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(room.code);
      setCopyStatus("copied");
      if (copyTimerRef.current !== undefined) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopyStatus("idle"), 1400);
    } catch {
      // Clipboard permission can be blocked by the browser; the visible code remains selectable.
    }
  };

  return (
    <section className="mpWaitingRoom" aria-labelledby="mp-waiting-room-heading">
      <div className="mpWaitingTop">
        <div>
          <p className="mpWaitingEyebrow">{room.isPrivate ? t.mpVisibilityPrivate : t.mpVisibilityPublic}</p>
          <h2 id="mp-waiting-room-heading">{t.mpWaitingRoomTitle}</h2>
          <div className="mpWaitingMeta">
            <span className="mpChip">{roomStatusLabel(room.status, t)}</span>
            <span className="mpChip">{t.roundCount}: {room.numberOfRounds}</span>
            <span className="mpChip">{t.mpSeats}: {room.seatsFilled}/{room.seatsTotal}</span>
            {room.entryFee > 0 ? <span className="mpChip">{t.mpEntryFee}: {room.entryFee}</span> : null}
          </div>
        </div>
        <div className="mpRoomCodePanel">
          <span className="mpRoomCodeLabel">{t.mpRoomCode}</span>
          <strong aria-label={t.mpRoomCodeAria.replace("{code}", spellRoomCode(room.code))}>
            {room.code}
          </strong>
          <span className="mpRoomCodeButtons">
            <button className="mpRoomButton" type="button" onClick={copyRoomCode}>
              {copyStatus === "copied" ? t.mpCopiedCode : t.mpCopyCode}
            </button>
            {invite.button("code")}
          </span>
        </div>
      </div>

      <div className="mpSeatGrid" aria-label={t.mpSeats}>
        {room.seats.map((seat) => (
          <SeatCard
            key={seat.index}
            canChoose={isConnected && !isSeated && room.status === "WAITING" && offered.includes(seat.index)}
            labels={t}
            seat={seat}
            invite={invite.button(seat.index)}
            onChoose={() => onChooseSeat(seat.index)}
          />
        ))}
      </div>

      <div className="mpWaitingActions">
        {note === null ? null : (
          <div className={isPhone ? "mplErrorToast" : "mpRoomNote"} role="alert" key={note}>{note}</div>
        )}
        <Button variant="secondary" onClick={onFillBots} disabled={!canFillBots}>
          {t.mpFillBots}
        </Button>
        <Button variant="primary" onClick={onStart} disabled={!canStart || heldNote !== null} aria-describedby={heldNote === null ? undefined : "mp-start-held"}>
          {t.mpStartRoom}
        </Button>
        <Button variant="secondary" onClick={onBackToLobby}>
          {t.mpBackToLobby}
        </Button>
        {isHost ? (
          <Button variant="danger" onClick={onRequestDeleteRoom} disabled={!canDeleteRoom}>
            {t.mpDeleteRoom}
          </Button>
        ) : null}
        {!isHost && isSeated ? (
          <Button variant="secondary" onClick={exitRoom}>
            {exitLabel}
          </Button>
        ) : null}
        {heldNote === null ? null : (
          <p className="mpStartHeld" id="mp-start-held">
            {heldNote}
          </p>
        )}
      </div>
      {invite.window}
    </section>
  );
}

function SeatCard({
  canChoose,
  labels: t,
  seat,
  invite,
  onChoose
}: {
  readonly canChoose: boolean;
  readonly labels: AppStrings;
  readonly seat: RoomSeatView;
  /** The button that invites a friend to this seat; null: none. */
  readonly invite: ReactNode;
  readonly onChoose: () => void;
}) {
  const displayName = seat.kind === "empty"
    ? t.mpSeatEmpty
    : seat.displayId ?? (seat.isAI ? t.mpBot : t.fallbackPlayerName);
  const look = seatLoadout(seat);
  const avatarSrc = seat.kind === "empty" || seat.avatar === undefined ? null : avatarUrl(seat.avatar);
  const opener = usePlayerOpener()(accountOf(seat.publicKey, { name: displayName, avatarSrc, loadout: look }));

  return (
    <article className={`mpSeatCard ${seat.kind === "empty" ? "isEmpty" : "isFilled"}`}>
      <span className="mpSeatIndex">{seat.index + 1}</span>
      <PlayerAvatar
        place="waitingRoom"
        src={avatarSrc}
        instead={seat.kind === "empty" ? "·" : displayName.slice(0, 1)}
        loadout={look}
        rankBadge={seat.rankBadge}
        {...opener}
      />
      <div className="mpSeatInfo">
        <PlayerName as="strong" variant="full" loadout={look}>{displayName}</PlayerName>
        <span>
          {seat.isHost ? <span className="mpHostMark" aria-label={t.mpHost}>★</span> : null}
          {seat.isAI ? t.mpBot : seat.kind === "empty" ? t.mpSeatEmpty : t.mpHuman}
        </span>
        {canChoose ? (
          <button className="mpRoomButton mpSeatChooseButton" type="button" onClick={onChoose}>
            {t.mpChooseSeat}
          </button>
        ) : null}
      </div>
      {invite}
    </article>
  );
}

function RoomHost({ room, labels: t }: { readonly room: RoomSummary; readonly labels: AppStrings }) {
  return room.hostDisplayId === undefined ? t.mpUnknownHost : <PersonName name={room.hostDisplayId} publicKey={room.hostPublicKey} />;
}

function PublicRoomRow({
  activeRoomId,
  isAlreadyInRoom,
  isConnected,
  selfDisplayId,
  labels: t,
  nowMs,
  room,
  onJoin,
  onOpenRoom,
  onStart
}: {
  readonly activeRoomId: string | undefined;
  readonly isAlreadyInRoom: boolean;
  readonly isConnected: boolean;
  readonly selfDisplayId: string | undefined;
  readonly labels: AppStrings;
  readonly nowMs: number;
  readonly room: RoomSummary;
  readonly onJoin: () => void;
  readonly onOpenRoom: () => void;
  readonly onStart: () => void;
}) {
  const isPlaying = room.status === "IN_GAME";
  const isOwnActiveRoom = room.id === activeRoomId;
  const isJoinable =
    isConnected && !isAlreadyInRoom && !isPlaying && room.seatsFilled < room.seatsTotal;
  const buttonLabel = isOwnActiveRoom ? t.mpOpenRoom : t.mpJoin;
  const buttonDisabled = isOwnActiveRoom ? false : !isJoinable;
  const buttonAction = isOwnActiveRoom ? onOpenRoom : onJoin;
  // "Start" tieši no saraksta — TIKAI hostam, kad istaba gaida un visas 4 vietas
  // aizpildītas (serveris citādi dod NOT_ENOUGH_PLAYERS). Ļauj sākt bez istabas atvēršanas.
  const canStartFromList =
    isOwnActiveRoom && canStartRoomFromList(room, selfDisplayId) && isConnected && !isPlaying;
  return (
    <div className={`mpRoomRow${isPlaying ? " isLocked" : ""}`}>
      <div className="mpRoomMeta">
        <span className="mpRoomName"><RoomHost room={room} labels={t} /></span>
        <span className="mpRoomSeats" aria-label={`${t.mpSeats}: ${room.seatsFilled}/${room.seatsTotal}`}>
          <span aria-hidden="true">👥 {room.seatsFilled}/{room.seatsTotal}</span>
        </span>
        <span className="mpRoomSeats">{t.roundCount}: {room.numberOfRounds}</span>
        <span className="mpRoomSeats">{t.mpExpiresIn}: {formatTtl(room.expiresAt, nowMs, t)}</span>
      </div>
      <div className="mpRoomRight">
        <RoomFeeChip entryFee={room.entryFee} labels={t} />
        <span className={`mpChip${isPlaying ? " mpChipPlaying" : ""}`}>
          {isPlaying ? t.mpStatusPlaying : t.mpStatusWaiting}
        </span>
        {isPlaying ? (
          <span className="mpRoomLocked" aria-label={t.mpStatusPlaying}>🔒</span>
        ) : (
          <>
            <button className="mpRoomButton" type="button" disabled={buttonDisabled} onClick={buttonAction}>
              {buttonLabel}
            </button>
            {canStartFromList ? (
              <button className="mpRoomButton mpRoomStart" type="button" onClick={onStart}>
                {t.mpStartRoom}
              </button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Vai šī istaba ir startējama tieši no saraksta? Tikai HOSTAM (publiskais
 * `hostDisplayId` == skatītāja `displayId`), kad istaba gaida un visas vietas
 * aizpildītas. The name alone is not enough: the same account may host in another browser, so the
 * row must also be the player's own room (`isOwnActiveRoom`). Serveris paliek autoritatīvs (START_GAME ir host-only + pilns galds).
 */
function canStartRoomFromList(room: RoomSummary, selfDisplayId: string | undefined): boolean {
  return (
    selfDisplayId !== undefined &&
    room.hostDisplayId === selfDisplayId &&
    room.status === "WAITING" &&
    room.seatsFilled === room.seatsTotal
  );
}

function PrivateRoomRow({
  activeRoomId,
  isAlreadyInRoom,
  isConnected,
  selfDisplayId,
  labels: t,
  nowMs,
  room,
  onJoinWithCode,
  onOpenRoom,
  onStart
}: {
  readonly activeRoomId: string | undefined;
  readonly isAlreadyInRoom: boolean;
  readonly isConnected: boolean;
  readonly selfDisplayId: string | undefined;
  readonly labels: AppStrings;
  readonly nowMs: number;
  readonly room: RoomSummary;
  readonly onJoinWithCode: () => void;
  readonly onOpenRoom: () => void;
  readonly onStart: () => void;
}) {
  const isPlaying = room.status === "IN_GAME";
  const isOwnActiveRoom = room.id === activeRoomId;
  const isJoinable =
    isConnected && !isAlreadyInRoom && !isPlaying && room.seatsFilled < room.seatsTotal;
  const buttonLabel = isOwnActiveRoom ? t.mpOpenRoom : t.mpJoinWithCode;
  const buttonDisabled = isOwnActiveRoom ? false : !isJoinable;
  const buttonAction = isOwnActiveRoom ? onOpenRoom : onJoinWithCode;
  const canStartFromList =
    isOwnActiveRoom && canStartRoomFromList(room, selfDisplayId) && isConnected && !isPlaying;
  return (
    <div className={`mpRoomRow${isPlaying ? " isLocked" : ""}`}>
      <div className="mpRoomMeta">
        <span className="mpRoomName">
          <span className="mpRoomLockGlyph" aria-hidden="true">🔒</span>
          <RoomHost room={room} labels={t} />
        </span>
        <span className="mpRoomSeats" aria-label={`${t.mpSeats}: ${room.seatsFilled}/${room.seatsTotal}`}>
          <span aria-hidden="true">👥 {room.seatsFilled}/{room.seatsTotal}</span>
        </span>
        <span className="mpRoomSeats">{t.roundCount}: {room.numberOfRounds}</span>
        <span className="mpRoomSeats">{t.mpExpiresIn}: {formatTtl(room.expiresAt, nowMs, t)}</span>
      </div>
      <div className="mpRoomRight">
        <RoomFeeChip entryFee={room.entryFee} labels={t} />
        {isPlaying ? (
          <span className="mpRoomLocked" aria-label={t.mpStatusPlaying}>🔒</span>
        ) : (
          <>
            <button className="mpRoomButton" type="button" disabled={buttonDisabled} onClick={buttonAction}>
              {buttonLabel}
            </button>
            {canStartFromList ? (
              <button className="mpRoomButton mpRoomStart" type="button" onClick={onStart}>
                {t.mpStartRoom}
              </button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

function formatTtl(expiresAt: number, nowMs: number, labels: AppStrings): string {
  const remainingSeconds = Math.max(0, Math.ceil((expiresAt - nowMs) / 1000));
  if (remainingSeconds <= 0) return labels.mpExpired;
  const hours = Math.floor(remainingSeconds / 3600);
  const minutes = Math.floor((remainingSeconds % 3600) / 60);
  const seconds = remainingSeconds % 60;
  if (hours > 0) {
    return `${hours}:${pad2(minutes)}:${pad2(seconds)}`;
  }
  return `${minutes}:${pad2(seconds)}`;
}

function pad2(value: number): string {
  return value.toString().padStart(2, "0");
}

function spellRoomCode(code: string): string {
  return code.split("").join(" ");
}

function roomStatusLabel(status: RoomView["status"], labels: AppStrings): string {
  switch (status) {
    case "WAITING":
      return labels.mpStatusWaiting;
    case "STARTING":
      return labels.mpStatusStarting;
    case "IN_GAME":
      return labels.mpStatusPlaying;
    case "FINISHED":
      return labels.gameOver;
    case "DESTROYED":
      return labels.mpStatusClosed;
    default: {
      const exhaustive: never = status;
      return exhaustive;
    }
  }
}
