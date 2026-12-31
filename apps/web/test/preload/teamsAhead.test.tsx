// @vitest-environment happy-dom
import { statSync } from "node:fs";
import { join } from "node:path";
import { CRYSTAL_LEVELS } from "@domino-poker/shared";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SCENES } from "../../components/teams/TeamShow";
import { assetsAhead, filmsAhead, type Viewer } from "../../lib/preload/assetsAhead";
import { COMPUTER_BUDGET } from "../../lib/preload/useAssetsAhead";
import { bonusAt, RING } from "../../lib/teams/bonuses";
import { crystalGrowth, crystalPictures, LAMP_LIGHT } from "../../lib/teams/crystalPictures";
import { outside } from "../teams/answers";
import { grown } from "../teams/crystals";
import { openLayer } from "../teams/openLayer";
import { server, startServer } from "../teams/server";

/** What the screen of Teams needs is there before it is opened. */

const HALL = ["/assets/teams/hall/winter.avif", "/assets/decor/base/stand-lacquer.avif"];
const NEWCOMER: Viewer = { hasAccount: true, hasTeams: true, team: undefined, hasLeague: false, leagueLevel: undefined, hall: HALL, moves: true, films: true, isPhone: false, worn: {}, sound: undefined, season: undefined, drawn: [] };
const memberAt = (level: number, isNextNear = false, known = level): Viewer => ({ ...NEWCOMER, team: { level, known, isNextNear } });
const MEMBER = memberAt(7);
const ofTeams = (paths: readonly string[]): readonly string[] => paths.filter((path) => path.includes("/teams/"));
const isOfRing = (path: string): boolean => /\/teams\/(?:bonus|films)\//u.test(path);
/** What is large and of the crystal itself, without all that stands round it. */
const ofCrystal = (viewer: Viewer): readonly string[] => filmsAhead(viewer).filter((path) => !isOfRing(path));
const size = (path: string): number => statSync(join(import.meta.dirname, "../../public", path.split("?")[0]!)).size;

describe("what is loaded ahead for Teams", () => {
  it("is the hall, and for who is in a team its crystal as it stands and its safe, a press away from the lobby as the daily rewards are; no crest, which nobody sees large", () => {
    const paths = assetsAhead(MEMBER);
    const from = paths.indexOf(HALL[0]!);
    expect(paths.slice(from, from + 5)).toEqual([...HALL, crystalPictures(7).still, LAMP_LIGHT, "/assets/teams/bank/T54-safe.avif"]);
    expect(paths.filter((path) => path.includes("/teams/crest/"))).toEqual([]);
    for (const [at, path] of paths.entries()) if (path.startsWith("/assets/daily/")) expect(at, path).toBeLessThan(from);
    expect(paths.findIndex((path) => path.includes("/shop/tab/"))).toBeGreaterThan(from);
  });

  it("is after all else the loop of the team's own level, and only when the next one is near how it grows to that, with the picture this ends in", () => {
    expect(ofCrystal(MEMBER)).toEqual([crystalPictures(7).loop]);
    expect(ofCrystal(memberAt(7, true))).toEqual([crystalPictures(7).loop, crystalPictures(8).still, crystalGrowth(8), "/assets/sounds/crystal_level_1.mp3"]);
    expect(filmsAhead({ ...memberAt(7, true), moves: false, films: false }), "where nothing moves").toEqual([]);
    expect(ofCrystal({ ...MEMBER, films: false }), "it is a picture that moves, and no film").toEqual([crystalPictures(7).loop]);
    expect(filmsAhead({ ...memberAt(7, true), hasTeams: false })).toEqual([]);
  });

  it("is before all else how it has grown, for who has not seen it yet: the still they know, and the film and the sound of the last step", () => {
    const away = memberAt(10, false, 7);
    expect(assetsAhead(away)).toEqual(expect.arrayContaining([crystalPictures(7).still, crystalPictures(10).still]));
    expect(ofCrystal(away)).toEqual([crystalGrowth(10), "/assets/sounds/crystal_level_10.mp3", crystalPictures(10).loop]);
    const still: Viewer = { ...away, moves: false, films: false };
    expect([assetsAhead(still).includes(crystalPictures(7).still), filmsAhead(still)], "where nothing moves the new one is simply there").toEqual([false, []]);
  });

  it("is of the ring round the crystal every still with the hall, and after the crystal itself the loops and the films, the next level's first", () => {
    const stills = RING.map(({ icon }) => icon.still);
    expect(assetsAhead(MEMBER).filter(isOfRing)).toEqual(stills);
    const large = filmsAhead(memberAt(24, true));
    const levels = large.flatMap((path) => /\/films\/B(\d\d)[a-z-]*\.avif$/u.exec(path)?.[1] ?? []);
    expect(levels).toEqual(["25", "26", "27", "28", "29", "30", "21", "22", "23", "24"]);
    expect(large.slice(-20), "each with the picture that stands until it is here").toEqual(levels.flatMap((level) => Object.values(bonusAt(Number(level))!.film).reverse()));
    expect(large.slice(-30, -20)).toEqual(RING.map(({ icon }) => icon.loop));
    expect(large.findIndex(isOfRing), "nearer is the crystal").toBe(ofCrystal(memberAt(24, true)).length);
  });

  it("is right after its growth the film of what the new level opens: it opens by itself then", () => {
    const { film, poster } = bonusAt(23)!.film;
    const large = filmsAhead(memberAt(23, false, 22));
    expect(large.slice(0, 5)).toEqual([crystalGrowth(23), "/assets/sounds/crystal_level_22.mp3", poster, film, crystalPictures(23).loop]);
    expect(new Set(large).size, "each once").toBe(large.length);
    expect(filmsAhead(memberAt(9, false, 8)).slice(0, 3), "a level that opens nothing").toEqual([crystalGrowth(9), "/assets/sounds/crystal_level_1.mp3", crystalPictures(9).loop]);
  });

  it("is of the ring where no film plays the pictures alone", () => {
    const still: Viewer = { ...memberAt(24), moves: false, films: false };
    expect(assetsAhead(still).filter(isOfRing)).toEqual([...RING.map(({ icon }) => icon.still), ...[25, 26, 27, 28, 29, 30, 21, 22, 23, 24].map((level) => bonusAt(level)!.film.poster)]);
    expect(filmsAhead(still)).toEqual([]);
    expect(filmsAhead({ ...still, moves: true }).filter(isOfRing)).toEqual(RING.map(({ icon }) => icon.loop));
  });

  it("is of the ring for who is in no team only the film that the presentation shows", () => {
    const { film, poster } = bonusAt(25)!.film;
    const ofRing = (viewer: Viewer): readonly string[] => [...assetsAhead(viewer), ...filmsAhead(viewer)].filter(isOfRing);
    expect(ofRing(NEWCOMER)).toEqual([film]);
    expect(ofRing({ ...NEWCOMER, moves: false, films: false })).toEqual([poster]);
  });

  it("is for who is in no team the presentation: its films, or their last pictures where nothing moves", () => {
    expect(ofTeams(assetsAhead(NEWCOMER))).toEqual([HALL[0]]);
    const films = filmsAhead(NEWCOMER);
    expect(films).toEqual(SCENES.map(({ film }) => film));
    expect(Math.min(...films.map(size)), "the first is the lightest of all").toBe(size(films[0]!));
    const still: Viewer = { ...NEWCOMER, moves: false, films: false };
    expect(ofTeams(assetsAhead(still))).toEqual([HALL[0], ...SCENES.map(({ poster }) => poster)]);
    expect(filmsAhead(still)).toEqual([]);
  });

  it("is nothing where Teams is not to be seen, or not known yet", () => {
    const viewer: Viewer = { ...MEMBER, hasTeams: false };
    expect([...ofTeams(assetsAhead(viewer)), ...filmsAhead(viewer), ...filmsAhead({ ...NEWCOMER, hasTeams: false })]).toEqual([]);
  });

  it("fits with all the rest into what a computer loads, whatever the season and whoever they are", () => {
    const weights = (["winter", "spring", "summer", "autumn"] as const).flatMap((season) =>
      [NEWCOMER, ...CRYSTAL_LEVELS.map((_, level) => memberAt(level, true, 0)), memberAt(CRYSTAL_LEVELS.length, false, 0)].map((who) => {
        const viewer: Viewer = { ...who, hasLeague: true, leagueLevel: 3, season, sound: "sound.wood", hall: [`/assets/teams/hall/${season}.avif`], drawn: ["sp-room", "mp-room"].map((room) => `/assets/seasons/${season}/${room}.avif`) };
        return [...assetsAhead(viewer), ...filmsAhead(viewer)].reduce((sum, path) => sum + size(path), 0);
      })
    );
    expect(Math.min(...weights)).toBeGreaterThan(8 * 1024 * 1024);
    expect(Math.max(...weights)).toBeLessThan(COMPUTER_BUDGET);
  });
});

describe("the open screen", () => {
  beforeEach(startServer);
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  const large = (): readonly string[] => [...document.querySelectorAll(".tmStage img, .tmSafe img, img.tmSafe")].map((picture) => picture.getAttribute("src")!);

  it("shows a member no large picture that was not on the list", async () => {
    server.mine = grown(7);
    await openLayer();
    await vi.waitFor(() => expect(large()).toHaveLength(2 + RING.length));
    expect(assetsAhead(MEMBER)).toEqual(expect.arrayContaining([...large()]));
  });

  it("nor who is in no team", async () => {
    server.mine = outside();
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), addEventListener: () => undefined, removeEventListener: () => undefined }));
    await openLayer();
    await vi.waitFor(() => expect(document.querySelector(".tmScene img")).not.toBeNull());
    expect(assetsAhead({ ...NEWCOMER, films: false })).toContain(document.querySelector(".tmScene img")!.getAttribute("src"));
  });
});
