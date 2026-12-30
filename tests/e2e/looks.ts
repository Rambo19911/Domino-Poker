import type { Locator, Page } from "@playwright/test";

/** What is wrong with the backgrounds of this page: a line for each picture that had not its own motion on it. */
type Watched = Window & { __mixedLooks?: Set<string> };

/**
 * From now on looks in every frame whether what moves on a background belongs to the look of its picture: never the
 * things of another look, never two layers. Call before the page is opened, and ask with `mixedLooks`.
 */
export async function watchLooks(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const mixed = ((window as Watched).__mixedLooks = new Set<string>());
    const ask = (): void => {
      for (const shell of document.querySelectorAll(".lobbyShell, .mpLobby, .spRoomBg, .mpRoomBg")) {
        const { backgroundImage } = getComputedStyle(shell);
        const picture = /\/themes\/([\w-]+)\/|\/seasons\/([\w-]+)\//u.exec(backgroundImage)?.slice(1).find(Boolean) ?? "default";
        const layers = [...shell.querySelectorAll<HTMLElement>(":scope > .backgroundMotion")].filter((layer) => layer.getClientRects().length > 0).map((layer) => layer.dataset.look);
        if (layers.length > 1 || (layers.length === 1 && layers[0] !== picture)) mixed.add(`${layers.join(" and ")} over the picture of ${picture}`);
      }
      requestAnimationFrame(ask);
    };
    requestAnimationFrame(ask);
  });
}

export const mixedLooks = (page: Page): Promise<string[]> => page.evaluate(() => [...(window as Watched).__mixedLooks!]);

/** How many pixels each thing that moves on a picture of the standard look is from where the picture has the place for it. */
export async function awayFromPlace(layer: Locator): Promise<readonly number[]> {
  return layer.evaluate((motion) => {
    const place = motion.parentElement!.getBoundingClientRect();
    // The picture is 1600 x 900 and lies `center / cover`.
    const unit = Math.max(place.width / 1600, place.height / 900);
    return [...motion.querySelectorAll(".backgroundLight, .backgroundPiece")].map((thing) => {
      const box = thing.getBoundingClientRect();
      const told = (property: string): number => Number(getComputedStyle(thing).getPropertyValue(property));
      // A light is told by its middle, a piece of the picture by its corner.
      const middle = [told("--x") + told("--wide") / 2, told("--y") + told("--high") / 2];
      const [x, y] = [place.x + place.width / 2 + (middle[0]! - 800) * unit, place.y + place.height / 2 + (middle[1]! - 450) * unit];
      return Math.hypot(box.x + box.width / 2 - x, box.y + box.height / 2 - y);
    });
  });
}
