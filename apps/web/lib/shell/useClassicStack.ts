"use client";

import { useState } from "react";
import { CLASSIC_CONFIG, type BotLevel } from "@domino-poker/core/classic";

import { useClassicLink, type ClassicLink } from "../classic/classicLink";
import { CLASSIC_ON } from "../classic/classicSwitch";
import { otherGame, useLobbyGame, type LobbyGame } from "../classic/lobbyGame";
import { useSeatHold } from "../classic/rooms/seatHold";

/** The setup of a match against bots, open over the lobby: its two ways out. */
export interface ClassicSetup {
  /** The player confirmed and the table's code is on its way: the setup waits. */
  readonly busy: boolean;
  /** Confirms: the match starts against bots of this level, to the points chosen. */
  readonly onPlay: (level: BotLevel) => void;
  /** Closes it: the lobby stays as it is. */
  readonly onCancel: () => void;
}

/** What the lobby draws of Classic Domino and can ask of it. */
export interface LobbyClassic {
  /** The game the centre's coin shows. */
  readonly game: LobbyGame;
  /** How many times the player has flipped the coin since the page opened: a flip is played, a kept choice is not. */
  readonly flips: number;
  /** Flips the coin to the other game. */
  readonly onSwitch: () => void;
  /** The points a Classic match is played to: the wheel's arc and the setup choose the same ones. */
  readonly target: number;
  readonly onTargetChange: (target: number) => void;
  /** The wheel's single-player half: the setup of a match against bots. */
  readonly onStartBots: () => void;
  /** The setup, while it is open over the lobby; `null` while it is not. */
  readonly setup: ClassicSetup | null;
  /** The wheel's multiplayer half: the open rooms. */
  readonly onOpenRooms: () => void;
}

/** A match the player confirmed on this visit to its address: its bots, and its table once the table's code has come. */
export interface ConfirmedMatch<Table> {
  readonly level: BotLevel;
  readonly table: Table | null;
}

/** What Classic shows beside the lobby's own face. */
export type ClassicShown<Table> =
  | { readonly kind: "none" }
  /** The setup of a match against bots, over the lobby; `busy` once it is confirmed, until the table's code has come. */
  | { readonly kind: "setup"; readonly busy: boolean }
  /** A match against bots at its table, in place of the lobby. */
  | { readonly kind: "bots"; readonly seed: string | null; readonly level: BotLevel; readonly table: Table }
  /** The open rooms, in place of the lobby. */
  | { readonly kind: "rooms" };

/**
 * What the address, the player's confirmation and a held seat show. The bots'
 * address (`#classic`) is a match against bots from its setup to its table:
 * the setup over the lobby until the player confirms it and the table's code
 * has come, the table from then on. A seat at a room's table holds the player
 * at the rooms whatever the address says.
 */
export function classicShown<Table>(link: ClassicLink | null, confirmed: ConfirmedMatch<Table> | null, seated: boolean): ClassicShown<Table> {
  if (seated || link?.kind === "rooms") return { kind: "rooms" };
  if (link === null) return { kind: "none" };
  if (confirmed === null || confirmed.table === null) return { kind: "setup", busy: confirmed !== null };
  return { kind: "bots", seed: link.seed, level: confirmed.level, table: confirmed.table };
}

export interface ClassicStack<Table> {
  /** `null` without Classic's switch: the lobby then draws and asks nothing of it. */
  readonly lobby: LobbyClassic | null;
  /** What Classic shows in place of the lobby, or over it. */
  readonly shown: ClassicShown<Table>;
  /** The rooms' screen heard from the server whether the player holds a seat. */
  readonly onSeated: (seated: boolean) => void;
  /** The points the confirmed match against bots is played to. */
  readonly target: number;
  /** Leaves a Classic screen, or the setup, for the lobby, with the coin on Classic. */
  readonly exit: () => void;
}

/**
 * Classic Domino above the screens: which game the lobby's coin shows, the
 * points chosen for a match, the way into and out of Classic's screens, and
 * the seat that holds its player at the rooms. `loadTable` fetches the code of
 * the bots' table, only once a match is confirmed: the lobby stays until it is
 * here, so no empty page stands between the two.
 */
export function useClassicStack<Table>(loadTable: () => Promise<Table>, on: boolean = CLASSIC_ON): ClassicStack<Table> {
  const link = useClassicLink(on);
  const { game, choose } = useLobbyGame(on);
  const seat = useSeatHold(on);
  const [flips, setFlips] = useState(0);
  const [target, setTarget] = useState<number>(CLASSIC_CONFIG.target.default);
  const [confirmed, setConfirmed] = useState<ConfirmedMatch<Table> | null>(null);
  // A match belongs to one visit of its address: leaving the address (the system's Back too) leaves the match.
  if (confirmed !== null && link.link?.kind !== "bots") setConfirmed(null);
  const shown = classicShown(link.link, confirmed, seat.hold !== "none");
  const exit = () => {
    seat.release();
    link.close();
    choose("classic");
  };
  const play = (level: BotLevel) => {
    setConfirmed({ level, table: null });
    loadTable().then(
      // A setup closed meanwhile confirmed nothing: its table is not shown.
      (table) => setConfirmed((now) => (now === null ? null : { level: now.level, table })),
      // Code that does not come fails as every screen's does: thrown where the app's error screen catches it.
      (failure: unknown) =>
        setConfirmed(() => {
          throw failure;
        })
    );
  };
  const lobby: LobbyClassic | null = on
    ? {
        game,
        flips,
        onSwitch: () => {
          choose(otherGame(game));
          setFlips((count) => count + 1);
        },
        target,
        onTargetChange: setTarget,
        onStartBots: () => link.open("bots"),
        setup: shown.kind === "setup" ? { busy: shown.busy, onPlay: play, onCancel: exit } : null,
        onOpenRooms: () => link.open("rooms")
      }
    : null;
  return { lobby, shown, onSeated: seat.told, target, exit };
}
