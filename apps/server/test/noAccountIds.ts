import { expect } from "vitest";

/** Something sent to somebody, as its text. `what` says what it was and to whom, for the one who reads a failure. */
export interface SentText {
  readonly what: string;
  readonly text: string;
}

/**
 * The trap: no account id anywhere in what was sent. It reads the whole text, not
 * the fields a test knows of, so a field added later cannot slip by. The ids must
 * not be part of a name or a key of the test's own.
 */
export function expectNoAccountIds(sent: readonly SentText[], ids: readonly string[]): void {
  expect(ids.length).toBeGreaterThan(0);
  expect(sent.length).toBeGreaterThan(0);
  expect([...new Set(sent.filter(({ text }) => ids.some((id) => text.includes(id))).map(({ what }) => what))]).toEqual([]);
}

/** The frames a connection was sent, but for `WELCOME`: that one tells an account its own id. */
export const framesTo = (who: string, frames: readonly string[]): SentText[] =>
  frames.map((text) => ({ what: `${(JSON.parse(text) as { type: string }).type} to ${who}`, text })).filter(({ what }) => !what.startsWith("WELCOME "));
