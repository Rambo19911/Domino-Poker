"use client";

import { useState, type ReactNode } from "react";
import type { Seat } from "@domino-poker/core/classic";
import type { classic } from "@domino-poker/shared";

import { playerOf } from "../../../lib/classic/players";
import { lobbyRows, type LobbyFilter, type LobbyRow, type LobbySeat } from "../../../lib/classic/rooms/lobbyView";
import type { SeatWords } from "../../../lib/classic/rooms/roomScene";
import type { ClassicTexts } from "../../../lib/classic/texts";
import type { LinkState } from "../../../lib/live/sharedConnection";
import { BotMark } from "../../cup/BotMark";
import { PlayerAvatar } from "../../PlayerAvatar";
import { usePlayerOpener } from "../../profile/PlayerWindows";
import { Button } from "../../ui/Button";
import { panelId, Tabs } from "../../ui/Tabs";
import { WheelDock } from "../../WheelDock";
import { CLASSIC_NAME } from "../../../lib/classic/brand";

export { CLASSIC_NAME };

const TABS_BASE = "classic-rooms";

/**
 * The open rooms' lobby (design 05, "Saskarne"): a glass layer over the whole
 * window that grew out of the lobby's wheel, the wheel docked in its corner as
 * the way back. The rooms in rows with four seat circles, the rules beside them
 * on a computer and under them on a phone, "Create room" in the header.
 */
export function ClassicLobby({
  rooms,
  link,
  guest,
  balance,
  words,
  t,
  onCreate,
  onSit,
  onWatch,
  onRules,
  onBack,
  children
}: {
  /** The rooms as the server lists them; `null` until the list first comes. */
  readonly rooms: readonly classic.ClassicRoomSummary[] | null;
  readonly link: LinkState;
  readonly guest: boolean;
  readonly balance: number | null;
  readonly words: SeatWords;
  readonly t: ClassicTexts;
  readonly onCreate: () => void;
  readonly onSit: (roomId: string, seat: Seat) => void;
  readonly onWatch: (roomId: string) => void;
  /** Opens the game's rules: the list beside the rooms only says how a room works. */
  readonly onRules: () => void;
  readonly onBack: () => void;
  /** The dialogs over it: inside the layer, whose colours they wear. */
  readonly children?: ReactNode;
}) {
  const [filter, setFilter] = useState<LobbyFilter>("all");
  const list = lobbyRows(rooms ?? [], filter, { guest, words });
  const offline = link !== "open";

  return (
    <main className="classicRooms mpLobby" aria-labelledby="classic-rooms-title">
      <WheelDock label={t("backToLobby")} caption={t("lobby")} onClick={onBack} />
      <div className="classicRoomsPanel">
        <header className="classicRoomsHead">
          <h1 id="classic-rooms-title">{CLASSIC_NAME}</h1>
          <HeadChips balance={guest ? null : balance} offline={offline} t={t} />
          <div className="classicRoomsCreate">
            <Button disabled={guest || offline} onClick={onCreate} aria-describedby={guest ? "classic-guest-note" : undefined}>
              {t("createRoom")}
            </Button>
          </div>
          <Tabs
            base={TABS_BASE}
            className="classicRoomsTabs"
            label={t("roomsLabel")}
            tabs={(["all", "free", "paid"] as const).map((id) => ({ id, label: `${t(FILTER_KEYS[id])} · ${list.counts[id]}` }))}
            selected={filter}
            onSelect={setFilter}
          />
        </header>
        <div className="classicRoomsBody">
          <section className="classicRoomsList" id={panelId(TABS_BASE, filter)} role="tabpanel" aria-label={t("roomsLabel")}>
            <p className="classicRoomsIntro">{t("roomsIntro")}</p>
            {guest ? (
              <p className="classicRoomsGuest" id="classic-guest-note">
                {t("guestNote")}
              </p>
            ) : null}
            {rooms === null ? null : (
              <RoomList rows={list.rows} filtered={rooms.length > 0} guest={guest} offline={offline} t={t} onCreate={onCreate} onSit={onSit} onWatch={onWatch} />
            )}
          </section>
          <Rules t={t} onRules={onRules} />
        </div>
      </div>
      {children}
    </main>
  );
}

/** The player's coins as the server has them, and a lost link. */
function HeadChips({ balance, offline, t }: { readonly balance: number | null; readonly offline: boolean; readonly t: ClassicTexts }) {
  return (
    <>
      {balance === null ? null : <span className="classicRoomsChip">{t("balance", { count: balance })}</span>}
      {offline ? (
        <span className="classicRoomsChip" data-kind="link" role="status">
          {t("linkLost")}
        </span>
      ) : null}
    </>
  );
}

/** The rooms of the tab, or why there are none. */
function RoomList({
  rows,
  filtered,
  guest,
  offline,
  t,
  onCreate,
  onSit,
  onWatch
}: {
  readonly rows: readonly LobbyRow[];
  /** There are rooms, only none in this tab. */
  readonly filtered: boolean;
  readonly guest: boolean;
  readonly offline: boolean;
  readonly t: ClassicTexts;
  readonly onCreate: () => void;
  readonly onSit: (roomId: string, seat: Seat) => void;
  readonly onWatch: (roomId: string) => void;
}) {
  if (rows.length === 0) return <Empty filtered={filtered} guest={guest} offline={offline} t={t} onCreate={onCreate} />;
  return (
    <ul className="classicRoomRows">
      {rows.map((row) => (
        <RoomRow key={row.id} row={row} offline={offline} t={t} onSit={onSit} onWatch={onWatch} />
      ))}
    </ul>
  );
}

const FILTER_KEYS = { all: "filterAll", free: "filterFree", paid: "filterPaid" } as const;

const STATE_KEYS = {
  WAITING: "stateWaiting",
  COUNTDOWN: "stateCountdown",
  PLAYING: "statePlaying",
  RESULT: "stateResult",
  REMATCH: "stateRematch"
} as const;

function Empty({
  filtered,
  guest,
  offline,
  t,
  onCreate
}: {
  readonly filtered: boolean;
  readonly guest: boolean;
  readonly offline: boolean;
  readonly t: ClassicTexts;
  readonly onCreate: () => void;
}) {
  if (filtered) {
    return (
      <div className="classicRoomsEmpty">
        <b>{t("noRoomsFilter")}</b>
      </div>
    );
  }
  return (
    <div className="classicRoomsEmpty">
      <b>{t("noRooms")}</b>
      <span>{guest ? t("guestCannotCreate") : t("noRoomsHint")}</span>
      {guest ? null : (
        <Button disabled={offline} onClick={onCreate}>
          {t("createRoom")}
        </Button>
      )}
    </div>
  );
}

/** A room: its owner, target, fee and state, its four seats, and a way to watch it. */
function RoomRow({
  row,
  offline,
  t,
  onSit,
  onWatch
}: {
  readonly row: LobbyRow;
  readonly offline: boolean;
  readonly t: ClassicTexts;
  readonly onSit: (roomId: string, seat: Seat) => void;
  readonly onWatch: (roomId: string) => void;
}) {
  const titleId = `classic-room-${row.id}`;
  const openerOf = usePlayerOpener();
  return (
    <li className="classicRoomRow" data-state={row.state} aria-labelledby={titleId}>
      <div className="classicRoomOwner">
        <PlayerAvatar place="classicRoomOwner" src={row.owner.avatarUrl} loadout={row.owner.loadout} {...openerOf(playerOf(row.owner))} />
        <span className="classicRoomOwnerText">
          <b id={titleId}>{t("roomOf", { name: row.owner.name })}</b>
          <span className="classicRoomFacts">
            <span>{t("toPoints", { target: row.target })}</span>
            <span className="classicRoomFee" data-paid={row.fee > 0 || undefined}>
              {row.fee > 0 ? t("fee", { count: row.fee }) : t("free")}
            </span>
            <span className="classicRoomState" data-state={row.state}>
              {t(STATE_KEYS[row.state])}
            </span>
          </span>
        </span>
      </div>
      <ol className="classicRoomSeats">
        {row.seats.map((seat, index) => (
          <li key={index}>
            <SeatCircle seat={seat} index={index as Seat} offline={offline} t={t} onSit={() => onSit(row.id, index as Seat)} />
          </li>
        ))}
      </ol>
      <Button className="classicRoomWatch" variant="secondary" size="sm" disabled={offline} onClick={() => onWatch(row.id)}>
        {t("watch")}
      </Button>
    </li>
  );
}

/** A seat of a room in the list: a person's picture and name, a bot, or a free seat to sit at. */
function SeatCircle({
  seat,
  index,
  offline,
  t,
  onSit
}: {
  readonly seat: LobbySeat;
  readonly index: Seat;
  readonly offline: boolean;
  readonly t: ClassicTexts;
  readonly onSit: () => void;
}) {
  switch (seat.kind) {
    case "person":
      return <PersonCircle seat={seat} t={t} />;
    case "bot":
      return (
        <span className="classicLobbySeat" data-kind="bot">
          <span className="classicLobbySeatCircle">
            <BotMark />
          </span>
          <span className="classicLobbySeatName">{seat.name}</span>
        </span>
      );
    default:
      return <FreeCircle seat={seat} index={index} offline={offline} t={t} onSit={onSit} />;
  }
}

function PersonCircle({ seat, t }: { readonly seat: Extract<LobbySeat, { kind: "person" }>; readonly t: ClassicTexts }) {
  const openerOf = usePlayerOpener();
  return (
    <span className="classicLobbySeat" data-kind="person" data-away={seat.away || undefined}>
      <PlayerAvatar place="classicRoomSeat" src={seat.person.avatarUrl} loadout={seat.person.loadout} {...openerOf(playerOf(seat.person))}>
        {seat.away ? (
          <span className="classicLobbySeatAway" aria-label={t("away", { name: seat.person.name })}>
            A
          </span>
        ) : null}
      </PlayerAvatar>
      <span className="classicLobbySeatName">{seat.person.name}</span>
    </span>
  );
}

/** A free seat: one to sit at, or one the player may not take (a guest at a room with a fee, or a seat of a room in play). */
function FreeCircle({
  seat,
  index,
  offline,
  t,
  onSit
}: {
  readonly seat: Extract<LobbySeat, { kind: "free" }>;
  readonly index: Seat;
  readonly offline: boolean;
  readonly t: ClassicTexts;
  readonly onSit: () => void;
}) {
  if (seat.action === "sit") {
    return (
      <button className="classicLobbySeat" data-kind="free" type="button" disabled={offline} aria-label={t("sitAt", { seat: index + 1 })} onClick={onSit}>
        <span className="classicLobbySeatCircle" aria-hidden="true">
          +
        </span>
        <span className="classicLobbySeatName">{t("sitHere")}</span>
      </button>
    );
  }
  // A seat closed to a guest says why in its name and tooltip; its line stays as short as any seat's.
  const why = seat.action === "signIn" ? t("signInToSit") : t("seatFree");
  return (
    <span className="classicLobbySeat" data-kind="free" data-closed role="img" aria-label={why} title={why}>
      <span className="classicLobbySeatCircle" aria-hidden="true">
        +
      </span>
      <span className="classicLobbySeatName">{t("seatFree")}</span>
    </span>
  );
}

function Rules({ t, onRules }: { readonly t: ClassicTexts; readonly onRules: () => void }) {
  return (
    <aside className="classicRoomsRules" aria-labelledby="classic-rules-title">
      <h2 id="classic-rules-title">{t("rulesTitle")}</h2>
      <ul>
        {(["ruleSeats", "ruleStart", "ruleTarget", "ruleClock", "ruleFee", "ruleLeave"] as const).map((key) => (
          <li key={key}>{t(key)}</li>
        ))}
      </ul>
      <Button className="classicRoomsGuide" variant="secondary" onClick={onRules}>
        {t("guideTitle")}
      </Button>
    </aside>
  );
}
