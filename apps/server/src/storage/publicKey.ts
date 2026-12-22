import { randomBytes } from "node:crypto";

import { parsePublicKey, type PublicKey } from "@domino-poker/shared";

/** A new account's public key: 128 random bits, nothing of the account in it. */
export function newPublicKey(): PublicKey {
  return storedPublicKey(randomBytes(16).toString("hex"));
}

/** A key as the database has it. Only this server writes the column, so anything else there is a fault. */
export function storedPublicKey(text: string): PublicKey {
  const key = parsePublicKey(text);
  if (key === null) {
    throw new Error("users.public_key holds something that is not a public key.");
  }
  return key;
}
