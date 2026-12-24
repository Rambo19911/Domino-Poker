import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AuthService } from "../../src/auth/AuthService.js";
import { SoloGameService } from "../../src/solo/SoloGameService.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";

const START = 1_000_000;

/** Two whole matches to 50 points: their deals, their plays and the player's place. */
const SHORT = { seed: "match-366", plays: "26L24L04L46R34R13R11R14R00L44R05L45L", place: 2 };
/** The bots lay 15 tiles in it. */
const LONGER = { seed: "match-42", plays: "26L36R22L02L03L35L23R55L05L24R46R04L44L06R00R34L13L01L", place: 4 };
/** All Fives to 50 points, with a tile at each of the four arms: records in the database are written so, and have to be read so for ever. */
const FIVES = { seed: "match-124", plays: "66L36L26R06U56D55D33L22R00U24R", place: 4 };

describe("SoloGameService", () => {
  let now: number;
  let storage: SqliteStorage;
  let games: SoloGameService;
  let userId: string;

  beforeEach(async () => {
    now = START;
    storage = new SqliteStorage({ filename: ":memory:" });
    games = new SoloGameService({ store: storage, clock: () => now });
    const made = await new AuthService({ store: storage, clock: () => now }).register({ username: "Marta", password: "secret123", email: "marta@x.co" });
    if (!made.ok) throw new Error(made.error);
    userId = made.user.id;
  });

  afterEach(() => storage.close());

  /** A match whose deals are known, open since `START`. */
  const open = ({ seed }: { readonly seed: string }) =>
    storage.startSoloGame({ id: "game", userId, rules: "classic", seed, target: 50, level: "hard" }, START);
  const finish = (plays: string) => games.finish({ userId, id: "game", plays });

  it("keeps a started game as it was asked for, with the id and the deals it answers", async () => {
    const answer = await games.start({ userId, rules: "classic", target: 150, level: "easy" });
    expect(await storage.findSoloGame(userId, answer.id)).toEqual({ ...answer, userId, rules: "classic", target: 150, level: "easy", startedAt: START });
  });

  it("no match takes less than ten seconds", async () => {
    await open(SHORT);
    now = START + 9_999;
    expect(await finish(SHORT.plays)).toEqual({ ok: false, refusal: "too_soon" });
    now = START + 10_000;
    expect(await finish(SHORT.plays)).toEqual({ ok: true, answer: { place: SHORT.place } });
  });

  it("nor less than 700 ms for every tile of the bots", async () => {
    await open(LONGER);
    now = START + 10_499;
    expect(await finish(LONGER.plays)).toEqual({ ok: false, refusal: "too_soon" });
    now = START + 10_500;
    expect(await finish(LONGER.plays)).toEqual({ ok: true, answer: { place: LONGER.place } });
  });

  it("reads the plays by the rules the game was started with: an All Fives match by its own, and not with an arm changed", async () => {
    await storage.startSoloGame({ id: "game", userId, rules: "fives", seed: FIVES.seed, target: 50, level: "hard" }, START);
    now = START + 10_000;
    for (const changed of [FIVES.plays.replace("06U", "06D"), FIVES.plays.replace("24R", "24L"), FIVES.plays.slice(0, -3)]) {
      expect(await finish(changed), changed).toEqual({ ok: false, refusal: "wrong_record" });
    }
    expect(await finish(FIVES.plays)).toEqual({ ok: true, answer: { place: FIVES.place } });
  });

  it("a finished game answers its place, whatever is sent", async () => {
    await open(SHORT);
    now = START + 10_000;
    await finish(SHORT.plays);
    expect(await finish("no match")).toEqual({ ok: true, answer: { place: SHORT.place } });
    expect(await storage.findSoloGame(userId, "game")).toMatchObject({ finished: { place: SHORT.place, at: START + 10_000 } });
  });

  it("a game removed while its plays were read is not found", async () => {
    await open(SHORT);
    now = START + 10_000;
    const store = { startSoloGame: storage.startSoloGame.bind(storage), findSoloGame: storage.findSoloGame.bind(storage), finishSoloGame: async () => undefined };
    const late = new SoloGameService({ store, clock: () => now });
    expect(await late.finish({ userId, id: "game", plays: SHORT.plays })).toEqual({ ok: false, refusal: "not_found" });
  });
});
