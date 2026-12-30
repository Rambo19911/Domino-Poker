/**
 * Everything random in a cup comes from one `MasterSeed` through HMAC-SHA256.
 *
 * The seed is published after the cup, so anyone can recompute the draw, the
 * deals and the tie-breaks with a standard tool:
 *
 *   HMAC-SHA256(key = seed bytes, message = UTF-8 of the fields joined by "|")
 *
 * shown as 64 lowercase hex characters. The messages of the draw and the ties:
 *
 *   draw|<stage>|<public key>            stages count from 0
 *   tie|<stage>|<table>|<public key>     tables count from 1
 *
 * The public key is the player's 32 lowercase hex digits, which anyone may know.
 * Cups drawn by release 8.6 and before have the account's id in its place, and
 * nothing else differs: redo those with the id.
 *
 * The numbers are plain decimals and a key has no "|", so two different inputs
 * can never give the same message.
 *
 * Runs in the browser too: no `node:crypto`. SHA-256 is the game's own
 * (`packages/core`), the same one that shuffles the tiles.
 */
import { sha256 } from "@domino-poker/core/multiplayer";

import type { PublicKey } from "../avatarCatalog.js";

/** The cup's 32 random bytes. */
export type MasterSeed = Uint8Array;

declare const derived: unique symbol;
type Derived<Name extends string> = string & { readonly [derived]: Name };

/** Orders the players of a stage for the draw; smallest first. */
export type DrawKey = Derived<"DrawKey">;
/** Last step of every ranking; smallest wins. */
export type TieKey = Derived<"TieKey">;
/** Seed for the game's deal generator (`createDealRng`). */
export type DealSeed = Derived<"DealSeed">;
/** Seed for the order of the backs (`EyeState` of the game). */
export type EyeSeed = Derived<"EyeSeed">;

const BLOCK_BYTES = 64;
const INNER_PAD = 0x36;
const OUTER_PAD = 0x5c;

/** HMAC-SHA256 (RFC 2104), proven against RFC 4231 and `node:crypto` in tests. */
export function hmacSha256(key: Uint8Array, message: Uint8Array): Uint8Array {
  const block = new Uint8Array(BLOCK_BYTES);
  block.set(key.length > BLOCK_BYTES ? sha256(key) : key);
  const inner = sha256(joined(masked(block, INNER_PAD), message));
  return sha256(joined(masked(block, OUTER_PAD), inner));
}

/**
 * `SeedCommitment`: SHA-256 of the seed's bytes, 64 lowercase hex characters.
 * Published when check-in opens; the seed itself only after the cup, so anyone
 * can check that the seed was not changed once the field was known.
 */
export function seedCommitment(seed: MasterSeed): string {
  return hex(sha256(seed));
}

export function drawKey(seed: MasterSeed, stage: number, publicKey: PublicKey): DrawKey {
  return derive(seed, ["draw", stage, publicKey]);
}

export function tieKey(seed: MasterSeed, stage: number, tableNo: number, publicKey: PublicKey): TieKey {
  return derive(seed, ["tie", stage, tableNo, publicKey]);
}

/** `dealAttempt` grows when a round is dealt again after a crash. */
export function dealSeed(
  seed: MasterSeed,
  stage: number,
  tableNo: number,
  round: number,
  dealAttempt: number
): DealSeed {
  return derive(seed, ["deal", stage, tableNo, round, dealAttempt]);
}

/**
 * The seat that deals round 1 at a table (the next seat bids first): the first
 * byte of the HMAC, modulo 4. The deal attempt is not in it, so a round dealt
 * again after a crash changes the tiles and not who deals. From round 2 on the
 * game's own rule names the dealer.
 */
export function firstDealer(seed: MasterSeed, stage: number, tableNo: number): 0 | 1 | 2 | 3 {
  return (mac(seed, ["dealer", stage, tableNo])[0]! % 4) as 0 | 1 | 2 | 3;
}

/**
 * What Lightning at a table draws from. It is the cup's seed itself, written out,
 * so it is as secret until the cup is over. The deal attempt is not in it: who is
 * charged in which round stays the same when a round is dealt again after a crash.
 */
export function lightningSeed(seed: MasterSeed, stage: number, tableNo: number): string {
  return `${hex(seed)}:${stage}:${tableNo}:lightning`;
}

/**
 * What says which tile lies under which back at a table (Crystal Eye). As secret as
 * a deal's seed. The deal attempt is in it: a round dealt again after a crash has
 * another order, so a back that was opened before tells nothing of the new tiles.
 */
export function eyeSeed(seed: MasterSeed, stage: number, tableNo: number, dealAttempt: number): EyeSeed {
  return derive(seed, ["eye", stage, tableNo, dealAttempt]);
}

function derive<Key extends string>(seed: MasterSeed, fields: readonly (string | number)[]): Key {
  return hex(mac(seed, fields)) as Key;
}

function mac(seed: MasterSeed, fields: readonly (string | number)[]): Uint8Array {
  return hmacSha256(seed, new TextEncoder().encode(fields.join("|")));
}

function masked(block: Uint8Array, pad: number): Uint8Array {
  return block.map((byte) => byte ^ pad);
}

function joined(head: Uint8Array, tail: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(head.length + tail.length);
  bytes.set(head);
  bytes.set(tail, head.length);
  return bytes;
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
