"use client";

import { hintsPerRound } from "@domino-poker/shared";
import { useEffect, useState } from "react";

import type { AppStrings } from "../lib/i18n";
import { isSeated, type RoomLost } from "../lib/mp/clientView";
import { toGameTableView } from "../lib/mp/gameTableView";
import { useLobbyTransientErrors } from "../lib/mp/useLobbyTransientErrors";
import { useMpHint } from "../lib/mp/useMpHint";
import { useMultiplayer } from "../lib/mp/useMultiplayer";
import { updateTexts } from "../lib/update/texts";
import { useUpdateState } from "../lib/update/UpdateContext";
import { useHeldStart } from "../lib/update/useHeldStart";
import { useOwned } from "../lib/store/useOwned";
import type { AudioSettings } from "../lib/useAudioSettings";
import { Dialog } from "./Dialog";
import { MpDesktopLobby } from "./mp/MpDesktopLobby";
import { MpGameTable } from "./mp/MpGameTable";
import { MpLobbyDialogs } from "./mp/MpLobbyDialogs";
import { MpMobileLobby } from "./mp/MpMobileLobby";
import { PlayerWindows } from "./profile/PlayerWindows";
import { Atmosphere } from "./season/Atmosphere";
import { useIsPhonePortrait } from "../lib/mobileStage";
import { Presence } from "./usePresence";

export function MultiplayerLobby({
  audio,
  labels: t,
  onExit,
  authToken,
  getAuthToken
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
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
  const [chatDraft, setChatDraft] = useState("");
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isJoinCodeOpen, setIsJoinCodeOpen] = useState(false);
  const [isRoomScreenHidden, setIsRoomScreenHidden] = useState(false);
  const [isRulesOpen, setIsRulesOpen] = useState(false);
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
  const transient = useLobbyTransientErrors(view.lastError, t);
  const { chatError } = transient;
  const { lobbyError, heldNote, start } = useHeldStart(view.lastError, transient.lobbyError);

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
              setIsRulesOpen(true);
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
              setIsRulesOpen(true);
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
              setIsRoomScreenHidden(true);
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
        isRulesOpen={isRulesOpen}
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
          actions.viewRoomByCode(code);
          setIsJoinCodeOpen(false);
        }}
        onCancelJoin={() => setIsJoinCodeOpen(false)}
        onCloseRules={() => setIsRulesOpen(false)}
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
