import type { Seat } from "@domino-poker/core/classic";
import { classic } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { FOUR } from "../cup/tableWorld.js";
import { owning, playClassicRoom, type Sent, type Tile } from "./wholeGames.js";

/** What happened at a table, as every page that is open knows it, also one from before Lightning. */
const KNOWN_EVENTS = ["ROUND_STARTED", "PLAYED", "PASSED", "ROUND_ENDED", "MATCH_ENDED"];

type EventFrame = Extract<classic.ClassicServerMessage, { readonly type: "CLASSIC_EVENT" }>;

const eventFrames = (sent: readonly Sent[]): EventFrame[] =>
  sent.map(({ payload }) => JSON.parse(payload) as EventFrame).filter(({ type }) => type === "CLASSIC_EVENT");

const faceUp = ({ table: { phase } }: EventFrame): readonly { readonly seat: Seat; readonly tile: Tile }[] => (phase.kind === "playing" ? (phase.revealed ?? []) : []);

describe("a strike in Classic, as a page is told of it", () => {
  it("no event says it, so no page refuses a frame; the tile is new in `revealed` in the frame of the play that turned it up", async () => {
    const { sent } = await playClassicRoom({ owners: owning(...FOUR) });

    // The schema drops a field it does not know and refuses an event it does not know: every frame comes out of it as it went in.
    for (const { payload } of sent.filter((one) => one.payload.startsWith(`{"type":"${classic.CLASSIC_MESSAGE_PREFIX}`))) {
      expect(classic.classicServerMessageSchema.parse(JSON.parse(payload))).toEqual(JSON.parse(payload));
    }
    expect([...new Set(eventFrames(sent).flatMap(({ events }) => events.map(({ type }) => type)))].filter((type) => !KNOWN_EVENTS.includes(type))).toEqual([]);

    for (const receiver of [0, 1, 2, 3, null] as const) {
      const own = sent.filter(({ seat, payload }) => seat === receiver && payload.startsWith('{"type":"CLASSIC_EVENT"'));
      let shown = 0;
      own.slice(1).forEach((one, index) => {
        const before = own[index]!;
        const [frame, last] = [eventFrames([one])[0]!, eventFrames([before])[0]!];
        const played = frame.events.filter((event) => event.type === "PLAYED");
        const struck = played.some((play) => play.type === "PLAYED" && JSON.stringify(before.truth.charged[play.seat]) === JSON.stringify(play.tile));
        const fresh = faceUp(frame).filter(({ tile }) => !faceUp(last).some((old) => old.tile.side1 === tile.side1 && old.tile.side2 === tile.side2));

        expect(played.length).toBeLessThanOrEqual(1);
        // The play that ends the round opens every hand: there is nothing left to turn up in its frame.
        if (frame.table.phase.kind === "playing" && !frame.events.some((event) => event.type === "ROUND_STARTED")) {
          expect(fresh).toHaveLength(struck ? 1 : 0);
        }
        shown += fresh.length;
      });
      expect(shown, `strikes shown to ${receiver}`).toBeGreaterThanOrEqual(2);
    }
  });
});
