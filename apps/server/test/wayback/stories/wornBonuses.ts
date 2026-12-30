import { CRYSTAL_BONUSES, loadoutPlace, type LoadoutChoice, type MatchReview, type Parcels, type PublicLoadout, type ReviewSummary } from "@domino-poker/shared";
import { expect } from "vitest";

import { adminOf } from "../admin.js";
import { openPage, type Page } from "../pages.js";
import type { Account, Server } from "../server.js";
import { story } from "../story.js";
import { expectCoinsToAddUp, foundTeam, letIn, press, withAllOn } from "../teams.js";

/** All that the crystal of a team opens to be worn. */
const ALL: LoadoutChoice = Object.fromEntries(CRYSTAL_BONUSES.flatMap(({ id, kind }) => (loadoutPlace(kind) === undefined ? [] : [[loadoutPlace(kind)!, id]])));
/** What of it others see: the look of the game is seen by nobody else. */
const { theme: _theme, ...SEEN } = ALL;
const CREST = "3-7-12-4-11-2-v1";
/** More than the crest of a team in its last setting is not worn. */
const CREST_ONLY: PublicLoadout = { crest: { code: CREST, setting: 20 } };

const wornBy = (server: Server, who: Account): Promise<{ readonly loadout: LoadoutChoice; readonly public: PublicLoadout }> => server.ask(who, "/store/loadout");
const ownedBy = async (server: Server, who: Account): Promise<readonly string[]> =>
  (await server.ask<{ owned: readonly string[] }>(who, "/store/owned")).owned.filter((id) => CRYSTAL_BONUSES.some((bonus) => bonus.id === id));
const everyBonus = CRYSTAL_BONUSES.map(({ id }) => id);

export default story("who wears all that a crystal of level 30 opens, plays with Crystal Eye in a room and in the Weekly Challenge", async function* (live, rows) {
  const [ann, ben, cat] = [await live.register("ann"), await live.register("ben"), await live.register("cat")];

  /** A whole game of one round in a room: ann, ben who is in her team, cat who is in none, and a bot. Answers what ben and cat saw of it. */
  const playInRoom = async (server: Server) => {
    const pages = [await openPage(server, ann, { usesEye: true }), await openPage(server, ben), await openPage(server, cat)] as const;
    const [anns, bens, cats] = pages;
    anns.say({ type: "CREATE_ROOM", numberOfRounds: 1 });
    const { room } = await anns.told("ROOM_CREATED");
    for (const [n, page] of [bens, cats].entries()) {
      page.say({ type: "JOIN_ROOM", roomId: room.id, seatIndex: n + 1 });
      await page.told("ROOM_JOINED");
    }
    anns.say({ type: "FILL_SEATS_WITH_BOTS" });
    anns.say({ type: "START_GAME" });
    const first = await cats.sees("the table", () => true);
    const opened = await anns.sees("the tile she opens, or that there is none to open", ({ ownEye }) => ownEye === "spent" || ownEye === undefined);
    await cats.sees("the end of the game", ({ phase }) => phase === "gameEnd");
    for (const page of pages) await page.close();
    return { matchId: room.id, looks: first.looks, opened };
  };
  const reviewOf = (server: Server, who: Account, matchId: string): Promise<MatchReview> => server.ask<MatchReview>(who, `/review/${matchId}`);
  /** Which tiles of others the player knew of in their first decision after the Eye. */
  const seenIn = ({ decisions }: MatchReview): number => Math.max(...decisions.map(({ revealed = [] }) => revealed.length));

  /** Everybody of the cup comes to their table, and plays along. */
  const allCome = (server: Server, people: readonly Account[], withEye: readonly Account[]): Promise<readonly Page[]> =>
    Promise.all(people.map((who) => openPage(server, who, { usesEye: withEye.includes(who) })));

  let server = yield;
  const [dan, eva, fay] = [await server.register("dan"), await server.register("eva"), await server.register("fay")];
  const mates = [ben, dan, eva, fay];
  const team = await foundTeam(server, rows, ["All Ten", "TEN"], ann);
  await rows("UPDATE teams SET level = 30, played_days = 90 WHERE id = $1", [team.id]);
  for (const mate of mates) {
    await press(server, mate, team, "apply");
    await letIn(server, ann, team, mate);
  }
  for (const who of [ann, ...mates]) {
    expect(await ownedBy(server, who), `what ${who.name} has`).toEqual(everyBonus);
    await server.ask(who, "/store/loadout", { loadout: ALL }, "PUT");
    expect(await wornBy(server, who), `what ${who.name} wears`).toMatchObject({ loadout: ALL, public: { ...SEEN, ...CREST_ONLY } });
  }
  // A box for each of the ten, laid ready as soon as somebody looks, and a guest who has a number.
  expect((await server.ask<Parcels>(ann, "/parcels")).parcels.map(({ item }) => item).filter((item) => everyBonus.includes(item!)), "the boxes of ann").toHaveLength(everyBonus.length);
  const guest = await openPage(server, "a-guest-of-the-way-back");
  await guest.close();

  // The Weekly Challenge begins, and its tables wait for a minute. In that time there is a game in a room.
  const admin = await adminOf(server, rows);
  const field = [dan, eva];
  while (field.length < 9) field.push(await server.register("guy"));
  const { cup } = await server.ask<{ cup: { id: string } }>(dan, "/cup/current");
  const startsIn = (ms: number) => rows("UPDATE cups SET starts_at = $2, rev = rev + 1 WHERE id = $1", [cup.id, Date.now() + ms]);
  await startsIn(300_000);
  for (const who of field) {
    await admin.pay(who, 20_000);
    for (const deed of ["register", "check-in"]) await server.ask(who, `/cup/${deed}`, { cupId: cup.id });
  }
  await startsIn(0);
  const withEye = await playInRoom(server);
  expect(withEye.looks.slice(0, 2), "what cat sees of the others").toMatchObject([{ ...SEEN, ...CREST_ONLY }, { ...SEEN, ...CREST_ONLY }]);
  expect(withEye.opened).toMatchObject({ ownEye: "spent", eyeTiles: [{ seat: 1 }] });
  const review = await reviewOf(server, ann, withEye.matchId);
  expect(seenIn(review), "the tiles ann knew").toBe(1);
  expect(seenIn(await reviewOf(server, cat, withEye.matchId)), "the tiles cat knew").toBe(0);

  // One round at the tables of the challenge is over and written down, and another has begun.
  let pages = await allCome(server, field, [dan, eva]);
  for (const page of pages.slice(0, 2)) await page.sees("the tile it opened in the second round", ({ currentRound, ownEye }) => currentRound === 2 && ownEye === "spent");
  for (const page of pages) await page.close();
  const tables = () => rows<{ eye_teams: unknown }>("SELECT eye_teams FROM cup_tables WHERE cup_id = $1 AND eye_teams IS NOT NULL AND eye_teams::text <> '[null, null, null, null]' ORDER BY table_no", [cup.id]);
  const teamsAtTables = await tables();
  expect(teamsAtTables.length).toBeGreaterThan(0);
  await expectCoinsToAddUp(rows);

  // The live release knows none of the ten: who wears them has the standard look, and nothing stands in anybody's way.
  server = yield;
  for (const who of [ann, ben]) {
    const worn = await wornBy(server, who);
    expect(worn.loadout.back, `the back that ${who.name} has under the live release`).toBeOneOf([undefined, ALL.back]);
    await server.ask<Parcels>(who, "/parcels");
    expect((await server.ask<{ games: readonly ReviewSummary[] }>(who, "/review/recent")).games.map(({ matchId }) => matchId)).toContain(withEye.matchId);
  }
  expect((await reviewOf(server, ann, withEye.matchId)).decisions).toHaveLength(review.decisions.length);
  const guestAgain = await openPage(server, "a-guest-of-the-way-back");
  expect(guestAgain.displayId, "the number of the guest").toBe(guest.displayId);
  await guestAgain.close();
  const underLive = await playInRoom(server);
  pages = await allCome(server, field, []);
  for (const page of pages) await page.sees("a tile it may play at the table of the challenge", ({ currentRound, currentTrick }) => currentRound >= 2 && currentTrick.length > 0);
  for (const page of pages) await page.close();
  await withAllOn(server, rows, () => press(server, fay, team, "leave"));

  server = yield;
  // All of it is worn again, and by nobody who has left meanwhile: only their choice is kept, for the day they come back.
  for (const who of [ann, ben, dan]) {
    expect(await ownedBy(server, who), `what ${who.name} has`).toEqual(everyBonus);
    expect(await wornBy(server, who), `what ${who.name} wears again`).toMatchObject({ loadout: ALL, public: SEEN });
  }
  expect(await ownedBy(server, fay)).toEqual([]);
  expect(await wornBy(server, fay), "what fay wears, who has left").toEqual({ loadout: {}, public: {}, saved: true });
  const guestOnceMore = await openPage(server, "a-guest-of-the-way-back");
  expect(guestOnceMore.displayId, "the number of the guest").toBe(guest.displayId);
  await guestOnceMore.close();

  // The games of both releases can be read again: that with the Eye says what it opened, and that of the live release has none.
  expect(await reviewOf(server, ann, withEye.matchId)).toEqual(review);
  expect(seenIn(await reviewOf(server, ann, underLive.matchId))).toBe(0);

  // The table of the challenge has kept who has the Eye, though the release between knew nothing of it.
  expect(await tables()).toEqual(teamsAtTables);
  pages = await allCome(server, field, [dan, eva]);
  for (const page of pages.slice(0, 2)) await page.sees("the tile it opens again", ({ currentRound, ownEye }) => currentRound >= 2 && ownEye === "spent");
  for (const page of pages) await page.close();
  const again = await playInRoom(server);
  expect(again.looks.slice(0, 2)).toMatchObject([SEEN, SEEN]);
  expect(again.opened).toMatchObject({ ownEye: "spent" });
  await expectCoinsToAddUp(rows);
});
