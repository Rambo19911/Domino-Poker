import { randomInt } from "node:crypto";

/**
 * The headers of somebody at an address of their own: the server lets one address register
 * five an hour, and all the specs of a run together make more. The server under test believes
 * the header, as it does behind a proxy (`TRUST_PROXY` in playwright.config.ts).
 */
export const newcomer = (): { readonly "x-forwarded-for": string } => ({ "x-forwarded-for": `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}` });
