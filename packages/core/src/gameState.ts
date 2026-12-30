import {
  isAce,
  isSpecialTile,
  isTrump,
  shuffleSet,
  tileContains,
  tileEquals,
  tileKey,
  trumpPriority
} from "./dominoTile";
import {
  calculateRoundScore,
  canPlayTile,
  createPlayer,
  removeTileFromHand,
  resetPlayerRound
} from "./player";
import type {
  DominoTile,
  GameState,
  NewGameOptions,
  PlayerType,
  PlayedTile,
  Player,
  TrickValidation
} from "./types";

export interface PlayTileResult {
  readonly state: GameState;
  readonly trickComplete: boolean;
}

interface TileStrengthContext {
  readonly requiredNumber?: number | undefined;
  readonly tile1IsAce: boolean;
  readonly tile2IsAce: boolean;
}

interface GamePlayerOptions {
  readonly id: string;
  readonly name: string;
  readonly isAI: boolean;
  readonly playerType: PlayerType;
}

/**
 * ⚠️ PLĀNOTĀ CENTRALIZĀCIJA (arhitektūras audita Fāze 3, 15. punkts — apzināti ATLIKTA):
 * spēles pamatkonstantes (4 spēlētāji, 7 kauliņi rokā, 28-kauliņu komplekta
 * invariants, raundu robežas) šobrīd ir izkaisītas ≥5 failos (šeit,
 * `dominoTile.ts` 0..6 komplekts, `multiplayer/invariants.ts` 28, `aiService.ts`,
 * web `HAND_SIZE`). Minimālu `Ruleset`/`GameConfig` ievieš TIKAI tad, kad sākas
 * jauni spēles režīmi (citādāks spēlētāju/kauliņu skaits), NE preventīvi — abu
 * auditu konsolidētais slēdziens. Kad jauns režīms sākas: definē `Ruleset` šeit
 * core (viens avots), caurvada caur `createNewGame`/MP komandu ceļu, un dedublē
 * web/server kopijas. Verifikācija: core unit + simulatori + MP e2e smoke.
 */
const minNumberOfRounds = 1;
const maxNumberOfRounds = 50;
const tilesPerPlayer = 7;

export function createNewGame(options: NewGameOptions = {}): GameState {
  const playerName = options.playerName ?? "You";
  const totalRounds = validateNumberOfRounds(options.numberOfRounds ?? 7);

  const players = createGamePlayers(createDefaultPlayerOptions(playerName));

  const dealerIndex = validateDealerIndex(
    options.dealerIndex === undefined
      ? Math.floor((options.rng ?? Math.random)() * players.length)
      : options.dealerIndex,
    players.length
  );
  const deck = validateRoundDeck(options.deck ?? shuffleSet(options.rng), players.length);
  const dealtPlayers = dealPlayers(players, deck);

  return {
    players: dealtPlayers,
    currentPlayerIndex: (dealerIndex + 1) % players.length,
    dealerIndex,
    currentRound: 1,
    totalRounds,
    phase: "bidding",
    currentTrick: [],
    trickLeaderIndex: 0,
    isTrumpLead: false,
    isAceLead: false,
    completedTricks: [],
    trickWinners: [],
    trickValidations: []
  };
}

function createDefaultPlayerOptions(
  playerName: string
): readonly GamePlayerOptions[] {
  return [
    { id: "1", name: playerName, isAI: false, playerType: "human" },
    { id: "2", name: "AI 1", isAI: true, playerType: "cpu" },
    { id: "3", name: "AI 2", isAI: true, playerType: "cpu" },
    { id: "4", name: "AI 3", isAI: true, playerType: "cpu" }
  ];
}

function createGamePlayers(playerOptions: readonly GamePlayerOptions[]): Player[] {
  const seenIds = new Set<string>();
  return playerOptions.map((player, index) => {
    const id = player.id.trim();
    const name = player.name.trim();
    if (!id) throw new Error(`Player ${index + 1} must have an id.`);
    if (!name) throw new Error(`Player ${index + 1} must have a name.`);
    if (seenIds.has(id)) throw new Error(`Duplicate player id: ${id}.`);
    seenIds.add(id);

    const isAI = player.isAI ?? false;
    return createPlayer({
      id,
      name,
      isAI,
      playerType: player.playerType ?? (isAI ? "cpu" : "human")
    });
  });
}

function validateNumberOfRounds(numberOfRounds: number): number {
  if (
    !Number.isInteger(numberOfRounds) ||
    numberOfRounds < minNumberOfRounds ||
    numberOfRounds > maxNumberOfRounds
  ) {
    throw new Error(
      `Number of rounds must be an integer from ${minNumberOfRounds} to ${maxNumberOfRounds}. Received ${numberOfRounds}.`
    );
  }

  return numberOfRounds;
}

function validateDealerIndex(dealerIndex: number, playerCount: number): number {
  if (
    !Number.isInteger(dealerIndex) ||
    dealerIndex < 0 ||
    dealerIndex >= playerCount
  ) {
    throw new Error(
      `Dealer index must be an integer from 0 to ${playerCount - 1}. Received ${dealerIndex}.`
    );
  }

  return dealerIndex;
}

function validateRoundDeck(deck: unknown, playerCount: number): DominoTile[] {
  if (!Array.isArray(deck)) {
    throw new Error("Deck must be an array of domino tiles.");
  }

  const expectedTileCount = playerCount * tilesPerPlayer;
  if (deck.length !== expectedTileCount) {
    throw new Error(
      `A full round requires exactly ${expectedTileCount} unique tiles. Received ${deck.length}.`
    );
  }

  const seenKeys = new Set<string>();
  return deck.map((tile, index) => {
    const validTile = validateDeckTile(tile, index);
    const key = tileKey(validTile);
    if (seenKeys.has(key)) {
      throw new Error(`Duplicate tile in deck: ${key}.`);
    }
    seenKeys.add(key);
    return validTile;
  });
}

function validateDeckTile(tile: unknown, index: number): DominoTile {
  if (!tile || typeof tile !== "object") {
    throw new Error(`Deck tile ${index + 1} must be an object with side1 and side2.`);
  }

  const candidate = tile as Partial<DominoTile>;
  const side1 = candidate.side1;
  const side2 = candidate.side2;
  validateDeckPip(side1, index, "side1");
  validateDeckPip(side2, index, "side2");

  return { side1, side2 };
}

function validateDeckPip(
  value: number | undefined,
  index: number,
  sideName: "side1" | "side2"
): asserts value is number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 6) {
    throw new Error(
      `Deck tile ${index + 1} ${sideName} must be an integer from 0 to 6. Received ${value}.`
    );
  }
}

export function makeBid(state: GameState, bid: number): GameState {
  if (state.phase !== "bidding") return state;
  if (!Number.isInteger(bid) || bid < 0 || bid > 7) {
    throw new Error(`Bid must be an integer from 0 to 7. Received ${bid}.`);
  }

  const biddingPlayer = state.players[state.currentPlayerIndex];
  assertPlayer(biddingPlayer, state.currentPlayerIndex);

  const players = replacePlayer(state.players, state.currentPlayerIndex, {
    ...biddingPlayer,
    bid
  });
  const nextState = { ...state, players };

  if (players.every((player) => player.bid >= 0)) {
    return {
      ...nextState,
      phase: "playing",
      currentPlayerIndex: state.dealerIndex
    };
  }

  return {
    ...nextState,
    currentPlayerIndex: nextPlayerIndex(state, state.currentPlayerIndex)
  };
}

export function playTile(
  state: GameState,
  tile: DominoTile,
  declaredNumber?: number
): PlayTileResult {
  if (state.phase !== "playing") {
    return { state, trickComplete: false };
  }

  const currentPlayer = state.players[state.currentPlayerIndex];
  assertPlayer(currentPlayer, state.currentPlayerIndex);

  if (
    !canPlayTile(currentPlayer, tile, {
      leadTile: state.leadTile,
      requiredNumber: state.requiredNumber,
      isTrumpLead: state.isTrumpLead,
      isAceLead: state.isAceLead,
      highestTrumpPriorityInTrick: highestTrumpPriorityInTrick(state)
    })
  ) {
    return { state, trickComplete: false };
  }

  if (!declarationFits(state.currentTrick.length === 0, tile, declaredNumber)) {
    return { state, trickComplete: false };
  }

  if (declaredNumber !== undefined && !tileContains(tile, declaredNumber)) {
    throw new Error(`Declared number ${declaredNumber} is not on ${tile.side1}-${tile.side2}.`);
  }

  const playedTile: PlayedTile = {
    tile,
    playerIndex: state.currentPlayerIndex,
    ...(declaredNumber !== undefined ? { declaredNumber } : {})
  };

  const currentTrick = [...state.currentTrick, playedTile];
  let nextState: GameState = {
    ...state,
    players: replacePlayer(state.players, state.currentPlayerIndex, {
      ...currentPlayer,
      hand: removeTileFromHand(currentPlayer.hand, tile),
      lastAiComment: null
    }),
    currentTrick
  };

  if (state.currentTrick.length === 0) {
    const leadPatch = getLeadPatch(state, tile, declaredNumber);
    nextState = {
      ...nextState,
      ...leadPatch
    };
  }

  if (currentTrick.length === state.players.length) {
    return { state: nextState, trickComplete: true };
  }

  return {
    state: {
      ...nextState,
      currentPlayerIndex: nextPlayerIndex(state, state.currentPlayerIndex)
    },
    trickComplete: false
  };
}

export function completeTrick(state: GameState): GameState {
  if (state.currentTrick.length !== state.players.length) {
    return state;
  }

  const winnerIndex = determineTrickWinner(state);
  const validation = validateTrickWinner(state, winnerIndex);
  const winner = state.players[winnerIndex];
  assertPlayer(winner, winnerIndex);

  const players = replacePlayer(state.players, winnerIndex, {
    ...winner,
    tricksWon: winner.tricksWon + 1
  });

  const nextState: GameState = {
    ...state,
    players,
    currentPlayerIndex: winnerIndex,
    currentTrick: [],
    completedTricks: [...state.completedTricks, [...state.currentTrick]],
    trickWinners: [...state.trickWinners, winnerIndex],
    trickValidations: [...state.trickValidations, validation],
    leadTile: undefined,
    requiredNumber: undefined,
    isTrumpLead: false,
    isAceLead: false
  };

  if (nextState.completedTricks.length === 7) {
    return completeRound(nextState);
  }

  return nextState;
}

/** `dealers`: the seat that deals each round, the first round first. Left out, whoever won the round deals the next. */
export function startNextRound(
  state: GameState,
  deck: readonly DominoTile[] = shuffleSet(),
  dealers?: readonly number[]
): GameState {
  if (state.phase !== "roundEnd") return state;

  if (state.currentRound >= state.totalRounds) {
    return { ...state, phase: "gameEnd" };
  }

  const validatedDeck = validateRoundDeck(deck, state.players.length);

  // Rounds count from 1 and the list from 0, so the round just over stands at the place of the next one.
  const dealerIndex = dealers?.[state.currentRound] ?? state.lastRoundWinnerIndex ?? state.dealerIndex;

  const resetPlayers = state.players.map(resetPlayerRound);
  return {
    ...state,
    players: dealPlayers(resetPlayers, validatedDeck),
    dealerIndex,
    currentRound: state.currentRound + 1,
    currentPlayerIndex: (dealerIndex + 1) % state.players.length,
    phase: "bidding",
    currentTrick: [],
    completedTricks: [],
    trickWinners: [],
    trickValidations: [],
    leadTile: undefined,
    requiredNumber: undefined,
    isTrumpLead: false,
    isAceLead: false
  };
}

/**
 * Pilns gala rangs (1. vieta → pēdējā) kā spēlētāju `id` saraksts, izmantojot TO
 * PAŠU tiebreaker secību kā `getWinner` (totalScore → bid → tricksWon → dīleris).
 * Atkārtoti izvēlas labāko no atlikušajiem. Tukšs, ja partija vēl nav beigusies.
 * Lieto MP statistikas vietu-balstītam iznākumam (1./2. = win, 3./4. = lose).
 */
export function getStandings(state: GameState): readonly string[] {
  if (state.phase !== "gameEnd") return [];
  const remaining = state.players.map((_unused, index) => index);
  const ranked: number[] = [];
  while (remaining.length > 0) {
    const candidates = keepBest(
      remaining,
      (index) => state.players[index]?.totalScore ?? Number.NEGATIVE_INFINITY
    );
    const nextIndex =
      candidates.length === 1 ? candidates[0]! : chooseRoundWinnerByTiebreakers(state, candidates);
    ranked.push(nextIndex);
    remaining.splice(remaining.indexOf(nextIndex), 1);
  }
  return ranked.map((index) => state.players[index]!.id);
}

export function getWinner(state: GameState): Player | undefined {
  const topId = getStandings(state)[0];
  return topId === undefined ? undefined : state.players.find((player) => player.id === topId);
}

export function highestTrumpPriorityInTrick(state: GameState): number | undefined {
  let bestPriority: number | undefined;
  for (const play of state.currentTrick) {
    if (isTrump(play.tile)) {
      const priority = trumpPriority(play.tile);
      if (bestPriority === undefined || priority < bestPriority) {
        bestPriority = priority;
      }
    }
  }
  return bestPriority;
}

export function determineTrickWinner(state: GameState): number {
  const firstPlay = state.currentTrick[0];
  if (!firstPlay) {
    throw new Error("Cannot determine trick winner without played tiles.");
  }

  let winningPlay = firstPlay;
  for (const play of state.currentTrick) {
    if (isStrongerTile(state, play.tile, winningPlay.tile)) {
      winningPlay = play;
    }
  }

  return winningPlay.playerIndex;
}

export function isStrongerTile(
  state: Pick<GameState, "currentTrick" | "requiredNumber">,
  tile1: DominoTile,
  tile2: DominoTile
): boolean {
  const play1 = state.currentTrick.find((play) => tileEquals(play.tile, tile1));
  const play2 = state.currentTrick.find((play) => tileEquals(play.tile, tile2));

  return isStrongerTileWithContext(tile1, tile2, {
    requiredNumber: state.requiredNumber,
    tile1IsAce: isPlayedAsAce(state.requiredNumber, tile1, play1),
    tile2IsAce: isPlayedAsAce(state.requiredNumber, tile2, play2)
  });
}

function isStrongerTileWithContext(
  tile1: DominoTile,
  tile2: DominoTile,
  context: TileStrengthContext
): boolean {
  const tile1IsTrump = isTrump(tile1);
  const tile2IsTrump = isTrump(tile2);

  if (tile1IsTrump && !tile2IsTrump) return true;
  if (!tile1IsTrump && tile2IsTrump) return false;

  if (tile1IsTrump && tile2IsTrump) {
    return trumpPriority(tile1) < trumpPriority(tile2);
  }

  const { requiredNumber } = context;
  if (requiredNumber === undefined) {
    return false;
  }

  const tile1HasRequired = tileContains(tile1, requiredNumber);
  const tile2HasRequired = tileContains(tile2, requiredNumber);

  if (tile1HasRequired && !tile2HasRequired) return true;
  if (!tile1HasRequired && tile2HasRequired) return false;
  if (!tile1HasRequired && !tile2HasRequired) return false;

  if (context.tile1IsAce && !context.tile2IsAce) return true;
  if (!context.tile1IsAce && context.tile2IsAce) return false;
  if (context.tile1IsAce && context.tile2IsAce) return false;

  const tile1OtherSide = getOtherSide(tile1, requiredNumber);
  const tile2OtherSide = getOtherSide(tile2, requiredNumber);
  return tile1OtherSide > tile2OtherSide;
}

// Tikai vadošais piesaka skaitli: sekotājs to pieteikt nedrīkst — sekotāja 0-6 nozīmi nosaka tikai
// vadītāja pieteiktais skaitlis. Ne-trumpja ne-dubļa vadītājam tas jāpiesaka (0-6 → "0" = dūzis,
// "6" = mazākais sešinieks); trumpja vai dubļa vadītājam tas ir neobligāts un neko nemaina.
function declarationFits(
  isLead: boolean,
  tile: DominoTile,
  declaredNumber: number | undefined
): boolean {
  if (!isLead) return declaredNumber === undefined;
  if (isTrump(tile) || tile.side1 === tile.side2) return true;
  return declaredNumber !== undefined;
}

function getLeadPatch(
  state: GameState,
  tile: DominoTile,
  declaredNumber: number | undefined
): Partial<GameState> {
  if (isTrump(tile)) {
    return {
      leadTile: tile,
      trickLeaderIndex: state.currentPlayerIndex,
      isTrumpLead: true,
      isAceLead: false,
      requiredNumber: undefined
    };
  }

  if (isPlayedAsAce(declaredNumber, tile, undefined)) {
    return {
      leadTile: tile,
      trickLeaderIndex: state.currentPlayerIndex,
      isTrumpLead: false,
      isAceLead: true,
      requiredNumber: declaredNumber ?? tile.side1
    };
  }

  return {
    leadTile: tile,
    trickLeaderIndex: state.currentPlayerIndex,
    isTrumpLead: false,
    isAceLead: false,
    requiredNumber: declaredNumber
  };
}

function validateTrickWinner(
  state: GameState,
  actualWinnerIndex: number
): TrickValidation {
  const expectedWinnerIndex = determineTrickWinner(state);
  const isValid = actualWinnerIndex === expectedWinnerIndex;
  if (isValid) {
    return { isValid, actualWinnerIndex, expectedWinnerIndex };
  }

  const expectedWinner = state.players[expectedWinnerIndex];
  const actualWinner = state.players[actualWinnerIndex];
  return {
    isValid,
    actualWinnerIndex,
    expectedWinnerIndex,
    errorMessage: `Expected ${expectedWinner?.name ?? expectedWinnerIndex}, but got ${
      actualWinner?.name ?? actualWinnerIndex
    }`
  };
}

function completeRound(state: GameState): GameState {
  let highestRoundScore = Number.NEGATIVE_INFINITY;
  let roundTopCandidates: number[] = [];

  const scoredPlayers = state.players.map((player, index) => {
    const roundScore = calculateRoundScore(player);
    if (roundScore > highestRoundScore) {
      highestRoundScore = roundScore;
      roundTopCandidates = [index];
    } else if (roundScore === highestRoundScore) {
      roundTopCandidates.push(index);
    }
    return {
      ...player,
      totalScore: player.totalScore + roundScore
    };
  });

  const lastRoundWinnerIndex =
    roundTopCandidates.length > 0
      ? chooseRoundWinnerByTiebreakers(state, roundTopCandidates)
      : state.lastRoundWinnerIndex;

  return {
    ...state,
    players: scoredPlayers,
    lastRoundWinnerIndex,
    phase: "roundEnd"
  };
}

function chooseRoundWinnerByTiebreakers(
  state: GameState,
  candidates: readonly number[]
): number {
  const byBid = keepBest(candidates, (index) => state.players[index]?.bid ?? -1);
  if (byBid.length === 1) return byBid[0]!;

  const byTricks = keepBest(byBid, (index) => state.players[index]?.tricksWon ?? -1);
  if (byTricks.length === 1) return byTricks[0]!;

  for (let offset = 1; offset <= state.players.length; offset += 1) {
    const index = (state.dealerIndex + offset) % state.players.length;
    if (byTricks.includes(index)) return index;
  }

  return byTricks[0] ?? candidates[0] ?? 0;
}

function keepBest(
  candidates: readonly number[],
  getValue: (index: number) => number
): number[] {
  let best = Number.NEGATIVE_INFINITY;
  let filtered: number[] = [];
  for (const index of candidates) {
    const value = getValue(index);
    if (value > best) {
      best = value;
      filtered = [index];
    } else if (value === best) {
      filtered.push(index);
    }
  }
  return filtered;
}

function isPlayedAsAce(
  requiredNumber: number | undefined,
  tile: DominoTile,
  play: PlayedTile | undefined
): boolean {
  if (!isSpecialTile(tile)) {
    return isAce(tile);
  }

  if (play?.declaredNumber !== undefined) {
    return play.declaredNumber === 0;
  }

  if (requiredNumber !== undefined) {
    return requiredNumber === 0;
  }

  return true;
}

function getOtherSide(tile: DominoTile, requiredNumber: number): number {
  if (tile.side1 === requiredNumber) return tile.side2;
  if (tile.side2 === requiredNumber) return tile.side1;
  return tile.side1;
}

function nextPlayerIndex(state: Pick<GameState, "players">, index: number): number {
  return (index + 1) % state.players.length;
}

function dealPlayers(players: readonly Player[], deck: readonly DominoTile[]): Player[] {
  if (deck.length < players.length * 7) {
    throw new Error(`A full round requires ${players.length * 7} tiles.`);
  }

  return players.map((player, playerIndex) => ({
    ...player,
    hand: deck.slice(playerIndex * 7, playerIndex * 7 + 7)
  }));
}

function replacePlayer(
  players: readonly Player[],
  index: number,
  player: Player
): Player[] {
  return players.map((existing, existingIndex) =>
    existingIndex === index ? player : existing
  );
}

function assertPlayer(player: Player | undefined, index: number): asserts player is Player {
  if (!player) {
    throw new Error(`Player index ${index} does not exist.`);
  }
}
