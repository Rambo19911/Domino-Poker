"use client";

import { useState } from "react";
import { CLASSIC_CONFIG } from "@domino-poker/core/classic";

import { useClassicLink, type ClassicLink } from "../classic/classicLink";
import { CLASSIC_ON } from "../classic/classicSwitch";
import { otherGame, useLobbyGame, type LobbyGame } from "../classic/lobbyGame";
import { useSeatHold } from "../classic/rooms/seatHold";

/** What the lobby draws of Classic Domino and can ask of it. */
export interface LobbyClassic {
  /** The game the centre's coin shows. */
  readonly game: LobbyGame;
  /** How many times the player has flipped the coin since the page opened: a flip is played, a kept choice is not. */
  readonly flips: number;
  /** Flips the coin to the other game. */
  readonly onSwitch: () => void;
  /** The points a Classic match is played to: the wheel's arc chooses them. */
  readonly target: number;
  readonly onTargetChange: (target: number) => void;
  /** The wheel's single-player half: a match against bots. */
  readonly onStartBots: () => void;
  /** The wheel's multiplayer half: the open rooms. */
  readonly onOpenRooms: () => void;
}

export interface ClassicStack {
  /** `null` without Classic's switch: the lobby then draws and asks nothing of it. */
  readonly lobby: LobbyClassic | null;
  /** The Classic screen shown in place of the lobby: the rooms while a seat holds the player there, else what the address asks for. */
  readonly link: ClassicLink | null;
  /** The rooms' screen heard from the server whether the player holds a seat. */
  readonly onSeated: (seated: boolean) => void;
  /** The points of the next match against bots: one choice for the wheel and the setup screen. */
  readonly target: number;
  readonly setTarget: (target: number) => void;
  /** Leaves a Classic screen for the lobby, with the coin on Classic. */
  readonly exit: () => void;
}

/**
 * Classic Domino above the screens: which game the lobby's coin shows, the
 * points chosen for a match, the way into and out of Classic's screens, and
 * the seat that holds its player at the rooms.
 */
const ROOMS: ClassicLink = { kind: "rooms" };

export function useClassicStack(on: boolean = CLASSIC_ON): ClassicStack {
  const link = useClassicLink(on);
  const { game, choose } = useLobbyGame(on);
  const seat = useSeatHold(on);
  const [flips, setFlips] = useState(0);
  const [target, setTarget] = useState<number>(CLASSIC_CONFIG.target.default);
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
        onOpenRooms: () => link.open("rooms")
      }
    : null;
  const exit = () => {
    seat.release();
    link.close();
    choose("classic");
  };
  return { lobby, link: seat.hold === "none" ? link.link : ROOMS, onSeated: seat.told, target, setTarget, exit };
}
