import { expect, test, type Page } from "@playwright/test";

import { seatFrame, seatsOf } from "../../apps/web/test/cup/table/messages";
import { CUP_RUN, CUP_RUN_NOTE, mockCup, STATES } from "./cup-mocks";
import { serverPort } from "./ports";

// A challenge table on a phone: the note in the table's centre ("Round 1 of 7 is over",
// "Dealing round 2 of 7") sits between the two side seats and covers neither of them.

test.use({ locale: "lv-LV", contextOptions: { reducedMotion: "reduce" } });
test.skip(!CUP_RUN, CUP_RUN_NOTE);

const SERVER_NOW = 1_000_000;
const playing = { phase: "playing" as const, currentPlayerIndex: 2, trickLeaderIndex: 2 };
const bids = seatsOf({ 0: { bid: 2 }, 1: { bid: 1 }, 2: { bid: 3 }, 3: { bid: 0 } });

const MOMENTS = {
  "a round's end": seatFrame({ serverNow: SERVER_NOW, moment: { kind: "round_result", round: 1, until: SERVER_NOW + 30_000 }, seats: bids, game: { ...playing, currentRound: 1 } }),
  "a deal": seatFrame({ serverNow: SERVER_NOW, moment: { kind: "dealing", until: SERVER_NOW + 30_000 }, game: { currentRound: 2 } })
};

/** The game server's socket for a cup table: welcomes, then sends the table's frame. */
async function mockTable(page: Page, frame: object): Promise<void> {
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) => {
      const send = (message: object) => ws.send(JSON.stringify(message));
      ws.onMessage((data) => {
        const message = JSON.parse(String(data)) as { type: string; [key: string]: unknown };
        if (message.type === "HELLO") {
          send({ type: "WELCOME", sessionId: "e2e", playerId: "e2e", displayId: "#1", reconnectToken: "e2e", serverNow: Date.now() });
          send(frame);
        } else if (message.type === "PING") {
          send({ type: "PONG", clientTime: message.clientTime, serverNow: Date.now() });
        } else if (message.type === "CUP_SUBSCRIBE") {
          for (const topic of message.topics as string[]) send({ type: "CUP_SNAPSHOT", v: 1, now: Date.now(), topic, data: null });
        }
      });
    }
  );
}

for (const size of [{ width: 390, height: 844 }, { width: 360, height: 740 }]) {
  for (const [moment, frame] of Object.entries(MOMENTS)) {
    test(`at ${moment}, on a ${size.width} px phone, the centre note covers neither side seat`, async ({ page }) => {
      await page.setViewportSize(size);
      // Latvian: its notes are among the longest the game writes there.
      await page.addInitScript(() => localStorage.setItem("domino-poker-locale", "lv"));
      await mockCup(page, STATES.playing);
      await mockTable(page, frame);
      await page.goto("/");
      // The table draws its desktop layout first and, a frame later, once it knows it is on
      // a phone (useIsPhonePortrait starts false), throws it away and draws the phone's. The
      // note measured is the phone's: the desktop one may be gone before it is measured.
      const note = page.locator(".cupTableLayer[data-phone] .cupTableCenterCard");
      await expect(note).toBeVisible({ timeout: 60_000 });
      const box = await note.boundingBox();
      expect(box, "the note has a box").not.toBeNull();
      if (box === null) return;
      const seats = page.locator(".mpmSideSeat .mpmProfile");
      await expect(seats).toHaveCount(2);
      for (const seat of await seats.all()) {
        const s = await seat.boundingBox();
        expect(s, "the seat has a box").not.toBeNull();
        if (s === null) return;
        const apart = box.x + box.width <= s.x || s.x + s.width <= box.x || box.y + box.height <= s.y || s.y + s.height <= box.y;
        expect(apart, `note ${JSON.stringify(box)} overlaps seat ${JSON.stringify(s)}`).toBe(true);
      }
    });
  }
}
