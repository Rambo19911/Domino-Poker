import { expect, test, type Locator, type Page } from "@playwright/test";

import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { FIVES_RUN } from "./fives-run";

// Classic Domino as a visitor meets it: through the lobby's wheel, on a computer and
// on an upright phone. The branch on the wheel's right flips the centre's coin; with
// Classic Domino on it the arc chooses points, the single-player half opens the setup
// of a match against bots over the lobby with those points (the table comes only when
// it is confirmed, with no empty page between), and the multiplayer half opens the open rooms. The
// top bar's rules and leaderboard are Classic's own while the coin shows it, and the
// coin is where it was left after a reload. Run with CLASSIC_E2E=1 and
// E2E_DATABASE_URL: the rooms and the leaderboard need the server's Classic on.

test.skip(!CLASSIC_RUN || process.env.E2E_DATABASE_URL === undefined, `${CLASSIC_RUN_NOTE}, and E2E_DATABASE_URL for the server's rooms`);

const SIZES = [
  { name: "computer", width: 1280, height: 720, phone: false },
  { name: "phone", width: 390, height: 844, phone: true }
] as const;

type Box = { x: number; y: number; width: number; height: number };

/** The pairs of these things that cover one another, and the things not wholly on the screen. */
async function misplaced(page: Page, things: Record<string, Locator>): Promise<string[]> {
  const width = page.viewportSize()!.width;
  const found: [string, Box][] = [];
  for (const [name, thing] of Object.entries(things)) {
    const box = await thing.boundingBox();
    expect(box, `${name} is drawn`).not.toBeNull();
    found.push([name, box!]);
  }
  const out = found.filter(([, box]) => box.x < -0.5 || box.x + box.width > width + 0.5).map(([name]) => `${name} is off the screen`);
  found.forEach(([a, p], i) =>
    found.slice(i + 1).forEach(([b, q]) => {
      const x = Math.min(p.x + p.width, q.x + q.width) - Math.max(p.x, q.x);
      const y = Math.min(p.y + p.height, q.y + q.height) - Math.max(p.y, q.y);
      if (x > 0.5 && y > 0.5) out.push(`${a} × ${b}`);
    })
  );
  return out;
}

for (const size of SIZES) {
  test(`both Classic games are entered through the wheel on a ${size.name}`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto("/");

    // The lobby draws its wheel on a computer and its panel on a phone; the other is hidden.
    const hub = page.locator(size.phone ? ".compactLobbyPanel" : ".modeWheel");
    const coin = hub.locator(".gameCoin");
    const single = size.phone ? hub.getByRole("button", { name: "Single Player" }) : hub.getByRole("button", { name: "Play", exact: true });
    const multi = hub.getByRole("button", { name: "Multiplayer" });
    const drawn = (): Record<string, Locator> => ({
      coin,
      branch: hub.locator("[data-game-branch]"),
      "single player": single,
      multiplayer: multi,
      fewer: hub.locator("button").filter({ hasText: /^[-−]$/u }),
      more: hub.locator("button").filter({ hasText: /^\+$/u })
    });

    // A first visit: Domino Poker, as the lobby always was, and the branch offers the other game.
    await expect(hub).toBeVisible();
    await expect(coin).toHaveAttribute("data-game", "poker");
    await expect(hub.getByRole("slider", { name: "Rounds" })).toBeVisible();
    expect(await misplaced(page, drawn())).toEqual([]);

    // The branch flips the coin: the arc now chooses the match's points.
    await hub.getByRole("button", { name: "Switch game to Classic Domino" }).click();
    await expect(coin).toHaveAttribute("data-game", "classic");
    const points = hub.getByRole("slider", { name: "Points" });
    await expect(points).toBeVisible();
    await expect(hub.getByRole("slider", { name: "Rounds" })).toHaveCount(0);
    await expect(hub.getByRole("button", { name: `Switch game to ${FIVES_RUN ? "All Fives" : "Domino Poker"}` })).toBeVisible();
    await hub.getByRole("button", { name: "Fewer points" }).click();
    await expect(page.locator(".lobbyAbout")).toContainText("play to 50 points");
    expect(await misplaced(page, drawn())).toEqual([]);

    // The single-player half: the setup of a match against bots, a dialog over the lobby, with the points the arc chose.
    await single.click();
    await expect(page).toHaveURL(/#classic$/u);
    const setup = page.getByRole("dialog", { name: "Classic Domino" });
    await expect(setup).toBeVisible();
    await expect(hub).toBeVisible();
    await expect(setup.getByRole("button", { name: "50", exact: true })).toHaveAttribute("aria-pressed", "true");
    // Once it has come in: centred in the window and wholly on it, and the keyboard stays inside it.
    await setup.evaluate((panel) => Promise.all(panel.getAnimations().map((animation) => animation.finished)));
    const frame = (await setup.boundingBox())!;
    expect(Math.abs(frame.x + frame.width / 2 - size.width / 2)).toBeLessThan(1);
    expect(Math.abs(frame.y + frame.height / 2 - size.height / 2)).toBeLessThan(1);
    expect(frame.x >= 0 && frame.y >= 0 && frame.x + frame.width <= size.width && frame.y + frame.height <= size.height).toBe(true);
    for (let presses = 0; presses < 14; presses++) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement?.closest("[role=dialog]") !== null)).toBe(true);
    }
    // Closing it starts nothing: the lobby as it was, and the focus back on the half that opened it.
    await page.keyboard.press("Escape");
    await expect(setup).toHaveCount(0);
    await expect(page).not.toHaveURL(/#/u);
    await expect(page.locator(".classicScreen")).toHaveCount(0);
    await expect(coin).toHaveAttribute("data-game", "classic");
    await expect(page.locator(".lobbyAbout")).toContainText("play to 50 points");
    await expect(single).toBeFocused();
    // The system's Back closes it too.
    await single.click();
    await expect(setup).toBeVisible();
    await page.goBack();
    await expect(setup).toHaveCount(0);
    await expect(hub).toBeVisible();
    // The points chosen in the setup are the wheel's own: the lobby behind it follows.
    await single.click();
    await setup.getByRole("button", { name: "150", exact: true }).click();
    await expect(page.locator(".lobbyAbout")).toContainText("play to 150 points");
    await setup.getByRole("button", { name: "Easy" }).click();
    // Only "Play" goes to the table, and the lobby stays until the table is there: never an empty page.
    await page.evaluate(() => {
      const seen = new Set<string>();
      const look = (): void => {
        const lobby = document.querySelector(".lobbyShell") !== null;
        seen.add(lobby ? "lobby" : document.querySelector("main.classicScreen") !== null ? "table" : "empty");
      };
      new MutationObserver(look).observe(document.body, { childList: true, subtree: true });
      const everyFrame = (): void => {
        look();
        requestAnimationFrame(everyFrame);
      };
      everyFrame();
      (window as unknown as { classicSeen: Set<string> }).classicSeen = seen;
    });
    await setup.getByRole("button", { name: "Play", exact: true }).click();
    const table = page.locator(size.phone ? "main.classicScreen[data-phone]" : "main.classicScreen:not([data-phone])");
    // The match is dealt: seven tiles in hand, or six when the player held 6-6 and it was played for them.
    await expect(table.locator(".classicHandTile").nth(5)).toBeVisible();
    expect(await table.locator(".classicHandTile").count()).toBeLessThanOrEqual(7);
    await expect(table.getByText("first to 150", { exact: true })).toHaveCount(1);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await page.evaluate(() => [...(window as unknown as { classicSeen: Set<string> }).classicSeen])).toEqual(["lobby", "table"]);
    // The system's Back leaves the match for the lobby, not for its setup, and the coin still shows Classic Domino.
    await page.goBack();
    await expect(hub).toBeVisible();
    await expect(page.locator(".classicScreen")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).not.toHaveURL(/#/u);
    await expect(coin).toHaveAttribute("data-game", "classic");
    await expect(points).toBeVisible();
    await expect(page.locator(".lobbyAbout")).toContainText("play to 150 points");

    // The multiplayer half: the open rooms, with the game's rules one press away.
    await multi.click();
    await expect(page).toHaveURL(/#classic-rooms$/u);
    await expect(page.getByRole("heading", { name: "Classic Domino" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Create room" }).first()).toBeVisible();
    await page.getByRole("button", { name: "Classic Domino rules" }).click();
    const roomsRules = page.getByRole("dialog", { name: "Classic Domino rules" });
    await expect(roomsRules.getByRole("heading", { name: "Entry fee and pot" })).toBeAttached();
    await roomsRules.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: "Back to lobby" }).click();
    await expect(hub).toBeVisible();
    await expect(page).not.toHaveURL(/#/u);
    await expect(coin).toHaveAttribute("data-game", "classic");

    // The top bar follows the coin: Classic Domino's rules and its own leaderboard.
    await page.getByRole("button", { name: "Game rules" }).click();
    const rules = page.getByRole("dialog", { name: "Classic Domino rules" });
    await expect(rules).toContainText("70%");
    await rules.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: "Leaderboard" }).click();
    const board = page.getByRole("dialog", { name: "Classic Domino leaderboard" });
    await expect(board).toContainText("A game is rated when all four players were registered people.");
    // Either its rows or, in plain words, why there are none: never a bare empty box.
    await expect(board.getByRole("table").or(board.getByText("The table is empty for now"))).toBeVisible();
    await board.getByRole("button", { name: "Close" }).click();

    // The coin is where it was left, and it does not flip again on the way in.
    await page.reload();
    await expect(coin).toHaveAttribute("data-game", "classic");
    await expect(coin).not.toHaveAttribute("data-moved", "");
    await expect(points).toBeVisible();

    // And back to Domino Poker, past the third game where there is one.
    if (FIVES_RUN) await hub.getByRole("button", { name: "Switch game to All Fives" }).click();
    await hub.getByRole("button", { name: "Switch game to Domino Poker" }).click();
    await expect(coin).toHaveAttribute("data-game", "poker");
    await expect(hub.getByRole("slider", { name: "Rounds" })).toBeVisible();
    await page.getByRole("button", { name: "Game rules" }).click();
    await expect(page.getByRole("dialog", { name: "Game rules" })).toBeVisible();

    expect(errors).toEqual([]);
  });
}
