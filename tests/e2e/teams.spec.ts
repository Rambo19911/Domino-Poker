import { createHash, randomUUID } from "node:crypto";

import { CREST_SIZES, TEAM_CONFIG, TEAM_PRICE, type PublicKey } from "@domino-poker/shared";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { Client } from "pg";

import { getAppStrings, type Locale } from "../../apps/web/lib/i18n";
import { DEFAULT_GLASS_SETTINGS, GLASS_CHANGE_EVENT, GLASS_SETTINGS_KEY, glassCss } from "../../apps/web/lib/glass/settings";
import { crystalPictures } from "../../apps/web/lib/teams/crystalPictures";
import { teamTexts } from "../../apps/web/lib/teams/texts";
import { THEME_IDS } from "../../apps/web/lib/theme";
import { friendTexts } from "../../apps/web/lib/friends/texts";
import { asLeader, asMember, HOUR, outside, person, toJoin, wants } from "../../apps/web/test/teams/answers";
import { grown, matesOf } from "../../apps/web/test/teams/crystals";
import { LAPTOP, PHONE, playServer, wear } from "./decor-parts";
import { crestOf, overlapsOf } from "./lobby-parts";
import { serverOrigin } from "./ports";
import { pressUntil } from "./press-until";
import { readings, type Reading } from "./readable";

// The layer of Teams over the lobby: how one comes to it and away again, what stands where in it on a computer and on a
// phone, and that it is read in every look. First with a server played by the test, then with the real one.

const FULL_HD = { width: 1920, height: 1080 };
const SMALL_PHONE = { width: 360, height: 640 };
const labels = getAppStrings("en");

/** A team whose name is as long as one may be, in the widest letters. */
const LONGEST = { name: "WWWWWWWWW WWWWWWWWWW", tag: "WWWW" };

/** The parts of the layer, each by what a player would call it. */
const PARTS = {
  "the crest in the head": ".tmHeadCrest",
  "the name": ".tmHead h2",
  "the tag, and who is online": ".tmHeadWords",
  "when it closes": ".tmEnds > p",
  "the way to stop that": ".tmEnds > .uiButton",
  "the way out": ".tmCorner",
  "the tabs": ".tmTabs",
  "the team": ".tmLists, .tmPage",
  "the crest in the hall": ".tmArt > :is(img, .reliefIcon)",
  "the chat": ".tmChat"
};

const layer = (page: Page) => page.locator(".teamsLayer");

interface Opened {
  readonly language?: Locale;
  /** What else the server says, by the address asked. */
  readonly told?: Readonly<Record<string, object>>;
  readonly guest?: boolean;
  /** By this leader's link. */
  readonly invite?: string;
  /** What the account has; a few without it. */
  readonly coins?: number;
}

/** The layer opened by its address, for an account to whom the server says this of its team. */
async function openLayer(page: Page, size: { readonly width: number; readonly height: number }, mine: object, { language = "en", told = {}, guest = false, invite, coins }: Opened = {}): Promise<void> {
  const chat = "teamId" in mine ? { "/teams/chat": { teamId: mine.teamId, lines: [], requests: [], readSeq: 0 } } : {};
  await playServer(page, { size, language, guest }, () => [], { "/teams/mine": mine, ...chat, ...told });
  if (coins !== undefined)
    await page.route("**/auth/me", (route) => {
      const user = { id: "u-marta", publicKey: "0123456789abcdef0123456789abcdef", username: "Marta", avatar: "avatar-02" };
      return route.fulfill({ headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" }, json: { user, stats: { wins: 1, losses: 1, gamesPlayed: 2 }, rankBadge: null, balance: coins, language } });
    });
  await page.goto(invite === undefined ? "/#teams" : `/#team=${invite}`);
  await expect(layer(page).locator("h2")).toHaveText("name" in mine ? (mine.name as string) : "Teams");
  // It grows out of the lobby, and is not where it will be before that. What goes by the scrolling of a column never ends by itself.
  await layer(page).evaluate((whole) => Promise.all(whole.getAnimations({ subtree: true }).filter(({ timeline }) => timeline === document.timeline).map(({ finished }) => finished)));
}

/** All that is ever said at once to who is in no team: how their last one ended, who did not let them in, whom they have asked, the days to wait, and coins too few. */
const everythingOutside = () => {
  const from = Date.now() + 5.5 * 24 * HOUR;
  const ended = { how: "removed", team: LONGEST.name, at: Date.now(), share: 1_250_000, reason: "Two weeks away, and no answer to any of us" } as const;
  return {
    "/teams/mine": outside({ ended, refusedBy: [{ teamId: "team-Bears", name: "Bears" }], applied: [toJoin("Wolves", { leader: { name: "W".repeat(20), seenAt: null } })] }),
    "/teams/list": { teams: [toJoin("Foxes", { ...LONGEST, applyFrom: from }), toJoin("Owls")], isAnyTeam: true, joinAnotherFrom: from }
  };
};
const INVITE = "K7QM2X";

/** The account of `playServer`. */
const MARTA = "0123456789abcdef0123456789abcdef" as PublicKey;
const WIDEST = "W".repeat(20);
/** So many days ago at noon: a day has passed at midnight, whatever the hour is now. */
const daysAgo = (days: number): number => new Date().setHours(12, 0, 0, 0) - days * 24 * HOUR;
/** Marta leads: one of each tone, all that is worn in a row, and names as wide as one may be. `more` of them came to stay. Whoever stands further down has put less into the crystal, the tenth nothing. */
const martasTeam = (more = 0) =>
  asLeader({
    ...LONGEST,
    members: [
      { player: { ...person(WIDEST), u: MARTA }, loadout: { frame: "frame.gold-casino", plate: "plate.emerald" }, isLeader: true, invested: 888_888_888, presence: { online: true }, canLead: false, removal: null },
      ...[0, 6, 7, 10, ...Array.from({ length: more }, () => 1)].map((days, nth) => ({
        player: { ...person(`Mate ${nth}`), name: nth % 2 === 0 ? `${nth}${WIDEST.slice(1)}` : `Mate ${nth}` },
        ...(nth === 1 ? { loadout: { plate: "plate.steel" } } : {}),
        isLeader: false,
        invested: Math.floor(888_888_888 / 12 ** (nth + 1)),
        presence: { online: false as const, seenAt: daysAgo(days) },
        canLead: true,
        removal: { share: 0 }
      }))
    ]
  });
/** The parts of a member's row, none over another. */
const MEMBER_PARTS = { "a face": ".tmMembers .cupAvatar", "a name": ".tmMate > span", "the crown": ".tmMate > img", "the way to remove one": ".tmRemove", "how long away": ".tmSeen", "how much was invested": ".tmSum", "the dots": ".tmMembers .moreMenu", "a way to invite": ".tmFree button", "how many": ".tmMembers .tmPlaces" };
/** The parts of the list of what waits. */
const WAITING_PARTS = {
  "its name": ".tmRequests h3",
  "one tick for all": ".tmApproveAll",
  "what is left": ".tmLeft",
  "a face": ".tmRequests .cupAvatar",
  "a name": ".tmAskName > :first-child",
  "when": ".tmAskName > time",
  "how much and what for": ".tmRequests li .tmAsks",
  "what is said under it": ".tmRequests li p:not(.tmAskName, .tmAsks)",
  "a sign": ".tmSigns > button"
};
/** As long as a reason may be. */
const LONGEST_REASON = `${"Der Raum mit einer Million um 21:00, und danach der Wochenpokal ".repeat(2).slice(0, TEAM_CONFIG.reasonLength - 1)}!`;
/** All that can wait for a leader at once: three who want to join a full team, and all its nine other members who ask for coins, the last ones for more than there is. */
const muchWaits = () => {
  const mine = martasTeam(TEAM_CONFIG.maxMembers - martasTeam().members.length);
  const requests = mine.members.slice(1).map(({ player }, nth) => ({ ...wants("Ben", 111_111_111 * (nth + 1)), requestId: `request-${nth}`, player, reason: nth % 2 === 0 ? LONGEST_REASON : "The cup", at: daysAgo(nth) }));
  return { ...mine, bank: 888_888_888, applicants: [person("Ada"), { ...person("B"), name: "B".repeat(20) }, { ...person("C"), name: WIDEST }], requests };
};
/** Marta has asked, and so has another. */
const whoWaits = () => asMember({ requests: [wants("Cid", 200), { ...wants("Ben", 300), player: { ...person("Marta"), u: MARTA } }], may: { save: false, request: false }, payoutsFrom: Date.now() + 3 * 24 * HOUR });
/** The parts of the bank, and of its windows. */
const BANK_PARTS = { "the safe": ".tmBank > .tmSafe", "its name": ".tmBank h3", "the way to the history": ".tmQuiet", "the sum": ".tmBank .tmBankSum", "the way to put coins in": ".tmPair .uiButton" };
const DEPOSIT_PARTS = {
  "the title": ".tmAmount h2",
  "the way out": ".tmAmount .uiIconButton",
  "what is in the bank": ".tmAmountPicture > div",
  "an amount": ".tmAmount .cupDonateAmounts button",
  "the name of the field": ".tmAmount .uiFieldLabel",
  "what is wrong with it": ".tmAmount .uiFieldError",
  "the field": ".tmAmount .uiFieldBox",
  "what one has, and keeps": ".tmSums > div",
  "that it stays": ".tmNote",
  "the button": ".tmGo > .uiButton"
};
/** Those of the windows in which coins are given or asked for, or a request is declined. */
const PAYOUT_PARTS = {
  ...DEPOSIT_PARTS,
  "what is in the bank": ".tmAmountPicture > .tmSafe + div",
  "the name of the field": ".tmAmountBody > .uiField > .uiFieldLabel",
  "the field": ".tmAmountBody > .uiField > .uiFieldBox",
  "a face": ":is(.tmAmount, .tmDecline) :is(.lobbyProfileAvatar, .tmEverybody > .cupAvatar)",
  "whose it is": ":is(.tmAmount, .tmDecline) .tmGets > strong",
  "what they ask for": ":is(.tmAmount, .tmDecline) .tmGets > .tmAsks",
  "to whom": ".tmToWhom",
  "the title of a no": ".tmDecline h2",
  "the way out of it": ".tmDecline .uiIconButton",
  "the name of a reason": ".tmReason .uiFieldLabel",
  "how long it is": ".tmCount",
  "the reason": ".tmReason .uiFieldBox"
};
/** Those of the windows after which nothing is as it was. */
const ASKING_PARTS = {
  "the question": ".tmAsking h2",
  "the way out": ".tmAsking .uiIconButton",
  "whom or what it is about": ".tmAbout > :first-child, .tmWayPicture",
  "the words of a way": ".tmWays > button > :not(.tmWayPicture)",
  "the main sentence": ".tmAbout > p",
  "a day or a sum": ".tmSums > div",
  "all who get it": ".tmFaces > .cupAvatar",
  "what it comes to": ".tmAsking .cupConfirmTerms > li",
  "the name of the field": ".tmAsking .uiFieldLabel",
  "how long the reason is": ".tmAsking .tmCount",
  "the field": ".tmAsking .uiFieldBox",
  "a button": ".tmAsking .dialogActions > .uiButton"
};
/** The way in which a team closes in three days, by its leader or by another member. */
const inThreeDays = (by: ReturnType<typeof person>) => ({ at: Date.now() + 3 * 24 * HOUR, by });
const HISTORY_PARTS = { "the title": ".tmHistory h2", "what is in the bank": ".tmHistory .tmCoins", "the way out": ".tmHistory .uiIconButton", "a day": ".tmHistory h3", "when": ".tmHistory time", "a face": ".tmHistory li > .cupAvatar", "who": ".tmHistory .tmMove", "how much": ".tmHistory li > b", "what was in it then": ".tmHistory .tmAfter" };
/** As many digits as a team that has played for years could have. */
const TWELVE_DIGITS = 888_888_888_888;
/** One who puts in all of it and one who is given a part, with names as wide as one may be. */
const largeMoves = () => {
  const [from, to] = [person(WIDEST), { ...person("M"), name: "M".repeat(20) }];
  const rows = [
    { at: daysAgo(1) + 5, delta: -888_888_888, balance: TWELVE_DIGITS, reason: "grant", member: to, by: from },
    { at: daysAgo(1), delta: TWELVE_DIGITS, balance: TWELVE_DIGITS, reason: "deposit", member: from, by: from }
  ];
  return { "/teams/history": { rows, next: null } };
};
const byInvite = (more = {}) => ({ [`/teams/by-invite/${INVITE}`]: { team: toJoin("Foxes", more) } });

/** What stands in front of who is in no team, and beside it. */
const OUTSIDE_PARTS = {
  "the head": ".tmHead h2",
  "the way out": ".tmCorner",
  "the title of the presentation": ".tmPresents > h3",
  "the presentation": ".tmShow",
  "its bars": ".tmShowBars",
  "the crest of the link": ".tmArt > :is(img, .reliefIcon)",
  "whose link it is": ".tmInvited > h3",
  "its leader": ".tmFacts",
  "why not, or whom one waits for": ".tmInvited > p:not(.tmFacts)",
  "its button": ".tmInvited .uiButton",
  "what one has": ".tmSaved",
  "Create": ".tmFounding > .uiButton",
  "how it ended": ".tmEnded",
  "the teams": ".tmTeams"
};
/** The parts of a row. */
const ROW_PARTS = { "a crest": ".tmCrest", "a name": ".tmName > b", "a tag": ".tmName > small", "its level, or whom one waits for": ".tmWho > small", "how many are in it": ".tmTeams .tmPlaces", "a button": ".tmTeams li .uiButton" };

const boxOf = async (page: Page, part: string) => (await page.locator(part).boundingBox())!;

test.describe("the layer of Teams", () => {
  for (const size of [LAPTOP, FULL_HD, { width: 1280, height: 640 }, { width: 1100, height: 768 }, { width: 900, height: 650 }])
    test(`has everything side by side at ${size.width}x${size.height}, and nothing lies over anything`, async ({ page }) => {
      await openLayer(page, size, asMember(LONGEST), { language: "hu" });
      expect(await overlapsOf(page, PARTS)).toEqual([]);
      // The longest name is whole.
      expect(await page.locator(".tmHead h2").evaluate((name) => name.scrollWidth - name.clientWidth)).toBe(0);
      const [team, chat, panel] = [await boxOf(page, ".tmTeam"), await boxOf(page, ".tmChat"), await boxOf(page, ".teamsLayer .cupPanel")];
      for (const column of [team, chat]) expect(column.y + column.height, "down to the edge").toBeCloseTo(panel.y + panel.height, -1);
      const isWide = size.width > 1000;
      await expect(page.locator(".tmStage")).toBeVisible({ visible: isWide });
      if (!isWide) return;
      const hall = await boxOf(page, ".tmStage");
      expect([team.x + team.width, hall.x + hall.width].map(Math.round), "one beside the other").toEqual([hall.x, chat.x].map(Math.round));
    });

  // A line of the chat with its name is 38 px high, or 57 with two rows of words, and the field to write in 73.
  for (const [size, lines, high] of [[LAPTOP, 10, 59], [FULL_HD, 18, 50]] as const)
    test(`has room for ${lines} lines of the chat at ${size.width}x${size.height}`, async ({ page }) => {
      await openLayer(page, size, asLeader());
      const chat = await boxOf(page, ".tmChat");
      expect(chat.height - 73).toBeGreaterThanOrEqual(lines * high);
      expect(chat.width).toBeGreaterThanOrEqual(400);
    });

  for (const look of ["default", "winter", "bubbles"])
    test(`has the crest standing on the middle of the marble (${look})`, async ({ page }) => {
      await openLayer(page, LAPTOP, asMember());
      await putOn(page, look);
      // The upper edge of the marble's side, from the stand's own picture: the first dark row under the light of its top.
      const [hall, crest] = [await boxOf(page, ".tmHall"), await boxOf(page, ".tmArt > :is(img, .reliefIcon)")];
      const marble = look === "bubbles" ? { top: hall.y + hall.height * 0.12, bottom: hall.y + hall.height * 0.38 } : { top: hall.y + hall.height * 0.71, bottom: hall.y + hall.height * 0.77 };
      const foot = crest.y + crest.height * 0.97;
      expect(foot).toBeGreaterThan(marble.top);
      expect(foot).toBeLessThan(marble.bottom);
      expect(crest.x + crest.width / 2).toBeCloseTo(hall.x + hall.width / 2, 0);
    });

  for (const size of [PHONE, SMALL_PHONE])
    test(`has one part at a time on a phone of ${size.width}x${size.height}, over the whole screen`, async ({ page }) => {
      await openLayer(page, size, asMember(LONGEST), { language: "hu" });
      const t = teamTexts("hu");
      await expect(page.getByRole("tab")).toHaveText([t("tabChat"), t("bank"), t("members")]);
      for (const [nth, shown] of [".tmChat", ".tmPage", ".tmPage"].entries()) {
        await page.getByRole("tab").nth(nth).click();
        expect(await overlapsOf(page, PARTS)).toEqual([]);
        const part = await boxOf(page, shown);
        expect([part.x, part.width, part.y + part.height]).toEqual([0, size.width, size.height]);
      }
      expect(await layer(page).evaluate((whole) => [...whole.querySelectorAll("*")].filter((part) => part.getBoundingClientRect().right > innerWidth + 0.5).map(({ className }) => className))).toEqual([]);
      expect(await page.locator(".teamsLayer .cupPanel").evaluate((panel) => getComputedStyle(panel, "::before").content), "no corners").toBe("none");
      await expect(page.locator(".tmStage")).toHaveCount(0);
    });

  for (const size of [LAPTOP, FULL_HD, { width: 1280, height: 640 }, { width: 900, height: 650 }, PHONE, SMALL_PHONE])
    test(`has a row for each member and for each empty place at ${size.width}x${size.height}, however wide the names are`, async ({ page }) => {
      const mine = martasTeam();
      await openLayer(page, size, mine, { language: "lv" });
      const isPhone = size.width <= 820;
      if (isPhone) await page.getByRole("tab", { name: teamTexts("lv")("members") }).click();
      await expect(page.locator(".tmMembers li:has(.tmMate)")).toHaveCount(mine.members.length);
      await expect(page.locator(".tmFree:visible")).toHaveCount(isPhone ? 1 : TEAM_CONFIG.maxMembers - mine.members.length);
      await expect(page.locator(".tmSum")).toHaveCount(isPhone ? 0 : mine.members.length);
      expect(await overlapsOf(page, MEMBER_PARTS)).toEqual([]);
      const outsideOf = await page.locator(".tmMembers").evaluate((part) => {
        const column = part.closest(".tmLists, .tmPage")!.getBoundingClientRect();
        return [...part.querySelectorAll("*")].map((one) => [one.className, one.getBoundingClientRect()] as const).filter(([, box]) => box.width > 0 && (box.left < column.left || box.right > column.right)).map(([what]) => what);
      });
      expect(outsideOf, "nothing reaches out of its column").toEqual([]);
      // The words of all the rows end in one line, and so do their coins.
      for (const what of [".tmSeen", ...(isPhone ? [] : [".tmSum"])]) {
        const ends = await page.locator(what).evaluateAll((all) => all.map((one) => Math.round(one.getBoundingClientRect().right)));
        expect(new Set(ends).size, what).toBe(1);
      }
      const cut = await page.locator(".tmMate > span").evaluateAll((all) => all.filter((one) => one.scrollWidth > one.clientWidth).map((one) => one.clientWidth));
      expect(cut.filter((width) => width < 55), "of a name that is cut some letters are read").toEqual([]);
      // All rows are as high; only who can be removed may need a second line.
      expect(await page.locator(".tmMembers li:not(:has(.tmRemove)):visible").evaluateAll((all) => [...new Set(all.map((one) => Math.round(one.getBoundingClientRect().height)))])).toEqual([isPhone ? 52 : size.width >= 1600 ? 43 : 31]);
    });

  for (const size of [LAPTOP, FULL_HD, { width: 1280, height: 640 }, { width: 900, height: 650 }, PHONE, SMALL_PHONE])
    test(`has a row for each who waits at ${size.width}x${size.height}, with all the ticks one under the other`, async ({ page }) => {
      const mine = muchWaits();
      await openLayer(page, size, mine, { language: "lt" });
      if (size.width <= 820) await page.getByRole("tab", { name: teamTexts("lt")("bank") }).click();
      await expect(page.locator(".tmRequests li")).toHaveCount(12);
      await expect(page.locator(".tmNumber")).toHaveText("12");
      expect(await overlapsOf(page, WAITING_PARTS)).toEqual([]);
      const outsideOf = await page.locator(".tmRequests").evaluate((part) => {
        const column = part.closest(".tmLists, .tmPage")!.getBoundingClientRect();
        return [...part.querySelectorAll("*")].map((one) => [one.className, one.getBoundingClientRect()] as const).filter(([, box]) => box.width > 1 && (box.left < column.left || box.right > column.right)).map(([what]) => what);
      });
      expect(outsideOf, "nothing reaches out of its column").toEqual([]);
      const ticks = await page.locator('.tmApproveAll > .iconSvg, .tmSigns > [data-is="yes"] > .iconSvg').evaluateAll((all) => all.map((one) => ((box) => Math.round(box.left + box.width / 2))(one.getBoundingClientRect())));
      expect(ticks).toHaveLength(13);
      expect(Math.max(...ticks) - Math.min(...ticks)).toBeLessThanOrEqual(1);
      // Of a long reason two lines are enough in a list.
      expect(await page.locator(".tmRequests .tmAsks").evaluateAll((all) => Math.max(...all.map((one) => Math.round(one.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(one).lineHeight)))))).toBe(2);
    });

  const rowsOf = (title: Locator): Promise<number> => title.evaluate((words) => Math.round(words.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(words).lineHeight)));

  /** Nothing in a window for coins lies over anything or reaches out of it, and all of it is on the screen. Then it is closed. */
  async function expectRoom(page: Page, window: Locator, parts: Readonly<Record<string, string>> = PAYOUT_PARTS): Promise<void> {
    expect(await overlapsOf(page, parts)).toEqual([]);
    const outsideOf = await window.locator(".dialogScroll").evaluate((whole) => {
      const { left, right } = whole.getBoundingClientRect();
      return [...whole.querySelectorAll("*")].map((one) => [`${one.tagName} ${one.className}`, one.getBoundingClientRect()] as const).filter(([, box]) => box.width > 1 && (box.left < left - 0.5 || box.right > right + 0.5)).map(([what]) => what);
    });
    expect(outsideOf, "nothing reaches out of it").toEqual([]);
    await expect(window).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(window).toHaveCount(0);
  }

  for (const size of [LAPTOP, FULL_HD, { width: 1280, height: 640 }, { width: 900, height: 650 }, PHONE, SMALL_PHONE]) {
    const t = teamTexts("hu");
    const toTab = async (page: Page, name: "bank" | "members"): Promise<void> => (size.width <= 820 ? page.getByRole("tab", { name: t(name) }).click() : undefined);

    test(`has room in the leader's windows for coins at ${size.width}x${size.height}, however wide names and numbers are`, async ({ page }) => {
      const [window, no] = [page.locator(".tmAmount"), page.locator(".tmDecline")];
      await openLayer(page, size, { ...muchWaits(), bank: TWELVE_DIGITS }, { language: "hu", coins: 100 });
      await toTab(page, "bank");
      const asking = page.locator(".tmRequests li").nth(3);
      await pressUntil(asking.locator(".openPlayer"), window);
      await window.getByRole("textbox").fill("999999999");
      await expect(window.locator(".uiFieldError")).toHaveText(t("refusedMoreThanAsked"));
      await expectRoom(page, window);
      await pressUntil(asking.locator('[data-is="no"]'), no);
      await no.getByRole("textbox").fill(LONGEST_REASON);
      expect(await rowsOf(no.locator("h2")), "a long name leaves the question whole").toBeLessThanOrEqual(2);
      await expectRoom(page, no);
      await pressUntil(page.getByRole("button", { name: t("take"), exact: true }), window);
      await window.getByRole("button", { name: t("all"), exact: true }).click();
      await expectRoom(page, window);
      await toTab(page, "members");
      for (const toEach of [false, true]) {
        await pressUntil(page.locator(".tmMembers .moreMenu button").nth(3), page.getByRole("menu"));
        await page.getByRole("menuitem", { name: t("giveCoins") }).click();
        if (toEach) await window.getByRole("button", { name: t("toEach") }).click();
        await window.getByRole("button", { name: t("all"), exact: true }).click();
        await expectRoom(page, window);
      }
    });

    test(`has room in the window of who asks for coins at ${size.width}x${size.height}`, async ({ page }) => {
      const window = page.locator(".tmAmount");
      await openLayer(page, size, asMember({ bank: 1_999_999_999 }), { language: "hu", coins: 100 });
      await toTab(page, "bank");
      await pressUntil(page.getByRole("button", { name: t("request"), exact: true }), window);
      await window.getByRole("textbox").first().fill("9999999999");
      await expect(window.locator(".uiFieldError")).toHaveText(t("bankMissing", { missing: 8_000_000_000 }));
      await window.getByRole("textbox").last().fill(LONGEST_REASON);
      await expectRoom(page, window);
    });
  }

  for (const size of [LAPTOP, FULL_HD, { width: 1280, height: 640 }, { width: 900, height: 650 }, { width: 844, height: 390 }, PHONE, SMALL_PHONE])
    test(`has room in the windows about leaving and about the end of a team at ${size.width}x${size.height}, however wide names and numbers are`, async ({ page }) => {
      const t = teamTexts("hu");
      const window = page.locator(".tmAsking");
      const full = { ...martasTeam(TEAM_CONFIG.maxMembers - martasTeam().members.length), crystal: { invested: 999_999_999, playedDays: 9, isOpen: true }, nextLeader: { ...person("Mate 0"), name: WIDEST }, bank: TWELVE_DIGITS };
      const toMembers = async (): Promise<void> => (size.width <= 820 ? page.getByRole("tab", { name: t("members") }).click() : undefined);
      /** What can be chosen about a member, by where they stand in the list. */
      const choose = async (nth: number, word: string): Promise<void> => {
        const [dots, item] = [page.locator(".tmMembers .moreMenu button").nth(nth), page.getByRole("menuitem", { name: word, exact: true })];
        // On a low screen the list scrolls to the row, and a menu goes when what it stands beside moves.
        await expect(async () => {
          if (!(await item.isVisible())) await dots.click({ timeout: 1_000 });
          await item.click({ timeout: 1_000 });
          await expect(window).toBeVisible({ timeout: 1_000 });
        }).toPass();
      };
      const expectAll = async (): Promise<void> => {
        expect(await rowsOf(window.locator("h2")), "a long name leaves the question whole").toBeLessThanOrEqual(2);
        await expectRoom(page, window, ASKING_PARTS);
      };
      await openLayer(page, size, full, { language: "hu" });
      await toMembers();
      for (const way of [null, 0, 1]) {
        await choose(0, t("leaveTeam"));
        if (way !== null) await window.locator(".tmWays > button").nth(way).click();
        await expectAll();
      }
      await choose(1, t("makeLeader"));
      await expectAll();
      await choose(1, t("remove"));
      await expect(window.locator(".cupConfirmTerms")).toContainText(/74.074.074/u);
      await window.getByRole("textbox").fill(LONGEST_REASON);
      await expectAll();

      // The same team while it is being closed: by its leader, who can take it back, and by another member, from whom it can be saved.
      const end = page.locator(".tmEnds");
      for (const [closes, may, way] of [
        [inThreeDays(full.members[0]!.player), { ...full.may, disband: false, takeBack: true }, t("takeBack")],
        [inThreeDays(full.members[1]!.player), { ...full.may, disband: false, save: true }, t("saveTeam")]
      ] as const) {
        await openLayer(page, size, { ...full, closes, may }, { language: "hu" });
        await page.reload();
        await expect(end).toContainText(t("closesIn", { count: 3 }));
        expect(await overlapsOf(page, PARTS)).toEqual([]);
        await expect(end).toBeInViewport({ ratio: 1 });
        await pressUntil(end.getByRole("button", { name: way }), window);
        await expectAll();
        await toMembers();
        await choose(0, t("leaveTeam"));
        await expect(window).toContainText(/88.888.888.888/u);
        await expectAll();
      }
    });

  for (const size of [LAPTOP, FULL_HD, { width: 1280, height: 640 }, { width: 900, height: 650 }, { width: 844, height: 390 }, PHONE, SMALL_PHONE])
    test(`has room in the bank and in its windows for twelve digits at ${size.width}x${size.height}`, async ({ page }) => {
      const t = teamTexts("fi");
      await openLayer(page, size, asMember({ bank: TWELVE_DIGITS }), { language: "fi", told: largeMoves(), coins: 2_000_000_000 });
      if (size.width <= 820) await page.getByRole("tab", { name: t("bank") }).click();
      /** What is wider than its own place, or reaches out of the part it is in. */
      const tooWide = (part: string) =>
        page.locator(part).evaluate((whole) => {
          const { left, right } = (whole.closest(".tmLists, .tmPage") ?? whole).getBoundingClientRect();
          const isOut = (one: Element): boolean => ((box) => box.width > 0 && (box.left < left - 0.5 || box.right > right + 0.5))(one.getBoundingClientRect());
          return [...whole.querySelectorAll("*")].filter((one) => isOut(one) || (/^(?:P|BUTTON|DD|INPUT)$/u.test(one.tagName) && one.scrollWidth > one.clientWidth)).map((one) => `${one.tagName} ${one.className}`);
        });
      const sum = page.locator(".tmBank .tmBankSum");
      await expect(sum).toHaveText(/^888.888.888.888$/u);
      expect(await overlapsOf(page, BANK_PARTS)).toEqual([]);
      expect(await tooWide(".tmBank > div")).toEqual([]);
      expect(await sum.evaluate((line) => Number.parseFloat(getComputedStyle(line).fontSize)), "still the largest number there").toBeGreaterThan(18);

      const [deposit, history] = [page.locator(".tmAmount"), page.locator(".tmHistory")];
      await pressUntil(page.getByRole("button", { name: t("deposit"), exact: true }), deposit);
      await deposit.getByRole("textbox").fill("9999999999");
      await expect(deposit.locator(".uiFieldError")).toBeVisible();
      expect(await overlapsOf(page, DEPOSIT_PARTS)).toEqual([]);
      expect(await tooWide(".tmAmount .dialogScroll")).toEqual([]);
      await expect(deposit).toBeInViewport({ ratio: 1 });
      await page.keyboard.press("Escape");
      await expect(deposit).toHaveCount(0);

      await pressUntil(page.getByRole("button", { name: t("history"), exact: true }), history);
      await expect(history.getByRole("listitem")).toHaveCount(2);
      expect(await overlapsOf(page, HISTORY_PARTS)).toEqual([]);
      expect(await tooWide(".tmHistory")).toEqual([]);
      await expect(history).toBeInViewport({ ratio: 1 });
    });

  for (const size of [LAPTOP, PHONE])
    test(`has a dark safe wherever it stands for a bank with nothing in it at ${size.width}x${size.height}`, async ({ page }) => {
      const t = teamTexts("en");
      await openLayer(page, size, asMember({ bank: 0 }), { coins: 100, told: { "/teams/history": { rows: [], next: null } } });
      if (size === PHONE) await page.getByRole("tab", { name: t("bank") }).click();
      const lightOf = (safe: Locator): Promise<string> => safe.evaluate((one) => getComputedStyle(one).filter);
      const dark = await lightOf(page.locator(".tmBank > .tmSafe"));
      expect(dark).toContain("brightness(0.5)");
      for (const [name, window] of [["deposit", ".tmAmount"], ["history", ".tmHistory"]] as const) {
        await pressUntil(page.getByRole("button", { name: t(name), exact: true }), page.locator(window));
        expect(await lightOf(page.locator(`${window} .tmSafe`)), name).toBe(dark);
        await page.keyboard.press("Escape");
        await expect(page.locator(window)).toHaveCount(0);
      }
    });

  for (const size of [LAPTOP, FULL_HD, { width: 1280, height: 640 }, { width: 1100, height: 768 }, { width: 900, height: 650 }, PHONE, SMALL_PHONE])
    for (const [how, more] of [["", {}], [" by a leader's link", { invite: INVITE }]] as const)
      test(`has a place for all that is said to who has no team${how} at ${size.width}x${size.height}`, async ({ page }) => {
        const told = { ...everythingOutside(), ...byInvite(LONGEST) };
        await openLayer(page, size, told["/teams/mine"], { language: "fi", told, ...more });
        await expect(page.locator(".tmTeams li")).toHaveCount(how === "" ? 3 : 2);
        for (const parts of [OUTSIDE_PARTS, ROW_PARTS]) expect(await overlapsOf(page, parts)).toEqual([]);
        const outsideOf = await layer(page).evaluate((whole) => [...whole.querySelectorAll(":is(.tmFront, .tmEnded, .tmTeams) *:not(.tmHall, .tmScenePicture, .tmScenePicture *)")].filter((part) => {
          const [box, column] = [part.getBoundingClientRect(), part.closest(".tmFront, .tmEnded, .tmTeams")!.getBoundingClientRect()];
          return box.width > 0 && (box.left < column.left - 0.5 || box.right > column.right + 0.5);
        }).map(({ className }) => className));
        expect(outsideOf, "nothing reaches out of its column").toEqual([]);
        // Create is there without scrolling, on a computer.
        if (size.width > 820) await expect(page.locator(".tmFounding > .uiButton")).toBeInViewport({ ratio: 1 });
      });

  test("keeps every row where it is, and as wide, when a team is asked", async ({ page }) => {
    const list = { teams: [toJoin("Foxes"), toJoin("Wolves"), toJoin("Bears")], isAnyTeam: true, joinAnotherFrom: null };
    await openLayer(page, LAPTOP, outside(), { language: "de", told: { "/teams/list": list, "/teams/apply": { ok: true } } });
    const boxes = () => page.locator(".tmTeams li, .tmTeams li .uiButton").evaluateAll((all) => all.map((part) => part.getBoundingClientRect().toJSON()));
    const before = await boxes();
    await playServer(page, { size: LAPTOP, language: "de" }, () => [], { "/teams/mine": outside({ applied: [list.teams[1]!] }), "/teams/list": list, "/teams/apply": { ok: true } });
    await page.locator(".tmTeams li").nth(1).getByRole("button").click();
    await expect(page.locator(".tmTeams li").nth(1)).toContainText(teamTexts("de")("waitingFor", { name: "Luna" }));
    expect(await boxes()).toEqual(before);
  });

  for (const [who, mine, size, lines, more] of [
    // The head has 4 lines, or 7 with its tabs; the marble the name and the tag; each list its name; the bank its sum and two ways on; and the members how many they are, two for each of them or three with their coins, one less for who is here (that is a dot), and the way to remove who was away too long.
    // The chat, where nobody has written, says so, and has its emoji and its button. A member reads for how many there is room.
    ["a member of a team with the longest name", asMember(LONGEST), LAPTOP, 21, {}],
    ["a member on a phone", asMember(), PHONE, 10, {}],
    ["a member at the bank on a phone", asMember({ bank: TWELVE_DIGITS }), PHONE, 12, { tab: "bank" }],
    ["the leader of one with empty places", martasTeam(), LAPTOP, 47, {}],
    ["the leader of a full one on a phone", martasTeam(5), PHONE, 39, { tab: "members" }],
    ["the leader for whom much waits", muchWaits(), LAPTOP, 75, {}],
    ["the leader for whom much waits, on a phone", muchWaits(), PHONE, 63, { tab: "bank" }],
    ["who waits for the leader, while the bank gives nothing out", whoWaits(), LAPTOP, 35, {}],
    // The day it closes on, and the way to stop that.
    ["a member whose team is being closed", asMember({ closes: inThreeDays(person("Ann")), may: { save: true, request: true } }), LAPTOP, 24, {}],
    ["the leader who closes it, on a phone", asLeader({ closes: inThreeDays(person("Ann")), may: { save: false, pay: true, disband: false, takeBack: true } }), PHONE, 13, {}],
    // On the marble its level, what is missing in coins and in days or what comes next, the button, and who has played; and round the crystal ten numbers.
    ["a member at the crystal", grown(9, 6_200_000, { playedDays: 46, members: matesOf(3, 2) }), LAPTOP, 35, {}],
    // Under it on a phone, by their title: each with their coins.
    ["a member at the crystal on a phone", grown(9, 6_200_000, { playedDays: 46, members: matesOf(3, 2).map((mate, nth) => ({ ...mate, invested: 5_200_000 * nth })) }), PHONE, 32, { tab: "tabCrystal" }],
    ["a member at the crystal while nothing is taken, on a phone", grown(29, 0, { isOpen: false, members: matesOf(3, 2) }), PHONE, 24, { tab: "tabCrystal" }],
    ["who has no team", null, LAPTOP, 37, {}],
    ["who has no team, by a leader's link", null, LAPTOP, 30, { invite: INVITE }],
    ["who can found one, while the bank is shown", outside(), LAPTOP, 14, { scene: "bank", coins: 12_000_000, told: { "/teams/list": { teams: [], isAnyTeam: false, joinAnotherFrom: null } } }],
    ["a guest on a phone", outside(), PHONE, 9, { guest: true }],
    ["a guest on a phone, by a leader's link", outside(), PHONE, 8, { invite: INVITE, guest: true }],
    // The title and two signs in the corner; the name and the tag on the marble, over each field and in a word below it; six rows; and what is chosen once, with two buttons, one of them with the price.
    ["who puts a team together", outside(), LAPTOP, 19, { coins: 12_000_000, told: { "/teams/free": { name: "free", tag: "free" } }, isNew: true }],
    // A phone has the marble without a name and six tabs, and the window has what is chosen once.
    ["who puts one together on a phone, with a name that is taken", outside(), PHONE, 16, { coins: 12_000_000, told: { "/teams/free": { name: "name_taken", tag: "free" } }, isNew: true }]
  ] as const)
    test(`is read in every look by ${who}, with Glass and without`, async ({ page }) => {
      test.setTimeout(150_000);
      const told = { ...everythingOutside(), ...byInvite(LONGEST) };
      await openLayer(page, size, mine ?? told["/teams/mine"], { told: mine === null ? told : byInvite(LONGEST), ...more });
      // The sign of the development server lies over the emoji on a phone.
      await page.addStyleTag({ content: "nextjs-portal { display: none }" });
      if ("tab" in more) await page.getByRole("tab", { name: teamTexts("en")(more.tab) }).click();
      if ("scene" in more) await page.getByRole("button", { name: teamTexts("en")("showBank").replace("|", " ") }).click();
      if ("isNew" in more) {
        await pressUntil(page.locator(".tmFounding > .uiButton"), page.locator(".tmNames"));
        for (const field of ["name", "tag"] as const) await page.getByRole("textbox", { name: teamTexts("en")(field) }).fill(LONGEST[field]);
      }
      for (const isGlassOn of [false, true]) {
        await setGlass(page, isGlassOn);
        for (const look of THEME_IDS) {
          await putOn(page, look);
          // While a look is still being painted its words are not found: every line is read, or it is asked again.
          let words: Reading[] = [];
          await expect.poll(async () => (words = await readDisabledToo(page)).length, { message: look, timeout: 20_000 }).toBe(lines);
          expect.soft(words.filter(({ contrast }) => contrast < 4.5).map(({ words: line, contrast }) => `${line}: ${contrast.toFixed(2)}`), `${look}, Glass ${isGlassOn ? "on" : "off"}`).toEqual([]);
        }
      }
    });
});

/** In another look, with the layer's own pictures there too: `wear` waits for the lobby's. */
async function putOn(page: Page, look: string): Promise<void> {
  await wear(page, look);
  await layer(page).evaluate((whole) => {
    const pictures = [whole, ...whole.querySelectorAll("*")].flatMap((part) => [...getComputedStyle(part).backgroundImage.matchAll(/url\("([^"]+)"\)/gu)].map(([, url]) => url!));
    return Promise.all([...new Set(pictures)].map((url) => Object.assign(new Image(), { src: url }).decode())).then(() => undefined);
  });
  await page.waitForTimeout(100);
}

/** What can not be pressed yet says until when, or what is missing: that is read as well. */
async function readDisabledToo(page: Page): Promise<Reading[]> {
  await layer(page).locator("button:disabled, .tmNew button[aria-disabled=true]").evaluateAll((all) =>
    (all as HTMLButtonElement[]).forEach((button) => {
      const { color, background, borderColor, opacity } = getComputedStyle(button);
      Object.assign(button.style, { color, background, borderColor, opacity });
      button.dataset.wasOff = button.disabled ? "disabled" : "aria-disabled";
      button.disabled = false;
      button.ariaDisabled = null;
    })
  );
  const words = await readings(page, page.locator(".teamsLayer, .teamsLayer *"));
  await layer(page).locator("[data-was-off]").evaluateAll((all) =>
    (all as HTMLButtonElement[]).forEach((button) => {
      button.setAttribute(button.dataset.wasOff!, "true");
      delete button.dataset.wasOff;
      button.removeAttribute("style");
    })
  );
  return words;
}

async function setGlass(page: Page, isOn: boolean): Promise<void> {
  const settings = { ...DEFAULT_GLASS_SETTINGS, enabled: isOn };
  await page.evaluate(
    ([css, key, saved, changed]) => {
      delete document.documentElement.dataset.glass;
      Object.assign(document.documentElement.dataset, css.attrs);
      for (const [name, value] of Object.entries(css.vars)) document.documentElement.style.setProperty(name, value);
      localStorage.setItem(key, saved);
      window.dispatchEvent(new CustomEvent(changed));
    },
    [glassCss(settings), GLASS_SETTINGS_KEY, JSON.stringify(settings), GLASS_CHANGE_EVENT] as const
  );
}

test.describe("the way to Teams and back", () => {
  for (const size of [LAPTOP, PHONE])
    test(`is the crest, and leaves nothing of the lobby within reach until it is closed again (${size.width}x${size.height})`, async ({ page }) => {
      await playServer(page, { size }, () => [], { "/teams/mine": asMember() });
      await page.goto("/");
      await expect(crestOf(page)).toHaveAccessibleName("Owls");
      const bar = page.locator(".lobbyTopBar");
      await expect(bar).toBeVisible();
      await pressUntil(crestOf(page), layer(page));
      await expect(page).toHaveURL(/#teams$/u);
      await expect(layer(page).getByRole("button", { name: labels.close })).toBeFocused();
      await expect(bar).toBeHidden();
      // Round once with the keyboard: only what is in the layer is reached, or the browser's own.
      for (let step = 0; step < 11; step += 1) {
        await page.keyboard.press("Tab");
        expect(await page.evaluate(() => document.activeElement === document.body || document.activeElement!.closest(".teamsLayer") !== null || document.activeElement!.tagName === "NEXTJS-PORTAL")).toBe(true);
      }
      await page.keyboard.press("Escape");
      await expect(layer(page)).toHaveCount(0);
      await expect(page).not.toHaveURL(/#/u);
      await expect(bar).toBeVisible();
      await expect(crestOf(page)).toBeFocused();
      await crestOf(page).press("Enter");
      await expect(layer(page)).toBeVisible();
      await page.goBack();
      await expect(layer(page)).toHaveCount(0);
      await expect(crestOf(page)).toBeFocused();
    });

  test("shows what comes later at once: only while the layer opens does it wait for that", async ({ page }) => {
    await playServer(page, { size: LAPTOP }, () => [], { "/teams/mine": asMember() });
    let answer = (): void => undefined;
    const isAsked = new Promise<void>((resolve) => {
      void page.route("**/teams/mine", async (route) => {
        resolve();
        await new Promise<void>((go) => (answer = go));
        return route.fallback();
      });
    });
    await page.goto("/#teams");
    await isAsked;
    await expect(layer(page).locator("h2")).toHaveText("Teams");
    await layer(page).locator(".cupStage").evaluate((stage) => Promise.all(stage.getAnimations().map(({ finished }) => finished)));
    answer();
    const body = layer(page).locator(".tmBody:has(.tmRoom)");
    await expect(body).toBeAttached();
    expect(await body.evaluate((part) => getComputedStyle(part).animationDelay)).toBe("0s");
  });

  test("opens the rules over the layer, and gives the focus back to the button", async ({ page }) => {
    await openLayer(page, LAPTOP, asMember());
    const rules = layer(page).getByRole("button", { name: teamTexts("en")("rules") });
    await rules.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(teamTexts("en")("rules"));
    const { x, y, width, height } = (await dialog.boundingBox())!;
    expect(await page.evaluate(([left, top]) => document.elementFromPoint(left!, top!)!.closest('[role="dialog"]') !== null, [x + width / 2, y + height / 2])).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(rules).toBeFocused();
  });
});

test.describe("Teams on the real server", () => {
  test.afterEach(({ browser }) => Promise.all(browser.contexts().map((context) => context.close())));

  async function visit(browser: Browser, token: string | null, path = "/"): Promise<Page> {
    const context = await browser.newContext({ viewport: LAPTOP, reducedMotion: "reduce" });
    if (token !== null) await context.addInitScript((mine) => localStorage.setItem("domino-poker-auth-token", mine), token);
    const page = await context.newPage();
    await page.goto(path);
    return page;
  }

  /** Fills in the window to register, and is through. */
  async function register(page: Page): Promise<string> {
    const window = page.getByRole("dialog");
    const name = `teams${randomUUID().slice(0, 8)}`;
    await window.locator('input[autocomplete="username"]').fill(name);
    for (const field of await window.locator('input[type="password"]').all()) await field.fill("Teams-e2e-1234");
    if ((await window.locator('input[type="email"]').count()) > 0) await window.locator('input[type="email"]').fill(`${name}@example.test`);
    await window.locator('button[type="submit"]').click();
    await expect(window).toHaveCount(0);
    return name;
  }

  test("a guest who presses the button registers, and is in Teams then", async ({ browser }) => {
    const page = await visit(browser, null);
    await pressUntil(crestOf(page), page.getByRole("dialog"));
    await register(page);
    await expect(layer(page)).toBeVisible();
    await expect(layer(page).getByRole("heading", { level: 3 })).toHaveText([teamTexts("en")("noTeamTitle"), teamTexts("en")("join")]);
    await expect(layer(page).getByRole("button", { name: labels.close })).toBeFocused();
  });

  test.describe("with coins", () => {
    const database = process.env.E2E_DATABASE_URL;
    test.skip(database === undefined, "a team costs more coins than an account has at first: E2E_DATABASE_URL is where they are given");

    /** Written into the database, signed in. */
    async function account(db: Client, name: string, coins: number): Promise<{ readonly token: string; readonly key: PublicKey }> {
      const [id, token, now] = [randomUUID(), randomUUID(), Date.now()];
      const username = `${name}${id.slice(0, 6)}`;
      await db.query("INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) VALUES ($1, $2, $2, 'x', 'avatar-04', $3, $3)", [id, username, now]);
      await db.query("INSERT INTO auth_tokens (token_hash, user_id, created_at, last_used_at, expires_at) VALUES ($1, $2, $3, $3, $4)", [createHash("sha256").update(token).digest("hex"), id, now, now + 3_600_000]);
      await db.query("INSERT INTO coin_balances (user_id, balance, updated_at) VALUES ($1, $2, $3)", [id, coins, now]);
      const { user } = await ask<{ user: { publicKey: PublicKey } }>(token, "/auth/me");
      return { token, key: user.publicKey };
    }

    async function ask<Answer>(token: string, path: string, body?: object): Promise<Answer> {
      const response = await fetch(`${serverOrigin}${path}`, { method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      expect(response.ok, `${path}: ${response.status}`).toBe(true);
      return (await response.json()) as Answer;
    }

    /** An account as old, and with as many online games, as it takes to put coins into a bank. */
    async function cameToStay(db: Client, token: string): Promise<void> {
      const { rows } = await db.query<{ user_id: string }>("SELECT user_id FROM auth_tokens WHERE token_hash = $1", [createHash("sha256").update(token).digest("hex")]);
      const [id, since] = [rows[0]!.user_id, Date.now() - 30 * 24 * HOUR];
      await db.query("UPDATE users SET created_at = $2 WHERE id = $1", [id, since]);
      for (let nth = 0; nth < 20; nth += 1) await db.query("INSERT INTO player_game_results (id, user_id, mode, placement, round_count, bid_met, bid_exceeded, bid_missed, completed_at, away) VALUES ($1, $2, 'mp', 1, 7, 7, 0, 0, $3, 0)", [`mp:${randomUUID()}:${id}`, id, since + (nth + 1) * HOUR]);
    }

    const letters = (count: number): string => Array.from(randomUUID().slice(0, count), (sign) => "ABCDEFGHKLMNPRST"[Number.parseInt(sign, 16)]).join("");
    /** A name, a tag and a crest nobody else has. */
    const newTeam = () => ({
      name: `Owls ${letters(8)}`,
      tag: letters(4),
      crest: "2-3-6-3-9-2-v1"
    });

    test("one with the coins founds a team by the keyboard alone, and pays once, also when the answer to the press is lost", async ({ browser }) => {
      const db = new Client({ connectionString: database! });
      await db.connect();
      const [anna, ben] = [await account(db, "anna", 20_000_000), await account(db, "ben", 12_495_000)];
      await db.end();
      const [annas, bens, t] = [newTeam(), newTeam(), teamTexts("en")];
      await ask(anna.token, "/teams/create", { pressId: randomUUID(), ...annas });

      const page = await visit(browser, ben.token, "/#teams");
      const [name, tag] = [page.getByRole("textbox", { name: t("name") }), page.getByRole("textbox", { name: t("tag") })];
      const begin = layer(page).getByRole("button", { name: t("create") });
      await expect(async () => {
        if (!(await name.isVisible())) await begin.press("Enter", { timeout: 1_000 });
        await expect(name).toBeFocused({ timeout: 1_500 });
      }).toPass();
      // A name another team has, in other letters: it is said while it is typed.
      await page.keyboard.type(annas.name.toUpperCase());
      await expect(name).toHaveAccessibleDescription(t("taken"));
      await page.keyboard.press("Control+A");
      await page.keyboard.type(bens.name);
      await expect(name).toHaveAccessibleDescription(t("free"));
      await page.keyboard.press("Tab");
      await expect(tag).toBeFocused();
      await page.keyboard.type(bens.tag.toLowerCase());
      await expect(tag).toHaveAccessibleDescription(t("free"));
      // The second shield, and of the rest what one begins with: six rows, the way back, and the button.
      await page.keyboard.press("Tab");
      await page.keyboard.press("ArrowRight");
      for (let stop = 0; stop < 7; stop += 1) await page.keyboard.press("Tab");
      await expect(layer(page).getByRole("button", { name: t("createThis") })).toBeFocused();
      await page.keyboard.press("Enter");
      const window = page.getByRole("dialog", { name: t("createAsk", { team: bens.name, coins: TEAM_PRICE }) });
      await expect(window.getByRole("definition")).toHaveText(["12,500,000", "2,500,000"]);
      await expect(window.getByRole("button", { name: labels.close })).toBeFocused();

      // The page asks once more by itself: that answer is lost as well.
      let sent = 0;
      await page.route("**/teams/create", async (route) => {
        if (route.request().method() !== "POST") return route.continue();
        sent += 1;
        await route.fetch();
        return route.abort();
      });
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Enter");
      // The page hears of the team although no answer came.
      await expect(layer(page).locator("h2")).toHaveText(bens.name, { timeout: 20_000 });
      await expect(layer(page).getByRole("button", { name: t("inviteToTeam") })).toBeFocused({ timeout: 10_000 });
      expect(sent).toBeGreaterThanOrEqual(1);
      const mine = await ask<{ name: string; tag: string; crest: string }>(ben.token, "/teams/mine");
      expect(mine).toMatchObject({ name: bens.name, tag: bens.tag, crest: "2-11-1-1-12-1-v1" });
      expect((await ask<{ balance: number }>(ben.token, "/auth/me")).balance).toBe(2_500_000);
      await expect(layer(page).locator(".tmArt > img")).toHaveJSProperty("naturalWidth", CREST_SIZES[2]);
    });

    test("a guest with a leader's link registers and applies, and is in the team once the leader says yes", async ({ browser }) => {
      const db = new Client({ connectionString: database! });
      await db.connect();
      const anna = await account(db, "anna", 20_000_000);
      await db.end();
      const team = newTeam();
      const { teamId } = await ask<{ teamId: string }>(anna.token, "/teams/create", { pressId: randomUUID(), ...team });

      // The leader finds the link behind the first empty place.
      const leaders = await visit(browser, anna.token, "/#teams");
      await pressUntil(layer(leaders).getByRole("button", { name: teamTexts("en")("inviteToTeam") }), leaders.getByRole("dialog"));
      const link = await leaders.getByRole("dialog").getByRole("textbox", { name: teamTexts("en")("teamLink") }).inputValue();
      await leaders.context().close();

      const page = await visit(browser, null, `/${link.slice(link.indexOf("#"))}`);
      await expect(layer(page).getByRole("heading", { level: 3 })).toHaveText(`${team.name} [${team.tag}]`);
      await expect(layer(page).locator(".tmArt > img")).toHaveJSProperty("naturalWidth", CREST_SIZES[2]);
      const [window, wayIn] = [page.getByRole("dialog"), layer(page).getByRole("button", { name: labels.register })];
      await pressUntil(wayIn, window);
      await expect(window).toContainText(friendTexts("en")("reasonTeamLink", { team: team.name }));
      const name = await register(page);

      const apply = layer(page).getByRole("button", { name: `${teamTexts("en")("apply")} ${team.name}` });
      await expect(apply).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(layer(page).getByRole("button", { name: `${labels.cancel} ${team.name}` })).toBeFocused();
      const { applicants } = await ask<{ applicants: readonly { u: PublicKey; name: string }[] }>(anna.token, "/teams/mine");
      expect(applicants.map((one) => one.name)).toEqual([name]);
      // Loaded again it is the same page, for the link is still in its address.
      await page.reload();
      await expect(layer(page).getByRole("button", { name: `${labels.cancel} ${team.name}` })).toBeVisible();

      await ask(anna.token, "/teams/applications/answer", { teamId, player: applicants[0]!.u, accept: true });
      // The page hears of it by itself.
      await expect(layer(page).locator("h2")).toHaveText(team.name);
    });

    test("what one puts into the bank is there for all, and once, also when the answer to the press is lost", async ({ browser }) => {
      const db = new Client({ connectionString: database! });
      await db.connect();
      const [anna, ben] = [await account(db, "anna", 12_495_000), await account(db, "ben", 700)];
      await cameToStay(db, anna.token);
      await db.end();
      const { teamId } = await ask<{ teamId: string }>(anna.token, "/teams/create", { pressId: randomUUID(), ...newTeam() });
      await ask(ben.token, "/teams/apply", { teamId });
      await ask(anna.token, "/teams/applications/answer", { teamId, player: ben.key, accept: true });
      const [annas, bens] = [await visit(browser, anna.token, "/#teams"), await visit(browser, ben.token, "/#teams")];
      const [t, sumOf] = [teamTexts("en"), (page: Page) => layer(page).locator(".tmBank .tmBankSum")];
      const deposit = (page: Page) => page.getByRole("dialog", { name: t("depositTitle") });
      const toDeposit = (page: Page) => pressUntil(layer(page).getByRole("button", { name: t("deposit"), exact: true }), deposit(page));
      for (const page of [annas, bens]) await expect(sumOf(page)).toHaveText("0");

      // Of 12,500,000 with the first coins of an account, less what a team costs.
      await toDeposit(annas);
      const window = deposit(annas);
      await window.getByRole("button", { name: "500,000", exact: true }).click();
      await expect(window.getByRole("definition")).toHaveText(["2,500,000", "2,000,000"]);
      // The page asks once more by itself: that answer is lost as well.
      let lost = 0;
      await annas.route("**/teams/deposit", async (route) => {
        if (route.request().method() !== "POST" || lost === 2) return route.continue();
        lost += 1;
        await route.fetch();
        return route.abort();
      });
      const go = window.getByRole("button", { name: t("doDeposit", { coins: 500_000 }) });
      await go.click();
      // The coins are there already, and only the player does not know it yet.
      await expect(window).toContainText(t("noConnection"), { timeout: 15_000 });
      await expect(sumOf(bens)).toHaveText("500,000");
      await go.click();
      await expect(window).toHaveCount(0);
      for (const page of [annas, bens]) await expect(sumOf(page)).toHaveText("500,000");
      expect((await ask<{ balance: number }>(anna.token, "/auth/me")).balance).toBe(2_000_000);

      await layer(bens).getByRole("button", { name: t("history"), exact: true }).click();
      await expect(bens.getByRole("dialog", { name: t("historyTitle") }).getByRole("listitem")).toHaveText([/^\d\d:\d\danna\w+\+500,000500,000$/u]);
      await bens.keyboard.press("Escape");
      // An account of today may not yet, and reads what is missing.
      await toDeposit(bens);
      await expect(deposit(bens)).toContainText(t("gateDays", { done: 0, days: TEAM_CONFIG.trustDays }));
      await expect(deposit(bens)).toContainText(t("gateGames", { done: 0, games: TEAM_CONFIG.trustGames }));
      await expect(deposit(bens).getByRole("textbox")).toHaveCount(0);
    });

    test("what one puts into the crystal is seen by all, and is taken once, also when the answer to the press is lost", async ({ browser }) => {
      const db = new Client({ connectionString: database! });
      await db.connect();
      const [anna, ben] = [await account(db, "anna", 12_495_000), await account(db, "ben", 700)];
      await cameToStay(db, anna.token);
      await db.end();
      const { teamId } = await ask<{ teamId: string }>(anna.token, "/teams/create", { pressId: randomUUID(), ...newTeam() });
      await ask(ben.token, "/teams/apply", { teamId });
      await ask(anna.token, "/teams/applications/answer", { teamId, player: ben.key, accept: true });
      const [annas, bens] = [await visit(browser, anna.token, "/#teams"), await visit(browser, ben.token, "/#teams")];
      const t = teamTexts("en");
      const foot = (page: Page) => layer(page).getByRole("region", { name: t("level", { level: 0 }) });
      const invest = (page: Page) => page.getByRole("dialog", { name: t("investTitle") });
      const toInvest = (page: Page) => pressUntil(foot(page).getByRole("button", { name: t("invest"), exact: true }), invest(page));
      for (const page of [annas, bens]) await expect(foot(page)).toContainText(/^Level 0 ?0 of /u);

      await toInvest(annas);
      const window = invest(annas);
      await window.getByRole("button", { name: "500,000", exact: true }).click();
      await expect(window.getByRole("definition")).toHaveText(["2,500,000", "2,000,000"]);
      let lost = 0;
      await annas.route("**/teams/invest", async (route) => {
        if (route.request().method() !== "POST" || lost === 2) return route.continue();
        lost += 1;
        await route.fetch();
        return route.abort();
      });
      const go = window.getByRole("button", { name: t("doInvest", { coins: 500_000 }) });
      await go.click();
      await expect(window).toContainText(t("noConnection"), { timeout: 15_000 });
      await expect(foot(bens)).toContainText("500K of ");
      await go.click();
      await expect(window).toHaveCount(0);
      for (const page of [annas, bens]) await expect(foot(page)).toContainText("500K of ");
      expect((await ask<{ balance: number }>(anna.token, "/auth/me")).balance).toBe(2_000_000);

      await toInvest(bens);
      await expect(invest(bens)).toContainText(t("gateDays", { done: 0, days: TEAM_CONFIG.trustDays }));
      await expect(invest(bens).getByRole("textbox")).toHaveCount(0);
    });

    test("what a member asks for is in their purse at once when the leader says yes, once, and a no is read with its reason", async ({ browser }) => {
      test.setTimeout(90_000);
      const db = new Client({ connectionString: database! });
      await db.connect();
      const [anna, ben] = [await account(db, "anna", 20_000_000), await account(db, "ben", 700)];
      await cameToStay(db, anna.token);
      await db.end();
      const { teamId } = await ask<{ teamId: string }>(anna.token, "/teams/create", { pressId: randomUUID(), ...newTeam() });
      await ask(ben.token, "/teams/apply", { teamId });
      await ask(anna.token, "/teams/applications/answer", { teamId, player: ben.key, accept: true });
      await ask(anna.token, "/teams/deposit", { teamId, pressId: randomUUID(), amount: 900_000 });
      const t = teamTexts("en");
      const [annas, bens] = [await visit(browser, anna.token, "/#teams"), await visit(browser, ben.token)];
      const [purse, asks] = [bens.locator(".lobbyProfileBalance"), (page: Page) => layer(page).locator(".tmRequests li")];
      // With the first coins of an account.
      await expect(purse).toHaveText("5,700");

      const askFor = async (reason: string): Promise<void> => {
        const window = bens.getByRole("dialog", { name: t("requestTitle") });
        await pressUntil(layer(bens).getByRole("button", { name: t("request"), exact: true }), window);
        await window.getByRole("button", { name: "500,000", exact: true }).click();
        await window.getByRole("textbox", { name: t("whatFor") }).fill(reason);
        await window.getByRole("button", { name: labels.mpSend }).click();
        await expect(window).toHaveCount(0);
        await expect(asks(bens)).toContainText([`500,000${reason}${t("waitingForLeader")}`]);
        await expect(layer(bens).getByRole("button", { name: t("request"), exact: true })).toBeDisabled();
      };
      await pressUntil(crestOf(bens), layer(bens));
      await askFor("Room with a 1M entry at 21:00");
      await bens.keyboard.press("Escape");
      await expect(layer(bens)).toHaveCount(0);

      // It has come to the leader by itself, who presses twice.
      await expect(asks(annas)).toContainText(["500,000Room with a 1M entry at 21:00"]);
      await expect(layer(annas).locator(".tmLeft")).toHaveText("Left after 400,000");
      let asked = 0;
      bens.on("request", (request) => void (request.url().endsWith("/auth/me") && request.method() === "GET" ? (asked += 1) : 0));
      // A press right after the rows have moved is taken for one that was meant for what stood there.
      await annas.waitForTimeout(700);
      await asks(annas).locator('[data-is="yes"]').dblclick();
      // He stands in the lobby, and has not so much as moved.
      await expect(purse).toHaveText("505,700");
      expect(asked, "the server has told it unasked").toBe(0);
      await expect(layer(annas).locator(".tmBank .tmBankSum")).toHaveText("400,000");
      expect((await ask<{ balance: number }>(ben.token, "/auth/me")).balance).toBe(505_700);

      // What is left is too little for another one: the tick is off, and the leader says why not.
      await pressUntil(crestOf(bens), layer(bens));
      const amount = bens.getByRole("dialog").getByRole("textbox", { name: t("amount") });
      await pressUntil(layer(bens).getByRole("button", { name: t("request"), exact: true }), amount);
      await amount.fill("400000");
      await bens.getByRole("dialog").getByRole("textbox", { name: t("whatFor") }).fill("The cup");
      await bens.getByRole("dialog").getByRole("button", { name: labels.mpSend }).click();
      await expect(asks(annas)).toContainText(["400,000The cup"]);
      const [take, taking] = [layer(annas).getByRole("button", { name: t("take"), exact: true }), annas.getByRole("dialog", { name: t("takeTitle") })];
      await pressUntil(take, taking);
      await taking.getByRole("button", { name: "100,000", exact: true }).click();
      await taking.getByRole("button", { name: t("doTake", { coins: 100_000 }) }).click();
      await expect(taking).toHaveCount(0);
      await expect(asks(annas)).toContainText([t("bankMissing", { missing: 100_000 })]);
      await expect(asks(annas).locator('[data-is="yes"]')).toHaveAttribute("aria-disabled", "true");
      const declining = annas.getByRole("dialog");
      await pressUntil(asks(annas).locator('[data-is="no"]'), declining);
      await declining.getByRole("textbox", { name: t("declineWhy") }).fill("After the cup");
      await declining.getByRole("button", { name: t("decline"), exact: true }).click();
      await expect(asks(bens)).toContainText([`${t("requestDeclined")}After the cup`]);
      await expect(layer(bens).getByRole("button", { name: t("request"), exact: true })).toBeEnabled();
      await asks(bens).getByRole("button", { name: new RegExp(`^${labels.close}`, "u") }).click();
      await expect(asks(bens)).toHaveCount(0);

      // To each the same, the leader too: of 300,000 all that can be shared.
      const more = annas.getByRole("menuitem", { name: t("giveCoins") });
      // The list of the requests above goes, and the members move up.
      await pressUntil(layer(annas).locator(".tmMembers li", { hasText: /^ben/u }).locator(".moreMenu button"), more);
      await more.click();
      const giving = annas.getByRole("dialog", { name: t("giveTitle") });
      await giving.getByRole("button", { name: t("toEach") }).click();
      await giving.getByRole("button", { name: t("all"), exact: true }).click();
      await expect(giving.getByRole("definition")).toHaveText(["300,000", "300,000", "0"]);
      await giving.getByRole("button", { name: t("doGive", { coins: 150_000 }) }).click();
      await expect(giving).toHaveCount(0);
      await bens.keyboard.press("Escape");
      await expect(purse).toHaveText("655,700");
    });

    test("three of one team: one is removed while they look, the end is taken back and prevented at the same moment, and the last one goes", async ({ browser }) => {
      test.setTimeout(120_000);
      const db = new Client({ connectionString: database! });
      await db.connect();
      const [anna, ben, cid] = [await account(db, "anna", 20_000_000), await account(db, "ben", 700), await account(db, "cid", 700)];
      for (const { token } of [anna, cid]) await cameToStay(db, token);
      await db.end();
      const team = newTeam();
      const { teamId } = await ask<{ teamId: string }>(anna.token, "/teams/create", { pressId: randomUUID(), ...team });
      const joins = async ({ token, key }: typeof ben): Promise<void> => {
        await ask(token, "/teams/apply", { teamId });
        await ask(anna.token, "/teams/applications/answer", { teamId, player: key, accept: true });
      };
      for (const one of [ben, cid]) await joins(one);
      await ask(anna.token, "/teams/deposit", { teamId, pressId: randomUUID(), amount: 899_000 });
      await ask(cid.token, "/teams/deposit", { teamId, pressId: randomUUID(), amount: 1_000 });

      const t = teamTexts("en");
      const [annas, bens, cids] = [await visit(browser, anna.token, "/#teams"), await visit(browser, ben.token, "/#teams"), await visit(browser, cid.token, "/#teams")];
      const [end, name] = [(page: Page) => layer(page).locator(".tmEnds"), (page: Page) => layer(page).locator("h2")];
      const window = (page: Page) => page.getByRole("dialog");
      const choose = async (page: Page, whom: RegExp, word: string): Promise<void> => {
        await pressUntil(layer(page).locator(".tmMembers li", { hasText: whom }).locator(".moreMenu button"), page.getByRole("menu"));
        await page.getByRole("menuitem", { name: word, exact: true }).click();
        await expect(window(page)).toBeVisible();
      };
      const press = (page: Page, word: string): Promise<void> => window(page).getByRole("button", { name: word, exact: true }).click();

      // Cid is about to leave when he is removed: his window goes, and he reads who did what and why, and what he got: no more than he had put in.
      await choose(cids, /^cid/u, t("leaveTeam"));
      await choose(annas, /^cid/u, t("remove"));
      await expect(window(annas)).toContainText(/^Remove cid\w+\?cid\w+ gets 1,000 from the bank\./u);
      await window(annas).getByRole("textbox", { name: t("removeReason") }).fill("Two weeks away");
      await press(annas, t("remove"));
      await expect(window(annas)).toHaveCount(0);
      await expect(layer(annas).locator(".tmMate")).toHaveText([/^(?:anna|ben)/u, /^(?:anna|ben)/u]);
      await expect(name(annas)).toBeFocused();
      await expect(window(cids)).toHaveCount(0);
      await expect(layer(cids).locator(".tmEnded p")).toHaveText([t("youWereRemoved", { team: team.name }), "Two weeks away", t("yourShare", { coins: 1_000 })]);
      await expect(name(cids)).toBeFocused();

      // He may come back at once. Then the leader ends the team: all see it, each with their own way to stop it.
      await joins(cid);
      await expect(name(cids)).toHaveText(team.name);
      await choose(annas, /^anna/u, t("leaveTeam"));
      await window(annas).getByRole("button", { name: t("disbandWay") }).click();
      await expect(window(annas).getByRole("definition")).toHaveText([/^\w+ \d+ \w+ at \d\d:\d\d$/u, "899,000", "299,666"]);
      await expect(window(annas).getByRole("button", { name: t("keepTeam") })).toBeFocused();
      await press(annas, t("disband"));
      for (const page of [annas, bens, cids]) await expect(end(page)).toContainText(t("closesIn", { count: TEAM_CONFIG.disbandDays }));
      await expect(end(annas).getByRole("button")).toHaveText(t("takeBack"));
      for (const page of [bens, cids]) await expect(end(page).getByRole("button")).toHaveText(t("saveTeam"));

      // Both at the same moment: one of them was first, and all three pages show what came of that.
      for (const page of [annas, bens]) await pressUntil(end(page).getByRole("button"), window(page));
      await expect(window(bens)).toContainText(t("saveLeader"));
      await Promise.all([press(annas, t("takeBack")), press(bens, t("saveTeam"))]);
      for (const page of [bens, cids]) await expect(end(page)).toHaveCount(0);
      // Not before: until one of the two is through, Anna still leads.
      const { role } = await ask<{ role: string }>(anna.token, "/teams/mine");
      for (const page of [bens, cids]) {
        await expect(name(page)).toHaveText(team.name);
        await expect(layer(page).locator(".tmMate")).toHaveCount(role === "none" ? 2 : 3);
      }
      await expect(window(bens)).toHaveCount(0);
      await expect(name(annas)).toHaveText(role === "none" ? "Teams" : team.name);
      if (role !== "none") {
        // Now one alone, and the answer to the press is lost.
        await ask(anna.token, "/teams/disband", { teamId, on: true });
        await pressUntil(end(bens).getByRole("button"), window(bens));
        let lost = 0;
        await bens.route("**/teams/keep", async (route) => {
          if (route.request().method() !== "POST") return route.continue();
          lost += 1;
          await route.fetch();
          return route.abort();
        });
        await press(bens, t("saveTeam"));
        await expect.poll(() => lost).toBeGreaterThan(0);
        for (const page of [bens, cids]) await expect(end(page)).toHaveCount(0);
        await expect(window(bens)).toHaveCount(0);
      }
      await expect(layer(annas).locator(".tmEnded p")).toHaveText([t("teamSaved", { team: team.name })]);

      // Who leads now goes, then the last one: only that one is told that the coins burn.
      const leads = await layer(bens).locator("li", { hasText: /^ben/u }).getByRole("img", { name: t("leader") }).count();
      const [first, last] = (leads === 1 ? [[bens, /^ben/u], [cids, /^cid/u]] : [[cids, /^cid/u], [bens, /^ben/u]]) as [[Page, RegExp], [Page, RegExp]];
      await choose(...first, t("leaveTeam"));
      await window(first[0]).getByRole("button", { name: t("leaveWay") }).click();
      await expect(window(first[0])).toContainText(t("depositStays"));
      await press(first[0], t("leaveTeam"));
      await expect(name(first[0])).toHaveText("Teams");
      await expect(name(first[0])).toBeFocused();
      await expect(layer(last[0]).locator(".tmMate")).toHaveCount(1);
      await choose(...last, t("leaveTeam"));
      await expect(window(last[0])).toContainText(`${t("leaveBurned", { coins: 899_000 })}${t("leaveLast")}`);
      await press(last[0], t("leaveTeam"));
      await expect(name(last[0])).toHaveText("Teams");
    });

    test("three members write to each other, each in a page of their own language, and a line is there once also when the answer to it is lost", async ({ browser }) => {
      const db = new Client({ connectionString: database! });
      await db.connect();
      const [anna, ben, cid] = [await account(db, "anna", 20_000_000), await account(db, "ben", 700), await account(db, "cid", 700)];
      await cameToStay(db, anna.token);
      for (const [{ token }, language] of [[anna, "lv"], [ben, "en"], [cid, "pl"]] as const)
        await db.query("INSERT INTO user_preferences (user_id, language) SELECT user_id, $2 FROM auth_tokens WHERE token_hash = $1", [createHash("sha256").update(token).digest("hex"), language]);
      await db.end();
      const { teamId } = await ask<{ teamId: string }>(anna.token, "/teams/create", { pressId: randomUUID(), ...newTeam() });
      for (const { token, key } of [ben, cid]) {
        await ask(token, "/teams/apply", { teamId });
        await ask(anna.token, "/teams/applications/answer", { teamId, player: key, accept: true });
      }
      await ask(anna.token, "/teams/deposit", { teamId, pressId: randomUUID(), amount: 900_000 });
      const pages = [await visit(browser, anna.token, "/#teams"), await visit(browser, ben.token, "/#teams"), await visit(browser, cid.token)] as const;
      const [annas, bens, cids] = pages;
      const [lv, en, pl] = [teamTexts("lv"), teamTexts("en"), teamTexts("pl")];
      const lines = (page: Page) => layer(page).locator(".tmChat [data-seq]");
      const field = (page: Page) => layer(page).locator(".tmChat .mpChatInput");
      const say = async (page: Page, text: string): Promise<void> => {
        await field(page).fill(text);
        await field(page).press("Enter");
      };
      // What happened before they came is told to each in their own language.
      await expect(lines(annas).last()).toContainText(/^anna\w+ iemaksāja bankā 900.000/u);
      await expect(lines(bens).last()).toContainText(/^anna\w+ put 900,000 into the bank/u);

      // One in the lobby has a dot on the crest until the lines were seen.
      await say(annas, "Sveiki visiem");
      await expect(lines(bens).last()).toContainText("Sveiki visiem");
      await expect(crestOf(cids)).toHaveAttribute("data-dot", /.*/u);
      await pressUntil(crestOf(cids), layer(cids));
      await expect(lines(cids).last()).toContainText("Sveiki visiem");
      await cids.keyboard.press("Escape");
      await expect(crestOf(cids)).not.toHaveAttribute("data-dot", /.*/u);
      await pressUntil(crestOf(cids), layer(cids));

      // The server has the words, and Ben does not hear of it: neither at once nor when his page asks by itself once more.
      let lost = 0;
      await bens.routeWebSocket(/\/ws\/social$/u, () => undefined);
      await bens.reload();
      await expect(field(bens)).toBeVisible();
      await bens.route("**/teams/chat", async (route) => {
        if (route.request().method() !== "POST" || lost === 2) return route.continue();
        lost += 1;
        await route.fetch();
        return route.abort();
      });
      await say(bens, "Hello all");
      await expect(field(bens)).toHaveValue("Hello all", { timeout: 15_000 });
      await expect(layer(bens).getByRole("alert")).toHaveText(en("noConnection"));
      await field(bens).press("Enter");
      await expect(field(bens)).toHaveValue("");
      await say(cids, "Cześć");
      await expect(lines(annas).last()).toContainText("Cześć");
      expect((await lines(annas).allInnerTexts()).slice(-3).map((text) => text.split("\n").at(-1))).toEqual(["Sveiki visiem", "Hello all", "Cześć"]);
      await expect(lines(bens).filter({ hasText: "Hello all" })).toHaveCount(1);

      // A request is answered in the chat, and all three read the same of it.
      await ask(cid.token, "/teams/request", { teamId, pressId: randomUUID(), amount: 250_000, reason: "Turniej" });
      const card = (page: Page) => lines(page).filter({ hasText: "Turniej" });
      await expect(card(cids).locator(".yesNo")).toHaveCount(1);
      await expect(card(annas).locator(".yesNo")).toHaveCount(2);
      await annas.waitForTimeout(700);
      await card(annas).locator('[data-is="yes"]').dblclick();
      await expect(card(annas).locator(".tmEnd")).toHaveText(lv("requestApproved"));
      await expect(card(cids).locator(".tmEnd")).toHaveText(pl("requestApproved"));
      await expect(layer(annas).locator(".tmBank .tmBankSum")).toHaveText(/^650.000$/u);
      await expect(lines(cids).last()).toContainText(/^anna\w+ przekazuje 250.000 graczowi cid/u);
      // He has no line, and reads it as his page is opened again.
      await bens.reload();
      await expect(card(bens).locator(".tmEnd")).toHaveText(en("requestApproved"));

      // Whoever leaves reads no more, and what they said stays.
      await ask(cid.token, "/teams/leave", { teamId });
      await expect(layer(cids).locator(".tmChat")).toHaveCount(0);
      await expect(lines(annas).last()).toContainText(/^cid\w+ pameta komandu/u);
      await expect(lines(annas).filter({ hasText: "Cześć" })).toHaveCount(1);
    });

    test("the leader and a member see the same team with its own crest, and who was put out of it a dot on Teams", async ({ browser }) => {
      const db = new Client({ connectionString: database! });
      await db.connect();
      const [anna, ben] = [await account(db, "anna", 20_000_000), await account(db, "ben", 0)];
      await db.end();
      const { name, tag, crest } = newTeam();
      const { teamId } = await ask<{ teamId: string }>(anna.token, "/teams/create", { pressId: randomUUID(), name, tag, crest });
      await ask(ben.token, "/teams/apply", { teamId });
      await ask(anna.token, "/teams/applications/answer", { teamId, player: ben.key, accept: true });

      for (const { token } of [anna, ben]) {
        const page = await visit(browser, token);
        await expect(crestOf(page)).toHaveAccessibleName(name);
        // The picture the server has drawn, and not the sign in its place.
        await expect(crestOf(page).locator("img")).toHaveJSProperty("naturalWidth", CREST_SIZES[1]);
        await pressUntil(crestOf(page), layer(page));
        await expect(layer(page).locator("h2")).toHaveText(name);
        await expect(layer(page).locator(".tmHeadWords")).toContainText(`[${tag}]`);
        await expect(layer(page).locator(".tmHeadWords").getByRole("img", { name: /^[12] of 2 online$/u })).toHaveText(/^[12] \/ 2$/u);
        // On the marble the first shard of their crystal.
        await expect(layer(page).locator(".tmCrystal > img")).toHaveAttribute("src", crystalPictures(0).still);
        await expect(layer(page).locator(".tmArt > img")).toHaveCount(0);
        // Both read the same of each other, and only the leader is offered the empty places.
        await expect(layer(page).locator(".tmMate")).toHaveText([/^(?:anna|ben)/u, /^(?:anna|ben)/u]);
        await expect(layer(page).locator("li", { hasText: /^anna/u }).getByRole("img", { name: teamTexts("en")("leader") })).toBeVisible();
        await expect(layer(page).locator(".tmFree")).toHaveCount(token === anna.token ? TEAM_CONFIG.maxMembers - 2 : 0);
        await page.context().close();
      }

      await ask(anna.token, "/teams/remove", { teamId, player: ben.key });
      const page = await visit(browser, ben.token);
      await expect(crestOf(page)).toHaveAccessibleName("Teams: something new");
      await expect(crestOf(page)).toHaveAttribute("data-dot", /.*/u);
      await expect(crestOf(page).locator("img")).toHaveCount(0);
      await pressUntil(crestOf(page), layer(page));
      await expect(layer(page).locator("h2")).toHaveText("Teams");
      const ended = layer(page).getByText(teamTexts("en")("youWereRemoved", { team: name }));
      await expect(ended).toBeVisible();
      // It is told once: the dot is gone, and the next time there is nothing to tell.
      await page.keyboard.press("Escape");
      await expect(crestOf(page)).toHaveAccessibleName("Teams");
      await crestOf(page).press("Enter");
      await expect(layer(page).getByRole("heading", { level: 3 }).first()).toHaveText(teamTexts("en")("noTeamTitle"));
      await expect(ended).toHaveCount(0);
    });
  });
});
