import { readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

import { assetsAhead, type Viewer } from "../../lib/preload/assetsAhead";

const ACCOUNT: Viewer = { hasAccount: true, hasTeams: false, team: undefined, hasLeague: false, leagueLevel: undefined, hall: [], moves: true, films: true, isPhone: false, worn: {}, sound: undefined, season: undefined, drawn: [] };
const ofPuzzles = (viewer: Viewer): readonly string[] => assetsAhead(viewer).filter((path) => path.startsWith("/assets/puzzles/"));

it("the stage of the puzzles comes ahead, each picture with its lacquer, for an account: a guest has none", () => {
  const files = readdirSync(join(import.meta.dirname, "../../public/assets/puzzles")).map((file) => `/assets/puzzles/${file}`);
  expect([...ofPuzzles(ACCOUNT)].sort()).toEqual(files.sort());
  expect(ofPuzzles({ ...ACCOUNT, hasAccount: false })).toEqual([]);
});
