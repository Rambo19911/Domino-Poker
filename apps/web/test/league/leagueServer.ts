import type { league } from "@domino-poker/shared";

import type { FakeSocket } from "../live/fakeServer";

export type View = Extract<league.ServerMessage, { type: "LEAGUE_TABLE" }>["view"];

export const TODAY = "20261231";
export const YESTERDAY = "20261230";
export const TOMORROW = "20270101";
/** Noon of `TODAY` on the server's clock. */
export const SERVER_NOON = Date.UTC(2026, 11, 31, 12);
export const HALF_A_DAY = 12 * 3_600_000;

const seat = (index: number): View["players"][number] => ({
  playerId: String(index + 1),
  name: index === 0 ? "You" : `AI ${index}`,
  seatIndex: index,
  isAI: index > 0,
  status: index === 0 ? "active" : "bot",
  connectionState: "connected",
  inactiveScore: 0,
  autoPlayEnabled: false,
  bid: -1,
  tricksWon: 0,
  totalScore: 0,
  handCount: 7
});

/** The table in the person's turn to bid. */
export function view(more: Partial<View> = {}): View {
  return {
    gameId: `league:${TODAY}`,
    viewerPlayerId: "1",
    phase: "bidding",
    currentRound: 1,
    totalRounds: 7,
    dealerIndex: 3,
    currentPlayerIndex: 0,
    trickLeaderIndex: 0,
    isTrumpLead: false,
    isAceLead: false,
    currentTrick: [],
    completedTricks: [],
    trickWinners: [],
    trickValidations: [],
    players: [0, 1, 2, 3].map(seat),
    eventSeq: 1,
    turnId: "turn-1",
    hand: [{ side1: 6, side2: 6 }],
    ...more
  };
}

/** The last view of a game: the person has these points. */
export const endOf = (points: number): View => {
  const { turnId: _turnId, ...last } = view({ phase: "gameEnd", currentRound: 7 });
  return { ...last, players: last.players.map((player) => (player.seatIndex === 0 ? { ...player, totalScore: points } : player)) };
};

export function tableFrame(more: Partial<View> = {}, day = TODAY): league.ServerMessage {
  return { type: "LEAGUE_TABLE", day, serverNow: SERVER_NOON, dayEndsAt: SERVER_NOON + HALF_A_DAY, view: view(more) };
}

/** Refuses what the page sent last of the league. */
export function refuseLast(socket: FakeSocket, code: league.LeagueErrorCode): void {
  const { requestId } = socket.leagueSent().at(-1)!;
  socket.emit({ type: "LEAGUE_ERROR", requestId, code });
}
