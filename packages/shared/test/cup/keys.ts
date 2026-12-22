/// <reference types="node" />
import { createHash } from "node:crypto";

import { parsePublicKey, type PublicKey } from "../../src/avatarCatalog.js";
import type { KeyedPlayer } from "../../src/cup/draw.js";

/** The public key of a test's account: always the same for the same id, and the id is not in it. */
export const keyOf = (userId: string): PublicKey => parsePublicKey(createHash("sha256").update(`key of ${userId}`).digest("hex").slice(0, 32))!;

export const keyed = (userIds: readonly string[]): KeyedPlayer[] => userIds.map((userId) => ({ userId, publicKey: keyOf(userId) }));
