/**
 * Strukturēti lobby/istabu kļūdu kodi (Fāze 5.6). Pirmie seši ir plānā minētie
 * publiskie kodi; pārējie ir iekšēji precizējumi tai pašai validācijai.
 */
export type LobbyErrorCode =
  | "ROOM_NOT_FOUND"
  | "ROOM_FULL"
  | "GAME_ALREADY_STARTED"
  | "NOT_HOST"
  | "ALREADY_IN_ROOM"
  | "FORBIDDEN"
  | "NOT_ENOUGH_PLAYERS"
  | "PLAYER_NOT_IN_ROOM";

export class LobbyError extends Error {
  readonly code: LobbyErrorCode;

  constructor(code: LobbyErrorCode, message: string) {
    super(message);
    this.name = "LobbyError";
    this.code = code;
  }
}

/**
 * The answer to whoever still sees a room this server does not have (any more): it is over, or it went with the
 * process before. Their client can go back to the lobby on it, and may show these words as they are.
 */
export function roomGone(): LobbyError {
  return new LobbyError("ROOM_NOT_FOUND", "This room no longer exists.");
}

export function lobbyError(code: LobbyErrorCode, message: string): LobbyError {
  return new LobbyError(code, message);
}
