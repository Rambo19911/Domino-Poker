import type { league } from "@domino-poker/shared";

import type { LobbyGame } from "../classic/lobbyGame";
import type { EyeRefusal } from "../eye/refusal";
import type { LinkState } from "../live/sharedConnection";

/**
 * What the page holds of the day's game of the weekly league. The server sends the whole table with every change, so the
 * page only keeps the latest one and works nothing out of it.
 *
 * The news of two days can meet at midnight, on an account with several devices: those of the later day hold, and the end
 * of a day is told once and for all.
 */
export interface LeagueState {
  readonly link: LinkState;
  /** The table as it was told last. It stays under the result. */
  readonly table: LeagueTable | null;
  /** The game of `day` is over. Without `points` the day was over first, and it counts 0. */
  readonly over: { readonly day: string; readonly points?: number | undefined } | null;
  /** The opening that is not answered yet. */
  readonly asking: string | null;
  /** The bid or move that is not answered yet: no second one goes for its turn. */
  readonly moving: { readonly requestId: string; readonly turnId: string } | null;
  /** The question to the Sage that is not answered yet. */
  readonly hinting: string | null;
  /** The last press with Crystal Eye in this turn. */
  readonly pressing: string | null;
  /** Why that opened nothing. */
  readonly eyeRefusal: EyeRefusal | null;
  /** Why the last bid or move was not taken, or a hint not given, until the turn is over. */
  readonly refusal: { readonly code: league.LeagueErrorCode } | null;
  /** Why the last opening has brought no game. */
  readonly problem: league.LeagueErrorCode | null;
  /** The player sits at another table, and the league's waits. */
  readonly otherTable: OtherTable | null;
}

export interface LeagueTable {
  readonly day: string;
  /** When the day ends, on this device's clock. */
  readonly endsAt: number;
  readonly view: LeagueView;
}
export type LeagueView = Extract<league.ServerMessage, { type: "LEAGUE_TABLE" }>["view"];
export type OtherTable = LobbyGame | "cup";

export type LeagueAction =
  /** `now`: this device's clock as the message came. */
  | { readonly type: "told"; readonly message: league.ServerMessage; readonly now: number }
  | { readonly type: "link"; readonly link: LinkState }
  | { readonly type: "asked"; readonly requestId: string }
  | { readonly type: "moved"; readonly requestId: string; readonly turnId: string }
  | { readonly type: "hintAsked"; readonly requestId: string }
  | { readonly type: "backPressed"; readonly requestId: string }
  /** The day of the table is over, and there was no line to be told so. */
  | { readonly type: "dayPassed" }
  | { readonly type: "seated"; readonly at: OtherTable };

export const NO_GAME: LeagueState = { link: "idle", table: null, over: null, asking: null, moving: null, hinting: null, pressing: null, eyeRefusal: null, refusal: null, problem: null, otherTable: null };

export function reduceLeague(state: LeagueState, action: LeagueAction): LeagueState {
  switch (action.type) {
    case "told":
      return afterMessage(state, action.message, action.now);
    case "link":
      // An answer on a line that is gone never comes.
      return { ...state, link: action.link, ...(action.link === "open" ? {} : UNANSWERED) };
    case "asked":
      return { ...state, asking: action.requestId };
    case "moved":
      return { ...state, moving: { requestId: action.requestId, turnId: action.turnId }, refusal: null };
    case "hintAsked":
      return { ...state, hinting: action.requestId, refusal: null };
    case "backPressed":
      return { ...state, pressing: action.requestId, eyeRefusal: null };
    case "dayPassed":
      return state.table === null ? state : { ...state, ...SETTLED, over: endOf(state.table) };
    case "seated":
      return { ...state, otherTable: action.at };
  }
}

/** What holds for one turn alone. */
const NEW_TURN = { moving: null, hinting: null, pressing: null, eyeRefusal: null, refusal: null } as const;
const UNANSWERED = { asking: null, moving: null, hinting: null, pressing: null } as const;
const SETTLED = { ...NEW_TURN, asking: null, problem: null } as const;

function afterMessage(state: LeagueState, message: league.ServerMessage, now: number): LeagueState {
  switch (message.type) {
    case "LEAGUE_TABLE":
      return withTable(state, { day: message.day, endsAt: message.dayEndsAt - message.serverNow + now, view: message.view });
    case "LEAGUE_OVER": {
      const { day, points } = message;
      if (day < latestDay(state)) return state;
      return { ...state, ...SETTLED, table: state.table?.day === day ? state.table : null, over: { day, points } };
    }
    case "LEAGUE_ERROR":
      return withRefusal(state, message);
  }
}

function withTable(state: LeagueState, table: LeagueTable): LeagueState {
  if (table.day < latestDay(state) || table.day === state.over?.day) return state;
  const isSameTurn = table.view.turnId === state.table?.view.turnId;
  return { ...state, ...(isSameTurn ? {} : NEW_TURN), ...(table.view.isHinted ? { hinting: null } : {}), table, over: null, asking: null, problem: null };
}

/** A press that came after its turn is told of in the words a room has for it. */
const eyeRefusalOf = (code: league.LeagueErrorCode): EyeRefusal => ({ code: code === "stale_turn" ? "NOT_YOUR_TURN" : code });

/** An answer to nothing that is waited for is of a turn that has gone on meanwhile. */
function withRefusal(state: LeagueState, { requestId, code }: Extract<league.ServerMessage, { type: "LEAGUE_ERROR" }>): LeagueState {
  if (requestId === undefined) return state;
  if (requestId === state.asking) return { ...state, asking: null, problem: code };
  // What the table was closed under may have counted.
  const refusal = code === "closed" ? null : { code };
  if (requestId === state.moving?.requestId) return { ...state, moving: null, refusal };
  if (requestId === state.hinting) return { ...state, hinting: null, refusal };
  if (requestId === state.pressing) return { ...state, pressing: null, eyeRefusal: refusal && eyeRefusalOf(refusal.code) };
  return state;
}

const latestDay = ({ table, over }: LeagueState): string => over?.day ?? table?.day ?? "";

function endOf({ day, view }: LeagueTable): NonNullable<LeagueState["over"]> {
  const me = view.players.find(({ playerId }) => playerId === view.viewerPlayerId);
  return view.phase === "gameEnd" ? { day, points: me?.totalScore } : { day };
}

/** The turn the player may take now; null: it is not theirs, or it is taken already. */
export function ownTurn({ link, table, over, moving }: LeagueState): string | null {
  if (link !== "open" || table === null || over !== null || moving !== null) return null;
  const { players, currentPlayerIndex, viewerPlayerId, turnId } = table.view;
  return players[currentPlayerIndex]?.playerId === viewerPlayerId ? (turnId ?? null) : null;
}
