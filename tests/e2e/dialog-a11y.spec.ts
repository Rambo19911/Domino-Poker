import type { FriendLists, PublicKey, social } from "@domino-poker/shared";
import { expect, type Locator, type Page, test } from "@playwright/test";

import { teamTexts } from "../../apps/web/lib/teams/texts";
import { THEME_IDS } from "../../apps/web/lib/theme";
import { rowsOf, thisWeek } from "../../apps/web/test/analyst/week";
import { groupOf, myLeague } from "../../apps/web/test/league/answers";
import { keyOf } from "../../apps/web/test/publicKey";
import { PuzzleServer } from "../../apps/web/test/puzzles/puzzleServer";
import { asLeader, asMember, outside, person, toJoin, wants } from "../../apps/web/test/teams/answers";
import { grown, matesOf } from "../../apps/web/test/teams/crystals";
import { tableOf, teamsOf } from "../../apps/web/test/teams/table";
import { LAPTOP, playServer } from "./decor-parts";
import { friendsOf } from "./lobby-parts";
import { newcomer } from "./newcomer";
import { serverOrigin, serverPort } from "./ports";
import { pressUntil } from "./press-until";
import { readings } from "./readable";
import { mockSocial } from "./social-mocks";

test.describe("dialog accessibility", () => {
  test("lobby closeable dialogs receive focus, expose modal semantics, and close with Escape", async ({ page }) => {
    await page.goto("/");

    const settingsButton = page.getByRole("button", { name: "Settings" });
    await settingsButton.click();

    const settingsDialog = page.getByRole("dialog", { name: /Settings/i });
    await expectModalDialog(settingsDialog);
    // Settings/About ir vienkāršs 2-skatu pārslēdzējs (role="group" + aria-pressed
    // pogas), NE ARIA tabs widget — tāpēc abas pogas ir parastā Tab secībā. Dialogs
    // fokusē PIRMO fokusējamo (useDialogFocus) = "Settings" poga (Close vairs nav pirmā,
    // kopš pievienots pārslēdzējs). Slazda robežu aptīšana (Shift+Tab no pirmā → pēdējais
    // Language; Tab no pēdējā → pirmais) tiek pārbaudīta.
    const settingsTab = settingsDialog.getByRole("button", { name: "Settings" });
    const aboutTab = settingsDialog.getByRole("button", { name: "About" });
    await expect(settingsTab).toBeFocused();
    await expect(settingsTab).toHaveAttribute("aria-pressed", "true");
    await expect(aboutTab).toHaveAttribute("aria-pressed", "false");

    await page.keyboard.press("Shift+Tab");
    await expect(page.getByLabel("Language")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(settingsTab).toBeFocused();

    // Pārslēgšanās uz About atjaunina aria-pressed (savstarpēji izslēdzošs).
    await aboutTab.click();
    await expect(aboutTab).toHaveAttribute("aria-pressed", "true");
    await expect(settingsTab).toHaveAttribute("aria-pressed", "false");
    await settingsTab.click();

    await page.keyboard.press("Escape");
    await expect(settingsDialog).toBeHidden();
    await expect(settingsButton).toBeFocused();

    const rulesButton = page.getByRole("button", { name: "Game rules" });
    await rulesButton.click();

    const rulesDialog = page.getByRole("dialog", { name: /Game rules/i });
    await expectModalDialog(rulesDialog);
    await expect(rulesDialog.getByRole("button", { name: "Close" })).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(rulesDialog).toBeHidden();
    await expect(rulesButton).toBeFocused();
  });

  test("a guest who registers on the way to buying is back in the Store, also when the page was loaded anew on the way", async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto("/");
    const store = page.getByRole("dialog", { name: "Store" });
    const signIn = page.getByRole("dialog", { name: "Account" });
    await pressUntil(page.getByRole("button", { name: "Store", exact: true }), store);
    // A phone shows what an item costs once it is picked.
    await store.getByRole("button", { name: "6-6, Ace, Standard" }).click();
    await store.getByRole("button", { name: "Create a free account to buy" }).click();
    await expectModalDialog(signIn);
    await page.reload();
    await expect(signIn).toHaveCount(0);
    await pressUntil(page.getByRole("button", { name: "Log in", exact: true }), signIn);
    await signIn.getByRole("tab", { name: "Register" }).press("Enter");
    // Nobody else in this run has the name: the server is a real one.
    const name = `Way${Date.now().toString(36)}`;
    await signIn.getByRole("textbox", { name: "Username" }).fill(name);
    await signIn.locator("input[type=password]").fill("Correct-horse-7");
    await signIn.getByRole("textbox", { name: "Email" }).fill(`${name}@example.com`);
    await page.keyboard.press("Enter");
    await expectModalDialog(store);
    await expect(signIn).toHaveCount(0);
    // The coins every new account gets.
    await expect(store.locator(".shopBalance")).toContainText("5,000");

    await page.keyboard.press("Escape");
    await expect(store).toHaveCount(0);
    await expect(page.locator(".lobbyProfile")).toContainText(name);
  });

  test("a guest registers on the way to Friends, and does all of it with the keyboard", async ({ page }) => {
    test.setTimeout(90_000);
    const name = `Keys${Date.now().toString(36)}`;
    const luna = { u: keyOf("LunaDeals"), name: "LunaDeals", avatar: "avatar-03" };
    await mockSocial(page, { online: [{ u: luna.u, friend: true, online: true, place: { kind: "poker", state: "waiting", taken: 1, seats: 4, join: { roomId: "not-there-any-more", fee: 0 } } }] });
    await page.route((url) => Number(url.port) === serverPort && url.pathname === "/friends", async (route) => {
      const answer = await route.fetch();
      await route.fulfill({ response: answer, json: answer.ok() ? { ...((await answer.json()) as object), friends: [luna] } : await answer.json() });
    });
    await page.route((url) => Number(url.port) === serverPort && url.pathname === `/profile/${luna.u}`, (route) =>
      route.fulfill({ headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" }, json: { username: luna.name, avatar: luna.avatar, loadout: {}, trophies: [] } })
    );
    await page.goto("/");

    const friends = page.getByRole("dialog", { name: "Friends and letters", exact: true });
    const signIn = page.getByRole("dialog", { name: "Account" });
    await expect(async () => {
      await friendsOf(page).press("Enter");
      await expect(signIn).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await signIn.getByRole("textbox", { name: "Username" }).fill(name);
    await signIn.locator("input[type=password]").fill("Correct-horse-7");
    await signIn.getByRole("textbox", { name: "Email" }).fill(`${name}@example.com`);
    await page.keyboard.press("Enter");
    await expectModalDialog(friends);
    await expect(signIn).toHaveCount(0);
    const [rules, close] = [friends.getByRole("button", { name: "How friends and letters work" }), friends.getByRole("button", { name: "Close" })];
    const [field, ask] = [friends.getByRole("textbox", { name: "Exact name of a player" }), friends.getByRole("button", { name: "Ask" })];
    const [row, join] = [friends.getByRole("listitem").getByRole("button").first(), friends.getByRole("button", { name: "Join LunaDeals" })];
    const tab = friends.getByRole("tab", { name: "Friends" });
    await expect(join).toBeVisible();

    await expect(tab).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(rules).toBeFocused();
    await page.keyboard.press("Enter");
    const told = page.locator(".rulesDialog");
    await expectModalDialog(told);
    // It listens to the keys from when it has the focus.
    await expect.poll(() => told.evaluate((window) => window.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(told).toHaveCount(0);
    await expect(rules).toBeFocused();

    for (const next of [close, field, ask, row]) {
      await page.keyboard.press("Tab");
      await expect(next).toBeFocused();
    }
    await page.keyboard.press("Enter");
    const card = page.getByRole("dialog", { name: luna.name });
    await expectModalDialog(card);
    await expect(friends).toHaveCount(0);
    const more = card.getByRole("button", { name: "LunaDeals: more" });
    await expect(more).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(more).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Remove" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("menuitem", { name: "Block" })).toBeFocused();
    await page.keyboard.press("Enter");
    const question = page.getByRole("dialog", { name: "Block LunaDeals?" });
    await expectModalDialog(question);
    await page.keyboard.press("Escape");
    await expect(question).toHaveCount(0);
    await expect(more).toBeFocused();
    await page.keyboard.press("Escape");
    await expectModalDialog(friends);
    await expect(row).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(friends).toHaveCount(0);
    await expect(friendsOf(page)).toBeFocused();

    await page.keyboard.press("Enter");
    await expectModalDialog(friends);
    await expect(tab).toBeFocused();
    for (const next of [rules, close, field, ask, row, join]) {
      await page.keyboard.press("Tab");
      await expect(next).toBeFocused();
    }
    await page.keyboard.press("Enter");
    const gone = page.getByRole("dialog", { name: "Multiplayer" });
    await expect(gone).toContainText("This table no longer exists.", { timeout: 30_000 });
    await expect(gone.getByRole("button", { name: "Open rooms" })).toBeFocused();
  });

  for (const size of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
    test(`a letter is found, answered and left with the keyboard alone (${size.width} px)`, async ({ page }) => {
      await page.setViewportSize(size);
      const isPhone = size.width < 768;
      const [luna, dora] = ["LunaDeals", "Dora"].map((name) => ({ u: keyOf(name), name, avatar: "avatar-03" })) as [social.Person, social.Person];
      const letter = { seq: 1, at: Date.now() - 60_000, mine: false, text: "Good evening" };
      const thread = { id: "talk-luna", with: luna, state: "open", last: letter, unread: 1, readSeq: 0 };
      const answer = { ...letter, seq: 2, mine: true, text: "Hello" };
      const answers: Record<string, unknown> = {
        "/auth/me": { user: { id: "u-marta", publicKey: keyOf("Marta"), username: "Marta", avatar: "avatar-02" }, stats: { wins: 1, losses: 1, gamesPlayed: 2 }, rankBadge: null, balance: 5_000, language: "en" },
        "/switches": { off: [] },
        "/friends": { friends: [luna], asked: [], asking: [], blocked: [], code: "K7QM2X" },
        "/letters": { threads: [thread], requests: [], from: "all" },
        "/letters/met": { met: [dora] },
        [`/letters/with/${luna.u}`]: { thread, letters: [letter], may: "open" },
        "/letters/read": { thread: { ...thread, unread: 0, readSeq: 1 } },
        "/letters/send": { letter: answer, thread: { ...thread, last: answer, unread: 0, readSeq: 1 } }
      };
      await mockSocial(page);
      await page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "letters-e2e-token"));
      await page.route((url) => Number(url.port) === serverPort, (route) => {
        const said = answers[new URL(route.request().url()).pathname];
        return route.fulfill({ status: said === undefined ? 404 : 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" }, json: said ?? { error: "not_found" } });
      });
      await page.goto("/");

      const window = page.getByRole("dialog", { name: "Friends and letters", exact: true });
      await expect(async () => {
        await friendsOf(page).press("Enter");
        await expect(window).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
      await expectModalDialog(window);
      await expect(window.getByRole("tab", { name: "Friends" })).toBeFocused();
      await page.keyboard.press("ArrowRight");
      const letters = window.getByRole("tab", { name: "Letters" });
      await expect(letters).toBeFocused();
      const [row, back, field] = [window.locator(".ltThread"), window.getByRole("button", { name: "All letters" }), window.getByRole("textbox", { name: "Letters: LunaDeals" })];
      const signs = [window.getByRole("button", { name: "How friends and letters work" }).first(), window.getByRole("button", { name: "Close" })];
      const met = ["Profile of Dora", "Write to Dora", "Add friend Dora"].map((name) => window.getByRole("button", { name }));
      await expect(row).toBeVisible();
      await expect(met[0]!).toBeVisible();
      const choice = [window.getByRole("button", { name: "How friends and letters work" }).last(), window.getByRole("radio", { name: "Everybody" })];
      for (const next of [...signs, row, ...met, ...choice]) {
        await page.keyboard.press("Tab");
        await expect(next).toBeFocused();
      }
      await expect(row, "told with its words and the hour they came").toHaveAccessibleName(/^LunaDeals Good evening \d\d:\d\d/u);
      await row.focus();
      await page.keyboard.press("Enter");
      if (isPhone) await expect(back).toBeFocused();
      await expect(window.getByText("Good evening").last()).toBeVisible();
      await expect(async () => {
        await page.keyboard.press("Tab");
        await expect(field).toBeFocused({ timeout: 100 });
      }).toPass({ timeout: 10_000 });
      await page.keyboard.type("Hello");
      await page.keyboard.press("Enter");
      await expect(window.locator("[data-seq]")).toHaveCount(2);
      await expect(field).toBeFocused();
      if (isPhone) {
        await back.press("Enter");
        await expect(row).toBeFocused();
      }
      await page.keyboard.press("Escape");
      await expect(window).toHaveCount(0);
      await expect(friendsOf(page)).toBeFocused();
    });
  }

  test("a letter is written on a player's card with the keyboard alone, and Escape leads back to their row", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    const luna = { u: keyOf("LunaDeals"), name: "LunaDeals", avatar: "avatar-03" };
    const letter = { seq: 1, at: Date.now(), mine: true, text: "Hello" };
    const thread = { id: "talk-luna", with: luna, state: "open", last: letter, unread: 0, readSeq: 1 };
    const answers: Record<string, unknown> = {
      "/auth/me": { user: { id: "u-marta", publicKey: keyOf("Marta"), username: "Marta", avatar: "avatar-02" }, stats: { wins: 1, losses: 1, gamesPlayed: 2 }, rankBadge: null, balance: 5_000, language: "en" },
      "/switches": { off: [] },
      "/friends": { friends: [luna], asked: [], asking: [], blocked: [], code: "K7QM2X" },
      "/letters": { threads: [], requests: [], from: "all" },
      [`/profile/${luna.u}`]: { username: luna.name, avatar: luna.avatar, loadout: {}, trophies: [], stats: { wins: 1, winRate: 0.5, games: 2, classicWins: 0 } },
      [`/letters/with/${luna.u}`]: { thread: null, letters: [], may: "open" },
      "/letters/send": { letter, thread }
    };
    await mockSocial(page);
    await page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "letters-e2e-token"));
    await page.route((url) => Number(url.port) === serverPort, (route) => {
      const said = answers[new URL(route.request().url()).pathname];
      return route.fulfill({ status: said === undefined ? 404 : 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" }, json: said ?? { error: "not_found" } });
    });
    await page.goto("/");
    const row = page.getByRole("button", { name: "Profile of LunaDeals" });
    await expect(async () => {
      await friendsOf(page).press("Enter");
      await expect(row).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await row.press("Enter");
    const card = page.getByRole("dialog", { name: "LunaDeals", exact: true });
    await expectModalDialog(card);
    const [close, message, more] = ["Close", "Message", "LunaDeals: more"].map((name) => card.getByRole("button", { name, exact: true })) as [Locator, Locator, Locator];
    await expect(close).toBeFocused();
    await expect(message).toHaveAccessibleName("Message");
    await expect(message).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("Tab");
    await expect(message).toBeFocused();
    await page.keyboard.press("Enter");
    const field = card.getByRole("textbox", { name: "Write to LunaDeals" });
    await expect(field).toBeFocused();
    await expect(message).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.type("Hello");
    await page.keyboard.press("Enter");
    await expect(field).toHaveValue("");
    await expect(field).toBeFocused();
    await expect(card.locator(".cardLetter").getByRole("status"), "told that it has gone").toHaveText("You: Hello");
    // Out of the field Tab goes round in the card: with nothing to send its button is no stop.
    for (const next of [close, message, more]) {
      await page.keyboard.press("Tab");
      await expect(next).toBeFocused();
    }
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    await expect(row).toBeFocused();
  });

  test("a friend's link is answered with the keyboard, and Escape says no", async ({ page, request }) => {
    test.setTimeout(90_000);
    const made = async (who: string): Promise<{ readonly name: string; readonly token: string }> => {
      const name = `${who}${Date.now().toString(36)}`;
      const answer = await request.post(`${serverOrigin}/auth/register`, { headers: newcomer(), data: { username: name, password: "Correct-horse-7", email: `${name}@example.com` } });
      return { name, token: ((await answer.json()) as { token: string }).token };
    };
    const listsOf = async (token: string) => (await (await request.get(`${serverOrigin}/friends`, { headers: { authorization: `Bearer ${token}` } })).json()) as FriendLists;
    const luna = await made("Luna");
    // The link is there before the account that says it came by it.
    const { code } = await listsOf(luna.token);
    const marta = await made("Marta");
    await page.addInitScript((token) => localStorage.setItem("domino-poker-auth-token", token), marta.token);

    const question = page.getByRole("dialog", { name: `Add ${luna.name} as a friend?` });
    const [no, yes] = [question.getByRole("button", { name: "Cancel" }), question.getByRole("button", { name: "Add friend" })];
    await page.goto(`/#friend=${code}`);
    await expectModalDialog(question);
    // It comes by itself: a press of Enter that was meant for something else makes nobody a friend.
    await expect(no).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(question).toHaveCount(0);
    expect((await listsOf(marta.token)).friends).toEqual([]);

    await page.goto("/robots.txt");
    await page.goto(`/#friend=${code}`);
    await expect(no).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(yes).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(no).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Enter");
    const met = page.getByRole("dialog", { name: `You and ${luna.name} are friends now` });
    await expectModalDialog(met);
    await expect(met.getByRole("button", { name: "OK" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(met).toHaveCount(0);
    expect((await listsOf(marta.token)).friends.map(({ name }) => name)).toEqual([luna.name]);
  });

  test("a friend's call leaves the focus where it is, is told once, and is taken with the keyboard", async ({ page, request }) => {
    test.setTimeout(90_000);
    const { token } = (await (await request.post(`${serverOrigin}/auth/register`, { headers: newcomer(), data: { username: `Called${Date.now().toString(36)}`, password: "Correct-horse-7", email: `called${Date.now()}@example.com` } })).json()) as { token: string };
    await page.addInitScript((kept) => localStorage.setItem("domino-poker-auth-token", kept), token);
    const social = await mockSocial(page);
    await page.goto("/");
    await expect.poll(() => social.sent.length, { timeout: 40_000 }).toBeGreaterThan(0);
    await friendsOf(page).focus();
    social.tell({ type: "SOCIAL_CALL", player: { u: keyOf("LunaDeals"), name: "LunaDeals", avatar: "avatar-03" }, code: "ABCD2345", over: false });
    const [no, yes] = ["Decline", "Accept"].map((word) => page.getByRole("button", { name: `${word} LunaDeals`, exact: true })) as [Locator, Locator];
    await expect(yes).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "LunaDeals calls you to a table" })).toHaveCount(1);
    await expect(friendsOf(page)).toBeFocused();
    await expect(async () => {
      await page.keyboard.press("Shift+Tab");
      await expect(yes).toBeFocused({ timeout: 100 });
    }).toPass({ timeout: 15_000, intervals: [0] });
    await page.keyboard.press("Shift+Tab");
    await expect(no).toBeFocused();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    const gone = page.getByRole("dialog", { name: "Multiplayer" });
    await expect(gone).toContainText("This table no longer exists.", { timeout: 30_000 });
    await expect(gone.getByRole("button", { name: "Open rooms" })).toBeFocused();
    await expect(yes).toHaveCount(0);
  });

  test("the window before a team is founded is left with Escape, back to its button, and tells with its own button what is paid and kept", async ({ page }) => {
    await playServer(page, { size: LAPTOP }, () => [], { "/teams/mine": outside(), "/teams/free": { name: "free", tag: "free" } });
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" };
    await page.route("**/auth/me", (route) => route.fulfill({ headers, json: { user: { id: "u-marta", publicKey: keyOf("Marta"), username: "Marta", avatar: "avatar-02" }, stats: { wins: 1, losses: 1, gamesPlayed: 2 }, rankBadge: null, balance: 12_500_000, language: "en" } }));
    await page.goto("/#teams");
    const name = page.getByRole("textbox", { name: "Name" });
    await pressUntil(page.getByRole("button", { name: /^Create a team/u }), name);
    await name.fill("Night Owls");
    await page.getByRole("textbox", { name: "Tag" }).fill("owl");
    const create = page.locator(".tmNew").getByRole("button", { name: /^Create the team/u });
    await expect(create).toHaveAttribute("aria-disabled", "false");
    await create.focus();
    await page.keyboard.press("Enter");
    const window = page.getByRole("dialog", { name: "Create Night Owls for 10,000,000 coins?" });
    await expectModalDialog(window);
    await expect(window.getByRole("button", { name: "Close" })).toBeFocused();
    await page.keyboard.press("Tab");
    const go = window.getByRole("button", { name: /^Create the team/u });
    await expect(go).toBeFocused();
    await expect(go).toHaveAccessibleDescription("You have 12,500,000 Left after 2,500,000 Name, tag and crest cannot be changed later.");
    await page.keyboard.press("Tab");
    await expect(window.getByRole("button", { name: "Close" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(window).toHaveCount(0);
    await expect(create).toBeFocused();
    await expect(name).toHaveValue("Night Owls");
  });

  test("the puzzles of the day are answered with the keyboard alone, and their rules close before the window does", async ({ page }) => {
    const server = new PuzzleServer();
    await playServer(page, { size: LAPTOP }, () => []);
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" };
    await page.route((url) => Number(url.port) === serverPort && url.pathname.startsWith("/daily/puzzles"), async (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const { status, body } = server.reply(request.method(), new URL(request.url()).pathname, request.postDataJSON())!;
      return route.fulfill({ status, headers, json: body });
    });
    await page.goto("/");
    const window = page.getByRole("dialog", { name: "Daily Rewards" });
    await pressUntil(page.locator(".lobbyDailyButton"), window);
    const tab = window.getByRole("tab", { name: "Puzzles" });
    await expect(tab).toBeVisible({ timeout: 40_000 });
    await tab.click();
    const tile = (name: string): Locator => window.getByRole("group", { name: "What to play?" }).getByRole("button", { name, exact: true });
    const [rules, close] = [window.getByRole("button", { name: "Rules" }), window.getByRole("button", { name: "Close" })];

    // Only the tiles that may be played are on the way.
    for (const next of [close, tile("1-1"), tile("0-0"), tile("0-1"), rules]) {
      await page.keyboard.press("Tab");
      await expect(next).toBeFocused();
    }
    await page.keyboard.press("Enter");
    const told = page.getByRole("dialog", { name: "Rules" });
    await expectModalDialog(told);
    await expect.poll(() => told.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(told).toHaveCount(0);
    await expect(rules).toBeFocused();

    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Enter");
    const next = window.getByRole("button", { name: "Next puzzle" });
    await expect(next).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(tile("4-5")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(next).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(tile("2-4")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(window.getByRole("button", { name: "2", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(window.getByRole("button", { name: "Continue" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(window.getByRole("status")).toBeFocused();
    await expect(window.getByRole("status")).toContainText("You received 1,000 coins");
    await page.keyboard.press("Tab");
    await expect(rules).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(window).toHaveCount(0);
    await expect(page.locator(".lobbyDailyButton")).toBeFocused();
  });

  test("a leader invites to the team with the keyboard, and comes back to the empty place", async ({ page }) => {
    await playServer(page, { size: LAPTOP }, () => [], { "/teams/mine": asLeader() });
    await page.goto("/#teams");
    // Seven empty places are one stop on the way.
    const ways = page.locator(".tmFree button");
    await expect(ways).toHaveCount(7);
    await expect(page.getByRole("button", { name: "Invite players" })).toHaveCount(1);
    await ways.first().focus();
    const window = page.getByRole("dialog", { name: "Invite players" });
    await expect(async () => {
      if (!(await window.isVisible())) await page.keyboard.press("Enter");
      await expect(window).toBeVisible({ timeout: 1_500 });
    }).toPass();
    await expectModalDialog(window);
    await page.keyboard.press("Escape");
    await expect(window).toHaveCount(0);
    await expect(ways.first()).toBeFocused();
    // The layer under it is still there.
    await expect(page.locator(".teamsLayer")).toBeVisible();
  });

  test("a leader answers requests and gives coins with the keyboard alone, and never says yes to the next one by a second Enter", async ({ page }) => {
    const [ben, cid] = [wants("Ben", 300), wants("Cid", 200)];
    // The server's answer changes as the leader goes on.
    const told: Record<string, object> = { "/teams/mine": asLeader({ applicants: [], requests: [ben, cid] }), "/teams/grant": { isNew: true }, "/teams/decline": { isNew: true }, "/teams/give": { isNew: true } };
    const came: string[] = [];
    page.on("request", (request) => void (request.method() === "POST" ? came.push(new URL(request.url()).pathname) : 0));
    await playServer(page, { size: LAPTOP }, () => [], told);
    await page.goto("/#teams");
    const list = page.getByRole("region", { name: "Requests" });
    const sign = (word: string, of: string): Locator => list.getByRole("button", { name: new RegExp(`^${word}.*${of}`, "u") });
    await sign("Approve all", "500").focus();
    const stops: string[] = [];
    for (let step = 0; step < 7; step += 1) {
      stops.push(await page.evaluate(() => (document.activeElement!.getAttribute("title") ?? document.activeElement!.getAttribute("aria-label"))!));
      await page.keyboard.press("Tab");
    }
    expect(stops).toEqual(["Approve all: 500", "Give less: Ben", "Decline", "Approve", "Give less: Cid", "Decline", "Approve"]);

    /** A press right after the rows have moved does nothing. */
    const decline = async (name: string): Promise<Locator> => {
      const window = page.getByRole("dialog", { name: `Decline the request of ${name}?` });
      await sign("Decline", name).focus();
      await expect(async () => {
        if (!(await window.isVisible())) await page.keyboard.press("Enter");
        await expect(window).toBeVisible({ timeout: 700 });
      }).toPass();
      return window;
    };
    const no = await decline("Ben");
    await expectModalDialog(no);
    await page.keyboard.press("Escape");
    await expect(no).toHaveCount(0);
    await expect(sign("Decline", "Ben")).toBeFocused();

    const less = page.getByRole("dialog", { name: "Give from the bank" });
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Enter");
    await expectModalDialog(less);
    await expect(less.getByRole("textbox")).toHaveValue("300");
    await expect(less.getByRole("button", { name: "Give 300" })).toHaveAccessibleDescription("In the bank 1,000 Ben 300 Left after 700");
    await page.keyboard.press("Escape");
    await expect(less).toHaveCount(0);
    await expect(sign("Give less", "Ben")).toBeFocused();

    told["/teams/mine"] = asLeader({ applicants: [], bank: 700, requests: [cid] });
    await sign("Approve", "Ben").focus();
    await page.keyboard.press("Enter");
    await expect(sign("Approve", "Ben")).toHaveCount(0);
    await expect(list).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(list.getByRole("status")).toHaveText("Ben: Approved");
    expect(came.filter((path) => path === "/teams/grant")).toHaveLength(1);

    // The no takes its row away while its window fades: the list is where the keyboard is then, also when nothing is left in it.
    told["/teams/mine"] = asLeader({ applicants: [], bank: 700, requests: [] });
    const other = await decline("Cid");
    await other.getByRole("button", { name: "Decline", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(other).toHaveCount(0);
    await expect(list).toContainText("Nothing is waiting");
    await expect(list).toBeFocused();

    const dots = page.getByRole("button", { name: "Cid: more" });
    await dots.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Give coins" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expectModalDialog(less);
    await less.getByRole("button", { name: "To each member" }).focus();
    await page.keyboard.press("Enter");
    await less.getByRole("textbox").focus();
    await page.keyboard.type("100");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(less.getByRole("button", { name: "Give 100" })).toBeFocused();
    await expect(less.getByRole("button", { name: "Give 100" })).toHaveAccessibleDescription("In the bank 700 3 × 100 300 Left after 400");
    await page.keyboard.press("Enter");
    await expect(less).toHaveCount(0);
    await expect(dots).toBeFocused();
    expect(came.filter((path) => path === "/teams/give")).toHaveLength(1);
  });

  test("a leader ends the team, and takes that back, with the keyboard alone, and Enter pressed twice does neither", async ({ page }) => {
    const [ann, ...mates] = asLeader().members;
    const crystal = { invested: 700, playedDays: 3, isOpen: true };
    const mine = asLeader({ applicants: [], crystal, members: [{ ...ann!, player: { ...person("Marta"), u: "0123456789abcdef0123456789abcdef" as PublicKey } }, ...mates] });
    const closing = { ...mine, closes: { at: Date.now() + 7 * 86_400_000, by: mine.members[0]!.player }, may: { ...mine.may, disband: false, takeBack: true } };
    const told: Record<string, object> = { "/teams/mine": mine, "/teams/disband": { isNew: true } };
    const came: unknown[] = [];
    page.on("request", (request) => void (request.method() === "POST" && request.url().endsWith("/teams/disband") ? came.push(request.postDataJSON().on) : 0));
    await playServer(page, { size: LAPTOP }, () => [], told);
    await page.goto("/#teams");
    const title = page.locator(".teamsLayer h2");
    const dots = page.getByRole("button", { name: "Marta: more" });
    const leave = page.getByRole("menuitem", { name: "Leave team" });
    const toWays = async (): Promise<Locator> => {
      await dots.focus();
      await expect(async () => {
        if (!(await leave.isVisible())) await page.keyboard.press("Enter");
        await expect(leave).toBeVisible({ timeout: 1_500 });
      }).toPass();
      await leave.focus();
      await page.keyboard.press("Enter");
      const ways = page.getByRole("dialog", { name: "Leave Owls?" });
      await expectModalDialog(ways);
      await expect(ways.getByRole("button", { name: "Close", exact: true })).toBeFocused();
      return ways;
    };
    const ways = await toWays();
    await page.keyboard.press("Escape");
    await expect(ways).toHaveCount(0);
    await expect(dots).toBeFocused();

    // The window goes on in the same place, and the keyboard is on the button that does nothing.
    await toWays();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(ways.getByRole("button", { name: "Disband the team" })).toBeFocused();
    await page.keyboard.press("Enter");
    const window = page.getByRole("dialog", { name: "Disband Owls?" });
    await expectModalDialog(window);
    const [keep, disband] = ["Keep the team", "Disband"].map((name) => window.getByRole("button", { name, exact: true })) as [Locator, Locator];
    await expect(keep).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(window).toHaveCount(0);
    expect(came).toEqual([]);
    await expect(dots).toBeFocused();

    await toWays();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(keep).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(disband).toBeFocused();
    await expect(disband).toHaveAccessibleDescription(/In the bank now 1,000 For each member 333 Until then everything works as usual/u);
    await expect(disband).toHaveAccessibleDescription(new RegExp(` ${teamTexts("en")("disbandCrystal")}$`, "u"));
    told["/teams/mine"] = closing;
    await page.keyboard.press("Enter");
    await expect(window).toHaveCount(0);
    // On the name of the team, where Enter does nothing; the next stop is the way back.
    await expect(title).toBeFocused();
    await page.keyboard.press("Enter");
    const back = page.getByRole("button", { name: "Take back" });
    await expect(back).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(back).toBeFocused();
    await page.keyboard.press("Enter");
    const asked = page.getByRole("dialog", { name: "Keep Owls?" });
    await expectModalDialog(asked);
    await expect(asked.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Tab");
    told["/teams/mine"] = mine;
    await page.keyboard.press("Enter");
    await expect(asked).toHaveCount(0);
    await expect(back).toHaveCount(0);
    await expect(title).toBeFocused();
    expect(came).toEqual([true, false]);
  });

  test("coins are put into the bank, and its history is read, with the keyboard alone", async ({ page }) => {
    const at = Date.now();
    const rows = Array.from({ length: 30 }, (_, nth) => ({ at: at - nth, delta: 100, balance: 5_000, reason: "deposit", member: person("Ben"), by: person("Ben") }));
    await playServer(page, { size: LAPTOP }, () => [], { "/teams/mine": asMember(), "/teams/deposit": { balance: 400, isNew: true }, "/teams/history": { rows, next: null } });
    await page.goto("/#teams");
    const bank = page.getByRole("region", { name: "Bank" });
    const [toDeposit, toHistory] = ["Deposit", "History"].map((name) => bank.getByRole("button", { name, exact: true })) as [Locator, Locator];
    const window = page.getByRole("dialog", { name: "Deposit to the bank" });
    const openWith = async (way: Locator, opened: Locator): Promise<void> => {
      await way.focus();
      await expect(async () => {
        if (!(await opened.isVisible())) await page.keyboard.press("Enter");
        await expect(opened).toBeVisible({ timeout: 1_500 });
      }).toPass();
      await expectModalDialog(opened);
      // It is seen a moment before the keyboard is in it.
      await expect(opened.getByRole("button", { name: "Close" })).toBeFocused();
    };
    await openWith(toDeposit, window);
    // The way out, three amounts, the field, all of it, and the button: round and back to the way out.
    const stops: string[] = [];
    for (let step = 0; step < 7; step += 1) {
      stops.push(await page.evaluate(() => document.activeElement!.getAttribute("aria-label") ?? (document.activeElement!.textContent || document.activeElement!.tagName)));
      await page.keyboard.press("Tab");
    }
    expect(stops).toEqual(["Close", "50", "100", "500", "INPUT", "All", "Deposit"]);
    await expect(window.getByRole("button", { name: "Close" })).toBeFocused();
    await window.getByRole("textbox", { name: "Amount" }).focus();
    await page.keyboard.type("100");
    // Enter in the field gives nothing away: that is the button's alone.
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    // Told with the button: what one has, what is left, and that it is the team's then.
    const go = window.getByRole("button", { name: "Deposit 100" });
    await expect(go).toBeFocused();
    await expect(go).not.toHaveAttribute("aria-busy", "true");
    await expect(go).toHaveAccessibleDescription("You have 500 Left after 400 What you put into the bank stays with the team.");
    await page.keyboard.press("Enter");
    await expect(window).toHaveCount(0);
    await expect(toDeposit).toBeFocused();

    const history = page.getByRole("dialog", { name: "Bank history" });
    await openWith(toHistory, history);
    // The list itself is a stop, so that the arrows move it.
    await page.keyboard.press("Tab");
    const list = history.getByRole("group", { name: "Bank history" });
    await expect(list).toBeFocused();
    await expect(history.getByRole("listitem")).toHaveCount(30);
    await page.keyboard.press("End");
    await expect.poll(() => list.evaluate((all) => all.scrollTop)).toBeGreaterThan(100);
    await page.keyboard.press("Escape");
    await expect(history).toHaveCount(0);
    await expect(toHistory).toBeFocused();
  });

  test("coins are put into the crystal with the keyboard alone, and all that is seen on its pedestal is told", async ({ page }) => {
    const mine = grown(7, 6_200_000, { playedDays: 46, members: matesOf(3, 1) });
    const told: Record<string, object> = { "/teams/mine": mine, "/teams/invest": { amount: 100, balance: 400, isNew: true } };
    await playServer(page, { size: LAPTOP }, () => [], told);
    await page.goto("/#teams");
    const crystal = page.getByRole("region", { name: "Level 7" });
    await expect(crystal.getByRole("progressbar", { name: "6,200,000 of 15,000,000 to level 8" })).toHaveAttribute("aria-valuenow", "6200000");
    await expect(page.locator(".tmLamps").getByRole("listitem")).toHaveText(["Mate 0 played today", /has not played today$/u, /has not played today$/u]);
    const [way, window] = [crystal.getByRole("button", { name: "Invest" }), page.getByRole("dialog", { name: "Invest in the crystal" })];
    await way.focus();
    await expect(async () => {
      if (!(await window.isVisible())) await page.keyboard.press("Enter");
      await expect(window).toBeVisible({ timeout: 1_500 });
    }).toPass();
    await expectModalDialog(window);
    await expect(window.getByRole("button", { name: "Close" })).toBeFocused();
    await window.getByRole("textbox", { name: "Amount" }).focus();
    await page.keyboard.type("100");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const go = window.getByRole("button", { name: "Invest 100" });
    await expect(go).toBeFocused();
    await expect(go).toHaveAccessibleDescription("You have 500 Left after 400 What you invest stays in the crystal.");
    told["/teams/mine"] = grown(7, 6_300_000, { playedDays: 46, members: matesOf(3, 1) });
    await page.keyboard.press("Enter");
    await expect(window).toHaveCount(0);
    await expect(way).toBeFocused();
    await expect(crystal).toContainText("6.3M of 15M to level 8");
  });

  test("the link of another team is told to a member once, and Enter closes it", async ({ page }) => {
    await playServer(page, { size: LAPTOP }, () => [], { "/teams/mine": asMember(), "/teams/by-invite/Z2Z2Z2": { team: toJoin("Foxes") } });
    await page.goto("/#team=Z2Z2Z2");
    const told = page.getByRole("dialog", { name: "Foxes [FOX]" });
    await expectModalDialog(told);
    await expect(told.getByRole("button")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(told).toHaveCount(0);
    await expect(page.locator(".teamsLayer h2")).toHaveText("Owls");
  });

  test("the rules of Teams are read to their end with the keyboard alone, and Escape leads back to the question mark", async ({ page }) => {
    await playServer(page, { size: LAPTOP }, () => [], { "/teams/mine": asMember() });
    await page.goto("/#teams");
    const way = page.getByRole("button", { name: "How Teams works" });
    await way.focus();
    const rules = page.getByRole("dialog", { name: "How Teams works" });
    await expect(async () => {
      if (!(await rules.isVisible())) await page.keyboard.press("Enter");
      await expect(rules).toBeVisible({ timeout: 1_500 });
    }).toPass();
    await expectModalDialog(rules);
    await expect(rules.getByRole("button", { name: "Close" })).toBeFocused();
    const last = rules.getByRole("listitem").last();
    await expect(last).not.toBeInViewport();
    // The text itself is a stop, so that the keys move it.
    await page.keyboard.press("Tab");
    await page.keyboard.press("End");
    await expect(last).toBeInViewport({ ratio: 0.99 });
    await page.keyboard.press("Tab");
    await expect(rules.getByRole("button", { name: "Close" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(rules).toHaveCount(0);
    await expect(way).toBeFocused();
    await expect(page.locator(".teamsLayer")).toBeVisible();
  });

  test("the league's window is a dialog that the keyboard goes round in, and somebody's card leads back to their row", async ({ page }) => {
    await playServer(page, { size: LAPTOP }, () => [], { "/league/me": myLeague(), "/league/group": groupOf(23) });
    await page.goto("/#league");
    const league = page.getByRole("dialog", { name: "Weekly League" });
    await expectModalDialog(league);
    await expect(league.getByRole("button", { name: "How the league works" })).toBeFocused();
    await expect(league.getByRole("row")).toHaveCount(27);
    await page.keyboard.press("Tab");
    await expect(league.getByRole("button", { name: "Close" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(league.getByRole("button", { name: "Play today's 7 rounds" })).toBeFocused();
    await page.keyboard.press("Tab");
    // The rows over the own one: the list comes to whom the keyboard is at.
    const first = league.getByRole("row", { name: "NoraBlanc" }).first().getByRole("button");
    await expect(first).toBeFocused();
    await expect(first).toBeInViewport({ ratio: 0.99 });
    await page.keyboard.press("Enter");
    await expect(league).toHaveCount(0);
    await expect(page.locator(".playerCardDialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expectModalDialog(league);
    await expect(first).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(league).toHaveCount(0);
  });

  test("the rules of the league are read to their end with the keyboard alone, and Escape leads back to the question mark", async ({ page }) => {
    await playServer(page, { size: LAPTOP }, () => [], { "/league/me": myLeague(), "/league/group": groupOf(23) });
    await page.goto("/#league");
    const league = page.getByRole("dialog", { name: "Weekly League" });
    const way = league.getByRole("button", { name: "How the league works" });
    await expect(way).toBeFocused();
    await page.keyboard.press("Enter");
    const rules = page.getByRole("dialog", { name: "How the league works" });
    await expectModalDialog(rules);
    await expect(rules.getByRole("button", { name: "Close" })).toBeFocused();
    const last = rules.getByRole("paragraph").last();
    await expect(last).not.toBeInViewport();
    await page.keyboard.press("Tab");
    await page.keyboard.press("End");
    await expect(last).toBeInViewport({ ratio: 0.99 });
    await page.keyboard.press("Tab");
    await expect(rules.getByRole("button", { name: "Close" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(rules).toHaveCount(0);
    await expect(way).toBeFocused();
    await expect(league).toBeVisible();
  });

  for (const size of [{ width: 375, height: 812 }, { width: 1920, height: 1080 }]) {
    test(`the leaderboard's tabs are changed with the arrow keys, the own row stays in sight, and the rules lead back to the question mark (${size.width} px)`, async ({ page }) => {
      const top = rowsOf(100);
      const players = { entries: top.slice(0, 5).map(({ place, publicKey, username, avatar }) => ({ rank: place, publicKey, username, avatar, wins: 40, losses: 10, gamesPlayed: 50, winRate: 0.8, language: "en" })), me: { status: "anonymous" }, minGames: 10 };
      await playServer(page, { size }, () => [], { "/auth/leaderboard": players, "/review/week": thisWeek({ top, winners: top.slice(0, 3), me: { status: "listed", row: top[59]! } }), "/teams/table": tableOf(teamsOf(50), { ...teamsOf(50)[29]!, place: 30 }) });
      await page.goto("/");
      const leaderboard = page.getByRole("dialog", { name: "Leaderboard" });
      await pressUntil(page.locator(".lobbyLeaderboardButton"), leaderboard);
      await expectModalDialog(leaderboard);
      const [first, analyst] = [leaderboard.getByRole("tab", { name: "Players" }), leaderboard.getByRole("tab", { name: "Analyst" })];
      await expect(first).toHaveAttribute("aria-selected", "true");
      await first.focus();
      await page.keyboard.press("ArrowRight");
      await expect(analyst).toBeFocused();
      const staysInSight = async (table: Locator, rows: number, own: string): Promise<void> => {
        await expect(table.getByRole("row")).toHaveCount(rows + 1);
        for (const place of [0, 0.6, 1]) {
          await table.evaluate((list, part) => list.scrollTo(0, part * list.scrollHeight), place);
          await expect(table.getByRole("row", { name: own })).toBeInViewport({ ratio: 0.99 });
        }
        await expect(leaderboard).toBeInViewport({ ratio: 0.99 });
      };
      const leadBack = async (name: string): Promise<void> => {
        const question = leaderboard.getByRole("button", { name });
        await question.focus();
        await page.keyboard.press("Enter");
        const rules = page.getByRole("dialog", { name });
        await expectModalDialog(rules);
        await page.keyboard.press("Escape");
        await expect(rules).toHaveCount(0);
        await expect(question).toBeFocused();
      };
      await staysInSight(leaderboard.getByRole("table", { name: "This week" }), 100, "Player60");
      await leadBack("Rules");

      await analyst.focus();
      await page.keyboard.press("ArrowRight");
      const teams = leaderboard.getByRole("tab", { name: "Teams" });
      await expect(teams).toBeFocused();
      await staysInSight(leaderboard.getByRole("table", { name: "Teams" }), 50, "Team 30");
      await leadBack("Rating");

      await teams.focus();
      await page.keyboard.press("ArrowLeft");
      await expect(analyst).toBeFocused();
      await page.keyboard.press("ArrowLeft");
      await expect(first).toBeFocused();
      await expect(leaderboard.getByRole("columnheader", { name: "Win %" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(leaderboard).toHaveCount(0);
    });
  }

  test("every bid is read in every theme, the chosen one and the bold seven with its bonus too", async ({ page }) => {
    test.setTimeout(120_000);
    const bidDialog = await openHumanLeadGameAtBidDialog(page);
    for (const theme of THEME_IDS) {
      await page.evaluate((id) => (id === "default" ? delete document.documentElement.dataset.theme : (document.documentElement.dataset.theme = id)), theme);
      const bids = await readings(page, bidDialog.locator(".bidButton > *"));
      expect(bids.map(({ words }) => words)).toEqual(["0", "1", "2", "3", "4", "5", "6", "7", "+50"]);
      expect.soft(bids.filter(({ contrast }) => contrast < 4.5).map(({ words, contrast }) => `${words}: ${contrast.toFixed(2)}`), theme).toEqual([]);
    }
  });

  test("mandatory bid dialog keeps focus and stays open on Escape", async ({ page }) => {
    const bidDialog = await openHumanLeadGameAtBidDialog(page);
    await expectModalDialog(bidDialog);

    const zeroBidButton = bidDialog.getByRole("button", { name: "0", exact: true });
    await expect(zeroBidButton).toBeFocused();

    await page.keyboard.press("Shift+Tab");
    await expect(bidDialog.getByRole("button").last()).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(zeroBidButton).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(bidDialog).toBeVisible();
    await expect(zeroBidButton).toBeFocused();
  });

  test("exit confirmation dialog closes with Escape and restores focus", async ({ page }) => {
    const bidDialog = await openHumanLeadGameAtBidDialog(page);
    await bidDialog.getByRole("button", { name: "0", exact: true }).click();
    await expect(bidDialog).toBeHidden();

    const exitButton = page.locator(".exitButton");
    await expect(exitButton).toBeVisible();
    await exitButton.click();

    const exitDialog = page.getByRole("dialog", { name: /^Exit/i });
    await expectModalDialog(exitDialog);
    await expect(exitDialog.getByRole("button", { name: "Cancel" })).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(exitDialog).toBeHidden();
    await expect(exitButton).toBeFocused();
  });

  test("number selection dialog closes with Escape and restores tile focus", async ({ page }) => {
    const bidDialog = await openHumanLeadGameAtBidDialog(page);
    await bidDialog.getByRole("button", { name: "0", exact: true }).click();
    await expect(bidDialog).toBeHidden();
    await expect(page.getByText("Your Turn")).toBeVisible({ timeout: 20_000 });

    const playableNumberTile = await findPlayableNumberTile(page);
    await playableNumberTile.click();

    const numberDialog = page.getByRole("dialog", { name: /Select number/i });
    await expectModalDialog(numberDialog);
    await expect(numberDialog.getByRole("button").first()).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(numberDialog).toBeHidden();
    await expect(playableNumberTile).toBeFocused();
  });
});

async function openHumanLeadGameAtBidDialog(page: Page): Promise<Locator> {
  await page.goto("/");
  // Keep the production shuffle path intact, but make this UI scenario repeatable:
  // Math.random answers 0 from Play until the bid dialog, so every deal in that window
  // is the same one (the human deals). Pinning a fixed number of calls instead breaks
  // whenever other code draws from Math.random first, or the dev build deals again.
  await page.evaluate(() => {
    const pinned = window as Window & { __browserRandom?: () => number };
    pinned.__browserRandom = Math.random;
    Math.random = () => 0;
  });
  await page.getByRole("button", { name: "Play", exact: true }).click();

  const bidDialog = page.getByRole("dialog", { name: /How many tricks/i });
  await expect(bidDialog).toBeVisible({ timeout: 10_000 });
  await page.evaluate(() => {
    const pinned = window as Window & { __browserRandom?: () => number };
    if (pinned.__browserRandom) Math.random = pinned.__browserRandom;
  });
  // The dealer leads the first trick, so the human leads only when the human deals.
  await expect(page.locator(".playerProfile.dealer")).toContainText("You");
  return bidDialog;
}

async function findPlayableNumberTile(page: Page): Promise<Locator> {
  const playableTiles = page.locator('button[aria-label^="Play "]:not([disabled])');
  await expect(playableTiles.first()).toBeVisible();

  const count = await playableTiles.count();
  for (let index = 0; index < count; index += 1) {
    const tile = playableTiles.nth(index);
    const label = await tile.getAttribute("aria-label");
    const match = /^Play (\d)-(\d)$/.exec(label ?? "");
    if (!match) continue;

    const side1 = Number(match[1]);
    const side2 = Number(match[2]);
    if (side1 !== side2 && !isTrumpTile(side1, side2)) {
      return tile;
    }
  }

  throw new Error("Expected a playable non-trump, non-double tile for the number selection dialog.");
}

function isTrumpTile(side1: number, side2: number): boolean {
  return [
    [0, 0],
    [1, 1],
    [1, 6],
    [1, 5],
    [1, 4],
    [1, 3],
    [1, 2],
    [1, 0]
  ].some(([trumpSide1, trumpSide2]) =>
    (side1 === trumpSide1 && side2 === trumpSide2) ||
    (side1 === trumpSide2 && side2 === trumpSide1)
  );
}

async function expectModalDialog(dialog: Locator) {
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("role", "dialog");
  await expect(dialog).toHaveAttribute("aria-modal", "true");
}
