"use client";

import { hintsPerRound, type RoomView } from "@domino-poker/shared";
import { useEffect, useState, type ReactNode } from "react";

import type { AppStrings } from "../lib/i18n";
import { isSeated, type RoomLost } from "../lib/mp/clientView";
import { toGameTableView } from "../lib/mp/gameTableView";
import { useRulesWindow } from "../lib/mp/newcomer";
import { useRoomInvite, type InviteWord } from "../lib/mp/roomInvite";
import type { FriendTexts } from "../lib/friends/texts";
import { useFriendWords } from "../lib/mp/useFriendWords";
import { useLobbyTransientErrors } from "../lib/mp/useLobbyTransientErrors";
import { useMpHint } from "../lib/mp/useMpHint";
import { useMultiplayer } from "../lib/mp/useMultiplayer";
import type { InviteLink } from "../lib/shell/useInviteLink";
import { updateTexts } from "../lib/update/texts";
import { useUpdateState } from "../lib/update/UpdateContext";
import { useHeldStart } from "../lib/update/useHeldStart";
import { useOwned } from "../lib/store/useOwned";
import type { AudioSettings } from "../lib/useAudioSettings";
import { Dialog } from "./Dialog";
import { Button } from "./ui/Button";
import { MpDesktopLobby } from "./mp/MpDesktopLobby";
import { MpGameTable } from "./mp/MpGameTable";
import { MpLobbyDialogs } from "./mp/MpLobbyDialogs";
import { MpMobileLobby } from "./mp/MpMobileLobby";
import { PlayerWindows } from "./profile/PlayerWindows";
import { useInviting } from "./share/TableInvite";
import { Atmosphere } from "./season/Atmosphere";
import { useIsPhonePortrait } from "../lib/mobileStage";
import { Presence } from "./usePresence";

export function MultiplayerLobby({
  audio,
  labels: t,
  invite,
  hasPlayed,
  signIn,
  onPlayBots,
  onExit,
  authToken,
  getAuthToken
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  /** The table the player is on the way to, by a friend's link or a typed code. */
  readonly invite: InviteLink;
  /** The account has finished games, wherever that was. */
  readonly hasPlayed: boolean;
  /** The window to sign in, for a guest at a table that costs coins. */
  readonly signIn: (onClose: () => void) => ReactNode;
  /** Leaves for a game against bots. */
  readonly onPlayBots: () => void;
  readonly onExit: () => void;
  /** Auth tokens (vai `null`); maiņa → WS reconnect ar svaigu HELLO. */
  readonly authToken?: string | null;
  readonly getAuthToken?: () => string | undefined;
}) {
  const { view, actions, registerHintResponse, reactions } = useMultiplayer({
    authToken: authToken ?? null,
    ...(getAuthToken ? { getAuthToken } : {})
  });
  const isPhonePortrait = useIsPhonePortrait();
  // B daļa: cik padomu raundā dod nopirktais līmenis (bez tā pogas nav; serveris tik un tā vārtē).
  const owned = useOwned(authToken, getAuthToken);
  const hints = hintsPerRound(owned ?? []);
  const inviting = useInviting(audio, authToken ?? null);
  const [chatDraft, setChatDraft] = useState("");
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isJoinCodeOpen, setIsJoinCodeOpen] = useState(false);
  const [isRoomScreenHidden, setIsRoomScreenHidden] = useState(false);
  const [isDeleteRoomOpen, setIsDeleteRoomOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const clickThenExit = () => {
    audio.play("uiClick");
    onExit();
  };

  const publicRooms = view.lobby.rooms.filter((room) => !room.isPrivate);
  const privateRooms = view.lobby.rooms.filter((room) => room.isPrivate);
  const activeRoom = view.room;
  const isSeatedInActiveRoom = isSeated(view);
  const currentRoom = activeRoom && !isRoomScreenHidden ? activeRoom : undefined;
  const hasHiddenRoom = isSeatedInActiveRoom && isRoomScreenHidden;

  useEffect(() => {
    const interval = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!activeRoom) {
      setIsRoomScreenHidden(false);
      setIsDeleteRoomOpen(false);
    }
  }, [activeRoom]);

  // Izgaistošās (transient) lobby kļūdas — sk. useLobbyTransientErrors.
  const { isAtTable, what, lastError } = useRoomInvite(invite, view, actions.comeByCode);
  const rules = useRulesWindow(view, isAtTable, hasPlayed);
  const transient = useLobbyTransientErrors(lastError, t);
  const { chatError } = transient;
  const { lobbyError, heldNote, start } = useHeldStart(lastError, transient.lobbyError);

  /** From a table the player only looked at, and does not sit at, to the open rooms. */
  const leaveSight = () => {
    invite.end();
    actions.returnToLobby();
  };
  const inviteWindows = (
    <InviteWindows
      what={what}
      room={activeRoom}
      isOnTheWay={invite.room !== null}
      labels={t}
      playClick={() => audio.play("uiClick")}
      signIn={signIn}
      onStay={invite.end}
      onRooms={leaveSight}
      onPlayBots={onPlayBots}
    />
  );

  const submitChat = (event: React.FormEvent) => {
    event.preventDefault();
    const text = chatDraft.trim();
    if (text === "") return;
    audio.play("uiClick");
    if (actions.sendChat(text)) setChatDraft("");
  };

  // 8.4 — Kad istaba ir IN_GAME un ir saņemts snapshot, rādām pilnekrāna MP galdu.
  // Galds tikai renderē servera snapshot un sūta nodomu (nav lokālas state izmaiņas).
  const gameTable = toGameTableView(view.game.snapshot, view.room, view.game.turnId, view.game.startsAt);
  // B daļa: padoma slānis (kvota/aprēķins/D9/D11). Izsaukts BEZNOSACĪJUMA (hooks noteikumi) —
  // pirms jebkuras agrīnas atgriešanās; darbojas tikai, kad ir aktīva spēle + skatītāja gājiens.
  const hint = useMpHint({
    snapshot: view.game.snapshot,
    turnId: view.game.turnId,
    currentRound: view.game.snapshot?.currentRound,
    isViewerMoveTurn: gameTable?.turnAction === "move",
    hintsPerRound: hints,
    requestHint: actions.requestHint,
    registerHintResponse
  });
  if (activeRoom?.status === "IN_GAME" && gameTable) {
    return (
      <>
        <MpGameTable
          audio={audio}
          labels={t}
          table={gameTable}
          view={view}
          hint={hint}
          ownsBot={hints > 0}
          room={activeRoom.id}
          reactions={reactions}
          // The server keeps a game under the name of its room.
          review={{ source: { from: "server", matchId: activeRoom.id }, owned, getToken: () => getAuthToken?.() ?? authToken ?? undefined }}
          onSubmitBid={(bid) => actions.submitBid(bid)}
          onSubmitMove={(move) => actions.submitMove(move)}
          onExitToLobby={() => {
            audio.play("uiClick");
            actions.leaveRoom();
          }}
          onLeaveFinishedGame={() => {
            audio.play("uiClick");
            actions.returnToLobby();
          }}
        />
        {inviteWindows}
      </>
    );
  }

  return (
    <main className="mpLobby">
      <Atmosphere place="lobby" />
      <PlayerWindows labels={t} playClick={() => audio.play("uiClick")}>
        {isPhonePortrait && !currentRoom ? (
          <MpMobileLobby
            labels={t}
            connection={view.connection}
            onlineCount={view.lobby.onlineCount}
            chatMessages={view.lobby.chat}
            publicRooms={publicRooms}
            privateRooms={privateRooms}
            selfDisplayId={view.identity?.displayId}
            activeRoomId={activeRoom?.id}
            hasHiddenRoom={hasHiddenRoom}
            isConnected={view.connection === "connected"}
            nowMs={nowMs}
            lobbyError={lobbyError}
            chatError={chatError}
            isMuted={audio.isMuted}
            onCreateRoom={() => {
              audio.play("uiClick");
              setIsCreateOpen(true);
            }}
            onJoinWithCode={() => {
              audio.play("uiClick");
              setIsJoinCodeOpen(true);
            }}
            onOpenHiddenRoom={() => {
              audio.play("uiClick");
              setIsRoomScreenHidden(false);
            }}
            onViewRoom={(roomId) => {
              audio.play("uiClick");
              actions.viewRoom(roomId);
            }}
            onStartGame={() => {
              audio.play("uiClick");
              start(actions.startGame);
            }}
            onSendChat={(text) => {
              audio.play("uiClick");
              return actions.sendChat(text);
            }}
            onOpenRules={() => {
              audio.play("uiClick");
              rules.open();
            }}
            onToggleMute={() => audio.toggleMute()}
            onExit={clickThenExit}
          />
        ) : (
          <MpDesktopLobby
            labels={t}
            connection={view.connection}
            onlineCount={view.lobby.onlineCount}
            chatMessages={view.lobby.chat}
            publicRooms={publicRooms}
            privateRooms={privateRooms}
            selfDisplayId={view.identity?.displayId}
            activeRoomId={activeRoom?.id}
            currentRoom={currentRoom}
            isInvited={currentRoom?.code === invite.room}
            inviting={inviting}
            hasHiddenRoom={hasHiddenRoom}
            isConnected={view.connection === "connected"}
            nowMs={nowMs}
            lobbyError={lobbyError}
            heldNote={heldNote}
            chatError={chatError}
            lastErrorRequestId={view.lastError?.requestId}
            chatDraft={chatDraft}
            isMuted={audio.isMuted}
            onOpenRules={() => {
              audio.play("uiClick");
              rules.open();
            }}
            onToggleMute={() => audio.toggleMute()}
            onExit={clickThenExit}
            onCreateRoom={() => {
              audio.play("uiClick");
              setIsCreateOpen(true);
            }}
            onJoinWithCode={() => {
              audio.play("uiClick");
              setIsJoinCodeOpen(true);
            }}
            onOpenHiddenRoom={() => {
              audio.play("uiClick");
              setIsRoomScreenHidden(false);
            }}
            onViewRoom={(roomId) => {
              audio.play("uiClick");
              actions.viewRoom(roomId);
            }}
            onStartGame={() => {
              audio.play("uiClick");
              start(actions.startGame);
            }}
            onChatDraftChange={setChatDraft}
            onSubmitChat={submitChat}
            onBackToLobby={() => {
              audio.play("uiClick");
              if (isSeatedInActiveRoom) setIsRoomScreenHidden(true);
              else leaveSight();
            }}
            onChooseSeat={(seatIndex) => {
              if (!currentRoom) return;
              audio.play("uiClick");
              actions.joinRoomSeat(currentRoom.id, seatIndex, currentRoom.isPrivate ? currentRoom.code : undefined);
            }}
            onFillBots={() => {
              audio.play("uiClick");
              actions.fillSeatsWithBots();
            }}
            onLeave={() => {
              audio.play("uiClick");
              actions.leaveRoom();
            }}
            onStart={() => {
              audio.play("uiClick");
              start(actions.startGame);
            }}
            onRequestDeleteRoom={() => {
              audio.play("uiClick");
              setIsDeleteRoomOpen(true);
            }}
          />
        )}
      </PlayerWindows>

      <MpLobbyDialogs
        isCreateOpen={isCreateOpen}
        isJoinCodeOpen={isJoinCodeOpen}
        isRulesOpen={rules.isOpen}
        isDeleteRoomOpen={isDeleteRoomOpen}
        isConnected={view.connection === "connected"}
        hostBalance={view.wallet?.balance}
        audio={audio}
        labels={t}
        onCreate={(settings) => {
          audio.play("uiClick");
          actions.createRoom(settings);
          setIsCreateOpen(false);
        }}
        onCancelCreate={() => setIsCreateOpen(false)}
        onJoin={(code) => {
          audio.play("uiClick");
          invite.ask(code);
          setIsJoinCodeOpen(false);
        }}
        onCancelJoin={() => setIsJoinCodeOpen(false)}
        onCloseRules={rules.close}
        onConfirmDeleteRoom={() => {
          audio.play("uiClick");
          actions.deleteRoom();
          setIsDeleteRoomOpen(false);
        }}
        onCancelDeleteRoom={() => setIsDeleteRoomOpen(false)}
      />
      <Presence open={view.roomLost !== undefined}>
        {view.roomLost === undefined ? null : <RoomLostDialog lost={view.roomLost} labels={t} onClose={actions.dismissRoomLost} />}
      </Presence>
      {inviteWindows}
    </main>
  );
}

const LOST_WORDS = { update: { true: "cancelledRefund", false: "cancelled" }, gone: { true: "roomGone", false: "roomGone" } } as const;

/** Why the player is back in the lobby: their room did not live through the server's restart. */
function RoomLostDialog({ lost, labels: t, onClose }: { readonly lost: RoomLost; readonly labels: AppStrings; readonly onClose: () => void }) {
  const { locale } = useUpdateState();
  return (
    <Dialog ariaLabelledBy="mp-room-lost-title" className="alertDialog" onEscape={onClose}>
      <h2 id="mp-room-lost-title">{t.mpLobbyTitle}</h2>
      <p role="alert">{updateTexts(locale)(LOST_WORDS[lost.cause][`${lost.paid}`])}</p>
      <div className="dialogActions">
        <button className="primaryButton" type="button" onClick={onClose}>
          {t.ok}
        </button>
      </div>
    </Dialog>
  );
}

/** What the player hears of the table they came for by its code: why they do not sit at it, and where to play instead. */
function InviteWindows({
  what,
  room,
  isOnTheWay,
  labels: t,
  playClick,
  signIn,
  onStay,
  onRooms,
  onPlayBots
}: {
  /** Null: nothing. */
  readonly what: InviteWord | null;
  /** As far as the player sees it. */
  readonly room: RoomView | undefined;
  readonly isOnTheWay: boolean;
  readonly labels: AppStrings;
  readonly playClick: () => void;
  readonly signIn: (onClose: () => void) => ReactNode;
  readonly onStay: () => void;
  readonly onRooms: () => void;
  /** Clicks by itself, as every start of a game does. */
  readonly onPlayBots: () => void;
}) {
  const { locale } = useUpdateState();
  const words = useFriendWords(isOnTheWay, locale);
  const [isSignInOpen, setIsSignInOpen] = useState(false);
  const press = (go: () => void) => () => {
    playClick();
    go();
  };
  const isOther = what === "other";
  const why =
    what === null || isOther || words === null || isSignInOpen ? null : (
      <Dialog ariaLabelledBy="mp-invite-title" className="alertDialog mpInviteDialog" onEscape={press(onRooms)}>
        <h2 id="mp-invite-title">{t.mpLobbyTitle}</h2>
        <p role="alert">{TABLE_WORDS[what](words, t, room)}</p>
        <div className="dialogActions">
          <Button variant="secondary" onClick={press(onRooms)}>{words("openRooms")}</Button>
          <Button variant={what === "fee" ? "secondary" : "primary"} onClick={onPlayBots}>{words("playBots")}</Button>
          {what === "fee" ? <Button onClick={press(() => setIsSignInOpen(true))}>{t.logIn}</Button> : null}
        </div>
      </Dialog>
    );
  return (
    <>
      <OtherTableWindow isOpen={isOther} labels={t} onClose={press(onStay)} />
      <Presence open={why !== null}>{why}</Presence>
      <Presence open={isSignInOpen}>{signIn(() => setIsSignInOpen(false))}</Presence>
    </>
  );
}

const TABLE_WORDS: Readonly<Record<Exclude<InviteWord, "other">, (words: FriendTexts, t: AppStrings, room: RoomView | undefined) => string>> = {
  fee: (words, _t, room) => words("tableFee", { count: room?.entryFee ?? 0 }),
  tooDear: (_words, t) => t.mpEntryFeeTooHigh,
  full: (words) => words("tableFull"),
  begun: (words) => words("tableBegun"),
  gone: (words) => words("tableGone")
};

/** The player has another table, of whichever game: it is behind this window, and they stay at it. */
export function OtherTableWindow({ isOpen, labels: t, onClose }: { readonly isOpen: boolean; readonly labels: AppStrings; readonly onClose: () => void }) {
  const { locale } = useUpdateState();
  const words = useFriendWords(isOpen, locale);
  return (
    <Presence open={isOpen && words !== null}>
      <Dialog ariaLabelledBy="mp-other-title" className="alertDialog" onEscape={onClose}>
        <h2 id="mp-other-title">{t.mpLobbyTitle}</h2>
        <p role="alert">{words?.("tableOther")}</p>
        <div className="dialogActions">
          <Button onClick={onClose}>{t.ok}</Button>
        </div>
      </Dialog>
    </Presence>
  );
}
