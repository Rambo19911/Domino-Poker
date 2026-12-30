import { SEATS } from "../classic/seats";
import type { Seat } from "../classic/types";
import { chargedTile, type RevealedTile } from "../reveal";
import type {
  DominoTile,
  GamePhase,
  PlayedTile,
  Player,
  TrickValidation
} from "../types";
import { eyedCounts, eyedOf, ownEyeOf, tilesSeenBy, type OwnEye } from "./eye";
import type {
  MultiplayerConnectionState,
  MultiplayerGameState,
  MultiplayerPlayerState,
  MultiplayerPlayerStatus
} from "./types";

/**
 * Publiskais (nesleptais) viena sēdekļa skats.
 *
 * Šeit apzināti **nav** `hand` lauka — kauliņu vērtības ir slepenas, tāpēc
 * privātums tiek garantēts strukturāli (allowlist, ne denylist): noplūde nav
 * iespējama, jo tipā vienkārši nav lauka, kur kauliņus glabāt. Pretinieku
 * kauliņu *skaits* (`handCount`) ir publiska informācija (redzams pie galda).
 */
export interface PublicPlayerSnapshot {
  readonly playerId: string;
  readonly name: string;
  readonly seatIndex: number;
  readonly isAI: boolean;
  readonly status: MultiplayerPlayerStatus;
  readonly connectionState: MultiplayerConnectionState;
  readonly inactiveScore: number;
  readonly autoPlayEnabled: boolean;
  readonly bid: number;
  readonly tricksWon: number;
  readonly totalScore: number;
  readonly handCount: number;
}

/**
 * Pilns publiskais spēles skats. Nesatur neviena spēlētāja slepenos kauliņus; `revealed`
 * ir vienīgie rokas kauliņi tajā, un tos zibens jau ir parādījis visam galdam.
 * Drīkst tikt sūtīts jebkuram klientam (ieskaitot skatītājus).
 */
export interface PublicSnapshot {
  readonly gameId: string;
  readonly phase: GamePhase;
  readonly currentRound: number;
  readonly totalRounds: number;
  readonly dealerIndex: number;
  readonly currentPlayerIndex: number;
  readonly trickLeaderIndex: number;
  readonly requiredNumber?: number | undefined;
  readonly leadTile?: DominoTile | undefined;
  readonly isTrumpLead: boolean;
  readonly isAceLead: boolean;
  readonly lastRoundWinnerIndex?: number | undefined;
  readonly currentTrick: readonly PlayedTile[];
  readonly completedTricks: readonly (readonly PlayedTile[])[];
  readonly trickWinners: readonly number[];
  readonly trickValidations: readonly TrickValidation[];
  readonly players: readonly PublicPlayerSnapshot[];
  readonly eventSeq: number;
  readonly deadlineAt?: number | undefined;
  /**
   * Aktīvā turna id (ja ir aktīvs turns). Klients to nodod atpakaļ `SUBMIT_BID`/
   * `SUBMIT_MOVE`; vajadzīgs pēc reconnect, kad klients nesaņem `TURN_STARTED`.
   */
  readonly turnId?: string | undefined;
  /** Tiles Lightning turned up that are still in a hand. Missing when there are none. */
  readonly revealed?: readonly RevealedTile[] | undefined;
  /**
   * How many tiles of each seat somebody has open with Crystal Eye: neither which nor who. Missing
   * when there are none, also in a game with the Eye: that somebody has it is not told before.
   */
  readonly eyed?: readonly [number, number, number, number] | undefined;
}

/**
 * One player's own view: what everybody sees, this player's hand, and what only
 * this player is told of Lightning and Crystal Eye. Of the others' hidden tiles
 * it holds none but those in `eyeTiles`.
 */
export interface PlayerSnapshot extends PublicSnapshot {
  readonly viewerPlayerId: string;
  readonly hand: readonly DominoTile[];
  /** The viewer's own charged tile (Lightning), while it is in the hand. */
  readonly chargedTile?: DominoTile | undefined;
  /** Tiles of others the viewer's team has open with Crystal Eye. As secret as `hand`. Missing when there are none. */
  readonly eyeTiles?: readonly RevealedTile[] | undefined;
  /** The viewer's own tiles that somebody has open, a team mate or a stranger. Missing when there are none. */
  readonly ownEyed?: readonly DominoTile[] | undefined;
  /** How the viewer's own Eye stands: `ready` exactly when `OPEN_EYE` would be taken. Missing when the viewer has none. */
  readonly ownEye?: OwnEye | undefined;
}

/**
 * Izveido publisku snapshotu bez neviena spēlētāja slepenajiem kauliņiem.
 */
export function createPublicSnapshot(state: MultiplayerGameState): PublicSnapshot {
  const core = state.coreState;
  const playerStatusById = indexPlayerStateById(state.players);
  const revealed = state.lightning?.revealed ?? [];
  const eyed = eyedCounts(state);

  return {
    gameId: state.gameId,
    phase: core.phase,
    currentRound: core.currentRound,
    totalRounds: core.totalRounds,
    dealerIndex: core.dealerIndex,
    currentPlayerIndex: core.currentPlayerIndex,
    trickLeaderIndex: core.trickLeaderIndex,
    requiredNumber: core.requiredNumber,
    leadTile: cloneOptionalTile(core.leadTile),
    isTrumpLead: core.isTrumpLead,
    isAceLead: core.isAceLead,
    lastRoundWinnerIndex: core.lastRoundWinnerIndex,
    currentTrick: cloneTrick(core.currentTrick),
    completedTricks: core.completedTricks.map(cloneTrick),
    trickWinners: [...core.trickWinners],
    trickValidations: core.trickValidations.map((validation) => ({ ...validation })),
    players: core.players.map((player, seatIndex) =>
      toPublicPlayer(player, seatIndex, playerStatusById.get(player.id))
    ),
    eventSeq: state.eventSeq,
    deadlineAt: state.currentTurn?.deadlineAt,
    turnId: state.currentTurn?.turnId,
    ...(revealed.length > 0 ? { revealed: revealed.map(cloneRevealed) } : {}),
    ...(eyed.some((count) => count > 0) ? { eyed } : {})
  };
}

/**
 * The view of one player. Never send it to anybody else.
 */
export function createPlayerSnapshot(
  state: MultiplayerGameState,
  playerId: string
): PlayerSnapshot {
  const { players } = state.coreState;
  const seat = SEATS.find((one) => players[one]?.id === playerId);
  if (seat === undefined) {
    throw new Error(`createPlayerSnapshot: unknown playerId ${playerId}.`);
  }

  const charged = state.lightning && chargedTile(state.lightning, seat);
  return {
    ...createPublicSnapshot(state),
    viewerPlayerId: playerId,
    hand: players[seat]!.hand.map(cloneTile),
    ...(charged ? { chargedTile: cloneTile(charged) } : {}),
    ...privateEye(state, seat)
  };
}

/** What only the seat itself is told of Crystal Eye: nothing at all where there is nothing to tell. */
function privateEye(
  state: MultiplayerGameState,
  seat: Seat
): Pick<PlayerSnapshot, "eyeTiles" | "ownEyed" | "ownEye"> {
  const eyeTiles = tilesSeenBy(state, seat);
  const ownEyed = eyedOf(state, seat);
  const ownEye = ownEyeOf(state, seat, state.currentTurn !== undefined);
  return {
    ...(eyeTiles.length > 0 ? { eyeTiles: eyeTiles.map(cloneRevealed) } : {}),
    ...(ownEyed.length > 0 ? { ownEyed: ownEyed.map(cloneTile) } : {}),
    ...(ownEye !== undefined ? { ownEye } : {})
  };
}

function toPublicPlayer(
  player: Player,
  seatIndex: number,
  mpState: MultiplayerPlayerState | undefined
): PublicPlayerSnapshot {
  const status = mpState?.status ?? (player.isAI ? "bot" : "active");
  return {
    playerId: player.id,
    name: player.name,
    seatIndex,
    // Pamests cilvēks kļūst par botu (status "bot") → klients to rāda kā AI.
    isAI: player.isAI || status === "bot",
    status,
    connectionState:
      mpState?.connectionState ?? (player.isAI ? "disconnected" : "connected"),
    inactiveScore: mpState?.inactiveScore ?? 0,
    autoPlayEnabled: mpState?.autoPlayEnabled ?? false,
    bid: player.bid,
    tricksWon: player.tricksWon,
    totalScore: player.totalScore,
    handCount: player.hand.length
  };
}

function indexPlayerStateById(
  players: readonly MultiplayerPlayerState[]
): Map<string, MultiplayerPlayerState> {
  return new Map(players.map((player) => [player.playerId, player]));
}

function cloneTrick(trick: readonly PlayedTile[]): readonly PlayedTile[] {
  return trick.map((played) => ({
    tile: cloneTile(played.tile),
    playerIndex: played.playerIndex,
    ...(played.declaredNumber !== undefined
      ? { declaredNumber: played.declaredNumber }
      : {})
  }));
}

function cloneTile(tile: DominoTile): DominoTile {
  return { side1: tile.side1, side2: tile.side2 };
}

function cloneRevealed({ seat, tile }: RevealedTile): RevealedTile {
  return { seat, tile: cloneTile(tile) };
}

function cloneOptionalTile(tile: DominoTile | undefined): DominoTile | undefined {
  return tile === undefined ? undefined : cloneTile(tile);
}
