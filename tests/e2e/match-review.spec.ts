import type { GameState } from "@domino-poker/core";
import { legalMoves, type PlayerSnapshot } from "@domino-poker/core/multiplayer";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { packedReviewSchema, unpackReview } from "../../apps/web/lib/review/packedReview";
import { serverOrigin, serverPort } from "./ports";

// What a game leaves behind for its review. No screen shows it yet: a whole game against the
// computer is played at the real table and looked up in the browser's storage, and a whole
// multiplayer game against bots on the real server is asked for the moment it is over.

interface Review {
  readonly matchId: string;
  readonly rounds: number;
  readonly seat: number;
  readonly names: readonly (string | null)[];
  readonly decisions: readonly { readonly trick: number; readonly hand: readonly unknown[]; readonly table: readonly { readonly seat: number }[] }[];
}

/** One round: a tile of the player's own in each trick, with the hand and the table as they were. */
function expectOneRound({ rounds, seat, decisions }: Review): void {
  expect([rounds, seat]).toEqual([1, 0]);
  expect(decisions.map(({ trick }) => trick)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(decisions.map(({ hand }) => hand.length)).toEqual([7, 6, 5, 4, 3, 2, 1]);
  for (const { trick, table } of decisions) {
    expect(Math.floor(table.length / 4)).toBe(trick - 1);
    expect(table.filter((play) => play.seat === seat)).toHaveLength(trick - 1);
  }
}

async function kept(page: Page): Promise<readonly Review[]> {
  const text = await page.evaluate(() => localStorage.getItem("domino-poker-sp-reviews"));
  const { games } = JSON.parse(text ?? '{"games":[]}') as { readonly games: readonly { readonly packed: unknown }[] };
  return games.map(({ packed }) => unpackReview(packedReviewSchema.parse(packed)) as Review);
}

test("a finished game against the computer stays in the browser, and outlives a reload", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const fewer = page.getByRole("button", { name: "Decrease rounds" }).first();
  for (let presses = 0; presses < 60 && (await fewer.isEnabled()); presses += 1) await fewer.click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.locator(".gameShell")).toBeVisible();

  const scores = page.locator(".finalScores");
  const asked = page.locator(".bidDialog .bidButton:enabled, .numberDialog .numberChoices button:enabled, .summaryDialog .primaryButton").first();
  const tile = page.locator(".humanTileButton.valid").first();
  await expect(async () => {
    if ((await scores.count()) === 0) await ((await asked.count()) > 0 ? asked : tile).click({ timeout: 250 }).catch(() => undefined);
    expect(await scores.count()).toBeGreaterThan(0);
  }).toPass({ timeout: 200_000, intervals: [100] });

  const [game, ...others] = await kept(page);
  expect(others).toEqual([]);
  expectOneRound(game!);
  expect(game!.names.slice(1)).toEqual(["AI 1", "AI 2", "AI 3"]);
  await page.reload();
  expect(await kept(page)).toEqual([game]);
});

test("a finished multiplayer game can be read by its own player at once, and by nobody else", async ({ request }) => {
  test.setTimeout(180_000);
  const [player, stranger] = [await register(request, "own"), await register(request, "oth")];
  const ask = async (address: string, token?: string) => {
    const answer = await request.get(`${serverOrigin}/review/${address}`, { headers: token === undefined ? {} : { authorization: `Bearer ${token}` } });
    return { status: answer.status(), body: await answer.text() };
  };
  const nothing = { status: 404, body: '{"error":"not_found"}' };

  let whileOn: Awaited<ReturnType<typeof ask>> | undefined;
  const matchId = await playAgainstBots(player.token, async (roomId) => {
    whileOn ??= await ask(roomId, player.token);
  });
  const { status, body } = await ask(matchId, player.token);
  expect(whileOn).toEqual(nothing);
  expect(status).toBe(200);
  const review = JSON.parse(body) as Review;
  expectOneRound(review);
  expect(review.names).toEqual([player.username, null, null, null]);
  expect(body).not.toContain(player.id);
  expect(await ask(matchId, stranger.token)).toEqual(nothing);
  expect((await ask(matchId)).status).toBe(401);
  const recent = JSON.parse((await ask("recent", player.token)).body) as { readonly games: readonly unknown[] };
  expect(recent.games).toEqual([{ matchId, rounds: 1, finishedAt: expect.any(Number), placement: expect.any(Number) }]);
});

async function register(request: APIRequestContext, prefix: string) {
  const username = `${prefix}${`${Date.now()}`.slice(-8)}`;
  const answer = await request.post(`${serverOrigin}/auth/register`, { data: { username, password: "match-review-e2e-1", email: `${username}@example.test` } });
  expect(answer.ok(), await answer.text()).toBe(true);
  const { token, user } = (await answer.json()) as { readonly token: string; readonly user: { readonly id: string } };
  return { token, username, id: user.id };
}

/** Plays one round in a room with three bots, and gives the room's id as soon as the table hears that the game is over. */
function playAgainstBots(authToken: string, onFirstMove: (roomId: string) => Promise<void>): Promise<string> {
  const socket = new WebSocket(`ws://127.0.0.1:${serverPort}/ws`);
  const say = (message: object): void => socket.send(JSON.stringify(message));
  const answered = new Set<string>();
  let requests = 0;
  const answer = async (roomId: string, snapshot: PlayerSnapshot): Promise<void> => {
    const { turnId, viewerPlayerId, hand, phase } = snapshot;
    const players = snapshot.players.map((player) => ({ ...player, id: player.playerId, hand: player.playerId === viewerPlayerId ? hand : [] }));
    if (turnId === undefined || players[snapshot.currentPlayerIndex]?.id !== viewerPlayerId || answered.has(turnId)) return;
    answered.add(turnId);
    const move = { roomId, turnId, requestId: `review-${(requests += 1)}` };
    if (phase === "bidding") return say({ type: "SUBMIT_BID", ...move, bid: 2 });
    say({ type: "SUBMIT_MOVE", ...move, move: legalMoves({ coreState: { ...snapshot, players } as unknown as GameState }, viewerPlayerId)[0] });
    await onFirstMove(roomId);
  };
  return new Promise<string>((resolve, reject) => {
    socket.onopen = () => say({ type: "HELLO", protocolVersion: "1", clientBuild: "e2e", clientId: crypto.randomUUID(), authToken });
    socket.onerror = () => reject(new Error("The game server cannot be reached."));
    socket.onmessage = ({ data }) => {
      const event = JSON.parse(String(data)) as { readonly type: string; readonly roomId: string; readonly snapshot: PlayerSnapshot; readonly event?: { readonly type: string } };
      if (event.type === "WELCOME") {
        say({ type: "CREATE_ROOM", numberOfRounds: 1 });
        say({ type: "FILL_SEATS_WITH_BOTS" });
        say({ type: "START_GAME" });
      }
      if (event.type === "ERROR") reject(new Error(String(data)));
      if (event.type === "STATE_SNAPSHOT") answer(event.roomId, event.snapshot).catch(reject);
      if (event.event?.type === "GAME_OVER") resolve(event.roomId);
    };
  }).finally(() => socket.close());
}
