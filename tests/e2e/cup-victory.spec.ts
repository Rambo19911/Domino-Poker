import { createHash, randomUUID } from "node:crypto";

import { cup } from "@domino-poker/shared";
import { expect, type Browser, type Page, type WebSocketRoute } from "@playwright/test";
import { Client } from "pg";
import { test } from "./strong-computer";

import { keyOf } from "../../apps/web/test/publicKey";
import { publicFrame, reply, seatFrame, seatsOf, type SeatFrameInput } from "../../apps/web/test/cup/table/messages";
import { playedFrames } from "../../apps/web/test/cup/played";
import { viewOf } from "../../apps/web/test/cup/views";
import { CUP_RUN, CUP_RUN_NOTE, mockCup, PLAYER, STATES } from "./cup-mocks";
import { serverOrigin, serverPort } from "./ports";

// The end of a match of the Weekly Cup: at any table the winner is shown before the result, and in the final,
// and only there, in a golden laurel. First its picture, on the page that ends a match at a click
// (apps/web/app/dev/victories); then each of the final's roles at the cup's own table, whose server is the
// test; and last a whole cup of nine on the real server.
//
// CUP_VICTORY_SHOTS_DIR names a folder to also write pictures to.

const shots = process.env.CUP_VICTORY_SHOTS_DIR;
const SIZES = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 844, height: 390 },
  { width: 390, height: 844 },
  { width: 320, height: 568 }
] as const;
type Size = (typeof SIZES)[number];
/** From the last tile until the winner is shown. */
const LAST_TILE_MS = 1050;

test.use({ locale: "en-GB", contextOptions: { reducedMotion: "no-preference" } });

async function pass(page: Page, ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= 25) await page.clock.runFor(Math.min(25, left));
}

async function shoot(page: Page, name: string): Promise<void> {
  if (shots === undefined) return;
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.screenshot({ path: `${shots}/${name}.png` });
}

test.describe("the laurel", () => {
  for (const size of SIZES) {
    // The longest name there may be, and the longest word for a finalist.
    test(`leaves the name and its title whole (${size.width}x${size.height})`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.clock.install({ time: 0 });
      await page.goto(`/dev/victories?final=2&plate=plate.gold&frame=frame.clockwork&lang=lt&name=${"W".repeat(20)}`);
      await expect(page.locator(".humanTileButton, .mpmHandTile").first()).toBeVisible();
      await page.clock.pauseAt(60_000);
      await page.getByRole("button", { name: "End the match" }).click();
      await pass(page, LAST_TILE_MS + 50);
      await expect(page.locator(".victory")).toHaveAttribute("data-effect", "laurel.finalist");
      await page.evaluate(() => document.getAnimations().forEach((each) => each.effect?.getComputedTiming().endTime !== Infinity && each.finish()));
      const [avatar, title, name] = await Promise.all([".victoryAvatar", ".victoryTitle", ".victoryName"].map((part) => page.locator(part).evaluate((element) => element.getBoundingClientRect().toJSON() as DOMRect)));
      // The avatar is 44 % of the wreath, and 45.5 % of that is over its middle.
      const side = avatar!.width / 0.44;
      const [across, down] = [avatar!.left + avatar!.width / 2, avatar!.top + avatar!.height / 2];
      const wreath = { left: across - side / 2, right: across + side / 2, top: down - side * 0.455, bottom: down + side * 0.545 };
      for (const { left, right, top, bottom } of [wreath, title!, name!]) expect([left >= 0, right <= size.width, top >= 0, bottom <= size.height]).toEqual([true, true, true, true]);
      expect([title!.top >= wreath.bottom - 1, name!.top >= title!.bottom]).toEqual([true, true]);
      expect(await page.locator(".victoryName").evaluate((element) => element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1)).toBe(true);
    });
  }
});

const TILE = { side1: 6, side2: 4 };

test.describe("at the table of the final", () => {
  test.skip(!CUP_RUN, CUP_RUN_NOTE);

  interface Person {
    readonly displayName: string;
    readonly publicKey: string;
  }
  const ME: Person = { displayName: PLAYER.username, publicKey: PLAYER.publicKey };
  const BEN: Person = { displayName: "Ben", publicKey: keyOf("u-ben") };
  const REST: readonly Person[] = [{ displayName: "Anna", publicKey: keyOf("u-anna") }, { displayName: "Aleks77", publicKey: keyOf("u-aleks") }, { displayName: "Cids", publicKey: keyOf("u-cids") }];
  const seatsFor = (people: readonly Person[]) => seatsOf(
    Object.fromEntries(
      people.map((person, seat) => [
        seat,
        { kind: "user", ...person, avatar: `avatar-0${seat + 1}`, control: seat === 3 ? "autopilot" : "player", presence: "online", bid: 2, tricksWon: 1, points: 90 - seat * 10, handCount: 0, ...(seat === 2 ? { loadout: { frame: "frame.clockwork", plate: "plate.gold", victory: "victory.coin-rain" } } : {}) }
      ])
    )
  );
  /** The seats, first place first. */
  const resultOf = (people: readonly Person[], order: readonly number[]): cup.TableResultView => ({ ranking: order.map((seat, nth) => ({ kind: "user", seat, points: 90, exactBids: 2, lastRoundPoints: 0, publicKey: people[seat]!.publicKey, place: nth + 1 })) }) as unknown as cup.TableResultView;

  type Step = "three" | "four" | "over";
  const frameOf = (step: Step, key: cup.TableKey, people: readonly Person[], order: readonly number[]): SeatFrameInput => {
    const trick = [1, 2, 3, 0].map((playerIndex, nth) => ({ playerIndex, tile: { ...TILE, side2: nth } }));
    const whole = step !== "three";
    return {
      key,
      v: { three: 10, four: 11, over: 12 }[step],
      seats: seatsFor(people),
      hand: whole ? [] : [{ side1: 6, side2: 3 }],
      serverNow: Date.now(),
      game: { phase: step === "over" ? "gameEnd" : whole ? "roundEnd" : "playing", currentRound: 40, totalRounds: 40, completedTricks: Array.from({ length: whole ? 7 : 6 }, () => trick), currentTrick: whole ? [] : trick.slice(0, 3), trickWinners: Array.from({ length: whole ? 7 : 6 }, () => 2) },
      ...(step === "over" ? { result: resultOf(people, order), moment: { kind: "over" } } : {})
    };
  };

  /** Opens the final as one of its four or as one who watches it, and plays its last tile. */
  async function toEnd(page: Page, size: Size, { watches = false, order = [2, 3, 0, 1], language = "en" }: { readonly watches?: boolean; readonly order?: readonly number[]; readonly language?: string }) {
    let socket: WebSocketRoute | null = null;
    // Who watches does not play.
    const people = [watches ? BEN : ME, ...REST];
    const send = (message: object): void => socket?.send(JSON.stringify(message));
    const show = (step: Step): void => send(watches ? publicFrame(frameOf(step, key, people, order)) : seatFrame(frameOf(step, key, people, order)));
    const setup = watches ? STATES.watching : STATES.playing;
    // Every stage is drawn, and only the final is not over.
    const summary = viewOf(setup.view).cup;
    const stages = cup.plan(summary.checkedIn);
    const live = playedFrames({ field: summary.checkedIn, drawn: stages.length }, summary);
    let key: cup.TableKey = { cupId: summary.id, stage: stages.length - 1, tableNo: 1 };
    await page.setViewportSize(size);
    await page.addInitScript((locale) => localStorage.setItem("domino-poker-locale", locale), language);
    await mockCup(page, setup);
    await page.routeWebSocket(
      (url) => Number(url.port) === serverPort && url.pathname === "/ws",
      (ws) => {
        socket = ws;
        ws.onMessage((data) => {
          const message = JSON.parse(String(data)) as { readonly type: string; readonly requestId?: string; readonly clientTime?: number; readonly topics?: readonly string[]; readonly table?: SeatFrameInput["key"] };
          if (message.type === "HELLO") {
            send({ type: "WELCOME", sessionId: "e2e", playerId: "e2e", displayId: "#1", reconnectToken: "e2e", serverNow: Date.now() });
            if (!watches) show("three");
          } else if (message.type === "PING") send({ type: "PONG", clientTime: message.clientTime, serverNow: Date.now() });
          else if (message.type === "CUP_SUBSCRIBE") for (const topic of message.topics!) send(live.find((frame) => frame.topic === topic) ?? { type: "CUP_SNAPSHOT", v: 1, now: Date.now(), topic, data: null });
          else if (message.type === "CUP_TABLE_WATCH") {
            key = message.table!;
            send(reply(message.requestId!));
            show("three");
          }
        });
      }
    );
    await page.goto("/");
    if (watches) await watchFinal(page);
    await expect(page.locator(".mpmTrickTile, .playedTileWithLabel")).toHaveCount(3, { timeout: 30_000 });
    // A page that has just come is silent for a second.
    await page.waitForTimeout(1_200);
    show("four");
    await page.waitForTimeout(700);
    show("over");
    await expect(page.locator(".victory")).toBeVisible();
  }

  const said = (page: Page) => page.locator(".victory").evaluate((victory) => [(victory as HTMLElement).dataset.effect, victory.querySelector(".victoryTitle")!.textContent, victory.querySelector(".victoryName")!.textContent]);
  const ROLES = [
    { role: "the champion", order: [0, 2, 3, 1], says: ["laurel.champion", "Champion", PLAYER.username] },
    { role: "a finalist", order: [2, 3, 0, 1], says: ["laurel.finalist", "Finalist", PLAYER.username] },
    { role: "one who watches", watches: true, order: [2, 3, 0, 1], says: ["laurel.champion", "Champion", "Aleks77"] }
  ] as const;

  for (const { role, says, ...seen } of ROLES) {
    for (const size of shots === undefined ? [SIZES[1], SIZES[3]] : SIZES) {
      for (const language of shots === undefined ? ["en"] : ["en", "lv"]) {
        test(`${role} sees it, and then the result, in time (${size.width}px, ${language})`, async ({ page }) => {
          await toEnd(page, size, { ...seen, language });
          if (language === "en") expect(await said(page)).toEqual(says);
          const picture = `${role.split(" ").at(-1)}-${language}-${size.width}`;
          for (const [nth, ms] of [300, 700, 700, 1_300].entries()) {
            if (shots === undefined) break;
            await page.waitForTimeout(ms);
            await shoot(page, `${picture}-${nth}`);
          }
          const result = page.locator(".cupTableEnd");
          await expect(result).toBeVisible({ timeout: 8_000 });
          await expect(page.locator(".victory")).toHaveCount(0);
          await expect(result).toContainText(says[2]);
          // Who has won is there for everybody, and the time to go back runs on.
          await expect(result).toContainText(role === "the champion" ? PLAYER.username : "Aleks77");
          expect(Number(/\d+/u.exec((await result.locator(".cupTableEndSecsNow").textContent())!)![0])).toBeGreaterThanOrEqual(7);
          await shoot(page, `${picture}-result`);
        });
      }
    }
  }
});

/** The way to the final's table for one who does not sit at it. */
async function watchFinal(page: Page): Promise<void> {
  await page.locator("[data-cup-branch]:visible").click();
  await page.locator(".cupArena").getByRole("tab").nth(1).click();
  // By the keyboard: on a small phone the development server's own button lies over it.
  await page.locator("button.cupGridCard").last().press("Enter");
  await page.locator(".cupCardOpen:visible").first().click({ timeout: 70_000 });
}

/** An account of the cup without a browser: it answers its table at once, by nothing but what it is sent. */
class Player {
  private readonly socket = new WebSocket(serverOrigin.replace("http", "ws") + "/ws");
  private tries: readonly object[] = [];
  private turn = "";
  /** The server closes a connection that says nothing. */
  private readonly alive = setInterval(() => this.say({ type: "PING", clientTime: Date.now() }), 5_000);
  /** The stages in which it was seated. */
  readonly stages = new Set<number>();

  constructor(token: string) {
    const clientId = randomUUID();
    this.socket.onopen = () => this.say({ type: "HELLO", protocolVersion: "1", clientBuild: "e2e", clientId, authToken: token, capabilities: [cup.CUP_CAPABILITY] });
    this.socket.onmessage = ({ data }) => this.hear(JSON.parse(String(data)) as { type: string; ok?: boolean; view?: cup.SeatTableView });
  }

  leave(): void {
    clearInterval(this.alive);
    this.socket.close();
  }

  private say(message: object): void {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private hear({ type, ok, view }: { readonly type: string; readonly ok?: boolean; readonly view?: cup.SeatTableView }): void {
    if (type === "CUP_TABLE_REPLY" && ok === false) this.next();
    if (type !== "CUP_TABLE" || view === undefined) return;
    this.stages.add(view.stage);
    const { cupId, stage, tableNo, you, game } = view;
    if (game.turnId === undefined || game.turnId === this.turn || game.currentPlayerIndex !== you.seat) return;
    this.turn = game.turnId;
    const at = { table: { cupId, stage, tableNo }, turnId: game.turnId };
    this.tries =
      game.phase === "bidding"
        ? [{ type: "CUP_TABLE_BID", ...at, bid: 1 }]
        : you.hand.flatMap((tile) => [{}, { declaredNumber: tile.side1 }, { declaredNumber: tile.side2 }].map((more) => ({ type: "CUP_TABLE_MOVE", ...at, tile, ...more })));
    this.next();
  }

  private next(): void {
    const [first, ...rest] = this.tries;
    this.tries = rest;
    if (first !== undefined) this.say({ ...first, requestId: randomUUID() });
  }
}

interface SeenEnd {
  readonly effect: string | undefined;
  readonly title: string | null;
  readonly name: string | null;
  /** The result was on the screen before the winner was, or together with them. */
  readonly resultFirst: boolean;
}

/** A page of the real game, for this account, that keeps in `ends` every winner it shows. */
async function visit(browser: Browser, token: string, viewport: Size): Promise<Page> {
  const context = await browser.newContext({ viewport, reducedMotion: "no-preference", locale: "en-GB" });
  await context.addInitScript((value) => localStorage.setItem("domino-poker-auth-token", value), token);
  await context.addInitScript(() => {
    const ends: object[] = ((window as unknown as { ends: object[] }).ends = []);
    let last: Element | null = null;
    new MutationObserver(() => {
      const victory = document.querySelector<HTMLElement>(".victory");
      if (victory !== null && victory !== last) ends.push({ effect: victory.dataset.effect, title: victory.querySelector(".victoryTitle")!.textContent, name: victory.querySelector(".victoryName")!.textContent, resultFirst: document.querySelector(".cupTableEnd") !== null });
      last = victory;
    }).observe(document, { subtree: true, childList: true });
  });
  const page = await context.newPage();
  await page.goto("/");
  return page;
}

const endsOf = (page: Page) => page.evaluate(() => (window as unknown as { ends: SeenEnd[] }).ends);

/** Answers whatever the table asks of the player, until the result is there. */
async function playToResult(page: Page): Promise<void> {
  const question = page.locator(".bidDialog .bidButton:enabled, .numberDialog .numberChoices button:enabled").first();
  const tile = page.locator(":is(.humanTileButton, .mpmHandTile).valid").first();
  await expect(async () => {
    const choice = (await question.count()) > 0 ? question : tile;
    // On a busy computer a tile takes longer to stand still; a press that is late is a turn the server plays.
    if ((await choice.count()) > 0) await choice.click({ timeout: 1_000 }).catch(() => undefined);
    await expect(page.locator(".cupTableEnd")).toBeVisible({ timeout: 1 });
  }).toPass({ timeout: 200_000, intervals: [100] });
}

test("a cup on the real server: the winner at its first tables, and in its final the champion, three finalists and one who watches", async ({ browser }) => {
  test.skip(!CUP_RUN || process.env.E2E_DATABASE_URL === undefined, `${CUP_RUN_NOTE}, and E2E_DATABASE_URL for the cup's own database`);
  test.setTimeout(420_000);
  const database = new Client({ connectionString: process.env.E2E_DATABASE_URL! });
  await database.connect();
  // A match of one round: the database is this run's own.
  await database.query("CREATE OR REPLACE FUNCTION one_round() RETURNS trigger AS $$ BEGIN NEW.rounds := 1; RETURN NEW; END $$ LANGUAGE plpgsql");
  await database.query("CREATE OR REPLACE TRIGGER one_round BEFORE INSERT ON cup_stages FOR EACH ROW EXECUTE FUNCTION one_round()");

  const now = Date.now();
  const accounts: { readonly token: string; readonly username: string }[] = [];
  for (let nth = 0; nth < 9; nth++) {
    const [id, token, username] = [randomUUID(), randomUUID(), `cupper${nth}${String(now).slice(-6)}`];
    await database.query("INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) VALUES ($1, $2, $2, 'x', $3, $4, $4)", [id, username, `avatar-0${nth + 1}`, now]);
    await database.query("INSERT INTO auth_tokens (token_hash, user_id, created_at, last_used_at, expires_at) VALUES ($1, $2, $3, $3, $4)", [createHash("sha256").update(token).digest("hex"), id, now, now + 3_600_000]);
    await database.query("INSERT INTO coin_ledger (id, user_id, delta, reason, ref, created_at) VALUES ($1, $2, 100000, 'signup', 'signup', $3), ($4, $2, -1, 'store_purchase', 'victory.coin-rain', $3)", [randomUUID(), id, now, randomUUID()]);
    await database.query("INSERT INTO coin_balances (user_id, balance, updated_at) VALUES ($1, 99999, $2)", [id, now]);
    await database.query("INSERT INTO user_loadout (user_id, loadout, updated_at) VALUES ($1, $2, $3)", [id, JSON.stringify({ victory: "victory.coin-rain" }), now]);
    accounts.push({ token, username });
  }
  const cupId = (await database.query<{ id: string }>("SELECT id FROM cups WHERE state = 'registration' ORDER BY starts_at LIMIT 1")).rows[0]!.id;
  /** "ok", or why not. */
  const command = async (name: string, token: string): Promise<string> => {
    const response = await fetch(`${serverOrigin}/cup/${name}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ cupId }) });
    return response.ok ? "ok" : response.text();
  };
  for (const { token } of accounts) expect(await command("register", token)).toBe("ok");
  await database.query("UPDATE cups SET starts_at = $2 WHERE id = $1", [cupId, Date.now() + 12_000]);
  for (const { token } of accounts) await expect.poll(() => command("check-in", token), { timeout: 11_000 }).toBe("ok");

  const [first, ...others] = accounts;
  const players = new Map(others.map((account) => [account, new Player(account.token)]));
  const heat = await visit(browser, first!.token, SIZES[1]);
  await expect(heat.locator(".cupTableMoment")).toBeVisible({ timeout: 30_000 });
  await playToResult(heat);
  // At any table but the final's: the winner's own effect, and no laurel.
  expect(await endsOf(heat)).toEqual([{ effect: "victory.coin-rain", title: "Winner", name: expect.stringMatching(/^cupper/u), resultFirst: false }]);
  await heat.context().close();
  players.set(first!, new Player(first!.token));

  // A minute lies between the stages; those who are drawn into the final go on in a browser.
  const inFinal = () => [...players].filter(([, player]) => player.stages.has(1));
  await expect.poll(() => inFinal().length, { timeout: 60_000 }).toBe(4);
  const finalists = await Promise.all(
    inFinal().map(async ([account, player], nth) => {
      player.leave();
      return { ...account, page: await visit(browser, account.token, SIZES[nth % 2 === 0 ? 1 : 3]) };
    })
  );
  // One of those who are out watches it.
  const [out, idle] = [...players].find(([, player]) => !player.stages.has(1))!;
  idle.leave();
  const watcher = await visit(browser, out.token, SIZES[1]);
  await watchFinal(watcher);
  await expect(watcher.locator(".cupTableShell[data-role=watch]")).toBeVisible();
  await Promise.all(finalists.map(({ page }) => playToResult(page)));
  await expect(watcher.locator(".cupTableEnd")).toBeVisible();

  // The place that is paid for is the one that was shown.
  const winnerPaid = async () => (await database.query<{ username: string }>("SELECT u.username FROM cup_entries e JOIN users u ON u.id = e.user_id WHERE e.cup_id = $1 AND e.final_place = 1", [cupId])).rows[0]?.username;
  await expect.poll(winnerPaid).toBeDefined();
  const champion = (await winnerPaid())!;
  const crowned = { effect: "laurel.champion", title: "Champion", name: champion, resultFirst: false };
  expect(await endsOf(watcher)).toEqual([crowned]);
  for (const { page, username } of finalists) {
    expect(await endsOf(page)).toEqual([username === champion ? crowned : { effect: "laurel.finalist", title: "Finalist", name: username, resultFirst: false }]);
    await expect(page.locator(".cupTableEnd")).toContainText(champion);
  }

  for (const player of players.values()) player.leave();
  for (const page of [watcher, ...finalists.map((finalist) => finalist.page)]) await page.context().close();
  await database.query("DROP TRIGGER one_round ON cup_stages");
  await database.end();
});
