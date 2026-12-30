import { afterEach, describe, expect, it, vi } from "vitest";

import { SEASON_LOOKS, type SeasonId } from "@domino-poker/shared";

import { atmosphereOf, type Atmosphere } from "../../lib/season/atmosphere";
import { readySeasons } from "../../lib/season/ready";
import { isSoldTheme, SCENE_LOOKS, THEME_IDS, type ThemeId } from "../../lib/theme";

type Facts = Parameters<typeof atmosphereOf>[0];
type Drift = Atmosphere["drift"];

const SEASONS: readonly SeasonId[] = ["winter", "spring", "summer", "autumn"];
/** A computer in the lobby in spring, with nothing worn and nothing in the way. */
const PLAIN: Facts = { theme: "default", season: "spring", place: "lobby", ready: SEASONS, phone: false, on: true, moves: true };
const driftOf = (facts: Partial<Facts>): Drift | undefined => atmosphereOf({ ...PLAIN, ...facts })?.drift;

/** What falls with each theme: in the lobby, in the lobby of a phone, at a table, at a table of a phone. */
const ROWS: readonly (readonly [ThemeId, Drift, Drift, Drift, Drift])[] = [
  ["winter", "full", "light", "light", "none"],
  ["spring", "full", "light", "light", "none"],
  ["summer", "full", "light", "light", "none"],
  ["autumn", "full", "light", "light", "none"],
  ["default", "light", "light", "none", "none"],
  ["twilight", "light", "light", "none", "none"],
  ["pop-out", "light", "light", "none", "none"],
  ["rain", "none", "none", "none", "none"],
  ["confetti", "none", "none", "none", "none"],
  ["bubbles", "none", "none", "none", "none"],
  ["luminous", "none", "none", "none", "none"],
  ["crystal-cave", "none", "none", "none", "none"]
];

describe("which atmosphere a screen has", () => {
  it.each(ROWS)("%s: %s in the lobby, %s on a phone, %s at a table, %s on a phone", (theme, ...expected) => {
    const seen = (["lobby", "table"] as const).flatMap((place) => [false, true].map((phone) => driftOf({ theme, place, phone })));
    expect(seen).toEqual(expected);
  });

  it("is told for every theme there is", () => {
    expect(ROWS.map(([theme]) => theme).sort()).toEqual([...THEME_IDS].sort());
  });

  /** The themes that have no scene of their own. */
  const PLAIN_THEMES = THEME_IDS.filter((id) => id === "default" || isSoldTheme(id));

  it("with a season's look it is that season all year, in Crystal Cave the Cave's, with any other theme that of the season it is", () => {
    const seasonsWith = (theme: ThemeId) => SEASONS.map((season) => atmosphereOf({ ...PLAIN, theme, season })?.look);
    for (const look of SCENE_LOOKS) expect(seasonsWith(look)).toEqual([look, look, look, look]);
    for (const theme of PLAIN_THEMES) expect(seasonsWith(theme)).toEqual(SEASONS);
  });

  it.each(["on", "moves"] as const)("nothing falls anywhere without `%s`, and the season is still known", (fact) => {
    for (const theme of THEME_IDS) for (const place of ["lobby", "table"] as const) for (const phone of [false, true]) expect(atmosphereOf({ ...PLAIN, theme, place, phone, [fact]: false })).toEqual({ look: SCENE_LOOKS.find((look) => look === theme) ?? "spring", drift: "none" });
  });

  it("there is none of a season that is not ready, worn or not", () => {
    expect(atmosphereOf({ ...PLAIN, ready: [] })).toBeNull();
    expect(atmosphereOf({ ...PLAIN, ready: ["winter"] })).toBeNull();
    expect(atmosphereOf({ ...PLAIN, theme: "winter", ready: ["spring"] })).toBeNull();
    expect(atmosphereOf({ ...PLAIN, theme: "rain", ready: [] })).toBeNull();
    // Crystal Cave is no season: it waits for none.
    expect(atmosphereOf({ ...PLAIN, theme: "crystal-cave", ready: [] })).toEqual({ look: "crystal-cave", drift: "none" });
    // Worn, it does not wait for the season it is.
    expect(atmosphereOf({ ...PLAIN, theme: "winter", ready: ["winter"] })).toEqual({ look: "winter", drift: "full" });
  });
});

describe("which seasons are ready", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const named = (seasons: readonly SeasonId[] | undefined) => vi.stubGlobal("window", { __seasons: seasons });

  it("are those of the release, whatever a page of a player says", () => {
    named(["winter"]);
    expect(readySeasons()).toEqual(SEASON_LOOKS);
    vi.stubEnv("NEXT_PUBLIC_STILL", "off");
    expect(readySeasons()).toEqual(SEASON_LOOKS);
  });

  it("in the browser tests are those that a test names", () => {
    vi.stubEnv("NEXT_PUBLIC_STILL", "on");
    named(["winter", "autumn"]);
    expect(readySeasons()).toEqual(["winter", "autumn"]);
    // Also none, once the release has some.
    named([]);
    expect(readySeasons()).toEqual([]);
    named(undefined);
    expect(readySeasons()).toEqual(SEASON_LOOKS);
    vi.unstubAllGlobals();
    // On the server there is no window.
    expect(readySeasons()).toEqual(SEASON_LOOKS);
  });
});
