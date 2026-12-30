import { canPlayTile, getStandings, isTrump, tileKey, trumpPriority } from "@domino-poker/core";
import type { DominoTile, GameState, Player, RevealedTile } from "@domino-poker/core";
import { publicLoadoutSchema, seatGiftSchema, type PublicKey, type PublicLoadout, type RankBadgeId, type RoomSeatView, type RoomView, type SeatGift, type TitleId } from "@domino-poker/shared";

import { eyeOf, type EyeView } from "../eye/view";
import type { RoundSeen } from "../store/tableEmblem";
import type { VictoryWinner } from "../victory/winner";
import type { GameSnapshot } from "./clientView";

/**
 * 8.4 — Tīrs prezentācijas view-model MP spēles galdam.
 *
 * Zelta noteikums: klients **nesatur** autoritatīvu noteikumu loģiku. Šis modulis
 * tikai TRANSFORMĒ servera `STATE_SNAPSHOT` (+ publisko `RoomView`, kur glabājas
 * spēlētāju `displayId`) attēlojamā formā. Tas:
 *   • pagriež sēdvietas tā, ka skatītājs vienmēr ir apakšā (vizuālā vieta 0);
 *   • vārdus ņem no `RoomView.displayId` (snapshot `name` ir SP noklusējums);
 *   • atvasina, vai ir skatītāja kārta un kāda darbība atļauta (solījums/gājiens);
 *   • izmanto shared core tikai neautoritatīvam derīgo kauliņu UI hintam;
 *   • norāda `deadlineAt` countdown avotu un aktīvo `turnId` sūtīšanai atpakaļ.
 *
 * Serveris paliek vienīgā autoritāte, kas validē un pieņem/noraida gājienu.
 */

/** Vizuālā sēdvieta: 0 = apakša (skatītājs), 1 = kreisā, 2 = augša, 3 = labā. */
export type VisualSeat = 0 | 1 | 2 | 3;

/** Kāda darbība skatītājam šobrīd ir pieejama (ja vispār). */
export type MpTurnAction = "bid" | "move" | "none";

type SnapshotPlayer = GameSnapshot["players"][number];

export interface MpTableSeat {
  /** Sēdvietas indekss snapshot/RoomView terminos (0..3). */
  readonly gameSeatIndex: number;
  /** Pozīcija pie galda pēc pagriešanas (skatītājs = 0). */
  readonly visualSeat: VisualSeat;
  /** Cilvēka `displayId` (vai reģistrētam — username); botiem/tukšām vietām `undefined`. */
  readonly displayId: string | undefined;
  /** Reģistrēta spēlētāja avatara id un MP tituls (Fāze 4); citādi `undefined`. */
  readonly avatar: string | undefined;
  /** What their account is known by; missing for guests and bots, and at tables that do not send it. */
  readonly publicKey?: PublicKey | undefined;
  readonly title: TitleId | undefined;
  /** Globālā ranga badge (Leaderboard fāze); `undefined`, ja nav top-rangā/botiem. */
  readonly rankBadge: RankBadgeId | undefined;
  /** What the player or the bot wears; missing for guests and at tables that do not send it. */
  readonly loadout?: PublicLoadout | undefined;
  /** The Sage's hints the player has used this round; missing for none and at tables that do not send it. */
  readonly hintsUsed?: number | undefined;
  /** What they were given in this round; missing for nothing and at tables that do not send it. */
  readonly gift?: SeatGift | undefined;
  /** Gave to the cup the table belongs to; missing at every other table. */
  readonly patron?: true | undefined;
  readonly isViewer: boolean;
  readonly isAI: boolean;
  readonly isHost: boolean;
  /** `currentPlayerIndex` — kura kārta tagad. */
  readonly isActive: boolean;
  readonly isDealer: boolean;
  readonly handCount: number;
  readonly bid: number;
  readonly tricksWon: number;
  readonly totalScore: number;
  readonly connectionState: SnapshotPlayer["connectionState"];
  readonly status: SnapshotPlayer["status"];
  /** A word under the name that says who plays the seat now, such as the cup's autopilot; drawn instead of "Disconnected". */
  readonly note?: string | undefined;
}

export interface MpTrickPlay {
  readonly gameSeatIndex: number;
  readonly visualSeat: VisualSeat;
  readonly displayId: string | undefined;
  readonly isAI: boolean;
  readonly tile: DominoTile;
  readonly declaredNumber: number | undefined;
}

export interface MpGameTableView {
  readonly phase: GameSnapshot["phase"];
  readonly currentRound: number;
  readonly totalRounds: number;
  readonly completedTrickCount: number;
  /** Sēdvietas sakārtotas pēc vizuālās pozīcijas (0..3). */
  readonly seats: readonly MpTableSeat[];
  readonly viewerSeat: MpTableSeat | undefined;
  readonly viewerHand: readonly DominoTile[];
  /**
   * Derīgo kauliņu atslēgas (`tileKey`) skatītāja gājiena kārtā — **tikai
   * attēlošanai** (izcelšana/atspējošana, kā SP). Serveris paliek autoritāte:
   * nelegāls gājiens tiek noraidīts. Tukšs, ja nav skatītāja gājiena kārta.
   */
  readonly viewerValidTileKeys: readonly string[];
  readonly trick: readonly MpTrickPlay[];
  /** Pēdējais pabeigtais triks (4 kauliņi) — UI to īslaicīgi aiztur (skat. #1). */
  readonly lastCompletedTrick: readonly MpTrickPlay[] | undefined;
  /** Pēdējā pabeigtā trika uzvarētāja sēdvieta (attēlošanai). */
  readonly lastTrickWinnerSeatIndex: number | undefined;
  readonly leadTile: DominoTile | undefined;
  readonly requiredNumber: number | undefined;
  readonly isTrumpLead: boolean;
  readonly isAceLead: boolean;
  readonly isViewerTurn: boolean;
  readonly turnAction: MpTurnAction;
  /** Countdown avots (servera autoritatīvais deadline); klients tikai rāda. */
  readonly deadlineAt: number | undefined;
  /** Aktīvais turnId — UI to nodod `SUBMIT_BID`/`SUBMIT_MOVE` (caur klientu). */
  readonly turnId: string | undefined;
  /**
   * Pirms-spēles atskaites beigas (servera laiks), kamēr solījumi vēl nav sākušies;
   * `undefined`, kad pirmais turns ir sācies. UI rāda "Spēle sākas pēc Ns".
   */
  readonly preGameStartsAt: number | undefined;
  /** Tikai `gameEnd`: uzvarētāja sēdvieta = autoritatīvā ranga 1. vieta (`standingsSeatOrder[0]`). */
  readonly winnerSeatIndex: number | undefined;
  /**
   * Tikai `gameEnd`: gala rangs sēdvietu indeksos (1. vieta → pēdējā), atvasināts ar
   * AUTORITATĪVO core `getStandings` (totalScore → bid → tricksWon → dīlera secība) —
   * tas pats avots, ko serveris lieto izmaksai/statistikai. Summary dialogs to lieto
   * gan rindu kārtībai, gan vietas apbalvojuma GIF, lai 1. vietas GIF nekad nav
   * pretrunā ar izcelto uzvarētāju (arī neizšķirtā). Ārpus `gameEnd` — tukšs.
   */
  readonly standingsSeatOrder: readonly number[];
  /** Zelta monētu pods (Fāze 4) no `RoomView.pot`; `0` bezmaksas istabā (nerāda). */
  readonly pot: number;
  /** Tiles Lightning turned up that are still in a hand, by the seat in the game; missing for none. */
  readonly revealed?: readonly RevealedTile[] | undefined;
  /** The viewer's own charged tile (Lightning). */
  readonly chargedTile?: DominoTile | undefined;
  /** What this page is told of Crystal Eye; missing for nothing. */
  readonly eye?: EyeView | undefined;
  /** Who is shown as the match ends, where the table's own server says it (a cup's); null: nobody. Missing: who sits in `winnerSeatIndex`. */
  readonly victor?: VictoryWinner | null;
}

/** Pārvērš spēles sēdvietas indeksu vizuālā pozīcijā ar skatītāju apakšā. */
export function toVisualSeat(gameSeatIndex: number, viewerSeatIndex: number): VisualSeat {
  return (((gameSeatIndex - viewerSeatIndex) % 4) + 4) % 4 as VisualSeat;
}

const seatLook = publicLoadoutSchema.optional().catch(undefined);
const seatGift = seatGiftSchema.optional().catch(undefined);

/**
 * What the player in a room's seat wears, without what this version does not know.
 * The room itself comes unchecked: every screen reads a seat's look through here.
 */
export function seatLoadout(seat: RoomSeatView): PublicLoadout | undefined {
  return seatLook.parse(seat.loadout);
}

/** What the player who put this tile into the trick wears: the tile looks like theirs, whoever watches. */
export function playerLoadout({ seats }: MpGameTableView, { gameSeatIndex }: MpTrickPlay): PublicLoadout | undefined {
  return seats.find((seat) => seat.gameSeatIndex === gameSeatIndex)?.loadout;
}

/** What the room's host wears; nothing for a guest, and when a bot plays the host's seat. */
export function hostLoadout({ seats }: Pick<MpGameTableView, "seats">): PublicLoadout | undefined {
  return seats.find((seat) => seat.isHost && !seat.isAI)?.loadout;
}

/** Nobody has been asked for a bid yet: in a room of Domino Poker a window that counts to the start lies over the middle of the table. */
export const isBeforeStart = ({ currentRound, completedTrickCount, trick, deadlineAt, seats }: MpGameTableView): boolean =>
  currentRound === 1 && completedTrickCount === 0 && trick.length === 0 && deadlineAt === undefined && seats.every(({ bid }) => bid < 0);

/** What the emblem in the middle is told of the round. `hasTrick`: tiles lie on it still. */
export const roundSeen = (table: MpGameTableView, hasTrick: boolean): RoundSeen => ({
  isToOpen: isBeforeStart(table),
  tricks: table.completedTrickCount,
  isOver: !hasTrick && (table.phase === "roundEnd" || table.phase === "gameEnd")
});

/** What the people at the table wear, from the room's first seat on: alike for whoever looks at it. */
export function seatedLoadouts({ seats }: Pick<MpGameTableView, "seats">): readonly (PublicLoadout | undefined)[] {
  return [...seats].filter(({ isAI }) => !isAI).sort((one, other) => one.gameSeatIndex - other.gameSeatIndex).map(({ loadout }) => loadout);
}

/**
 * Apvieno autoritatīvo spēles `snapshot` ar publisko `room` (displayId avots) un
 * pašreizējo `turnId` vienā attēlojamā galda skatā. Atgriež `undefined`, ja nav
 * snapshot (galds vēl nav jārenderē).
 */
export function toGameTableView(
  snapshot: GameSnapshot | undefined,
  room: RoomView | undefined,
  turnId: string | undefined,
  startsAt?: number | undefined
): MpGameTableView | undefined {
  if (!snapshot) return undefined;

  const viewerSeatIndex = snapshot.players.find(
    (player) => player.playerId === snapshot.viewerPlayerId
  )?.seatIndex ?? 0;

  const displayIdBySeat = new Map<number, string | undefined>();
  const avatarBySeat = new Map<number, string | undefined>();
  const publicKeyBySeat = new Map<number, PublicKey | undefined>();
  const titleBySeat = new Map<number, TitleId | undefined>();
  const rankBadgeBySeat = new Map<number, RankBadgeId | undefined>();
  const loadoutBySeat = new Map<number, PublicLoadout | undefined>();
  const hintsUsedBySeat = new Map<number, number | undefined>();
  const giftBySeat = new Map<number, SeatGift | undefined>();
  const hostSeats = new Set<number>();
  for (const seat of room?.seats ?? []) {
    displayIdBySeat.set(seat.index, seat.displayId);
    avatarBySeat.set(seat.index, seat.avatar);
    publicKeyBySeat.set(seat.index, seat.publicKey);
    titleBySeat.set(seat.index, seat.title);
    rankBadgeBySeat.set(seat.index, seat.rankBadge);
    loadoutBySeat.set(seat.index, seatLoadout(seat));
    hintsUsedBySeat.set(seat.index, seat.hintsUsed);
    giftBySeat.set(seat.index, seatGift.parse(seat.gift));
    if (seat.isHost) hostSeats.add(seat.index);
  }

  const seats = snapshot.players
    .map<MpTableSeat>((player) => ({
      gameSeatIndex: player.seatIndex,
      visualSeat: toVisualSeat(player.seatIndex, viewerSeatIndex),
      displayId: player.isAI ? undefined : displayIdBySeat.get(player.seatIndex),
      avatar: player.isAI ? undefined : avatarBySeat.get(player.seatIndex),
      publicKey: player.isAI ? undefined : publicKeyBySeat.get(player.seatIndex),
      title: player.isAI ? undefined : titleBySeat.get(player.seatIndex),
      rankBadge: player.isAI ? undefined : rankBadgeBySeat.get(player.seatIndex),
      loadout: loadoutBySeat.get(player.seatIndex),
      hintsUsed: player.isAI ? undefined : hintsUsedBySeat.get(player.seatIndex),
      gift: giftBySeat.get(player.seatIndex),
      isViewer: player.playerId === snapshot.viewerPlayerId,
      isAI: player.isAI,
      isHost: hostSeats.has(player.seatIndex),
      isActive: player.seatIndex === snapshot.currentPlayerIndex,
      isDealer: player.seatIndex === snapshot.dealerIndex,
      handCount: player.handCount,
      bid: player.bid,
      tricksWon: player.tricksWon,
      totalScore: player.totalScore,
      connectionState: player.connectionState,
      status: player.status
    }))
    .sort((a, b) => a.visualSeat - b.visualSeat);

  const mapTrick = (plays: GameSnapshot["currentTrick"]): MpTrickPlay[] =>
    plays.map((play) => {
      const player = snapshot.players[play.playerIndex];
      return {
        gameSeatIndex: play.playerIndex,
        visualSeat: toVisualSeat(play.playerIndex, viewerSeatIndex),
        displayId: player?.isAI ? undefined : displayIdBySeat.get(play.playerIndex),
        isAI: player?.isAI ?? false,
        tile: play.tile,
        declaredNumber: play.declaredNumber
      };
    });

  const trick = mapTrick(snapshot.currentTrick);
  const lastCompleted = snapshot.completedTricks[snapshot.completedTricks.length - 1];

  const currentPlayer = snapshot.players[snapshot.currentPlayerIndex];
  const isPlayablePhase = snapshot.phase === "bidding" || snapshot.phase === "playing";
  // Vārtejam pēc servera AUTORITATĪVĀ aktīvā turna (`snapshot.turnId`), nevis pēc
  // atsevišķi sekota `turnId`. Starp bota un cilvēka turnu ir sprauga, kur
  // `currentPlayerIndex` jau rāda cilvēku, bet servera turns vēl nav izveidots
  // (`snapshot.turnId === undefined`, jo `currentTurn` ir tukšs). Senāk klients tad
  // ieslēdza kauliņus pāragri → gājiens ar veco turnId → "turn_not_started"
  // noraidījums, lai gan bija likumīgs. (Kad turns aktīvs, sekotais `turnId` jau
  // sakrīt ar `snapshot.turnId`, tāpēc sūtītais turnId paliek pareizs.)
  const isViewerTurn =
    isPlayablePhase &&
    snapshot.turnId !== undefined &&
    currentPlayer?.playerId === snapshot.viewerPlayerId;
  const turnAction: MpTurnAction = !isViewerTurn
    ? "none"
    : snapshot.phase === "bidding"
      ? "bid"
      : "move";

  const standingsSeatOrder = gameEndStandingsSeatOrder(snapshot);

  return {
    phase: snapshot.phase,
    currentRound: snapshot.currentRound,
    totalRounds: snapshot.totalRounds,
    completedTrickCount: snapshot.completedTricks.length,
    seats,
    viewerSeat: seats.find((seat) => seat.isViewer),
    viewerHand: snapshot.hand,
    viewerValidTileKeys: turnAction === "move" ? viewerValidTileKeys(snapshot) : [],
    trick,
    lastCompletedTrick: lastCompleted ? mapTrick(lastCompleted) : undefined,
    lastTrickWinnerSeatIndex: snapshot.trickWinners[snapshot.trickWinners.length - 1],
    leadTile: snapshot.leadTile,
    requiredNumber: snapshot.requiredNumber,
    isTrumpLead: snapshot.isTrumpLead,
    isAceLead: snapshot.isAceLead,
    isViewerTurn,
    turnAction,
    deadlineAt: snapshot.deadlineAt,
    turnId,
    // Pre-game overlay balstās uz servera AUTORITATĪVO `snapshot.turnId` (tāpat kā
    // `isViewerTurn` augstāk), NEVIS uz lokāli sekoto `turnId`. Lokālais var būt
    // novecojis no iepriekšējās spēles (ROOM_LEFT to neatiestata), kas citādi
    // nomāktu atskaiti vienam cilvēkam, bet ne otram. Pirms-spēlē serveris vēl nav
    // atvēris turnu → `snapshot.turnId === undefined` → atskaite redzama VISIEM.
    preGameStartsAt: startsAt !== undefined && snapshot.turnId === undefined ? startsAt : undefined,
    winnerSeatIndex: standingsSeatOrder.length > 0 ? standingsSeatOrder[0] : undefined,
    standingsSeatOrder,
    pot: room?.pot ?? 0,
    revealed: snapshot.revealed,
    chargedTile: snapshot.chargedTile,
    eye: eyeOf(snapshot)
  };
}

/**
 * Derīgie kauliņi skatītāja gājienam — **tikai attēlošanai** (izcelšana/atspējošana).
 * Atspoguļo to pašu noteikumu pārbaudi, ko serveris (`canPlayTile`), bet NAV
 * autoritatīva: serveris joprojām validē un noraida nelegālu gājienu. Vadot
 * (tukšs triks) jebkurš kauliņš ir derīgs (skaitļa izvēli rāda dialogs).
 */
export type TrickRules = Pick<
  GameSnapshot,
  "phase" | "hand" | "currentTrick" | "leadTile" | "requiredNumber" | "isTrumpLead" | "isAceLead"
>;

export function viewerValidTileKeys(snapshot: TrickRules): readonly string[] {
  if (snapshot.phase !== "playing") return [];
  const hand = snapshot.hand;
  if (snapshot.currentTrick.length === 0) {
    return hand.map(tileKey);
  }
  // canPlayTile lasa tikai `player.hand`; minimāls objekts ir pietiekams un drošs.
  const viewer = { hand } as Player;
  const highestTrump = highestTrumpPriorityInTrick(snapshot.currentTrick);
  return hand
    .filter((tile) =>
      canPlayTile(viewer, tile, {
        leadTile: snapshot.leadTile,
        requiredNumber: snapshot.requiredNumber,
        isTrumpLead: snapshot.isTrumpLead,
        isAceLead: snapshot.isAceLead,
        highestTrumpPriorityInTrick: highestTrump
      })
    )
    .map(tileKey);
}

/** Augstākā (mazākā prioritāte = stiprākais) trumpja prioritāte trikā; core loģikas atspulgs. */
function highestTrumpPriorityInTrick(trick: GameSnapshot["currentTrick"]): number | undefined {
  let best: number | undefined;
  for (const play of trick) {
    if (isTrump(play.tile)) {
      const priority = trumpPriority(play.tile);
      if (best === undefined || priority < best) best = priority;
    }
  }
  return best;
}

/**
 * Gala rangs sēdvietu indeksos (1. vieta → pēdējā) ar AUTORITATĪVO core `getStandings`
 * (totalScore → bid → tricksWon → dīlera secība). Plāns adapteris snapshot→GameState,
 * lai NEDUBLĒTU tiebreaker loģiku klientā (vienīgais avots = core, tāpat kā serverī
 * izmaksai/statistikai). Snapshot `players` ir sēdvietu secībā (indekss === seatIndex),
 * tāpēc `id = seatIndex` un dīlera-rotācijas tiebreaker paliek korekts. Tukšs, ja nav `gameEnd`.
 */
function gameEndStandingsSeatOrder(snapshot: GameSnapshot): readonly number[] {
  if (snapshot.phase !== "gameEnd") return [];
  const adapter = {
    phase: snapshot.phase,
    dealerIndex: snapshot.dealerIndex,
    players: snapshot.players.map((player) => ({
      id: String(player.seatIndex),
      totalScore: player.totalScore,
      bid: player.bid,
      tricksWon: player.tricksWon
    }))
  } as unknown as GameState;
  return getStandings(adapter).map((id) => Number(id));
}
