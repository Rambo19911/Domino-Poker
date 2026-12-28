import { expect, test, type Page } from "@playwright/test";
import { crestOf, giveTeam, overlapsOf } from "./lobby-parts";
import { serverPort } from "./ports";

// The lobby's profile on a phone: the account's numbers to the left and the right
// of its picture. Each side lines its numbers and their names up on the edge that
// faces the picture, the two sides keep their rows level, and big numbers and long
// names still fit. The server is played by the test: only `/auth/me` answers.

const SIZES = [
  { width: 390, height: 844 },
  { width: 360, height: 740 }
] as const;
const THEMES = ["default", "luminous", "twilight"] as const;
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS"
};

interface Size {
  readonly width: number;
  readonly height: number;
}

interface Stats {
  readonly wins: number;
  readonly losses: number;
}

async function openLobby(page: Page, size: Size, theme: string, stats: Stats, language = "en"): Promise<void> {
  await page.setViewportSize(size);
  await page.addInitScript(
    ([name]) => {
      window.localStorage.setItem("domino-poker-auth-token", "profile-e2e-token");
      window.localStorage.setItem("domino-poker-theme", name as string);
    },
    [theme]
  );
  await page.route(
    (url) => Number(url.port) === serverPort,
    (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      if (new URL(request.url()).pathname === "/auth/me") {
        return route.fulfill({
          status: 200,
          headers: { ...CORS, "content-type": "application/json" },
          body: JSON.stringify({
            user: { id: "profile-e2e", publicKey: "x", username: "cup_phone", avatar: "avatar-01" },
            stats: { ...stats, gamesPlayed: stats.wins + stats.losses },
            rankBadge: null,
            balance: 20_000,
            language
          })
        });
      }
      return route.fulfill({ status: 404, headers: { ...CORS, "content-type": "application/json" }, body: '{"error":"not_found"}' });
    }
  );
  await page.goto("/");
  await expect(page.locator(".lobbyProfileStat")).toHaveCount(4);
}

interface Text {
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

/** Where the text of each number and each name is drawn: left side first, top row first. */
function statTexts(page: Page): Promise<{ value: Text; label: Text }[]> {
  return page.evaluate(() => {
    const textOf = (element: Element): Text => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const box = range.getBoundingClientRect();
      return { left: box.left, right: box.right, top: box.top };
    };
    return [...document.querySelectorAll(".lobbyProfileStat")].map((stat) => ({
      value: textOf(stat.querySelector(".lobbyProfileStatValue")!),
      label: textOf(stat.querySelector(".lobbyProfileStatLabel")!)
    }));
  });
}

const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1.5;

async function expectAligned(page: Page, width: number): Promise<void> {
  const [wins, rate, losses, games] = await statTexts(page);
  const where = JSON.stringify({ wins, rate, losses, games });
  // The left side: every number and every name ends on one edge, the picture's side.
  const leftEdge = wins!.value.right;
  for (const text of [wins!.label, rate!.value, rate!.label]) expect(near(text.right, leftEdge), where).toBe(true);
  // The right side: every one starts on one edge.
  const rightEdge = losses!.value.left;
  for (const text of [losses!.label, games!.value, games!.label]) expect(near(text.left, rightEdge), where).toBe(true);
  // The rows are level across the picture.
  expect(near(wins!.value.top, losses!.value.top), where).toBe(true);
  expect(near(rate!.value.top, games!.value.top), where).toBe(true);
  // The sides stand as far from the picture as each other, and inside the window.
  const picture = await page.locator(".lobbyProfileAvatar").boundingBox();
  expect(Math.abs(picture!.x - leftEdge - (rightEdge - (picture!.x + picture!.width))), where).toBeLessThanOrEqual(2);
  const texts = [wins, rate, losses, games].flatMap((stat) => [stat!.value, stat!.label]);
  expect(Math.min(...texts.map((text) => text.left)), where).toBeGreaterThanOrEqual(0);
  expect(Math.max(...texts.map((text) => text.right)), where).toBeLessThanOrEqual(width);
  // Nothing runs into the picture's column: not the name, not the title under it.
  const block = await page.locator(".lobbyProfileAvatarBlock").boundingBox();
  for (const text of [wins, rate].flatMap((stat) => [stat!.value, stat!.label])) expect(text.right, where).toBeLessThanOrEqual(block!.x);
  for (const text of [losses, games].flatMap((stat) => [stat!.value, stat!.label])) {
    expect(text.left, where).toBeGreaterThanOrEqual(block!.x + block!.width);
  }
  // Nothing scrolls sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

test.use({ contextOptions: { reducedMotion: "reduce" } });

test.describe("the lobby profile's numbers on a phone", () => {
  for (const size of SIZES) {
    for (const theme of THEMES) {
      test(`line up at ${size.width}x${size.height} in ${theme}`, async ({ page }) => {
        await openLobby(page, size, theme, { wins: 0, losses: 0 });
        await expectAligned(page, size.width);
      });
    }

    test(`big numbers still fit at ${size.width}x${size.height}`, async ({ page }) => {
      await openLobby(page, size, "default", { wins: 12_345, losses: 0 });
      await expect(page.locator(".lobbyProfileStatValue").nth(1)).toHaveText("100%");
      await expectAligned(page, size.width);
    });

    test(`a long name that wraps keeps the rows level at ${size.width}x${size.height}`, async ({ page }) => {
      // Spanish names the win rate "Porcentaje de victorias": two lines in a phone's column.
      await openLobby(page, size, "default", { wins: 1_234, losses: 4_321 }, "es");
      await expect(page.locator(".lobbyProfileStatLabel").nth(1)).toHaveText("Porcentaje de victorias");
      await expectAligned(page, size.width);
    });

    test(`a name of one long word breaks instead of running into a long title at ${size.width}x${size.height}`, async ({ page }) => {
      // Finnish: "Voittoprosentti" beside the title of 1 234 wins, "Maailmankaikkeuden jumala".
      await openLobby(page, size, "default", { wins: 1_234, losses: 4_321 }, "fi");
      await expect(page.locator(".lobbyProfileStatLabel").nth(1)).toHaveText("Voittoprosentti");
      await expectAligned(page, size.width);
    });
  }
});

// Beside the wheel the way to one's team sits on the rim of the picture: at its lower left, and where the wheel comes up
// to the picture, at its lower right.
test.describe("the crest on the rim of the picture", () => {
  const middleOf = ({ x, y, width, height }: Size & { readonly x: number; readonly y: number }) => ({ x: x + width / 2, y: y + height / 2 });
  /** What the crest lies on that it may not. */
  const under = async (page: Page): Promise<readonly string[]> => (await overlapsOf(page)).filter((pair) => pair.includes("Teams"));

  for (const width of [821, 900, 1100, 1180, 1181, 1280, 1366, 1920])
    test(`stands on it at ${width}x768, clear of the wheel and of every word, and a guest's in the same place`, async ({ page }) => {
      const size = { width, height: 768 };
      const picture = page.locator(".lobbyCrestRim > .crestPicture");
      await page.setViewportSize(size);
      await page.goto("/");
      await expect(crestOf(page)).toHaveAccessibleName("Teams");
      const guests = (await picture.boundingBox())!;
      expect(await under(page), "a guest's").toEqual([]);

      for (const team of [null, "Night Owls"]) {
        if (team !== null) await giveTeam(page, team);
        await openLobby(page, size, "default", { wins: 12_345, losses: 4_321 });
        await expect(crestOf(page)).toHaveAccessibleName(team ?? "Teams");
        const box = (await picture.boundingBox())!;
        const [crest, avatar] = [middleOf(box), (await page.locator(".lobbyProfileAvatar").boundingBox())!];
        const centre = middleOf(avatar);
        expect(Math.abs(Math.hypot(crest.x - centre.x, crest.y - centre.y) - avatar.width / 2), "its middle is on the rim").toBeLessThan(8);
        expect(crest.y, "in the lower half").toBeGreaterThan(centre.y + 30);
        expect(crest.x < centre.x ? "left" : "right").toBe(width > 1180 ? "left" : "right");
        expect(box.x + box.width, "in the window").toBeLessThanOrEqual(width);
        await expect.poll(() => under(page), { message: team ?? "no team" }).toEqual([]);
        // Classic Domino alone has its plate where a guest's crest would be: only there it stands lower.
        if ((await page.locator(".gameBranchWheel").count()) !== 1) expect(box).toEqual(guests);
      }
    });
});
