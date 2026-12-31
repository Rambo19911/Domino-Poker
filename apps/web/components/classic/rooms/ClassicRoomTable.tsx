"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { fives, Rules, Tile } from "@domino-poker/core/classic";

import { clockOf, playOf, reactionSeats } from "../../../lib/classic/players";
import type { ClassicLive } from "../../../lib/classic/rooms/classicLive";
import { knownAt, resultShown, roomPayout, roomPlaces, roomScene, seatsOnly, tapInRoom, type RoomPayout, type SeatWords } from "../../../lib/classic/rooms/roomScene";
import { ownerLoadout, roomScreen, type AfterResult, type LeaveKind, type RoomScreen, type SeatSlot } from "../../../lib/classic/rooms/roomScreen";
import type { HeldRoom } from "../../../lib/classic/rooms/roomsState";
import { landedScene, namesOf, SEATS, type TableScene } from "../../../lib/classic/scene";
import { DESKTOP, FIVES_DESKTOP, type TablePlaces } from "../../../lib/classic/tableLayout";
import type { SeatNames } from "../../../lib/classic/tableWords";
import type { ClassicTexts } from "../../../lib/classic/texts";
import type { TutorialPlayer } from "../../../lib/classic/tutorial/experience";
import { useTutorial, type TableTutorial } from "../../../lib/classic/tutorial/useTutorial";
import { classicRoomOpening } from "../../../lib/entrance/opening";
import { FIVES_TABLE_EMBLEM_SRC, type FivesScene } from "../../../lib/fives/scene";
import { fivesTexts } from "../../../lib/fives/texts";
import { reachedWords } from "../../../lib/fives/words";
import type { AppStrings, Locale } from "../../../lib/i18n";
import type { LinkState } from "../../../lib/live/sharedConnection";
import { useGivingWay } from "../../../lib/profile/useGivingWay";
import { CLASSIC_BUBBLES, classicPhoneBubbles, fivesPhoneBubbles, type BubblePlaces } from "../../../lib/reactions/bubblePlaces";
import { classicPhoneButton, DESKTOP_BUTTON } from "../../../lib/reactions/buttonPlaces";
import { classicPhoneGifts, DESKTOP_GIFTS } from "../../../lib/reactions/giftPlaces";
import { formatNumber } from "../../../lib/text/format";
import { useHeldNote } from "../../../lib/update/useHeldStart";
import { classicMoment, type TableMoment } from "../../../lib/audio/tableMoment";
import { useCountdownSound, useCueSounds } from "../../../lib/audio/useTableSounds";
import { classicPlay } from "../../../lib/slam/tablePlay";
import { classicLightning } from "../../../lib/slam/strike";
import { TileDown, useLanding } from "../../../lib/slam/useLanding";
import { EmblemPicture } from "../../../lib/store/EmblemPicture";
import { tableEmblem, type RoundSeen, type TableEmblem } from "../../../lib/store/tableEmblem";
import { useSteadyEmblem } from "../../../lib/store/useSteadyEmblem";
import { useVictory, winnerFirst } from "../../../lib/victory/useVictory";
import { classicWinner } from "../../../lib/victory/winner";
import type { AudioSettings } from "../../../lib/useAudioSettings";
import { useCountedGame } from "../../../lib/visits/useCountedGame";
import { CoinIcon } from "../../CoinIcon";
import { Decor } from "../../decor/Decor";
import { Dialog } from "../../Dialog";
import { EntrancePictures, Entrances } from "../../entrance/Entrances";
import { FlockText } from "../../FlockText";
import { EndWindow, VictoryFirst } from "../../mp/EndWindow";
import { PlayerWindows } from "../../profile/PlayerWindows";
import { GiftIcons } from "../../reactions/GiftIcons";
import { ReactionBubbles } from "../../reactions/ReactionBubbles";
import { ReactionButton } from "../../reactions/ReactionButton";
import { ReactionMenu } from "../../reactions/ReactionMenu";
import { TableReactions } from "../../reactions/TableReactions";
import { TableChat } from "../../TableChat";
import { ChatIcon } from "../../ui/ChatIcon";
import { SlamEffect } from "../../SlamEffect";
import { Presence } from "../../usePresence";
import { box, Profile } from "../ClassicSeats";
import { CLASSIC_EMBLEM_SRC, Standings, TableContent, TableShell, useTablePlaces, winnerLine } from "../ClassicTable";

/** Where the chat sits on the computer's stage: in the side panel's column, during a match `gap` below the panel (from its game's `chatTop`), the whole column before one. */
const CHAT_DOCK = { x: 1360, w: 500, bottom: 1040, gap: 20, alone: 128 };

/**
 * What a room's table has of its game's own: its places on a computer, the mark under its tiles, where a phone
 * shows the players' reactions, and where a computer's chat begins during a match. All Fives' panel is the
 * higher one: over the rounds so far it lists up to five plays that scored, and two rounds still fit under them.
 */
const TABLES: Readonly<Record<Rules, { readonly desktop: TablePlaces; readonly mark: string; readonly phoneBubbles: (at: TablePlaces) => BubblePlaces; readonly chatTop: number }>> = {
  classic: { desktop: DESKTOP, mark: CLASSIC_EMBLEM_SRC, phoneBubbles: classicPhoneBubbles, chatTop: 640 },
  fives: { desktop: FIVES_DESKTOP, mark: FIVES_TABLE_EMBLEM_SRC, phoneBubbles: fivesPhoneBubbles, chatTop: 800 }
};

const rulesOf = ({ view }: HeldRoom): Rules => view.rules ?? "classic";

/**
 * A room's table in every state (design 05, "Saskarne"): the seats before a
 * match, with what the player may do at each, and the room's moments in the
 * middle; the match itself on the table of its game; its result with the owner's
 * choice; the table's chat. What to draw is `roomScreen`'s and `roomScene`'s;
 * this draws it and sends what the player does.
 */
export function ClassicRoomTable({
  room,
  now,
  link,
  live,
  guest,
  player,
  balance,
  words,
  t,
  labels,
  locale,
  audio,
  chatProblem,
  children
}: {
  readonly room: HeldRoom;
  readonly now: number;
  readonly link: LinkState;
  readonly live: ClassicLive;
  readonly guest: boolean;
  /** Who plays, for the first game's tutorial. */
  readonly player: TutorialPlayer;
  readonly balance: number | null;
  readonly words: SeatWords;
  readonly t: ClassicTexts;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly audio: AudioSettings;
  /** Why the last chat line did not go, in words. */
  readonly chatProblem: string | null;
  /** The dialogs over it: inside the table's shell, whose colours they wear. */
  readonly children?: ReactNode;
}) {
  const { state } = room.view;
  useCountedGame("online", room.you !== null && (state === "PLAYING" || state === "RESULT") ? room.view.id : null, state === "RESULT");
  const rules = rulesOf(room);
  const { viewport, at } = useTablePlaces(TABLES[rules].desktop);
  const [leaving, setLeaving] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const screen = roomScreen(room, now, { guest, words });
  const played = sceneOf(room, screen, now, words);
  // The passes come with the tile, and between two ticks of the page's clock the table does not show them yet.
  const known = sceneOf(room, screen, room.table === null ? now : knownAt(room.table, now), words);
  const moment = momentOf(room, known, screen, now);
  const looks = room.view.seats.map((seat) => ("loadout" in seat ? seat.loadout : undefined));
  const emblem = useSteadyEmblem(tableEmblem(TABLES[rules].mark, ownerLoadout(room.view), looks), matchOf(room));
  const victory = useVictory(moment, looks.map((look) => look?.victory), classicWinner(known, roomPlaces(room)), useCueSounds(audio, moment, looks, emblem.item));
  const landing = useLanding(moment, known && winnerFirst(classicPlay(known)), victory.onCue, known === null ? undefined : classicLightning(known));
  const scene = played && landedScene(played, landing);
  const phone = viewport.phone;
  // The first game's hints: for the match while it is the room's stage, until its result is shown.
  const tutorial = useTutorial(matchInPlay(scene, room, now), player, rules);
  useCountdownSound(moment, audio);
  useLeaveWarning(room.you !== null);

  const reactions = useMemo(() => live.reactions(room.view.id), [live, room.view.id]);
  const seated = played && seatsOnly(played);
  const turnClock = clockOf(room, seated);
  const play = playOf(room, seated, now);
  useGivingWay(phone && chatOpen, play, () => setChatOpen(false));

  const leaveNow = () => {
    setLeaving(false);
    leaveRoom(room, live);
  };
  const askToLeave = () => {
    audio.play("uiClick");
    if (screen.leave === "none") leaveNow();
    else setLeaving(true);
  };
  const chat = <RoomChat room={room} link={link} live={live} guest={guest} t={t} labels={labels} problem={chatProblem} draft={draft} onDraft={setDraft} />;

  return (
    <TableReactions labels={labels} room={room.view.id} on={room.view.state === "PLAYING"} seats={reactionSeats(room, seated)} line={reactions} clock={turnClock}>
      <PlayerWindows labels={labels} playClick={() => audio.play("uiClick")} table={{ play, clock: turnClock }}>
        <TableShell
          viewport={viewport}
          at={at}
          label={tableLabel(rules, t, locale)}
          room="mp"
          decor={scene === null ? "waitingRoom" : "table"}
          game={{ rules, audio, labels, locale }}
          exitLabel={exitWords(screen, room, t)}
          onExit={askToLeave}
          outside={
            <>
              <ReactionMenu />
              <SlamEffect moment={moment} play={landing.play} live={link === "open"} onCue={landing.onCue} />
              <EntrancePictures looks={looks} />
              <Entrances opening={classicRoomOpening(room)} seats={SEATS} />
              {phone && chatOpen ? <ChatSheet t={t} labels={labels} onClose={() => setChatOpen(false)} chat={chat} /> : null}
              <Presence open={leaving}>
                <LeaveDialog kind={screen.leave} fee={room.view.entryFee} t={t} onStay={() => setLeaving(false)} onLeave={leaveNow} />
              </Presence>
              <VictoryFirst victory={victory} winner={classicWinner(scene, roomPlaces(room))} labels={labels}>
                <EndWindow open={scene !== null && resultShown(room, now)}>
                  {scene === null ? null : (
                    <ResultDialog room={room} scene={scene} screen={screen} balance={guest ? null : balance} t={t} locale={locale} onPlayAgain={() => live.playAgain(room.view.id)} onLeave={leaveNow} />
                  )}
                </EndWindow>
              </VictoryFirst>
              {children}
            </>
          }
        >
          {scene === null ? (
            <SeatsStage room={room} emblem={emblem} screen={screen} at={at} phone={phone} t={t} live={live} />
          ) : (
            <TileDown value={landing.down}>
              <MatchStage room={room} emblem={emblem} scene={scene} at={at} phone={phone} t={t} locale={locale} live={live} tutorial={tutorial} />
            </TileDown>
          )}
          <ReactionsOnTable at={at} phone={phone} rules={rules} />
          {phone ? (
            <ChatToggle at={at} open={chatOpen} t={t} onToggle={() => setChatOpen(!chatOpen)} />
          ) : (
            <div className="classicChatDock" data-frame="corners" style={box(chatDock(scene === null ? CHAT_DOCK.alone : TABLES[rules].chatTop))}>
              {chat}
            </div>
          )}
        </TableShell>
      </PlayerWindows>
    </TableReactions>
  );
}

/** What the players say to each other without words, each at its place on the table. */
function ReactionsOnTable({ at, phone, rules }: { readonly at: TablePlaces; readonly phone: boolean; readonly rules: Rules }) {
  return (
    <>
      <GiftIcons places={phone ? classicPhoneGifts(at) : DESKTOP_GIFTS} />
      <ReactionBubbles places={phone ? TABLES[rules].phoneBubbles(at) : CLASSIC_BUBBLES} />
      <ReactionButton place={phone ? classicPhoneButton(at) : DESKTOP_BUTTON} />
    </>
  );
}

const tableLabel = (rules: Rules, t: ClassicTexts, locale: Locale): string => (rules === "fives" ? fivesTexts(locale)("tableLabel") : t("tableLabel"));

/** The match on the table, while it is the room's stage. */
function sceneOf(room: HeldRoom, screen: RoomScreen, now: number, words: SeatWords): TableScene | FivesScene | null {
  return screen.stage === "match" && room.table !== null ? roomScene(room, room.table, now, words) : null;
}

/** A watcher only stops watching; a seated player leaves the room. */
function leaveRoom(room: HeldRoom, live: ClassicLive): void {
  if (room.you === null) live.unview();
  else live.leave(room.view.id);
}

function exitWords(screen: RoomScreen, room: HeldRoom, t: ClassicTexts): string {
  if (screen.owner) return t("closeRoom");
  return room.you === null ? t("backToRooms") : t("leaveRoom");
}

/** A tile tapped in the hand: it goes down when it fits one way only; it is picked when the player must choose its end. */
function tapTile(room: HeldRoom, live: ClassicLive, tile: Tile): void {
  const phase = room.table?.view.phase;
  if (phase?.kind !== "playing") return;
  const outcome = tapInRoom(phase, tile);
  if (outcome.kind === "play") live.play(room.view.id, outcome.play.tile, outcome.play.end);
  else if (outcome.kind === "choose") live.local({ type: "pick", tile });
}

/** The end chosen for the tile picked. */
function playAtEnd(room: HeldRoom, live: ClassicLive, side: fives.Arm): void {
  if (room.picked !== null) live.play(room.view.id, room.picked, side);
}

/** What the table's sounds follow; `null` while the room's match is on but has not come yet. A player is at the table before the match starts, so who finds one there joins it half-way. */
function momentOf(room: HeldRoom, scene: TableScene | FivesScene | null, screen: RoomScreen, now: number): TableMoment | null {
  const { state } = room.view;
  if (scene === null && (state === "PLAYING" || state === "RESULT")) return null;
  return classicMoment(scene, { result: resultShown(room, now), countdown: screen.countdown, fromStart: false });
}

/** The match while it is played: none before it, and none once its result is on the screen. */
function matchInPlay<Scene>(scene: Scene | null, room: HeldRoom, now: number): Scene | null {
  return resultShown(room, now) ? null : scene;
}

/** The match on the table, with a pill for one who watches it. */
function MatchStage({
  room,
  emblem,
  scene,
  at,
  phone,
  t,
  locale,
  live,
  tutorial
}: {
  readonly room: HeldRoom;
  readonly emblem: TableEmblem;
  readonly scene: TableScene | FivesScene;
  readonly at: TablePlaces;
  readonly phone: boolean;
  readonly t: ClassicTexts;
  readonly locale: Locale;
  readonly live: ClassicLive;
  readonly tutorial: TableTutorial | null;
}) {
  return (
    <>
      {room.you === null ? (
        <p className="classicWatchPill" style={{ left: at.width / 2, top: phone ? at.height - 34 * at.k : 20 }}>
          {t("watching")}
        </p>
      ) : null}
      <TableContent
        scene={scene}
        at={aboveChat(at, phone, rulesOf(room))}
        t={t}
        locale={locale}
        phone={phone}
        emblem={emblem}
        tutorial={tutorial}
        onTap={(tile) => tapTile(room, live, tile)}
        onEnd={(side) => playAtEnd(room, live, side)}
        onNext={() => live.local({ type: "seeResult" })}
      />
    </>
  );
}

/** The table's chat: the room's lines, a watcher's marked as such; a guest only reads it. */
function RoomChat({
  room,
  link,
  live,
  guest,
  t,
  labels,
  problem,
  draft,
  onDraft
}: {
  readonly room: HeldRoom;
  readonly link: LinkState;
  readonly live: ClassicLive;
  readonly guest: boolean;
  readonly t: ClassicTexts;
  readonly labels: AppStrings;
  readonly problem: string | null;
  /** What the player is writing: kept while the phone's chat is closed. */
  readonly draft: string;
  readonly onDraft: (draft: string) => void;
}) {
  const send = (text: string) => {
    live.chat(room.view.id, text.trim());
    onDraft("");
  };
  return (
    <TableChat
      labels={labels}
      title={t("chat")}
      lines={room.chat.map((line) => ({ id: line.id, author: line.author.name, authorKey: line.author.publicKey, tag: line.author.seat === null ? t("chatWatcher") : undefined, text: line.text }))}
      empty={t("chatEmpty")}
      draft={draft}
      sending={link !== "open"}
      problem={problem}
      readOnly={guest ? t("chatGuest") : null}
      onDraft={onDraft}
      onSend={send}
    />
  );
}

/** On a phone the chat opens over the table. */
function ChatSheet({ t, labels, onClose, chat }: { readonly t: ClassicTexts; readonly labels: AppStrings; readonly onClose: () => void; readonly chat: ReactNode }) {
  return (
    <div className="cupTableChatSheet glass" data-frame="off" role="dialog" aria-label={t("chat")}>
      <button className="cupTableChatClose" type="button" aria-label={labels.close} onClick={onClose}>
        ×
      </button>
      {chat}
    </div>
  );
}

function ChatToggle({ at, open, t, onToggle }: { readonly at: TablePlaces; readonly open: boolean; readonly t: ClassicTexts; readonly onToggle: () => void }) {
  return (
    <button
      className="classicChatToggle glass"
      type="button"
      style={box({ x: at.width - 58 * at.k, y: 66 * at.k, w: 44 * at.k, h: 44 * at.k })}
      aria-label={t("chatOpen")}
      aria-expanded={open}
      onClick={onToggle}
    >
      <ChatIcon />
    </button>
  );
}

function chatDock(y: number) {
  return { x: CHAT_DOCK.x, y, w: CHAT_DOCK.w, h: CHAT_DOCK.bottom - y };
}

/** A match's places in a room: on a computer the side panel ends above the chat under it, however many rounds it lists. */
function aboveChat(at: TablePlaces, phone: boolean, rules: Rules): TablePlaces {
  return phone ? at : { ...at, panel: { ...at.panel, bottom: TABLES[rules].chatTop - CHAT_DOCK.gap } };
}

/** The match that is played or was just won; null while the room waits. */
const matchOf = ({ view }: HeldRoom): string | null => (view.state === "PLAYING" || view.state === "RESULT" ? view.id : null);

const TO_OPEN: RoundSeen = { isToOpen: true, isOver: false };

/** The table before a match: each seat with what it offers, and the room's moment in the middle. */
function SeatsStage({
  room,
  emblem,
  screen,
  at,
  phone,
  t,
  live
}: {
  readonly room: HeldRoom;
  readonly emblem: TableEmblem;
  readonly screen: RoomScreen;
  readonly at: TablePlaces;
  readonly phone: boolean;
  readonly t: ClassicTexts;
  readonly live: ClassicLive;
}) {
  const place = (shown: number) => (shown === 0 ? at.me : at.seats[shown as 1 | 2 | 3].profile);
  return (
    <>
      <EmblemPicture className="classicEmblem classicEmblemDim" emblem={emblem} style={box(at.emblem)} round={TO_OPEN} />
      {screen.seats.map((slot, shown) => (
        <SeatSpot key={slot.seat} slot={slot} at={place(shown)} phone={phone} t={t} roomId={room.view.id} live={live} />
      ))}
      <RoomMoment room={room} screen={screen} at={at} phone={phone} t={t} />
    </>
  );
}

type SeatPlace = TablePlaces["me"];

/** A seat before a match: the person or bot on it, or the free seat with what it offers. */
function SeatSpot({ slot, at, phone, t, roomId, live }: { readonly slot: SeatSlot; readonly at: SeatPlace; readonly phone: boolean; readonly t: ClassicTexts; readonly roomId: string; readonly live: ClassicLive }) {
  switch (slot.kind) {
    case "person":
      return <PersonSeat slot={slot} at={at} phone={phone} t={t} />;
    case "bot":
      return <BotSeat slot={slot} at={at} phone={phone} t={t} onRemove={() => live.removeBot(roomId, slot.seat)} />;
    default:
      return <FreeSeat slot={slot} at={at} t={t} roomId={roomId} live={live} />;
  }
}

function PersonSeat({ slot, at, phone, t }: { readonly slot: Extract<SeatSlot, { kind: "person" }>; readonly at: SeatPlace; readonly phone: boolean; readonly t: ClassicTexts }) {
  const chip = slot.pending ? <span className="classicChip">{t("joining")}</span> : null;
  return <Profile look={slot.look} place={at} phone={phone} active={false} chip={chip} count={null} />;
}

/** A bot's seat; the owner may take the bot away before the match. */
function BotSeat({ slot, at, phone, t, onRemove }: { readonly slot: Extract<SeatSlot, { kind: "bot" }>; readonly at: SeatPlace; readonly phone: boolean; readonly t: ClassicTexts; readonly onRemove: () => void }) {
  return (
    <>
      <Profile look={slot.look} place={at} phone={phone} active={false} chip={null} count={null} />
      {slot.removable ? (
        <button
          className="classicSeatRemove"
          type="button"
          style={box({ x: at.x + at.w * 0.78, y: at.y - at.w * 0.02, w: at.w * 0.24, h: at.w * 0.24 })}
          aria-label={t("removeBot", { name: slot.look.person.name })}
          onClick={onRemove}
        >
          ×
        </button>
      ) : null}
    </>
  );
}

type FreeSlot = Extract<SeatSlot, { kind: "free" }>;

/** What a free seat says, and says to a screen reader, for what it offers. */
function freeSeatWords(action: FreeSlot["action"], seat: number, t: ClassicTexts): { readonly label: string; readonly text: string } {
  switch (action) {
    case "sit":
      return { label: t("sitAt", { seat }), text: t("sitHere") };
    case "addBot":
      return { label: t("addBotAt", { seat }), text: t("addBot") };
    case "signIn":
      return { label: t("signInToSit"), text: t("signInToSit") };
    default:
      return { label: t("seatFree"), text: t("seatFree") };
  }
}

/** What a free seat does when pressed: sit the player, or add a bot; nothing for the rest. */
function freeSeatPress(slot: FreeSlot, roomId: string, live: ClassicLive): (() => void) | undefined {
  if (slot.action === "sit") return () => live.sit(roomId, slot.seat);
  if (slot.action === "addBot") return () => live.addBot(roomId, slot.seat);
  return undefined;
}

function FreeSeat({ slot, at, t, roomId, live }: { readonly slot: FreeSlot; readonly at: SeatPlace; readonly t: ClassicTexts; readonly roomId: string; readonly live: ClassicLive }) {
  const words = freeSeatWords(slot.action, slot.seat + 1, t);
  const onClick = freeSeatPress(slot, roomId, live);
  return (
    <button
      className="classicFreeSeat"
      type="button"
      style={box(at)}
      data-action={slot.action ?? "none"}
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
      {onClick && <Decor place="freeSeat" full={false} />}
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
  const ownerName = ownerNameOf(view);
  const line = at.line;
  return (
    <section
      className="classicMoment glass"
      data-frame="corners"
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
      {screen.countdown === null ? null : <CountdownWords state={view.state} seconds={screen.countdown} t={t} />}
      {view.state === "WAITING" ? <WaitingLines screen={screen} t={t} /> : null}
      <HeldLine />
      {screen.ownerAway === null ? null : (
        <p className="classicMomentWarn" role="status">
          {t("ownerAway", { seconds: screen.ownerAway })}
        </p>
      )}
    </section>
  );
}

/** The owner's name, while the room has an owner seated. */
function ownerNameOf(view: HeldRoom["view"]): string | null {
  const owner = view.ownerSeat === null ? null : view.seats[view.ownerSeat];
  return owner?.kind === "human" ? owner.name : null;
}

/** Stands for the seconds in the words around them. */
const SECONDS = "\u0000";

/** The countdown in words: to the first match, or to the next one. Its seconds are a flock of birds. */
function CountdownWords({ state, seconds, t }: { readonly state: HeldRoom["view"]["state"]; readonly seconds: number; readonly t: ClassicTexts }) {
  const [before, after] = t(state === "REMATCH" ? "rematchIn" : "startsIn", { seconds: SECONDS }).split(SECONDS);
  return (
    <p className="classicMomentBig" role="timer">
      {before}
      <FlockText text={String(seconds)} />
      {after}
    </p>
  );
}

/** What a room waiting for players says: how many more, the owner's hint, and when the room closes by itself. */
function WaitingLines({ screen, t }: { readonly screen: RoomScreen; readonly t: ClassicTexts }) {
  // A full room waits only while an update holds its match: `HeldLine` says that.
  if (screen.filled === 4) return null;
  return (
    <>
      <p className="classicMomentLine">{t("waitingPlayers", { count: 4 - screen.filled })}</p>
      {screen.owner ? <p className="classicMomentHint">{t("ownerHint")}</p> : null}
      {screen.expires === null ? null : <p className="classicMomentHint">{t("closesIn", { time: clock(screen.expires) })}</p>}
    </>
  );
}

/** Why the match does not start now, when an update is the reason. */
function HeldLine() {
  const note = useHeldNote();
  return note === null ? null : <p className="classicMomentLine">{note}</p>;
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

/** While the result goes off the screen, the room is past it: nothing is left to wait for. */
const RESULT_OVER: AfterResult = { kind: "choice", seconds: 0 };

/** What those who do not choose are told they wait for. */
const WAIT_WORDS: { readonly [K in AfterResult["kind"]]: "waitingOwner" | "ownerLeftClosing" } = { choice: "waitingOwner", closing: "ownerLeftClosing" };

/** The match's places, what was at stake, and what next: the owner's choice, waiting for it, or the room's close when its owner left the match. */
function ResultDialog({
  room,
  scene,
  screen,
  balance,
  t,
  locale,
  onPlayAgain,
  onLeave
}: {
  readonly room: HeldRoom;
  readonly scene: TableScene | FivesScene;
  readonly screen: RoomScreen;
  readonly balance: number | null;
  readonly t: ClassicTexts;
  readonly locale: Locale;
  readonly onPlayAgain: () => void;
  readonly onLeave: () => void;
}) {
  const standings = roomPlaces(room) ?? [];
  const payout = roomPayout(room);
  const who: SeatNames = { names: namesOf(scene), self: scene.self };
  const after = screen.after ?? RESULT_OVER;
  const winner = standings[0];
  return (
    <Dialog ariaLabelledBy="classic-result-title" className="alertDialog summaryDialog classicResult">
      <h2 id="classic-result-title">{t("resultTitle")}</h2>
      <div className="winnerBanner">
        {winnerLine(standings, who, t)}
        {rulesOf(room) === "fives" && winner !== undefined ? <span className="fivesReached">{reachedWords(winner.seat, scene.target, locale, who)}</span> : null}
      </div>
      <Standings standings={standings} who={who} paid={(seat) => <PaidCoins coins={payout?.coins[seat] ?? 0} t={t} locale={locale} />} />
      <ResultMoney fee={room.view.entryFee} payout={payout} balance={balance} t={t} />
      {screen.owner ? (
        <OwnerChoice seconds={after.seconds} t={t} onPlayAgain={onPlayAgain} onClose={onLeave} />
      ) : (
        <OthersWait after={after} watching={room.you === null} t={t} onLeave={onLeave} />
      )}
    </Dialog>
  );
}

/** The coins the match paid a seat, in its row of the result; nothing in the row of a seat paid nothing. */
function PaidCoins({ coins, t, locale }: { readonly coins: number; readonly t: ClassicTexts; readonly locale: Locale }) {
  if (coins === 0) return null;
  return (
    <dd className="classicPaid">
      <CoinIcon className="classicPaidCoin" />
      <span aria-hidden="true">+{formatNumber(locale, coins)}</span>
      <span className="srOnly">{t("fee", { count: coins })}</span>
    </dd>
  );
}

/**
 * What the match's coins came to, as the server says it: the pot's rule, or
 * what nobody was paid when the rule's two shares did not both find a player;
 * to the player, what they won and their balance now. Or that the match was free.
 */
function ResultMoney({ fee, payout, balance, t }: { readonly fee: number; readonly payout: RoomPayout | null; readonly balance: number | null; readonly t: ClassicTexts }) {
  if (payout === null) return <p className="classicResultMoney">{t("resultFree")}</p>;
  const { yours, burned } = payout;
  return (
    <div className="classicResultMoney">
      <p>{burned > 0 ? t("resultBurned", { coins: t("fee", { count: burned }) }) : t("resultPot", { coins: t("fee", { count: fee }) })}</p>
      {yours === null ? null : <p className="classicResultYours">{yours > 0 ? t("resultWon", { coins: t("fee", { count: yours }) }) : t("resultWonNothing")}</p>}
      {balance !== null && yours !== null ? <p>{t("resultBalance", { coins: balance })}</p> : null}
    </div>
  );
}

function OwnerChoice({ seconds, t, onPlayAgain, onClose }: { readonly seconds: number; readonly t: ClassicTexts; readonly onPlayAgain: () => void; readonly onClose: () => void }) {
  const held = useHeldNote();
  return (
    <>
      <p className="classicResultAsk">{t("ownerChoice")}</p>
      <p className="classicResultHint" role="timer">
        {t("ownerDecideIn", { seconds })}
      </p>
      {held === null ? null : (
        <p className="classicResultAsk" id="classic-again-held">
          {held}
        </p>
      )}
      <div className="dialogActions">
        <button className="textButton" type="button" onClick={onClose}>
          {t("closeRoom")}
        </button>
        <button className="primaryButton" type="button" disabled={held !== null} aria-describedby={held === null ? undefined : "classic-again-held"} onClick={onPlayAgain}>
          {t("playAgain")}
        </button>
      </div>
    </>
  );
}

/** The others wait, for the owner's choice or, with the owner gone, for the room to close; or go. */
function OthersWait({
  after,
  watching,
  t,
  onLeave
}: {
  readonly after: AfterResult;
  readonly watching: boolean;
  readonly t: ClassicTexts;
  readonly onLeave: () => void;
}) {
  return (
    <>
      <p className="classicResultHint" role="timer">
        {t(WAIT_WORDS[after.kind], { seconds: after.seconds })}
      </p>
      <div className="dialogActions">
        <button className="primaryButton" type="button" onClick={onLeave}>
          {watching ? t("backToRooms") : t("leaveRoom")}
        </button>
      </div>
    </>
  );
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
