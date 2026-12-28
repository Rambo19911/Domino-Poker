import type { Page, WebSocketRoute } from "@playwright/test";
import type { social } from "@domino-poker/shared";

import { serverPort } from "./ports";

// The server's side of the social line, played by the test: `/ws/social`, the second socket of a page whose
// player is signed in. A spec that mocks only `/ws` needs nothing of this: the real server refuses its made-up
// account, and the page leaves it at that.
//
// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

type Frame = { readonly type: string; readonly [key: string]: unknown };
type FirstWord = Extract<social.ServerMessage, { readonly type: "SOCIAL_STATE" }>;

export interface SocialMock {
  /** Every frame of the page but its PINGs, in order: a HELLO for each line it has opened. */
  readonly sent: Frame[];
  /** Tells the page something, on the line it opened last. */
  tell(message: social.ServerMessage): void;
  /** Ends the line with this code: 4004 is for good, and 4008 until `GET /switches` says that Social is on. */
  close(code: number): Promise<void>;
}

/** Called before the page is opened. `first`: what the server tells as a line opens; else nobody is online and nothing waits. */
export async function mockSocial(page: Page, first: Partial<Pick<FirstWord, "online" | "unread">> = {}): Promise<SocialMock> {
  let line: WebSocketRoute | null = null;
  const open = (): WebSocketRoute => {
    if (line === null) throw new Error("the page has opened no social line");
    return line;
  };
  const mock: SocialMock = {
    sent: [],
    tell: (message) => open().send(JSON.stringify(message)),
    close: (code) => open().close({ code })
  };
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws/social",
    (ws) => {
      line = ws;
      const send = (frame: Frame | social.ServerMessage): void => ws.send(JSON.stringify(frame));
      ws.onMessage((data) => {
        const frame = JSON.parse(String(data)) as Frame;
        if (frame.type === "PING") return send({ type: "PONG", clientTime: frame.clientTime, serverNow: Date.now() });
        mock.sent.push(frame);
        send({ type: "WELCOME", sessionId: "social-e2e", playerId: "social-e2e", displayId: "e2e", reconnectToken: "none", serverNow: Date.now() });
        send({ type: "SOCIAL_STATE", now: Date.now(), online: [], unread: { letters: 0, requests: 0, team: 0, teamRequests: 0, friends: 0 }, ...first });
      });
    }
  );
  return mock;
}
