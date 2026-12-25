"use client";

import { useState } from "react";
import type { BotLevel, Rules } from "@domino-poker/core/classic";
import type { SoloGameStarted } from "@domino-poker/shared";

import { useClassicLink, type ClassicLink } from "../classic/classicLink";
import { CLASSIC_ON } from "../classic/classicSwitch";
import { nextGame, useLobbyGame, type LobbyGame } from "../classic/lobbyGame";
import { useSeatHold } from "../classic/rooms/seatHold";
import { askForMatch } from "../classic/soloRecord";
import { FIRST_TARGETS, type Targets } from "../classic/targets";

/** The setup of a match against bots, open over the lobby: its two ways out. */
export interface ClassicSetup {
  /** The player confirmed; the table's code and the server's deals are on their way: the setup waits. */
  readonly busy: boolean;
  /** Confirms: the match starts against bots of this level, to the points chosen. */
  readonly onPlay: (level: BotLevel) => void;
  /** Closes it: the lobby stays as it is. */
  readonly onCancel: () => void;
}

/** The setup as the lobby opens it: it names its game, which need not be the coin's (an address can ask for either). */
export interface LobbySetup extends ClassicSetup {
  readonly rules: Rules;
}

/** What the lobby draws of Classic Domino and All Fives and can ask of them. */
export interface LobbyClassic {
  /** The game the centre's coin shows. */
  readonly game: LobbyGame;
  /** How many times the player has flipped the coin since the page opened: a flip is played, a kept choice is not. */
  readonly flips: number;
  /** Flips the coin to this game; to the next one in the coin's order when none is named. */
  readonly onSwitch: (to?: LobbyGame) => void;
  /** The points a match of each game is played to: the wheel's arc and the setup choose the same ones. */
  readonly targets: Targets;
  readonly onTargetChange: (rules: Rules, target: number) => void;
  /** The wheel's single-player half: the setup of a match against bots. */
  readonly onStartBots: (rules: Rules) => void;
  /** The setup, while it is open over the lobby; `null` while it is not. */
  readonly setup: LobbySetup | null;
  /** The wheel's multiplayer half: the open rooms. */
  readonly onOpenRooms: (rules: Rules) => void;
}

/** A match the player confirmed on this visit to its address: its bots, and its table once the table's code and the server's answer have come. */
export interface ConfirmedMatch<Table> {
  readonly rules: Rules;
  readonly level: BotLevel;
  readonly table: Table | null;
  /** The match as the server deals it; `null` when the page deals it itself. */
  readonly dealt: SoloGameStarted | null;
}

/** What Classic shows beside the lobby's own face. */
export type ClassicShown<Table> =
  | { readonly kind: "none" }
  /** The setup of a match against bots, over the lobby; `busy` once it is confirmed, until its table can be shown. */
  | { readonly kind: "setup"; readonly rules: Rules; readonly busy: boolean }
  /** A match against bots at its table, in place of the lobby. */
  | {
      readonly kind: "bots";
      readonly rules: Rules;
      readonly seed: string | null;
      readonly level: BotLevel;
      readonly table: Table;
      readonly dealt: SoloGameStarted | null;
    }
  /** The open rooms of the game the address names, in place of the lobby. */
  | { readonly kind: "rooms"; readonly rules: Rules };

/**
 * What the address, the player's confirmation and a held seat show. The bots'
 * address (`#classic`, `#fives`) is a match against bots from its setup to its table:
 * the setup over the lobby until the player confirms it and its table can be
 * shown, the table from then on. A seat at a room's table holds the player
 * at the rooms whatever the address says; they are the rooms of the seat's game
 * (`seat`) unless the address names a game's rooms.
 */
export function classicShown<Table>(link: ClassicLink | null, confirmed: ConfirmedMatch<Table> | null, seat: Rules | null): ClassicShown<Table> {
  if (link?.kind === "rooms") return { kind: "rooms", rules: link.rules };
  if (seat !== null) return { kind: "rooms", rules: seat };
  if (link === null) return { kind: "none" };
  const { rules } = link;
  if (confirmed === null || confirmed.table === null) return { kind: "setup", rules, busy: confirmed !== null };
  return { kind: "bots", rules, seed: link.seed, level: confirmed.level, table: confirmed.table, dealt: confirmed.dealt };
}

/** Whether the address is still the one the match was confirmed at: a match belongs to one visit of its game's. */
const isAtMatch = (link: ClassicLink | null, { rules }: ConfirmedMatch<unknown>): boolean => link?.kind === "bots" && link.rules === rules;

/** Whether the address names the very match to deal. */
const givesSeed = (link: ClassicLink | null): boolean => link?.kind === "bots" && link.seed !== null;

export interface ClassicStack<Table> {
  /** `null` without Classic's switch: the lobby then draws and asks nothing of it. */
  readonly lobby: LobbyClassic | null;
  /** What Classic shows in place of the lobby, or over it. */
  readonly shown: ClassicShown<Table>;
  /** The rooms' screen heard from the server whether the player holds a seat, and in which game. */
  readonly onSeated: (seated: boolean, rules?: Rules) => void;
  /** The points a match of each game against bots is played to. */
  readonly targets: Targets;
  /** Leaves a screen of either game, or its setup, for the lobby, with the coin on that game. */
  readonly exit: () => void;
}

/**
 * Classic Domino and All Fives above the screens: which game the lobby's coin shows, the
 * points chosen for a match of each, the way into and out of their screens, and
 * the seat that holds its player at the rooms. `loadTable` fetches the code of
 * the bots' table, only once a match is confirmed: the lobby stays until it is
 * here, so no empty page stands between the two. An account's match is dealt by
 * the server, which is asked meanwhile; a seed in the address is dealt as it is.
 */
export function useClassicStack<Table>(loadTable: () => Promise<Table>, getToken: () => string | undefined, on: boolean = CLASSIC_ON): ClassicStack<Table> {
  const link = useClassicLink(on);
  const { game, choose } = useLobbyGame(on);
  const seat = useSeatHold(on);
  const [flips, setFlips] = useState(0);
  const [targets, setTargets] = useState(FIRST_TARGETS);
  const [confirmed, setConfirmed] = useState<ConfirmedMatch<Table> | null>(null);
  // A match belongs to one visit of its address: leaving the address (the system's Back too) leaves the match.
  if (confirmed !== null && !isAtMatch(link.link, confirmed)) setConfirmed(null);
  const shown = classicShown(link.link, confirmed, seat.held);
  const exit = () => {
    seat.release();
    link.close();
    if (shown.kind !== "none") choose(shown.rules);
  };
  const play = (rules: Rules, level: BotLevel) => {
    const mine: ConfirmedMatch<Table> = { rules, level, table: null, dealt: null };
    setConfirmed(mine);
    Promise.all([loadTable(), givesSeed(link.link) ? null : askForMatch(getToken(), { rules, target: targets[rules], level })]).then(
      // A setup closed meanwhile confirmed nothing: its table is not shown, nor its deals in a match confirmed since.
      ([table, dealt]) => setConfirmed((now) => (now === mine ? { ...mine, table, dealt } : now)),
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
        onSwitch: (to = nextGame(game)) => {
          if (to === game) return;
          choose(to);
          setFlips((count) => count + 1);
        },
        targets,
        onTargetChange: (rules, target) => setTargets((all) => ({ ...all, [rules]: target })),
        onStartBots: (rules) => link.open(rules, "bots"),
        setup: shown.kind === "setup" ? { rules: shown.rules, busy: shown.busy, onPlay: (level) => play(shown.rules, level), onCancel: exit } : null,
        onOpenRooms: (rules) => link.open(rules, "rooms")
      }
    : null;
  return { lobby, shown, onSeated: seat.told, targets, exit };
}
