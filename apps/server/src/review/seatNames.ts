import type { MatchStartedRecord } from "../storage/StoragePort.js";

/** The match with the name the table calls each account by, for its review: later the player may have another. */
export function withSeatNames(match: MatchStartedRecord, nameOf: (clientId: string) => string | undefined): MatchStartedRecord {
  const players = match.players.map((seat) => {
    const name = seat.userId === undefined || seat.clientId === undefined ? undefined : nameOf(seat.clientId);
    return name === undefined ? seat : { ...seat, name };
  });
  return { ...match, players };
}
