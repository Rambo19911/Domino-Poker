import { describe, expect, it } from "vitest";

import type { Frame } from "./tables.js";
import { itPlaysFiftyGamesTwice, listenToTheLog, playTwice, Seen, type Leak, type Pressed } from "./twins.js";

/**
 * Nobody but who opened a tile with Crystal Eye, and their mates, learns which it is, and nobody is told who has the Eye.
 * The table of the cup is in `cupSecrecy.test.ts`: the two are long, and so they run side by side.
 */

listenToTheLog();

describe("a room with Crystal Eye is, for whoever may not know of it, the same room without it", () => {
  itPlaysFiftyGamesTwice("room");
});

describe("the comparison notices", () => {
  /** In this game Ann and Cid are of one team and Ben of another; Dan plays without the Eye, and is told of no tile. */
  const GAME = 5;
  const STRANGER = "dan";

  const inViews =
    (change: (payload: string, pressed: Pressed) => string): NonNullable<Leak["sent"]> =>
    (name, frames, pressed) =>
      name === STRANGER && pressed !== undefined ? frames.map((frame) => ({ ...frame, payload: change(frame.payload, pressed) })) : frames;
  const more =
    (field: (pressed: Pressed) => string): NonNullable<Leak["sent"]> =>
    inViews((payload, pressed) => payload.replace('"eyed":', `${field(pressed)},"eyed":`));
  const atPress =
    (change: (frames: readonly Frame[]) => readonly Frame[]): NonNullable<Leak["sent"]> =>
    (name, frames, pressed) =>
      name === STRANGER && pressed !== undefined ? change(frames) : frames;

  const TOLD = /what dan is told of the Eye/u;
  const SENT = /what dan is sent/u;
  it.each<[string, RegExp, Leak]>([
    ["the opened tile in the view of everybody", SENT, { sent: more(({ tile }) => `"eyedTiles":[${JSON.stringify(tile)}]`) }],
    ["the tile in the place where a mate finds it", TOLD, { sent: more(({ target, tile }) => `"eyeTiles":[${JSON.stringify({ seat: target, tile })}]`) }],
    ["the tile in words, where no tile belongs", SENT, { sent: inViews((payload, { tile }) => payload.replace('"room-1"', `"room-1 ${tile.side1}${tile.side2}"`)) }],
    ["who opened it", SENT, { sent: more(({ by }) => `"eyedBy":"${by}"`) }],
    ["how the Eye of another stands", TOLD, { sent: more(() => `"ownEye":"waiting"`) }],
    ["a count that is not that of the open tiles", TOLD, { sent: inViews((payload) => payload.replace(/"eyed":\[/u, '"eyed":[1')) }],
    ["a number that jumps", SENT, { sent: inViews((payload) => payload.replace(/"seq":(\d+)/u, (_all, seq: string) => `"seq":${Number(seq) + 1}`)) }],
    ["a frame that is longer by a blank", /as JSON writes it/u, { sent: inViews((payload) => `${payload} `) }],
    ["one frame more", SENT, { sent: atPress((frames) => [...frames, ...frames]) }],
    ["one frame less", SENT, { sent: atPress(() => []) }],
    ["a frame that comes a moment later", SENT, { sent: atPress((frames) => frames.map((frame) => ({ ...frame, at: frame.at + 1 }))) }],
    ["frames in another order", SENT, { sent: (name, frames) => (name === STRANGER ? [...frames].reverse() : frames) }],
    ["the Eye in a frame that is no view, before anybody presses", SENT, { sent: (name, frames) => (name === STRANGER ? frames.map((frame) => ({ ...frame, payload: frame.payload.replace('"type":"GAME_STARTING"', '"type":"GAME_STARTING","eye":true') })) : frames) }],
    ["a line in the log", /what is logged/u, { logged: (lines, pressed) => (pressed === undefined ? lines : [...lines, `OPEN_EYE p=${pressed.by}`]) }],
    ["a word in what is stored", /what is stored/u, { stored: (text) => text.replace('"BID_ACCEPTED"', '"BID_ACCEPTED","eye":true') }]
  ])("%s", async (_what, found, leak) => {
    await expect(playTwice("room", GAME, new Seen(), leak)).rejects.toThrow(found);
  });
});
