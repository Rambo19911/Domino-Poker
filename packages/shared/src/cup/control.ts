/**
 * Who makes the moves of a person's seat, and whether that person is connected.
 *
 * Two separate facts. `Control` changes only with what happens at the table: a
 * player who lets the move clock run out twice in a row is played by the
 * autopilot until a move or a word from them. `Presence` only records the
 * connection and never changes play: a player on a bad line who still moves in
 * time keeps control, one with a good line who walked away loses it.
 *
 * A bot's seat has neither: see `Seat` in `draw`.
 */
import { CUP_CONFIG } from "./config.js";

export type Control = "player" | "autopilot";

export type Presence = "online" | "offline";

/** `timeoutsInARow` is always below `CUP_CONFIG.timeoutsToAutopilot`. */
export type SeatControl =
  | { readonly control: "player"; readonly timeoutsInARow: number }
  | { readonly control: "autopilot" };

/**
 * What can change control: the seat's move clock ran out, a valid command of
 * the account was accepted, or the account asked for the seat back.
 */
export type ControlEvent = "timed_out" | "commanded" | "resumed";

/** How every seat of a person starts, online or not. */
export const PLAYER_IN_CONTROL: SeatControl = Object.freeze({ control: "player", timeoutsInARow: 0 });

export function controlAfter(seat: SeatControl, event: ControlEvent): SeatControl {
  if (event !== "timed_out") {
    return PLAYER_IN_CONTROL;
  }
  if (seat.control === "autopilot") {
    return seat;
  }
  const timeoutsInARow = seat.timeoutsInARow + 1;
  return timeoutsInARow >= CUP_CONFIG.timeoutsToAutopilot
    ? { control: "autopilot" }
    : { control: "player", timeoutsInARow };
}
