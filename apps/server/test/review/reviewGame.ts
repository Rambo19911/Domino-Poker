import { tileKey } from "@domino-poker/core";
import type { Seat } from "@domino-poker/core/classic";
import { tilesSeenBy, type MultiplayerGameState } from "@domino-poker/core/multiplayer";
import type { KeptOpening } from "@domino-poker/shared";
import { expect } from "vitest";

import { withSeatNames } from "../../src/review/seatNames.js";
import type { SequencedRoomEvent } from "../../src/rooms/RoomEngine.js";
import { MatchPersistence } from "../../src/storage/MatchPersistence.js";
import type { MatchStartedRecord, StoragePort } from "../../src/storage/StoragePort.js";
import type { LightningOwners } from "../../src/store/lightning.js";
import { publicKeyOf } from "../cup/keys.js";
import { FOUR } from "../cup/tableWorld.js";
import { ROOM_SEED, RoomWorld } from "../lightning/wholeGames.js";

/** What the table calls the four accounts: no part of any id. */
export const NAMES = { ann: "Zuzu", ben: "Omer", cid: "Hugo", dan: "Kim" } as const;
type Who = keyof typeof NAMES;

export interface PlayedGame {
  readonly match: MatchStartedRecord;
  readonly events: readonly SequencedRoomEvent[];
  /** By seat: the game as it was each time the person there chose a tile. */
  readonly chosen: readonly (readonly MultiplayerGameState[])[];
  /** What was opened with Crystal Eye, as the rooms told it to be kept. */
  readonly openings: readonly KeptOpening[];
}

export interface Owners {
  readonly lightning?: LightningOwners;
  /** Who has Crystal Eye, and with which team. They open a tile as they bid in odd rounds, and with their second tile in even ones. */
  readonly eye?: Readonly<Partial<Record<Who, string>>>;
}

/**
 * A whole game of four accounts behind the real gateway: `dan` never moves, so the clock moves for
 * them, and `cid` leaves in the second round, so a bot plays on in their seat.
 */
export async function playGame(numberOfRounds: number, { lightning, eye = {} }: Owners = {}): Promise<PlayedGame> {
  const world = new RoomWorld({ ...(lightning === undefined ? {} : { owners: lightning }), eye: async () => new Map(Object.entries(eye)) });
  const openings: KeptOpening[] = [];
  (world.rooms as unknown as { onEyeOpened: (matchId: string, opening: KeptOpening) => void }).onEyeOpened = (matchId, opening) => {
    expect(matchId).toBe(world.roomId);
    openings.push(opening);
  };
  const people = new Map<Who, Awaited<ReturnType<RoomWorld["connect"]>>>();
  for (const who of FOUR) people.set(who, await world.connect(who));
  const players = [...people.values()];
  await world.seat(players, numberOfRounds);
  await world.start(players[0]!);

  const chosen: MultiplayerGameState[][] = [[], [], [], []];
  const { roomId } = world;
  for (let state = world.state(); state !== undefined; state = world.state()) {
    if (state.coreState.currentRound === 2 && people.has("cid")) {
      world.say(people.get("cid")!, { type: "LEAVE_ROOM" });
      people.delete("cid");
      continue;
    }
    const movers = [...people].filter(([who]) => who !== "dan");
    const turn = state.currentTurn;
    const seat = FOUR.findIndex((who, index) => turn?.playerId === String(index + 1) && movers.some(([mover]) => mover === who));
    if (seat >= 0 && FOUR[seat]! in eye) pressEye(world, people.get(FOUR[seat] as Who)!, seat as Seat);
    if (turn?.phase === "playing" && seat >= 0) chosen[seat]!.push(world.state()!);
    world.step(movers.map(([, player]) => player));
  }
  const started = world.started.find((match) => match.matchId === roomId)!;
  const match = withSeatNames(started, (clientId) => NAMES[clientId.replace("device-", "") as Who]);
  return { match, events: world.events, chosen, openings };
}

function pressEye(world: RoomWorld, player: Awaited<ReturnType<RoomWorld["connect"]>>, seat: Seat): void {
  const { currentTurn, coreState } = world.state()!;
  const { currentRound, completedTricks } = coreState;
  const isTime = currentRound % 2 === 1 ? currentTurn!.phase === "bidding" : completedTricks.length === 1;
  if (isTime) world.say(player, { type: "OPEN_EYE", roomId: world.roomId, turnId: currentTurn!.turnId, requestId: `eye-${currentRound}-${seat}`, seat: (seat + 1) % 4, back: 2 });
}

/** Writes the game down as the server does: nobody waits for it. */
export function persist(storage: StoragePort, { match, events, openings = [] }: Pick<PlayedGame, "match" | "events"> & Partial<Pick<PlayedGame, "openings">>): void {
  const persistence = new MatchPersistence({ storage, clock: () => 5_000 });
  persistence.matchStarted(match);
  for (const opening of openings) persistence.eyeOpened(match.matchId, opening);
  persistence.events(events);
}

/** What no answer may hold any part of: the seeds, and what else but a name tells who somebody is. */
export const SECRETS = [ROOM_SEED, ":lightning", ":eye", ...FOUR.flatMap((who) => [`"${who}"`, `device-${who}`, publicKeyOf(who)])];

/** The tiles in other hands that the player at `seat` could not see. */
export function hiddenFrom(seat: number, state: MultiplayerGameState): string[] {
  const { coreState, lightning } = state;
  const shown = new Set([...(lightning?.revealed ?? []), ...tilesSeenBy(state, seat as Seat)].map(({ tile }) => tileKey(tile)));
  return coreState.players.flatMap(({ hand }, other) => (other === seat ? [] : hand.map(tileKey).filter((tile) => !shown.has(tile))));
}

/** Every tile face in the JSON of a value, whichever way round it is written. */
export const tilesIn = (value: unknown): string[] =>
  [...JSON.stringify(value).matchAll(/"side1":(\d),"side2":(\d)/g)].map(([, side1, side2]) => tileKey({ side1: Number(side1), side2: Number(side2) }));
