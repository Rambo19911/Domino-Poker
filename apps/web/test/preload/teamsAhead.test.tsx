// @vitest-environment happy-dom
import { statSync } from "node:fs";
import { join } from "node:path";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SCENES } from "../../components/teams/TeamShow";
import { assetsAhead, filmsAhead, type Viewer } from "../../lib/preload/assetsAhead";
import { COMPUTER_BUDGET } from "../../lib/preload/useAssetsAhead";
import { asMember, outside } from "../teams/answers";
import { openLayer } from "../teams/openLayer";
import { server, startServer } from "../teams/server";

/** What the screen of Teams needs is there before it is opened. */

const HALL = ["/assets/teams/hall/winter.avif", "/assets/decor/base/stand-lacquer.avif"];
const CREST = asMember().crest;
const NEWCOMER: Viewer = { hasAccount: true, hasTeams: true, team: undefined, hall: HALL, moves: true, films: true, isPhone: false, worn: {}, sound: undefined, season: undefined, drawn: [] };
const MEMBER: Viewer = { ...NEWCOMER, team: { crest: CREST } };
const ofTeams = (paths: readonly string[]): readonly string[] => paths.filter((path) => path.includes("/teams/"));
const size = (path: string): number => statSync(join(import.meta.dirname, "../../public", path.split("?")[0]!)).size;

describe("what is loaded ahead for Teams", () => {
  it("is the hall, and for who is in a team its crest and its safe, a press away from the lobby as the daily rewards are", () => {
    const paths = assetsAhead(MEMBER);
    const from = paths.indexOf(HALL[0]!);
    expect(paths.slice(from, from + 4)).toEqual([...HALL, expect.stringMatching(new RegExp(`/teams/crest/${CREST}\\?s=1024$`, "u")), "/assets/teams/bank/T54-safe.avif"]);
    for (const [at, path] of paths.entries()) if (path.startsWith("/assets/daily/")) expect(at, path).toBeLessThan(from);
    expect(paths.findIndex((path) => path.includes("/shop/tab/"))).toBeGreaterThan(from);
    expect(filmsAhead(MEMBER)).toEqual([]);
  });

  it("is for who is in no team the presentation: its films, or their last pictures where nothing moves", () => {
    expect(ofTeams(assetsAhead(NEWCOMER))).toEqual([HALL[0]]);
    const films = filmsAhead(NEWCOMER);
    expect(films).toEqual(SCENES.map(({ film }) => film));
    expect(films.map(size), "the lightest first").toEqual(films.map(size).sort((a, b) => a - b));
    const still: Viewer = { ...NEWCOMER, moves: false, films: false };
    expect(ofTeams(assetsAhead(still))).toEqual([HALL[0], ...SCENES.map(({ poster }) => poster)]);
    expect(filmsAhead(still)).toEqual([]);
  });

  it("is nothing where Teams is not to be seen, or not known yet", () => {
    const viewer: Viewer = { ...MEMBER, hasTeams: false };
    expect([...ofTeams(assetsAhead(viewer)), ...filmsAhead(viewer), ...filmsAhead({ ...NEWCOMER, hasTeams: false })]).toEqual([]);
  });

  it("fits with all the rest into what a computer loads, whatever the season and whoever they are", () => {
    // The largest crest the server can have drawn, with a laurel round it, is no larger.
    const CREST_BYTES = 400_000;
    const weigh = (path: string): number => (path.includes("/teams/crest/") ? CREST_BYTES : size(path));
    const weights = (["winter", "spring", "summer", "autumn"] as const).flatMap((season) =>
      [NEWCOMER, MEMBER].map((who) => {
        const viewer: Viewer = { ...who, season, sound: "sound.wood", hall: [`/assets/teams/hall/${season}.avif`], drawn: ["sp-room", "mp-room"].map((room) => `/assets/seasons/${season}/${room}.avif`) };
        return [...assetsAhead(viewer), ...filmsAhead(viewer)].reduce((sum, path) => sum + weigh(path), 0);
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
    server.mine = asMember();
    await openLayer();
    await vi.waitFor(() => expect(large()).toHaveLength(2));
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
