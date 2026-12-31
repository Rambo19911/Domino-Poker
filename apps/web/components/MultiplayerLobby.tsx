"use client";

import { hintsPerRound, type RoomView, type social } from "@domino-poker/shared";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { cupTexts } from "../lib/cup/texts";
import type { AppStrings } from "../lib/i18n";
import { isSeated, type ClientView, type RoomLost } from "../lib/mp/clientView";
import { toGameTableView } from "../lib/mp/gameTableView";
import { useRulesWindow } from "../lib/mp/newcomer";
import { isTable, useRoomInvite } from "../lib/mp/roomInvite";
import { useLobbyTransientErrors } from "../lib/mp/useLobbyTransientErrors";
import { useMpHint } from "../lib/mp/useMpHint";
import { useMultiplayer } from "../lib/mp/useMultiplayer";
import { GuestAsksContext, useFirstAsk, type GuestAsks } from "../lib/friends/guestAsks";
import { NO_LINK, type FriendLink } from "../lib/friends/useFriendLink";
import type { InviteLink, Table } from "../lib/shell/useInviteLink";
import { updateTexts } from "../lib/update/texts";
import { useUpdateState } from "../lib/update/UpdateContext";
import { useHeldStart } from "../lib/update/useHeldStart";
import { useOwned } from "../lib/store/useOwned";
import type { AudioSettings } from "../lib/useAudioSettings";
import type { AuthDialogProps } from "./auth/AuthDialog";
import { BackgroundMotion } from "./background/BackgroundMotion";
import { Dialog } from "./Dialog";
import { EntrancePictures } from "./entrance/Entrances";
import { LinkWindows } from "./friends/LinkWindows";
import { MpDesktopLobby } from "./mp/MpDesktopLobby";
import { MpGameTable } from "./mp/MpGameTable";
import { MpLobbyDialogs } from "./mp/MpLobbyDialogs";
import { MpMobileLobby } from "./mp/MpMobileLobby";
import { PlayerWindows } from "./profile/PlayerWindows";
import { InviteWindows } from "./share/InviteWindows";
import { useInviting } from "./share/TableInvite";
import { Atmosphere } from "./season/Atmosphere";
import { useIsPhonePortrait } from "../lib/mobileStage";
import { Presence } from "./usePresence";

/** The window to sign in, for a guest: at a table that costs coins, or who came by a friend's link. Without a tab it is on Log in. */
type SignIn = (onClose: () => void, initialTab?: "register", more?: Pick<AuthDialogProps, "reason" | "onSignedIn">) => ReactNode;

export function MultiplayerLobby({
  audio,
  labels: t,
  invite,
  hasPlayed,
  friendLink = NO_LINK,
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
  /** The friend's link the player came by. */
  readonly friendLink?: FriendLink;
  readonly signIn: SignIn;
  /** Leaves for a game against bots. */
  readonly onPlayBots: () => void;
  readonly onExit: () => void;
  /** Auth tokens (vai `null`); maiņa → WS reconnect ar svaigu HELLO. */
  readonly authToken?: string | null;
  readonly getAuthToken?: () => string | undefined;
}) {
  const { view: told, actions, registerHintResponse, reactions } = useMultiplayer({
    authToken: authToken ?? null,
    ...(getAuthToken ? { getAuthToken } : {})
  });
  const view = useOwnWords(told);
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
  const { isAtTable, what, lastError } = useRoomInvite(invite, view, actions.comeTo);
  const rules = useRulesWindow(view, isAtTable, hasPlayed);
  const transient = useLobbyTransientErrors(lastError, t);
  const { chatError } = transient;
  const { lobbyError, heldNote, start } = useHeldStart(lastError, transient.lobbyError);

  /** From a table the player only looked at, and does not sit at, to the open rooms. */
  const leaveSight = () => {
    invite.end();
    actions.returnToLobby();
  };
  const guest = useGuestAsks(authToken == null && !activeRoom, getAuthToken, signIn);
  // At a table, and while another window is open, nothing else is asked.
  const isBusy = [activeRoom, what, view.roomLost, isCreateOpen, isJoinCodeOpen, rules.isOpen, guest.window].some(Boolean);
  const inviteWindows = (
    <InviteWindows
      what={what}
      title={t.mpLobbyTitle}
      fee={activeRoom?.entryFee ?? 0}
      purse={view.wallet?.balance ?? 0}
      token={authToken ?? null}
      friendLink={friendLink}
      isOnTheWay={invite.table !== null}
      labels={t}
      playClick={() => audio.play("uiClick")}
      signIn={signIn}
      onStay={invite.end}
      onRooms={leaveSight}
      onLobby={onExit}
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
    line: view.identity?.sessionId,
    currentRound: view.game.snapshot?.currentRound,
    isViewerMoveTurn: gameTable?.turnAction === "move",
    hintsPerRound: hints,
    hintsUsed: gameTable?.viewerSeat?.hintsUsed,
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
          onOpenEye={actions.openEye}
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
      <BackgroundMotion screen="mp-lobby" />
      <Atmosphere place="lobby" />
      <EntrancePictures looks={isSeatedInActiveRoom ? activeRoom!.seats.map(({ loadout }) => loadout) : []} />
      <GuestAsksContext.Provider value={guest.asks}>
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
              isInvited={currentRoom !== undefined && isTable(invite.table, currentRoom)}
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
                if (currentRoom.entryFee > (view.wallet?.balance ?? 0)) invite.ask(tableOf(currentRoom));
                else actions.joinRoomSeat(currentRoom.id, seatIndex, currentRoom.isPrivate ? currentRoom.code : undefined);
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
      </GuestAsksContext.Provider>
      <Presence open={guest.window !== null}>{guest.window}</Presence>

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
          invite.ask({ game: "poker", code });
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
      <LinkAtRest link={friendLink} isAtRest={!isBusy && view.connection === "connected"} labels={t} playClick={() => audio.play("uiClick")} signIn={signIn} />
    </main>
  );
}

/** For whoever cannot pay the fee of a table they look at: they go there as if they had come by its link, so they read why not, and are at it again once they have logged in. */
const tableOf = ({ id, code, isPrivate }: Pick<RoomView, "id" | "code" | "isPrivate">): Table => ({ game: "poker", ...(isPrivate ? { code } : { roomId: id }) });

/** A guest here can ask somebody to be friends from their card: over it they get an account, and the ask goes out with it. */
function useGuestAsks(canAsk: boolean, getToken: (() => string | undefined) | undefined, signIn: SignIn) {
  const [wanted, setWanted] = useState<{ readonly person: social.Person; readonly reason: string } | null>(null);
  const { send } = useFirstAsk(() => getToken?.());
  const asks = useMemo<GuestAsks | null>(() => (canAsk ? { ask: (person, reason) => setWanted({ person, reason }), isCardKept: true } : null), [canAsk]);
  const window = wanted && signIn(() => setWanted(null), "register", { reason: wanted.reason, onSignedIn: () => void send(wanted.person) });
  return { asks, window };
}

/** What a friend's link comes to in this lobby. */
function LinkAtRest({ link, isAtRest, labels, playClick, signIn }: { readonly link: FriendLink; readonly isAtRest: boolean; readonly labels: AppStrings; readonly playClick: () => void; readonly signIn: SignIn }) {
  const { locale } = useUpdateState();
  const [isAsking, setIsAsking] = useState(false);
  return (
    <>
      <LinkWindows link={link} isCalm={isAtRest} labels={labels} locale={locale} playClick={playClick} onAskGuest={() => setIsAsking(true)} />
      <Presence open={isAsking}>{signIn(() => setIsAsking(false), "register")}</Presence>
    </>
  );
}

/** That the session has ended is told in the player's language, and not in the server's English. */
function useOwnWords(view: ClientView): ClientView {
  const { locale } = useUpdateState();
  const { lastError } = view;
  // The same object as long as it is the same error: a new one would be shown anew.
  const said = useMemo(() => (lastError?.code === "SESSION_ENDED" ? { ...lastError, message: cupTexts(locale)("failSignedOut") } : lastError), [lastError, locale]);
  return useMemo(() => (said === view.lastError ? view : { ...view, lastError: said }), [view, said]);
}

const LOST_WORDS = { update: { true: "cancelledRefund", false: "cancelled" }, gone: { true: "roomGone", false: "roomGone" } } as const;

/** Why the player is back in the lobby: their room did not live through the server's restart, or waited too long, or their session has ended. */
function RoomLostDialog({ lost, labels: t, onClose }: { readonly lost: RoomLost; readonly labels: AppStrings; readonly onClose: () => void }) {
  const { locale } = useUpdateState();
  return (
    <Dialog ariaLabelledBy="mp-room-lost-title" className="alertDialog" onEscape={onClose}>
      <h2 id="mp-room-lost-title">{t.mpLobbyTitle}</h2>
      <p role="alert">{lost.cause === "signedOut" ? cupTexts(locale)("failSignedOut") : updateTexts(locale)(LOST_WORDS[lost.cause][`${lost.paid}`])}</p>
      <div className="dialogActions">
        <button className="primaryButton" type="button" onClick={onClose}>
          {t.ok}
        </button>
      </div>
    </Dialog>
  );
}
