"use client";

import { useState } from "react";
import type { Seat } from "@domino-poker/core/classic";
import type { classic } from "@domino-poker/shared";

import { lobbyRows, type LobbyFilter, type LobbyRow, type LobbySeat } from "../../../lib/classic/rooms/lobbyView";
import type { SeatWords } from "../../../lib/classic/rooms/roomScene";
import type { ClassicTexts } from "../../../lib/classic/texts";
import type { LinkState } from "../../../lib/live/sharedConnection";
import { BotMark } from "../../cup/BotMark";
import { Button } from "../../ui/Button";
import { panelId, Tabs } from "../../ui/Tabs";
import { WheelDock } from "../../WheelDock";

/** Classic Domino's name: the same in every language. */
export const CLASSIC_NAME = "Classic Domino";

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
  onBack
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
  readonly onBack: () => void;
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
          {balance !== null && !guest ? <span className="classicRoomsChip">{t("balance", { count: balance })}</span> : null}
          {offline ? (
            <span className="classicRoomsChip" data-kind="link" role="status">
              {t("linkLost")}
            </span>
          ) : null}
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
            {rooms === null ? null : list.rows.length === 0 ? (
              <Empty filtered={rooms.length > 0} guest={guest} offline={offline} t={t} onCreate={onCreate} />
            ) : (
              <ul className="classicRoomRows">
                {list.rows.map((row) => (
                  <RoomRow key={row.id} row={row} offline={offline} t={t} onSit={onSit} onWatch={onWatch} />
                ))}
              </ul>
            )}
          </section>
          <Rules t={t} />
        </div>
      </div>
    </main>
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
  return (
    <div className="classicRoomsEmpty">
      <b>{filtered ? t("noRoomsFilter") : t("noRooms")}</b>
      {filtered ? null : <span>{guest ? t("guestCannotCreate") : t("noRoomsHint")}</span>}
      {filtered || guest ? null : (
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
  return (
    <li className="classicRoomRow" data-state={row.state} aria-labelledby={titleId}>
      <div className="classicRoomOwner">
        <img className="classicRoomOwnerPic" src={row.owner.avatarUrl ?? undefined} alt="" aria-hidden="true" />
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
  if (seat.kind === "person") {
    return (
      <span className="classicLobbySeat" data-kind="person" data-away={seat.away || undefined}>
        <span className="classicLobbySeatCircle">
          <img src={seat.person.avatarUrl ?? undefined} alt="" aria-hidden="true" />
          {seat.away ? (
            <span className="classicLobbySeatAway" aria-label={t("away", { name: seat.person.name })}>
              A
            </span>
          ) : null}
        </span>
        <span className="classicLobbySeatName">{seat.person.name}</span>
      </span>
    );
  }
  if (seat.kind === "bot") {
    return (
      <span className="classicLobbySeat" data-kind="bot">
        <span className="classicLobbySeatCircle">
          <BotMark />
        </span>
        <span className="classicLobbySeatName">{seat.name}</span>
      </span>
    );
  }
  const seatNo = index + 1;
  if (seat.action === "sit") {
    return (
      <button className="classicLobbySeat" data-kind="free" type="button" disabled={offline} aria-label={t("sitAt", { seat: seatNo })} onClick={onSit}>
        <span className="classicLobbySeatCircle" aria-hidden="true">
          +
        </span>
        <span className="classicLobbySeatName">{t("sitHere")}</span>
      </button>
    );
  }
  return (
    <span className="classicLobbySeat" data-kind="free" data-closed title={seat.action === "signIn" ? t("signInToSit") : undefined}>
      <span className="classicLobbySeatCircle" aria-hidden="true">
        +
      </span>
      <span className="classicLobbySeatName">{seat.action === "signIn" ? t("signInToSit") : t("seatFree")}</span>
    </span>
  );
}

function Rules({ t }: { readonly t: ClassicTexts }) {
  return (
    <aside className="classicRoomsRules" aria-labelledby="classic-rules-title">
      <h2 id="classic-rules-title">{t("rulesTitle")}</h2>
      <ul>
        {(["ruleSeats", "ruleStart", "ruleTarget", "ruleClock", "ruleFee", "ruleLeave"] as const).map((key) => (
          <li key={key}>{t(key)}</li>
        ))}
      </ul>
    </aside>
  );
}
