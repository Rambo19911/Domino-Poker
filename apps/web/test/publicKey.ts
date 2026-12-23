import { parsePublicKey, type PublicKey } from "@domino-poker/shared";

/** The public key of a test's signed-in account, where only its shape matters. */
export const PUBLIC_KEY = parsePublicKey("0123456789abcdef0123456789abcdef")!;

/** The public key of a test's person: another one for each short name, the same every time. */
export const keyOf = (name: string): PublicKey =>
  parsePublicKey([...name].map((letter) => letter.charCodeAt(0).toString(16).padStart(2, "0")).join("").padEnd(32, "0").slice(0, 32))!;
