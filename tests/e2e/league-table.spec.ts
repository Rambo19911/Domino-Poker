import type { league } from "@domino-poker/shared";
import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";

import { LeagueTable, type LeagueTableView, type OpenRun } from "../../apps/server/src/league/LeagueTable";
import type { RunSave } from "../../apps/server/src/league/LeagueStore";
import { actFor, DAY, HELPED_RUN, HINTS, isPersonsTurn, NEW_RUN } from "../../apps/server/test/league/tableWorld";
import { leagueTexts } from "../../apps/web/lib/league/texts";
import { locales } from "../../apps/web/lib/i18n";
import { keyOf } from "../../apps/web/test/publicKey";
import { serverPort } from "./ports";
import { mockSocial } from "./social-mocks";

// The league's table with the server's own table behind it: the test keeps the run and carries the messages, so the bots,
// the rules and what is saved are the real ones, only faster.

const COMPUTER = { width: 1366, height: 768 };
const PHONE = { width: 390, height: 844 };
const MARTA = {
  "/auth/me": { user: { id: "league-e2e", publicKey: keyOf("league-e2e"), username: "Marta", avatar: "avatar-01" }, stats: { wins: 3, losses: 1, gamesPlayed: 4 }, rankBadge: null, balance: 5_000, language: "en" },
  "/store/owned": { owned: ["bot.sage.apprentice"] },
  "/store/loadout": { loadout: {}, public: {}, saved: true }
} as const;
const HALF_A_DAY = 12 * 3_600_000;

class LeagueServer {
  /** What the page has sent of the league. */
  readonly heard: league.ClientMessage[] = [];
  private run: OpenRun;
  private table: LeagueTable | null = null;
  private socket: WebSocketRoute | null = null;
  private isHasty = false;
  private next: ReturnType<typeof setTimeout> | undefined;

  constructor({ isHelped = false } = {}) {
    this.run = isHelped ? HELPED_RUN : { ...NEW_RUN, hints: [] };
  }

  /** The person's part is played for them until then: at the table on the screen, or while nobody sees it. */
  async playUntil(isThere: (view: LeagueTableView) => boolean): Promise<void> {
    const wasOpen = this.table !== null;
    const table = this.open();
    this.isHasty = true;
    let nth = 0;
    while (!isThere(table.view())) {
      const view = table.view();
      if (isPersonsTurn(view)) await actFor(view, (action) => table.command({ requestId: `test-${view.eventSeq}-${(nth += 1)}`, turnId: view.turnId!, ...action } as Parameters<LeagueTable["command"]>[0]));
      else await new Promise((resolve) => setTimeout(resolve, 1));
    }
    this.isHasty = false;
    if (!wasOpen) this.close();
  }

  async serve(page: Page): Promise<void> {
    await page.route(
      (url) => Number(url.port) === serverPort,
      (route) => {
        const answer = (MARTA as Readonly<Record<string, unknown>>)[new URL(route.request().url()).pathname];
        return route.fulfill({ status: answer === undefined ? 404 : 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" }, body: JSON.stringify(answer ?? {}) });
      }
    );
    await page.routeWebSocket(
      (url) => Number(url.port) === serverPort && url.pathname === "/ws",
      (ws) => {
        this.socket = ws;
        ws.onMessage((data) => void this.hear(JSON.parse(String(data)) as league.ClientMessage | { readonly type: "HELLO" } | { readonly type: "PING"; readonly clientTime: number }));
      }
    );
  }

  private async hear(message: league.ClientMessage | { readonly type: "HELLO" } | { readonly type: "PING"; readonly clientTime: number }): Promise<void> {
    if (message.type === "HELLO") return this.send({ type: "WELCOME", sessionId: "e2e", playerId: "e2e", displayId: "#1", reconnectToken: "e2e", serverNow: Date.now() });
    if (message.type === "PING") return this.send({ type: "PONG", clientTime: message.clientTime, serverNow: Date.now() });
    if (!message.type.startsWith("LEAGUE_")) return;
    this.heard.push(message);
    switch (message.type) {
      case "LEAGUE_OPEN":
        if (this.run.state === "finished") return this.tellOver();
        return this.show(this.open().view());
      case "LEAGUE_LEAVE":
        return this.close();
      case "LEAGUE_BID":
        return this.act(message, { type: "bid", bid: message.bid });
      case "LEAGUE_MOVE":
        return this.act(message, { type: "move", ...message.move });
      case "LEAGUE_OPEN_EYE":
        return this.act(message, { type: "eye", seat: message.seat as 1 | 2 | 3, back: message.back });
      case "LEAGUE_HINT":
        return this.act(message, { type: "hint", perRound: HINTS });
    }
  }

  private async act({ requestId, turnId }: { readonly requestId: string; readonly turnId: string }, action: object): Promise<void> {
    const outcome = await this.open().command({ requestId, turnId, ...action } as Parameters<LeagueTable["command"]>[0]);
    if (!outcome.ok) this.send({ type: "LEAGUE_ERROR", requestId, code: outcome.reason });
  }

  private open(): LeagueTable {
    if (this.run.state === "finished") throw new Error("the game is over");
    this.table ??= new LeagueTable(this.run, DAY, {
      clock: Date.now,
      scheduler: { schedule: (_at, step) => void (this.next = setTimeout(step, this.isHasty ? 0 : 150)), cancel: () => clearTimeout(this.next) },
      pace: { botPaceMs: 0, trickPauseMs: 0, roundPauseMs: 0 },
      saveRun: async (save) => this.save(save),
      onShown: (view) => this.show(view),
      onLost: (error) => {
        throw error ?? new Error("the table was lost");
      }
    });
    return this.table;
  }

  private save({ actions, hints, rev, end }: RunSave): boolean {
    this.run = { ...this.run, actions, hints, rev: rev + 1, ...(end === undefined ? {} : { state: "finished", points: end.points, finishedAt: end.at }) } as OpenRun;
    return true;
  }

  private show(view: LeagueTableView): void {
    this.send({ type: "LEAGUE_TABLE", day: DAY.day, serverNow: Date.now(), dayEndsAt: Date.now() + HALF_A_DAY, view });
    if (view.phase === "gameEnd") this.tellOver();
  }

  private tellOver(): void {
    this.send({ type: "LEAGUE_OVER", day: DAY.day, points: this.points });
  }

  get points(): number {
    return (this.run as { readonly points?: number }).points!;
  }

  private close(): void {
    this.table?.dispose();
    this.table = null;
  }

  private send(message: object): void {
    this.socket?.send(JSON.stringify(message));
  }
}

const toPlayIn = (round: number, trick = 0) => (view: LeagueTableView) => view.currentRound === round && view.phase === "playing" && isPersonsTurn(view) && view.completedTricks.length === trick;

/** A page that was at the table when it was loaded: nothing else leads there yet. */
async function sitDown(page: Page): Promise<void> {
  await page.evaluate((endsAt) => sessionStorage.setItem("domino-poker-screen", `league-table ${endsAt}`), Date.now() + HALF_A_DAY);
  await page.reload();
  await expect(top(page)).toBeVisible({ timeout: 60_000 });
}

async function openPage(page: Page, server: LeagueServer, size: { readonly width: number; readonly height: number }): Promise<void> {
  await page.setViewportSize(size);
  await server.serve(page);
  await page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "league-e2e"));
  await page.goto("/");
  await sitDown(page);
}

const top = (page: Page) => page.locator(".leagueTop");
const tile = (page: Page) => page.locator(".humanTileButton.valid, .mpmHandTile.valid").first();
const numbers = (page: Page) => page.locator(".numberDialog .numberChoices button:enabled").first();

/** The first tile that may be played, and the number it is led as, if the table asks. */
async function playTile(page: Page, server: LeagueServer): Promise<void> {
  const before = server.heard.length;
  await tile(page).click();
  await expect(async () => {
    if (await numbers(page).isVisible()) await numbers(page).click();
    expect(server.heard.length).toBeGreaterThan(before);
  }).toPass();
  expect(server.heard.at(-1)).toMatchObject({ type: "LEAGUE_MOVE" });
}

for (const [where, size] of [["computer", COMPUTER], ["phone", PHONE]] as const)
  test(`left in round 3, the game is there to come back to, and ends, on a ${where}`, async ({ page }) => {
    test.setTimeout(180_000);
    const server = new LeagueServer();
    await server.playUntil(toPlayIn(3));
    await openPage(page, server, size);
    await expect(top(page)).toContainText("Round 3 of 7");
    await expect(page.getByRole("textbox"), "nobody to write to").toHaveCount(0);
    await playTile(page, server);
    await expect(tile(page), "the bots have played, and it is the second trick").toBeVisible({ timeout: 20_000 });

    await page.getByRole("button", { name: "Exit", exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText("The game stays open until 00:00 UTC.");
    await page.getByRole("button", { name: "Leave", exact: true }).click();
    await expect(top(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Multiplayer", exact: true }).filter({ visible: true }).first()).toBeVisible();
    expect(server.heard.at(-1)).toEqual({ type: "LEAGUE_LEAVE" });

    await sitDown(page);
    await expect(top(page)).toContainText("Round 3 of 7");
    await expect(page.locator(".humanTileButton, .mpmHandTile"), "one is played").toHaveCount(6);
    await server.playUntil(toPlayIn(7, 6));
    await expect(top(page)).toContainText("Round 7 of 7");
    await expect(tile(page)).toBeVisible({ timeout: 20_000 });
    await playTile(page, server);

    const end = page.locator(".summaryDialog");
    await expect(end).toBeVisible({ timeout: 30_000 });
    await expect(end.locator(".finalScores > div")).toHaveCount(4);
    await expect(end.locator(".finalScores > div").filter({ hasText: "Marta" })).toContainText(`${server.points}`);
    await page.reload();
    await expect(page.getByRole("dialog")).toContainText("You have already played today.");
    await page.getByRole("button", { name: "OK" }).click();
    await expect(page.getByRole("button", { name: "Multiplayer", exact: true }).filter({ visible: true }).first()).toBeVisible();
  });

test("the Sage and Crystal Eye help here as they do at the other tables", async ({ page }) => {
  const server = new LeagueServer({ isHelped: true });
  await server.playUntil(toPlayIn(3));
  await openPage(page, server, COMPUTER);
  const advised = page.locator(".humanTileButton.recommended");
  await expect(tile(page)).toBeVisible();
  await page.locator(".hintButton").click();
  await expect(advised).toHaveCount(1, { timeout: 20_000 });
  await page.reload();
  await expect(advised, "a hint is for the turn, not for the page").toHaveCount(1, { timeout: 60_000 });

  await expect(async () => {
    await page.locator(".eyeButton").click();
    await page.locator(".eyeTouch").first().click({ timeout: 1_000 });
  }).toPass();
  await expect(page.locator(".eyedTile:not([data-opens]) .eyedFace")).toHaveCount(1, { timeout: 10_000 });
  await expect(advised).toHaveCount(1, { timeout: 20_000 });
  expect(server.heard.filter(({ type }) => type === "LEAGUE_HINT")).toHaveLength(1);
});

test("a friend's call and the player's reactions lie over the table and cover none of what it says", async ({ page }) => {
  const server = new LeagueServer();
  await server.playUntil(toPlayIn(3));
  const social = await mockSocial(page);
  await openPage(page, server, COMPUTER);
  await expect.poll(() => social.sent.length).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Reactions" }).click();
  await page.locator(".reactionChoices button").first().click();
  await expect(page.locator(".reactionBubble")).toBeVisible();
  // A bot is no one to give a gift to.
  await page.getByRole("button", { name: "Profile of AI 3" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("button", { name: /gift/iu })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const notice = page.locator('.callNotice[data-state="open"]');
  await expect(async () => {
    social.tell({ type: "SOCIAL_CALL", player: { u: keyOf("Luna"), name: "Luna", avatar: "avatar-03" }, code: "ABCD2345", over: false });
    await expect(notice).toBeVisible({ timeout: 1_500 });
  }).toPass();
  await notice.evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map((motion) => motion.finished)));
  const pills = top(page).locator(".cupTablePill");
  const covered: string[] = [];
  for (const { code } of locales) {
    const words = leagueTexts(code);
    await pills.nth(0).evaluate((pill, text) => (pill.textContent = text), words("roundOf", { round: 3, rounds: 7 }));
    await pills.nth(1).evaluate((pill, text) => (pill.firstChild!.textContent = text), words("pointsToday"));
    const [call, first, second] = await Promise.all([notice, pills.nth(0), pills.nth(1)].map(async (one) => (await one.boundingBox())!));
    const isCut = await pills.evaluateAll((all) => all.some((pill) => pill.scrollWidth > pill.clientWidth));
    if (isCut || first!.x + first!.width > second!.x || second!.x + second!.width > call!.x) covered.push(`${code}: ${Math.round(second!.x + second!.width)} of ${call!.x}${isCut ? ", cut" : ""}`);
  }
  expect(covered).toEqual([]);

  await page.getByRole("button", { name: "Decline Luna" }).click();
  await expect(notice).toHaveCount(0);
  await expect(tile(page), "the game goes on").toBeVisible();
  await playTile(page, server);
});
