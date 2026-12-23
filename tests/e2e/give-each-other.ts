import { expect, type Locator, type Page } from "@playwright/test";
import type { Client } from "pg";

// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

const icon = (page: Page, gift: string): Locator => page.locator(".giftIcon").filter({ has: page.locator(`img[src$="/${gift}.webp"]`) });

/** Between the page and the real server: `lose()` lets the next gift reach the server, and cuts the line before any answer. `heard`: every frame the page is sent. */
export async function lossyLine(page: Page, heard: (frame: string) => void = () => undefined): Promise<{ readonly lose: () => void; readonly lost: () => number }> {
  let isNext = false;
  let lost = 0;
  await page.routeWebSocket(
    (url) => url.pathname === "/ws",
    (socket) => {
      const server = socket.connectToServer();
      let isCut = false;
      socket.onMessage((data) => {
        server.send(data);
        if (!isNext || !/"type":"(?:SEND_GIFT|CLASSIC_GIFT_SEND|CUP_TABLE_GIFT_SEND)"/u.test(String(data))) return;
        [isNext, isCut, lost] = [false, true, lost + 1];
        setTimeout(() => void socket.close({ code: 1012, reason: "cut by the test" }), 300);
        setTimeout(() => void server.close(), 300);
      });
      server.onMessage((data) => {
        if (isCut) return;
        heard(String(data));
        socket.send(data);
      });
    }
  );
  return { lose: () => (isNext = true), lost: () => lost };
}

/** Gives with the window. The turn that begins closes it, as every window at a table: then it is opened again. */
async function give(page: Page, to: string, gift: string): Promise<void> {
  await expect(async () => {
    if ((await page.locator(".giftDialog").count()) === 0) {
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: `Profile of ${to}` }).filter({ visible: true }).first().click({ timeout: 2_000 });
      await page.locator(".giftOpen").click({ timeout: 2_000 });
    }
    await page.locator(`.giftDialog [data-gift="gift.${gift}"]`).click({ timeout: 2_000 });
    await page.locator('.giftSend:not([aria-disabled="true"])').click({ timeout: 2_000 });
  }).toPass({ timeout: 40_000 });
}

/**
 * Two people at one table: what one gives stands by the other on both screens, and is paid for
 * once, also when the network is lost before the answer.
 */
export async function giveEachOther(hers: Page, his: Page, { marta, ben, database, line }: { readonly marta: { readonly id: string; readonly name: string }; readonly ben: { readonly name: string }; readonly database: Client; readonly line: Awaited<ReturnType<typeof lossyLine>> }): Promise<void> {
  const paid = async (): Promise<{ readonly times: number; readonly coins: number }> => {
    const { rows } = await database.query("SELECT count(*)::int AS times, coalesce(sum(delta), 0)::int AS coins FROM coin_ledger WHERE user_id = $1 AND reason = 'store_spend'", [marta.id]);
    return rows[0] as { times: number; coins: number };
  };
  const before = await paid();
  await Promise.all([expect(icon(his, "rose")).toBeVisible({ timeout: 60_000 }), expect(icon(hers, "rose")).toBeVisible({ timeout: 60_000 }), give(hers, ben.name, "rose")]);
  await expect(icon(his, "rose")).toHaveAttribute("data-at", "0");
  expect(await paid()).toEqual({ times: before.times + 1, coins: before.coins - 1_500 });

  const cut = line.lost();
  line.lose();
  await Promise.all([expect(icon(his, "bell")).toBeVisible({ timeout: 60_000 }), give(hers, ben.name, "bell")]);
  await expect.poll(line.lost).toBe(cut + 1);
  // Asked for again under the same name until it is answered: the window closes, or says that one must wait.
  await expect(icon(hers, "bell")).toBeVisible({ timeout: 30_000 });
  await hers.waitForTimeout(5_000);
  await expect(hers.locator(".reactionNotice")).toHaveCount(0);
  expect(await paid()).toEqual({ times: before.times + 2, coins: before.coins - 3_500 });
}
