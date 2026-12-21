import { expect, test } from "@playwright/test";

test("single-player smoke flow reaches the first completed trick", async ({ page }) => {
  const runtimeErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      runtimeErrors.push(message.text());
    }
  });
  page.on("pageerror", (error) => runtimeErrors.push(error.message));

  await page.goto("/");
  await expect(page).toHaveTitle(/Domino Poker/);
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Play", exact: true }).click();

  const bidDialog = page.getByRole("dialog", { name: /How many tricks/i });
  await expect(bidDialog).toBeVisible();
  const zeroBidButton = bidDialog.getByRole("button", { name: "0", exact: true });
  await expect(zeroBidButton).toBeFocused();
  await zeroBidButton.click();
  await expect(bidDialog).toBeHidden();

  await expect(page.getByText("Your Turn")).toBeVisible({ timeout: 20_000 });

  const playableTile = page.locator('button[aria-label^="Play "]:not([disabled])').first();
  await expect(playableTile).toBeVisible();
  await playableTile.click();

  // The tile either goes down at once or first asks which of its numbers leads. The dialog
  // comes in after the click, so wait for whichever of the two happens instead of looking once.
  const numberDialog = page.getByRole("dialog", { name: /Select number/i });
  const firstTrick = page.getByText("1 tricks / 7");
  await expect(numberDialog.or(firstTrick).first()).toBeVisible({ timeout: 20_000 });
  if (await numberDialog.isVisible()) {
    await numberDialog.getByRole("button").first().click();
  }

  await expect(firstTrick).toBeVisible({ timeout: 20_000 });
  expect(runtimeErrors).toEqual([]);
});
