import type { EyeSetup } from "@domino-poker/core/multiplayer";
import type { cup, PublicKey } from "@domino-poker/shared";

/** What a cup table is opened with. Everything in it is decided before the table exists. */
export interface CupTableInput {
  readonly cupId: string;
  /** From `cup.draw`: the stage, the table's number and its four seats. */
  readonly table: cup.Table;
  /** The cup's seed. It stays inside the table: no view, update, checkpoint or result carries it. */
  readonly masterSeed: cup.MasterSeed;
  /** Names frozen at the draw, by user id: one for every person at the table. */
  readonly displayNames: Readonly<Record<string, string>>;
  /**
   * Each person's avatar as others are told it (`publicAvatarKey`), as the table
   * opened, by user id. Unlike the name it is not frozen: a table opened again shows the picture as it is then.
   */
  readonly avatars: Readonly<Record<string, string>>;
  /** Each person's public key, by user id: what a tie at the table is drawn from, and what the views and the chat tell a person by. */
  readonly publicKeys: Readonly<Record<string, PublicKey>>;
  /**
   * The people at the table who gave to the cup, by user id; nobody if left out.
   * The views show it, and nothing else of the table knows it. Nobody gives to a
   * cup that has started, so it is asked once, as the table is opened.
   */
  readonly patrons?: readonly string[];
  /**
   * The people's seats that play with Lightning, as they were when the table was
   * first opened; none if left out. A table rebuilt from a checkpoint goes by the
   * checkpoint, which knows whose charge is spent.
   */
  readonly lightningSeats?: readonly cup.SeatNo[];
  /**
   * With which team each seat has Crystal Eye, as it was when the table was first
   * opened; nobody if left out. A table rebuilt from a checkpoint goes by it too:
   * the Eye is there anew in every round, so there is nothing of it to checkpoint.
   */
  readonly eyeTeams?: EyeSetup["teams"] | undefined;
  /**
   * Which deal attempt this table deals with: 0 at the draw, the table row's
   * counter after a recovery. Rounds finished before a recovery keep the attempt
   * they were played with.
   */
  readonly dealAttempt: number;
  /**
   * Rounds of the match: the `rounds` of the table's stage in the cup's plan.
   * Which numbers can be played is the game's to say, and it says so when the
   * table is opened; here it only has to be a whole number.
   */
  readonly rounds: number;
  /**
   * The instant play starts, on the table's clock (ms). Until then the table can
   * be looked at and nobody holds a tile; at that instant it starts itself. An
   * instant already past means the table had started: it goes on at once.
   */
  readonly startsAt: number;
}

/**
 * Why a table cannot be opened with `input`, or nothing. The input comes from
 * our own draw and database, so a problem here is a bug upstream; it is caught
 * before a match is played on it rather than after.
 */
export function tableInputProblem(input: CupTableInput): string | undefined {
  const { seats, stage } = input.table;
  if (seats.some((seat, index) => seat.seat !== index)) {
    return "The seats are not in seat order.";
  }
  const userIds = seats.flatMap((seat) => (seat.kind === "user" ? [seat.userId] : []));
  if (new Set(userIds).size !== userIds.length) {
    return "An account holds more than one seat.";
  }
  if (userIds.length === 0) {
    return "There is no person at the table.";
  }
  if (userIds.length < seats.length && stage !== 0) {
    return "A bot may fill a seat only in the heats.";
  }
  const unnamed = userIds.find((userId) => !input.displayNames[userId]);
  if (unnamed !== undefined) {
    return `Account ${unnamed} has no display name.`;
  }
  const faceless = userIds.find((userId) => !input.avatars[userId]);
  if (faceless !== undefined) {
    return `Account ${faceless} has no avatar.`;
  }
  const keyless = userIds.find((userId) => !input.publicKeys[userId]);
  if (keyless !== undefined) {
    return `Account ${keyless} has no public key.`;
  }
  if (!Number.isInteger(input.dealAttempt) || input.dealAttempt < 0) {
    return `The deal attempt must be a whole number from 0. Received ${input.dealAttempt}.`;
  }
  if (!Number.isInteger(input.rounds)) {
    return `The table needs a whole number of rounds. Received ${String(input.rounds)}.`;
  }
  if (!Number.isFinite(input.startsAt)) {
    return `The table needs the instant it starts at. Received ${String(input.startsAt)}.`;
  }
  return undefined;
}
