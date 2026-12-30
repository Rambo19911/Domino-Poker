import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";

import { teamTexts } from "../../apps/web/lib/teams/texts";
import { asLeader, asMember, NOW, outside, person, wants } from "../../apps/web/test/teams/answers";
import { expectBehind, expectInside, isOver, LAPTOP, linesIn, objectOf, PHONE, playServer, seenIn, wear, type Size } from "./decor-parts";

// The room Teams stands in: what waits in the places that are still empty, and that the hall is one picture behind all of
// it, on a computer and on a phone. What stands where in the layer is asked in teams.spec.ts.

const FULL_HD = { width: 1920, height: 1080 };
const SMALL_PHONE = { width: 360, height: 640 };
const t = teamTexts("en");
const layer = (page: Page) => page.locator(".teamsLayer");
/** All of it is read: it opens at its end. */
const chatOf = (lines: readonly object[] = []) => ({ "/teams/chat": { teamId: "team-Owls", lines, requests: [], readSeq: lines.length } });
/** What has happened, one line each: nobody has written. */
const happened = (many: number) => Array.from({ length: many }, (_, nth) => ({ seq: nth + 1, at: NOW, kind: "joined", player: { u: null, name: `Mate ${nth}` } }));

async function open(page: Page, size: Size, told: Readonly<Record<string, object>>, guest = false): Promise<void> {
  await playServer(page, { size, guest }, () => [], told);
  await page.goto("/#teams");
  await expect(layer(page).locator("h2")).toBeVisible();
  // The sign of the development server lies over the emoji on a phone.
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await layer(page).evaluate((whole) => Promise.all(whole.getAnimations({ subtree: true }).filter(({ timeline }) => timeline === document.timeline).map(({ finished }) => finished)));
}
const team = (mine: object, lines?: readonly object[]) => ({ "/teams/mine": mine, ...chatOf(lines) });

const EMPTY = [
  ["the free places, for a member", "freePlaces", t("roomFor", { count: 7 }), team(asMember()), "members"],
  ["the free places on a leader's phone", "freePlaces", t("roomFor", { count: 7 }), team(asLeader()), "members"],
  ["a chat in which nobody has written", "noWords", t("chatEmpty"), team(asMember(), happened(2)), "tabChat"],
  ["the list of teams while there is none", "noTeams", t("noTeamsYet"), { "/teams/mine": outside(), "/teams/list": { teams: [], isAnyTeam: false, joinAnotherFrom: null } }, null]
] as const;

test.describe("what waits in an empty place of Teams", () => {
  for (const [what, place, words, told, tab] of EMPTY)
    for (const size of what.includes("phone") ? [PHONE, SMALL_PHONE] : [LAPTOP, FULL_HD, { width: 1280, height: 640 }, { width: 900, height: 650 }, PHONE, SMALL_PHONE])
      test(`is seen whole over its words at ${size.width}x${size.height}, and nothing is moved by it: ${what}`, async ({ page }) => {
        await open(page, size, told);
        if (tab !== null && size.width <= 820) await page.getByRole("tab", { name: t(tab) }).click();
        await expect(objectOf(page, place).locator(".decorPicture")).toHaveAttribute("data-ready", /.*/u);
        const seen = await seenIn(page, place);
        expectInside(seen);
        const [said] = await linesIn(page, `.emptyPlace[data-place="${place}"] p`);
        expect(said!.words).toBe(words);
        for (const thing of seen.seen) {
          expect(isOver(thing, said!)).toBe(false);
          expect(thing.x + thing.width / 2, "in the middle of its words").toBeCloseTo(said!.x + said!.width / 2, -1);
          for (const line of await linesIn(page, ".teamsLayer")) expect(isOver(thing, line), line.words).toBe(false);
        }
        // On a phone the other tabs are there and not seen, as are the leader's rows after the first free one.
        await expectBehind(page, size.width > 820 ? ".teamsLayer" : { members: ".tmMembers li:not(.tmFree)", tabChat: ".tmChat", none: ".tmTeams" }[tab ?? "none"]);
      });

  test("gives its room to what happens in the chat", async ({ page }) => {
    await open(page, LAPTOP, team(asMember(), happened(40)));
    await expect(page.locator('[data-seq="40"]')).toBeInViewport({ ratio: 1 });
    await expect(page.getByText(t("chatEmpty"))).toBeHidden();
  });

  test("is gone once somebody writes", async ({ page }) => {
    await open(page, LAPTOP, team(asMember(), [...happened(2), { seq: 3, at: NOW, kind: "text", author: person("Ann"), text: "Hello" }]));
    await expect(page.getByText("Hello")).toBeVisible();
    await expect(page.locator('.emptyPlace[data-place="noWords"]')).toHaveCount(0);
  });
});

test.describe("the bank on a phone", () => {
  for (const size of [PHONE, SMALL_PHONE])
    for (const [what, requests, isLarge] of [["fills its tab as long as nothing else is on it", [], true], ["makes room for who asks for coins", [wants("Cid")], false]] as const)
      test(`${what} (${size.width}x${size.height})`, async ({ page }) => {
        await open(page, size, team(asMember({ bank: 0, requests: [...requests] })));
        await page.getByRole("tab", { name: t("bank") }).click();
        const box = async (part: string) => (await page.locator(part).boundingBox())!;
        const [safe, go, tabs] = [await box(".tmBank > .tmSafe"), await box(".tmBank .tmPair"), await box(".tmTabs")];
        expect(safe.width > size.width * 0.6).toBe(isLarge);
        expect(safe.y).toBeGreaterThanOrEqual(tabs.y + tabs.height);
        expect(go.y + go.height, "all of it without scrolling").toBeLessThan(size.height);
        for (const line of await linesIn(page, ".tmBank")) expect(isOver(safe, line), line.words).toBe(false);
      });
});

/** The colours along a strip of the screen, one for each of its columns. */
async function columnsOf(page: Page, clip: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }): Promise<readonly (readonly number[])[]> {
  const { data, info } = await sharp(await page.screenshot({ clip })).resize(clip.width, 1, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return Array.from({ length: info.width }, (_, x) => [...data.subarray(x * 3, x * 3 + 3)]);
}
const lightOf = (colour: readonly number[]): number => colour.reduce((sum, one) => sum + one, 0) / 3;

test.describe("the hall of Teams", () => {
  // The lightest ground there is: an edge would be seen best on it.
  test("goes over into the columns beside it without an edge", async ({ page }) => {
    await open(page, LAPTOP, team(asMember()));
    await wear(page, "pop-out");
    await layer(page).locator(".tmRoom").evaluate((room) => room.append(Object.assign(document.createElement("style"), { textContent: ".tmTeam > *, .tmChat > *, .backgroundMotion, .tmArt { visibility: hidden }" })));
    const panel = (await page.locator(".cupPanel").boundingBox())!;
    const light = (await columnsOf(page, { x: Math.round(panel.x) + 20, y: Math.round(panel.y) + 120, width: Math.round(panel.width) - 40, height: 30 })).map(lightOf);
    const steps = light.slice(6).map((one, x) => Math.abs(one - light[x]!));
    expect(Math.max(...light) - Math.min(...light), "it is lit in the middle").toBeGreaterThan(30);
    expect(Math.max(...steps)).toBeLessThan(9);
  });

  const [RED, GREEN, BLUE] = [0, 1, 2];
  for (const [look, cloth] of [["", GREEN], ["winter", BLUE], ["autumn", RED], ["crystal-cave", BLUE]] as const)
    test(`has a light on its velvet that leaves it its colour (${look || "default"})`, async ({ page }) => {
      await open(page, LAPTOP, team(asMember()));
      await wear(page, look);
      const art = (await page.locator(".tmArt").boundingBox())!;
      // Between the arch and the crest, where only folds are, and the light ends.
      const patch = async () => {
        const all = await columnsOf(page, { x: Math.round(art.x + art.width * 0.02), y: Math.round(art.y + art.height * 0.45), width: 24, height: 60 });
        return [RED, GREEN, BLUE].map((nth) => all.reduce((sum, colour) => sum + colour[nth]!, 0) / all.length);
      };
      const strongest = (colour: readonly number[]) => colour.indexOf(Math.max(...colour));
      // The cloth is a picture, and on a busy computer it is painted after its look is on: until then the light lies on the bare floor.
      await expect.poll(async () => strongest(await patch()), "the cloth under the light").toBe(cloth);
      const lit = await patch();
      await page.addStyleTag({ content: ".tmArt::before { content: none !important }" });
      await expect.poll(async () => strongest(await patch()), "the cloth without it").toBe(cloth);
      const dark = await patch();
      expect(lightOf(lit)).toBeGreaterThan(lightOf(dark) * 1.2);
      expect(Math.min(...lit) / Math.max(...lit)).toBeCloseTo(Math.min(...dark) / Math.max(...dark), 0);
    });

  test("has no bright block under the words while the marble of a store theme is still on its way", async ({ page }) => {
    let held = 0;
    // Only the picture that is seen, and not one that cuts something out by its shape: a browser asks for these one by one.
    await page.route("**/assets/decor/base/stand.avif", (route) => ((held += 1) === 1 ? undefined : route.continue()));
    const colour = page.waitForResponse("**/assets/decor/base/stand-lacquer.avif");
    await open(page, LAPTOP, team(asMember()));
    await wear(page, "confetti");
    await colour;
    await page.waitForTimeout(500);
    expect(held).toBeGreaterThan(0);
    const { x, y, width, height } = (await page.locator(".tmHall").boundingBox())!;
    const block = await columnsOf(page, { x: Math.round(x + width * 0.2), y: Math.round(y + height * 0.5), width: Math.round(width * 0.6), height: 20 });
    expect(Math.max(...block.map(lightOf))).toBeLessThan(70);
  });

  for (const size of [PHONE, SMALL_PHONE])
    test(`is all of a guest's phone of ${size.width}x${size.height}, from its ceiling to its floor, and only one picture comes for it`, async ({ page }) => {
      const asked: string[] = [];
      page.on("request", (request) => void (request.url().includes("/teams/hall/") && asked.push(new URL(request.url()).pathname)));
      await open(page, size, {}, true);
      const [hall, head] = [(await page.locator(".tmHall").boundingBox())!, (await page.locator(".tmHead").boundingBox())!];
      expect(hall.y).toBeLessThanOrEqual(head.y + head.height);
      expect(hall.y + hall.height).toBeGreaterThanOrEqual(size.height);
      expect(hall.x).toBeLessThanOrEqual(0);
      expect(hall.x + hall.width).toBeGreaterThanOrEqual(size.width);
      expect([...new Set(asked)]).toEqual(["/assets/teams/hall/standard-phone.avif"]);
    });
});
