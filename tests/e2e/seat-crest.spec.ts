import { CREST_SIZES, parseCrest, type PublicLoadout, type RoomSeatView, type WornCrest } from "@domino-poker/shared";
import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";

import { drawCrest } from "../../apps/server/src/teams/crestImage";
import { fivesFrame, fivesTable, human, listFrame, playingTable, roomFrame, stateFrame, summary } from "../../apps/web/test/classic/rooms/frames";
import { seatFrame, seatsOf } from "../../apps/web/test/cup/table/messages";
import { keyOf } from "../../apps/web/test/publicKey";
import { asMember } from "../../apps/web/test/teams/answers";
import { SCENE_LOOKS } from "../../apps/web/lib/theme";
import { THEME_SLUGS } from "../../packages/shared/src/store-catalog";
import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { CUP_RUN, CUP_RUN_NOTE, mockCup, STATES } from "./cup-mocks";
import { FIVES_RUN, FIVES_RUN_NOTE } from "./fives-run";
import { coveredBy } from "./full-tables";
import { serverPort } from "./ports";
import { NAMES, openRoomTable, type RoomTable } from "./room-table";
import { mockSocial } from "./social-mocks";

// The crest of a player's team on their picture, at every kind of table and in the rooms before a
// match: it stands on the rim, covers nothing a player must see and leaves the frame to be seen,
// is as large as its place and no larger with a setting, takes no press, and goes with the player's
// team. The server is played by the test, and the crests are drawn by the server's own code.
// Classic Domino's part runs with CLASSIC_E2E=1, All Fives' with FIVES_E2E=1 besides, the Weekly
// Cup's with CUP_E2E=1.
//
// CREST_SHOTS_DIR names a folder to also write each table's picture to, and one of them in every look.

const shots = process.env.CREST_SHOTS_DIR;

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
  { width: 390, height: 844 }
] as const;
type Size = (typeof SIZES)[number];

test.use({ locale: "en-GB", contextOptions: { reducedMotion: "reduce" } });

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const CODES = ["1-2-1-1-9-1-v1", "2-4-6-7-10-2-v1", "3-5-19-3-11-3-v1", "5-11-14-12-9-6-v1"] as const;
/** The last is in a laurel, which is shown as a plain gold frame where there is little room. */
const SHOWN = [...CODES.slice(0, 3), "5-11-14-12-9-1-v1"];

type Four = readonly [WornCrest["setting"], WornCrest["setting"], WornCrest["setting"], WornCrest["setting"]];
/** All that can be worn at an avatar besides: with it, least room is left. */
const WORN = [
  { title: "title.table-legend", plate: "plate.gold", frame: "frame.gold-casino" },
  { title: "title.trump-hunter", frame: "frame.royal-velvet" },
  {},
  { plate: "plate.emerald", frame: "frame.astrolabe" }
] as const;
/** Nothing but a title: then there may be three lines on an avatar, and a long name in the uppermost. */
const BARE = Array.from({ length: 4 }, () => ({ title: "title.table-legend" }));
const LONG_NAMES = ["Long_Name_Of_20_Char", "Wide_Mommy_WWWWWWWW", "Long_Name_Of_20_Char", "Wide_Mommy_WWWWWWWW"] as const;
type Dress = "worn" | "bare";
const looksOf = (settings: Four, dress: Dress = "worn"): readonly PublicLoadout[] => (dress === "worn" ? WORN : BARE).map((look, seat) => ({ ...look, crest: { code: CODES[seat]!, setting: settings[seat]! } }));

/** The four at a table, the player at the page first. */
interface People {
  readonly looks: readonly PublicLoadout[];
  readonly names: readonly string[];
}

const OWN = { "/auth/me": { user: { id: "e2e", publicKey: keyOf("e2e"), username: "Marta", avatar: "avatar-01" }, stats: null, rankBadge: "rank_3", balance: 5_000 }, "/store/owned": { owned: [] } };
const answersOf = (look: PublicLoadout | undefined) => ({ ...OWN, "/store/loadout": { loadout: {}, public: look ?? {}, saved: true } });

/** Each crest as the server draws it. Its pictures asked for so far, by their path. */
const drawn = new Map<string, ReturnType<typeof drawCrest>>();
async function serveCrests(page: Page): Promise<string[]> {
  const asked: string[] = [];
  await page.route(
    (url) => Number(url.port) === serverPort && url.pathname.startsWith("/teams/crest/"),
    async (route) => {
      const { pathname, searchParams, search } = new URL(route.request().url());
      asked.push(pathname + search);
      const code = pathname.split("/").at(-1)!;
      if (!drawn.has(code)) drawn.set(code, drawCrest(parseCrest(code)!));
      const pictures = await drawn.get(code)!;
      await route.fulfill({ headers: CORS, contentType: "image/webp", body: Buffer.from(pictures[CREST_SIZES.find((width) => String(width) === searchParams.get("s"))!]) });
    }
  );
  return asked;
}

const answer = (page: Page, answers: Readonly<Record<string, unknown>>) =>
  page.route(
    (url) => Number(url.port) === serverPort && !url.pathname.startsWith("/teams/crest/"),
    (route) => {
      const said = answers[new URL(route.request().url()).pathname];
      return route.fulfill({ status: said === undefined ? 404 : 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(said ?? {}) });
    }
  );

const signIn = (page: Page) =>
  page.addInitScript(() => {
    localStorage.setItem("domino-poker-auth-token", "e2e");
    localStorage.setItem("domino-poker-classic-tutorial", "used");
  });

/** The socket played by the test: `hear` is told of each message, and says what it wants. */
const socketOf = (page: Page, hear: (type: string, send: (frame: object) => void) => void): Promise<void> =>
  page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws: WebSocketRoute) => {
      const send = (frame: object): void => ws.send(JSON.stringify(frame));
      ws.onMessage((data) => {
        const { type, clientTime } = JSON.parse(String(data)) as { type: string; clientTime?: number };
        if (type === "PING") send({ type: "PONG", clientTime, serverNow: Date.now() });
        if (type === "HELLO") send({ type: "WELCOME", sessionId: "e2e", playerId: "p0", displayId: "Marta", reconnectToken: "e2e", serverNow: Date.now() });
        hear(type, send);
      });
    }
  );

const peopleOf = ({ looks, names }: People): readonly Partial<RoomSeatView>[] =>
  looks.map((loadout, seat) => ({ loadout, displayId: names[seat]!, publicKey: keyOf(seat === 0 ? "e2e" : `u-${seat}`), ...(seat === 1 ? { title: "king", rankBadge: "rank_1" } : {}), ...(seat === 3 ? { title: "mushroom" } : {}) }));
const HAND = [[6, 5], [5, 3], [4, 1], [2, 0], [3, 3], [6, 1], [0, 0]] as const;

/** A table against bots: only the player at the page can be in a team. */
async function openBots(page: Page, { looks }: People): Promise<void> {
  await answer(page, answersOf(looks[0]));
  await page.goto("/");
  await expect(page.locator(".lobbyProfile")).toContainText("Marta");
  // The same deal each time, one in which a bot bids first.
  await page.evaluate(() => void (Math.random = () => 0.4));
  await page.locator(".playButton:not(.multiplayerButton):visible, .compactPlayButton:visible").first().click();
}

/** Three tiles of a trick lie on the table, it is the player's turn, one seat is played by the autopilot, and who dealt is seen. */
const openRoom = (page: Page, people: People): Promise<RoomTable> =>
  openRoomTable(page, { done: 0, trick: [[6, 4], [6, 2], [6, 3]], first: 1, hand: HAND, turn: 0, dealer: 1, auto: [1, 3] }, [], answersOf(people.looks[0]), peopleOf(people));

/** One seat has a bot, and one is played by the autopilot for somebody who is not here. */
async function openCup(page: Page, { looks, names }: People): Promise<void> {
  const table = seatFrame({
    seats: seatsOf({
      0: { bid: 2, avatar: "avatar-01", displayName: names[0]!, loadout: looks[0] },
      2: { bid: 3, displayName: names[2]!, loadout: looks[2] },
      3: { bid: 0, displayName: names[3]!, loadout: looks[3], presence: "offline", control: "autopilot" }
    }),
    game: {
      phase: "playing", currentPlayerIndex: 0, turnId: "t1", deadlineAt: 1_024_000, trickLeaderIndex: 1, requiredNumber: 6, leadTile: { side1: 6, side2: 4 },
      currentTrick: [[6, 4], [6, 2], [6, 3]].map(([side1, side2], nth) => ({ playerIndex: nth + 1, tile: { side1: side1!, side2: side2! }, ...(nth === 0 ? { declaredNumber: 6 } : {}) })),
      eventSeq: 9
    } as never,
    hand: HAND.map(([side1, side2]) => ({ side1, side2 }))
  });
  await mockCup(page, STATES.playing);
  await serveCrests(page);
  await page.route((url) => Number(url.port) === serverPort && url.pathname in answersOf(looks[0]) && url.pathname.startsWith("/store/"), (route) =>
    route.fulfill({ headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(answersOf(looks[0])[new URL(route.request().url()).pathname as "/store/owned"]) })
  );
  await socketOf(page, (type, send) => {
    if (type === "HELLO") send(table);
  });
  await page.goto("/");
}

/** A room of Classic Domino or All Fives: its open seats before the match, or its table. */
const openClassic = (rules: "classic" | "fives", at: "room" | "table") => async (page: Page, { looks, names }: People): Promise<void> => {
  const people = looks.map((loadout, seat) => human(names[seat]!, { avatar: `avatar-0${seat + 1}`, publicKey: keyOf(seat === 0 ? "e2e" : `u-${seat}`), loadout }));
  const seats = people as unknown as NonNullable<Parameters<typeof roomFrame>[0]>["seats"] & object;
  const more = rules === "fives" ? { rules } : {};
  await answer(page, answersOf(looks[0]));
  await socketOf(page, (type, send) => {
    if (type !== "CLASSIC_LIST_SUBSCRIBE") return;
    const now = Date.now();
    send(listFrame([summary({ owner: people[0]!, seats, ...(at === "table" ? { state: "PLAYING" } : {}), ...more } as never)], now));
    send(roomFrame({ seats, pot: 0, ...(at === "table" ? { state: "PLAYING" } : {}), ...more } as never, 0, now));
    if (at === "room") return;
    const clock = { turnClock: { opensAt: now, endsAt: now + 20_000 }, autopilot: [false, true, false, true] } as const;
    send(rules === "fives" ? fivesFrame(fivesTable(clock, { turn: 0 }), 0, now) : stateFrame(playingTable(clock, { turn: 0 }), 0, now));
  });
  await page.goto(`/#${rules}-rooms`);
};

/** A room of Domino Poker before its match. */
async function openWaiting(page: Page, people: People): Promise<void> {
  const seats = peopleOf(people).map((person, index) => ({ index, kind: "human", isHost: index === 0, isAI: false, avatar: `avatar-0${index + 1}`, ...person }));
  const rooms = [{ id: "r2", code: "XYZ789", visibility: "public", isPrivate: false, status: "WAITING", seatsFilled: 2, seatsTotal: 4, hostDisplayId: "Janis", createdAt: Date.now(), expiresAt: Date.now() + 600_000, numberOfRounds: 7, entryFee: 0, pot: 0 }];
  await page.addInitScript(() => sessionStorage.setItem("domino-poker-screen", "mp-lobby"));
  await answer(page, answersOf(people.looks[0]));
  await socketOf(page, (type, send) => {
    if (type !== "HELLO") return;
    send({ type: "LOBBY_STATE", rooms, onlineCount: 4 });
    send({ type: "ROOM_VIEW", room: { ...rooms[0], id: "r1", code: "ABC123", seatsFilled: 4, hostDisplayId: "Marta", seats } });
  });
  await page.goto("/");
}

interface Kind {
  readonly name: string;
  readonly open: (page: Page, people: People) => Promise<unknown>;
  /** Of the four crests, in the order of the seats. */
  readonly settings: Four;
  /** How many of the four are in a team: against bots it is the player alone. */
  readonly crests: number;
  readonly skip?: string | false;
}
const KINDS: readonly Kind[] = [
  { name: "bots", open: openBots, settings: [20, 0, 0, 0], crests: 1 },
  { name: "room", open: openRoom, settings: [0, 5, 15, 20], crests: 4 },
  { name: "waiting-room", open: openWaiting, settings: [20, 10, 0, 5], crests: 4 },
  { name: "cup", open: openCup, settings: [10, 0, 5, 20], crests: 3, skip: !CUP_RUN && CUP_RUN_NOTE },
  { name: "classic", open: openClassic("classic", "table"), settings: [5, 15, 10, 20], crests: 4, skip: !CLASSIC_RUN && CLASSIC_RUN_NOTE },
  { name: "classic-room", open: openClassic("classic", "room"), settings: [15, 0, 5, 10], crests: 4, skip: !CLASSIC_RUN && CLASSIC_RUN_NOTE },
  { name: "fives", open: openClassic("fives", "table"), settings: [20, 5, 0, 15], crests: 4, skip: !FIVES_RUN && FIVES_RUN_NOTE }
];

const CRESTS = ".seatCrest";

async function shoot(page: Page, name: string, size: Size): Promise<void> {
  if (shots === undefined) return;
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode().catch(() => undefined))));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}/${name}-${size.width}.png` });
}

interface Drawn {
  /** The crest and its setting, by the files' names. */
  readonly pictures: readonly string[];
  /** The crest's width, in parts of the avatar's and in pixels of the screen. */
  readonly share: number;
  readonly width: number;
  /** Where its middle is on the avatar, in parts of its side from the corner. */
  readonly at: readonly [number, number];
  /** How much of the frame's ring lies under the crest and its setting. */
  readonly ofFrame: number;
  readonly isOnScreen: boolean;
}

/** Every crest there is, with the avatar it stands on. */
const crestsOf = (page: Page): Promise<Drawn[]> =>
  page.locator(CRESTS).evaluateAll((crests) =>
    crests.map((crest) => {
      const avatar = crest.parentElement!.getBoundingClientRect();
      const box = crest.getBoundingClientRect();
      const images = [...crest.querySelectorAll("img")];
      const boxes = images.map((image) => image.getBoundingClientRect());
      const frame = crest.parentElement!.querySelector<HTMLElement>(".frameImg")?.getBoundingClientRect();
      const inside = (x: number, y: number): boolean => boxes.some(({ left, right, top, bottom }) => x > left && x < right && y > top && y < bottom);
      let [ring, under] = [0, 0];
      if (frame !== undefined) {
        const hole = Number(getComputedStyle(crest.parentElement!).getPropertyValue("--frame-hole")) * (avatar.width / 2);
        for (let turn = 0; turn < 360; turn += 2)
          for (let far = hole; far < frame.width / 2; far += 1) {
            const [x, y] = [avatar.x + avatar.width / 2 + Math.cos((turn * Math.PI) / 180) * far, avatar.y + avatar.height / 2 + Math.sin((turn * Math.PI) / 180) * far];
            ring += far;
            if (inside(x, y)) under += far;
          }
      }
      return {
        pictures: images.map((image) => /([\w-]+)(?:\.avif|\?s=96)$/u.exec(image.src)?.[1] ?? image.src),
        share: box.width / avatar.width,
        width: box.width,
        at: [(box.x + box.width / 2 - avatar.x) / avatar.width, (box.y + box.height / 2 - avatar.y) / avatar.height] as const,
        ofFrame: ring === 0 ? 0 : under / ring,
        isOnScreen: boxes.every(({ left, right, top, bottom }) => left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight)
      };
    })
  );

/** What the crests and their settings cover of all that must be seen. */
async function covered(page: Page): Promise<string[]> {
  const found: string[] = [];
  for (const picture of await page.locator(`${CRESTS} > img`).all()) found.push(...(await coveredBy(picture)));
  return found;
}

/** The page with its four people, once every crest is on it. */
async function openWith(page: Page, { open, settings, crests }: Kind, size: Size, dress: Dress = "worn"): Promise<{ readonly people: People; readonly asked: readonly string[]; readonly table: unknown }> {
  await page.setViewportSize(size);
  await signIn(page);
  const people = { looks: looksOf(settings, dress), names: dress === "worn" ? NAMES : LONG_NAMES };
  // Before the table opens: a crest asked for earlier would be missing.
  const asked = await serveCrests(page);
  const table = await open(page, people);
  await expect(page.locator(CRESTS)).toHaveCount(crests, { timeout: 20_000 });
  return { people, asked, table };
}

for (const kind of KINDS)
  for (const size of SIZES)
    for (const dress of ["worn", "bare"] as const)
      test(`${kind.name}, ${size.width} px, ${dress}: on the rim, and over nothing that must be seen`, async ({ page }) => {
        test.skip(Boolean(kind.skip), kind.skip || "");
        test.setTimeout(60_000);
        const { looks } = (await openWith(page, kind, size, dress)).people;
        await shoot(page, `${kind.name}-${dress}`, size);
        const seen = await crestsOf(page);
        const expected = looks.map(({ crest }, seat) => [...(crest!.setting === 0 ? [] : [expect.stringMatching(new RegExp(`-setting-${crest!.setting}$`, "u"))]), SHOWN[seat]]);
        for (const { pictures, share, width, ofFrame, isOnScreen } of seen) {
          expect(expected).toContainEqual(pictures);
          expect.soft(isOnScreen, `${pictures}: on the screen`).toBe(true);
          expect.soft(share, `${pictures}: as large with a setting as without`).toBeCloseTo(seen[0]!.share, 2);
          expect.soft(width, `${pictures}: large enough to tell whose it is`).toBeGreaterThanOrEqual(20);
          // The badge of a rank takes no less of it.
          expect.soft(ofFrame, `${pictures}: of the frame`).toBeLessThan(0.15);
        }
        expect(new Set(seen.map(({ pictures }) => pictures.at(-1))).size, "no two are the same").toBe(kind.crests);
        expect(await covered(page)).toEqual([]);
      });

const ROOM = KINDS.find(({ name }) => name === "room")!;
const BOTS = KINDS.find(({ name }) => name === "bots")!;
const [COMPUTER, , PHONE] = SIZES;
/** The standard look, those of the Store and those of the seasons. */
const LOOKS = ["", ...THEME_SLUGS, ...SCENE_LOOKS];

for (const size of [COMPUTER, PHONE])
  test(`in every look of the game, ${size.width} px: the crests stand where they stood, and over nothing`, async ({ page }) => {
    test.setTimeout(120_000);
    await openWith(page, ROOM, size);
    const before = await crestsOf(page);
    for (const look of LOOKS) {
      await page.evaluate((id) => void (id === "" ? delete document.documentElement.dataset.theme : (document.documentElement.dataset.theme = id)), look);
      await shoot(page, `look-${look || "standard"}`, size);
      expect(await crestsOf(page), look).toEqual(before);
      expect(await covered(page), look).toEqual([]);
    }
  });

for (const size of [COMPUTER, PHONE])
  test(`a press on the crest is a press on the player's picture, ${size.width} px`, async ({ page }) => {
    await openWith(page, ROOM, size);
    const crest = (await page.locator(CRESTS).nth(1).boundingBox())!;
    const [x, y] = [crest.x + crest.width / 2, crest.y + crest.height / 2];
    // A click right after the page has come can be lost: its buttons work a moment later.
    await expect(async () => {
      await page.mouse.click(x, y);
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: 1_000 });
    }).toPass();
  });

test("who is out of the team loses the crest at once, whatever else they wear; a new setting takes the place of the last", async ({ page }) => {
  const { people, asked, table } = await openWith(page, ROOM, COMPUTER);
  const room = table as RoomTable;
  const [marta, janis, aleks, cids] = peopleOf(people);
  const { crest: _gone, ...without } = janis!.loadout!;
  room.seat([marta!, { ...janis, loadout: without }, { ...aleks, loadout: { ...aleks!.loadout, crest: { code: CODES[2], setting: 20 } } }, cids!]);
  await expect(page.locator(CRESTS)).toHaveCount(3);
  await expect.poll(async () => (await crestsOf(page)).flatMap(({ pictures }) => pictures.filter((name) => name.includes("setting")))).toEqual([expect.stringContaining("setting-20"), expect.stringContaining("setting-20")]);
  // One picture for each crest, and the smallest the server has. A page with `page.route` keeps nothing in its cache: a picture shown twice may be asked for twice.
  expect([...new Set(asked)].sort()).toEqual(SHOWN.map((code) => `/teams/crest/${code}?s=96`).sort());
});

test("a server that knows nothing of crests: nothing is drawn and nothing asked for", async ({ page }) => {
  await page.setViewportSize(COMPUTER);
  await signIn(page);
  const asked: string[] = [];
  page.on("request", (request) => void (/\/teams\/crest\//u.test(request.url()) && asked.push(request.url())));
  const looks = WORN.map((look) => ({ ...look }));
  await openRoom(page, { looks, names: NAMES });
  await expect(page.locator(".frameImg")).toHaveCount(3);
  await page.waitForTimeout(4_000);
  expect([await page.locator(CRESTS).count(), asked]).toEqual([0, []]);
});

test("against bots the player's own crest goes and comes with their team, in the middle of the game", async ({ page }) => {
  const social = await mockSocial(page);
  const { people } = await openWith(page, BOTS, COMPUTER);
  const wears = async (look: PublicLoadout): Promise<void> => {
    await page.route((url) => Number(url.port) === serverPort && url.pathname === "/store/loadout", (route) => route.fulfill({ headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(answersOf(look)["/store/loadout"]) }));
    social.tell({ type: "SOCIAL_TEAM_CHANGED", what: "self", applicant: null });
  };
  const { crest, ...without } = people.looks[0]!;
  await wears(without);
  await expect(page.locator(CRESTS)).toHaveCount(0);
  await wears({ ...without, crest: { ...crest!, setting: 5 } });
  await expect(page.locator(CRESTS)).toHaveCount(1);
  expect((await crestsOf(page))[0]!.pictures[0]).toContain("setting-5");
});

for (const size of [COMPUTER, SIZES[1]])
  test(`in the lobby the setting stands out round the player's own crest, over no word, ${size.width} px`, async ({ page }) => {
    await page.setViewportSize(size);
    await signIn(page);
    await answer(page, { ...answersOf(looksOf([20, 0, 0, 0])[0]), "/teams/mine": asMember({ name: "Night Owls", crest: CODES[0] }) });
    await serveCrests(page);
    await page.goto("/");
    const setting = page.locator(".lobbyCrestRim .crestSetting");
    await expect(setting).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => setting.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth)).toBe(256);
    await shoot(page, "lobby", size);
    expect(
      await setting.evaluate((image) => {
        const at = image.getBoundingClientRect();
        const words = [...document.querySelectorAll(".lobbyProfileName, .lobbyProfileTitle, .lobbyProfileBalance, .lobbyProfileLoser, .lobbyProfileStats, .avatarRankBadge, .lobbyTopBar > *, .cupBranchBg, .gameBranchBg, .bossBranchWheel, .pyrBranchWheel, .modeWheel")];
        return words.filter((part) => {
          const box = part.getBoundingClientRect();
          return box.width > 0 && Math.min(box.right, at.right) - Math.max(box.left, at.left) > 0.5 && Math.min(box.bottom, at.bottom) - Math.max(box.top, at.top) > 0.5;
        }).map(({ className }) => String(className));
      })
    ).toEqual([]);
  });
