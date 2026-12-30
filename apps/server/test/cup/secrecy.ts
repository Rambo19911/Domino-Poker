import { cup } from "@domino-poker/shared";
import { expect } from "vitest";

import type { CupTableInput } from "../../src/cup/CupTableHost.js";
import type { NetWorld } from "./netWorld.js";
import { expectedDeal, hex, tilesIn, type Tile } from "./tableWorld.js";

/**
 * The check of what nobody may be sent: a tile another seat still holds, the
 * cup's seed, a deal's seed, a tie key. It looks at a frame as it was sent and
 * at what the deals were: the deals are recomputed from the seed, as the server
 * made them, and never read from a frame. `cupTableSecrecy.test.ts` proves the
 * check itself, by frames that must fail it.
 */

/** A tile as a name that does not depend on which side is written first. */
export const nameOf = (tile: Tile): string => [tile.side1, tile.side2].sort().join("-");
export const namesIn = (value: unknown): string[] => tilesIn(value).map((name) => name.split("-").sort().join("-"));

/** A value derived from the seed, as it is written everywhere: 64 hex digits. */
const DERIVED = /^[0-9a-f]{64}$/u;
/** A frame without such a run of digits holds no derived value, whichever table it is of. */
const HEX_RUN = /[0-9a-f]{64}/u;

interface Secrets {
  /** The seed itself, in every way it could be written into JSON. */
  readonly seed: readonly string[];
  /** The seeds of the table's deals and of its backs, and its tie keys. */
  readonly derived: readonly string[];
}

const secrets = new WeakMap<CupTableInput, Secrets>();

/** Everything a table is dealt from and ranked by. Worked out once for a table: a cup is tens of thousands of frames. */
function secretsOf(input: CupTableInput): Secrets {
  const known = secrets.get(input);
  if (known !== undefined) {
    return known;
  }
  const { stage, tableNo, seats } = input.table;
  const seed = Buffer.from(input.masterSeed);
  const dealSeeds = Array.from({ length: input.rounds }, (_, index) => index + 1).flatMap((round) =>
    Array.from({ length: input.dealAttempt + 2 }, (_, attempt) => cup.dealSeed(input.masterSeed, stage, tableNo, round, attempt))
  );
  const tieKeys = seats.flatMap((seat) => (seat.kind === "user" ? [cup.tieKey(input.masterSeed, stage, tableNo, input.publicKeys[seat.userId]!)] : []));
  const eyeSeeds = Array.from({ length: input.dealAttempt + 2 }, (_, attempt) => cup.eyeSeed(input.masterSeed, stage, tableNo, attempt));
  const derived = [hex(input.masterSeed), ...dealSeeds, ...tieKeys, ...eyeSeeds];
  for (const value of derived) {
    // The short cut in `hiddenFrom` rests on this.
    expect(value).toMatch(DERIVED);
  }
  const found: Secrets = {
    seed: [hex(input.masterSeed).toUpperCase(), seed.toString("base64"), seed.toString("base64url"), Array.from(input.masterSeed).join(","), JSON.stringify(input.masterSeed).slice(1, -1)],
    derived
  };
  secrets.set(input, found);
  return found;
}

/**
 * Checks one frame as it was sent. Returns how many tiles were hidden from the
 * connection it was sent to at that instant, so a test can prove it looked
 * while there was something to hide.
 */
export function hiddenFrom(to: { readonly userId: string | undefined }, payload: string, tables: readonly CupTableInput[]): number {
  const hasHexRun = HEX_RUN.test(payload);
  for (const table of tables) {
    const { seed, derived } = secretsOf(table);
    for (const secret of hasHexRun ? [...seed, ...derived] : seed) {
      expect(payload.includes(secret), "a frame holds a seed, a deal's seed or a tie key").toBe(false);
    }
  }
  const frame = JSON.parse(payload) as { readonly type: string };
  if (frame.type === "CUP_TABLE_PUBLIC") {
    return hiddenFromWatcher(to, frame, tables);
  }
  if (frame.type !== "CUP_TABLE") {
    expect(namesIn(frame), `a ${frame.type} frame holds a tile`).toEqual([]);
    if (frame.type.startsWith(cup.CUP_MESSAGE_PREFIX)) {
      expect(cup.tableServerMessageSchema.parse(frame)).toEqual(frame);
    }
    return 0;
  }
  const message = cup.tableServerMessageSchema.parse(frame) as cup.SeatTableMessage;
  expect(message, "a table message carries a field its schema does not name").toEqual(frame);
  const { view } = message;
  // The table as it was last opened before the frame was sent.
  const input = tables
    .filter((table) => table.cupId === view.cupId && table.table.stage === view.stage && table.table.tableNo === view.tableNo)
    .at(-1);
  const mine = input?.table.seats.find((seat) => seat.kind === "user" && seat.userId === to.userId);
  if (input === undefined || mine === undefined) {
    throw new Error(`A table message was sent to ${String(to.userId)}, who has no seat at it.`);
  }
  expect(view.you.seat).toBe(mine.seat);
  const shown = new Set(namesIn(frame));
  if (view.moment.kind === "countdown") {
    // Round 1 is dealt, and until the start nobody is shown a tile of it, their own included.
    expect([...shown]).toEqual([]);
    return 28;
  }
  const deal = expectedDeal(input, view.game.currentRound).map(nameOf);
  const dealtTo = (seat: number): string[] => deal.slice(seat * 7, seat * 7 + 7);
  const tricks = [...view.game.completedTricks.flat(), ...view.game.currentTrick];
  for (const played of tricks) {
    expect(dealtTo(played.playerIndex), "a tile was played by a seat it was not dealt to").toContain(nameOf(played.tile));
  }
  const played = new Set(tricks.map((entry) => nameOf(entry.tile)));
  expect(played.size).toBe(tricks.length);
  const heldBy = (seat: number): string[] => dealtTo(seat).filter((tile) => !played.has(tile));

  // The connection's own seat: exactly what it was dealt and has not played, and a charged tile only out of that.
  expect(view.you.hand.map(nameOf).sort()).toEqual(heldBy(mine.seat).sort());
  if (view.you.chargedTile !== undefined) {
    expect(input.lightningSeats).toContain(mine.seat);
    expect(heldBy(mine.seat)).toContain(nameOf(view.you.chargedTile));
  }
  const faceUp = faceUpAt(input, view, heldBy);
  const opened = openedFor(input, view, mine.seat, heldBy);
  let hidden = 0;
  for (const seat of [0, 1, 2, 3].filter((other) => other !== mine.seat)) {
    expect(view.seats[seat]!.handCount).toBe(heldBy(seat).length);
    const concealed = heldBy(seat).filter((tile) => !faceUp.includes(tile) && !opened.includes(tile));
    expect(concealed.filter((tile) => shown.has(tile)), `a tile seat ${seat} still holds, sent to seat ${mine.seat}`).toEqual([]);
    hidden += concealed.length;
  }
  return hidden;
}

/**
 * The tiles Lightning turned up, as the view says: never more than one for each
 * owner, so none at a table without any, and each still in the hand it names.
 */
function faceUpAt(input: CupTableInput, view: Pick<cup.PublicTableView, "game">, heldBy: (seat: number) => string[]): string[] {
  const revealed = view.game.revealed ?? [];
  expect(revealed.length).toBeLessThanOrEqual(input.lightningSeats?.length ?? 0);
  return revealed.map(({ seat, tile }) => {
    expect(heldBy(seat)).toContain(nameOf(tile));
    return nameOf(tile);
  });
}

/**
 * The tiles of others the seat has open with Crystal Eye, as its own part says it:
 * never more than one for each player of its team, so none for a seat without it,
 * and each in the hand it names. Of its own hand it is told which were seen, as
 * many as everybody is told. Who opened what is not in a frame, so whether a tile
 * is this team's is for the test to say that made the presses (`cupTableEye.test.ts`).
 */
function openedFor(input: CupTableInput, { you, game }: Pick<cup.SeatTableView, "you" | "game">, mine: cup.SeatNo, heldBy: (seat: number) => string[]): string[] {
  const teams = input.eyeTeams ?? [null, null, null, null];
  const team = teams[mine];
  const { eyeTiles = [], ownEyed = [] } = you;
  expect(you.ownEye !== undefined, "only a seat with the Eye is told how it stands").toBe(team !== null);
  expect(eyeTiles.length).toBeLessThanOrEqual(team === null ? 0 : teams.filter((other) => other === team).length);
  expect(ownEyed).toHaveLength(game.eyed?.[mine] ?? 0);
  expect(heldBy(mine)).toEqual(expect.arrayContaining(ownEyed.map(nameOf)));
  return eyeTiles.map(({ seat, tile }) => {
    expect(seat).not.toBe(mine);
    expect(heldBy(seat)).toContain(nameOf(tile));
    return nameOf(tile);
  });
}

/** The table a view is of, as it was last opened before the frame was sent. */
const inputOfView = (view: cup.TableKey, tables: readonly CupTableInput[]): CupTableInput | undefined =>
  tables.filter((table) => table.cupId === view.cupId && table.table.stage === view.stage && table.table.tableNo === view.tableNo).at(-1);

/**
 * Checks one public table message as it was sent to a connection that watches:
 * it may show no tile that any of the four seats still holds. Returns how many
 * tiles that was.
 */
function hiddenFromWatcher(to: { readonly userId: string | undefined }, frame: unknown, tables: readonly CupTableInput[]): number {
  const message = cup.tableServerMessageSchema.parse(frame) as cup.PublicTableMessage;
  expect(message, "a public table message carries a field its schema does not name").toEqual(frame);
  const { view } = message;
  expect(Object.keys(view), "a public view has a viewer's part").not.toContain("you");
  const input = inputOfView(view, tables);
  if (input === undefined || to.userId === undefined) {
    throw new Error(`A public table message of a table that is not open, or to a guest, was sent to ${String(to.userId)}.`);
  }
  if (input.table.seats.some((seat) => seat.kind === "user" && seat.userId === to.userId)) {
    throw new Error(`A public table message was sent to ${to.userId}, who has a seat at the table.`);
  }
  const shown = new Set(namesIn(frame));
  if (view.moment.kind === "countdown") {
    expect([...shown]).toEqual([]);
    expect(view.seats.map((seat) => seat.handCount)).toEqual([0, 0, 0, 0]);
    return 28;
  }
  const deal = expectedDeal(input, view.game.currentRound).map(nameOf);
  const dealtTo = (seat: number): string[] => deal.slice(seat * 7, seat * 7 + 7);
  const tricks = [...view.game.completedTricks.flat(), ...view.game.currentTrick];
  for (const played of tricks) {
    expect(dealtTo(played.playerIndex), "a tile was played by a seat it was not dealt to").toContain(nameOf(played.tile));
  }
  const played = new Set(tricks.map((entry) => nameOf(entry.tile)));
  expect(played.size).toBe(tricks.length);
  const heldBy = (seat: number): string[] => dealtTo(seat).filter((tile) => !played.has(tile));
  const faceUp = faceUpAt(input, view, heldBy);
  let hidden = 0;
  for (const seat of [0, 1, 2, 3]) {
    const concealed = heldBy(seat).filter((tile) => !faceUp.includes(tile));
    expect(view.seats[seat]!.handCount).toBe(heldBy(seat).length);
    expect(concealed.filter((tile) => shown.has(tile)), `a tile seat ${seat} still holds, sent to a watcher`).toEqual([]);
    hidden += concealed.length;
  }
  // All that is shown has been played or lies face up: there is no other tile in the message.
  expect([...shown].filter((tile) => !played.has(tile) && !faceUp.includes(tile)), "a tile that was not played, sent to a watcher").toEqual([]);
  return hidden;
}

export interface Looked {
  /** Frames checked, and how many of them were sent while tiles were hidden from their connection. */
  readonly frames: number;
  readonly withHiddenTiles: number;
  readonly connections: number;
  /** How many of those were public table messages, sent to a connection that watches. */
  readonly toWatchers: number;
}

/** Checks every frame the world sent to anyone. */
export function lookAtEverything(world: NetWorld): Looked {
  let withHiddenTiles = 0;
  let toWatchers = 0;
  for (const sent of world.sent) {
    if (hiddenFrom(sent.to, sent.payload, world.inputs.slice(0, sent.tablesThen)) > 0) {
      withHiddenTiles += 1;
      toWatchers += sent.payload.startsWith('{"type":"CUP_TABLE_PUBLIC"') ? 1 : 0;
    }
  }
  // Nothing failed on the way: a failure inside a table is caught there and only logged.
  expect(world.logged).toEqual([]);
  return { frames: world.sent.length, withHiddenTiles, connections: new Set(world.sent.map((sent) => sent.to)).size, toWatchers };
}
