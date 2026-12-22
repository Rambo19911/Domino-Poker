import { createHash } from "node:crypto";

import { parsePublicKey, type cup, type PublicKey } from "@domino-poker/shared";

/** The public key the accounts of these worlds have: always the same for the same id, so a test's draws come out the same every time. */
export const publicKeyOf = (userId: string): PublicKey => parsePublicKey(createHash("sha256").update(`key of ${userId}`).digest("hex").slice(0, 32))!;

export const keyedPlayers = (userIds: readonly string[]): cup.KeyedPlayer[] => userIds.map((userId) => ({ userId, publicKey: publicKeyOf(userId) }));

/** `CupTableInput.publicKeys` for these people. */
export const publicKeysOf = (userIds: readonly string[]): Record<string, PublicKey> => Object.fromEntries(userIds.map((userId) => [userId, publicKeyOf(userId)]));
