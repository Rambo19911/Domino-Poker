import { parsePublicKey } from "@domino-poker/shared";

/** The public key of a test's signed-in account, where only its shape matters. */
export const PUBLIC_KEY = parsePublicKey("0123456789abcdef0123456789abcdef")!;
