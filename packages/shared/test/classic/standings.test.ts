import { describe, expect, it } from "vitest";

import {
  CLASSIC_LEADERBOARD_MAX,
  CLASSIC_LEADERBOARD_MIN_GAMES,
  classicLeaderboardSchema,
  classicStatsSchema,
  type ClassicLeaderboardEntry,
  type ClassicStats
} from "../../src/classic/standings.js";
import { parsePublicKey, publicAvatarKey } from "../../src/avatarCatalog.js";

const KEY = parsePublicKey("0123456789abcdef0123456789abcdef")!;
const ANN: ClassicLeaderboardEntry = { rank: 1, publicKey: KEY, displayName: "Ann", avatar: publicAvatarKey(KEY, "custom", 1700), games: 12, wins: 9, winRate: 0.75 };
const BEN: ClassicLeaderboardEntry = { rank: 2, publicKey: parsePublicKey("fedcba9876543210fedcba9876543210"), displayName: "Ben", avatar: "avatar-03", games: CLASSIC_LEADERBOARD_MIN_GAMES, wins: 0, winRate: 0 };

const STATS: ClassicStats = {
  games: 7,
  wins: 2,
  winRate: 2 / 7,
  points: 410,
  roundsWon: 11,
  places: [2, 1, 1, 2],
  rated: { games: 4, wins: 1 }
};

const board = (entries: unknown[]) => classicLeaderboardSchema.safeParse(entries);
const stats = (body: unknown) => classicStatsSchema.safeParse(body);

describe("GET /classic/leaderboard body (J21)", () => {
  it("is the list of ranked people as the server sends it", () => {
    expect(board([ANN, BEN])).toEqual({ success: true, data: [ANN, BEN] });
    expect(board([]).success).toBe(true);
  });

  it("names a person by name, avatar and public key only: an account id sent by mistake is dropped", () => {
    expect(board([{ ...ANN, userId: "u-ann" }]).data).toEqual([ANN]);
    expect(board([{ ...ANN, publicKey: "01234567-89ab-4def-8123-456789abcdef" }]).data).toEqual([{ ...ANN, publicKey: null }]);
  });

  it("may say the frame, the title and the plate a person wears; a broken one never costs the list", () => {
    const loadout = { frame: "frame.brushed-steel", title: "title.night-owl", plate: "plate.gold" };
    expect(board([{ ...ANN, loadout: { ...loadout, back: "back.obsidian-hex" } }, BEN]).data).toEqual([{ ...ANN, loadout }, BEN]);
    expect(board([{ ...ANN, loadout: "nonsense" }, BEN]).data).toEqual([ANN, BEN]);
  });

  it("holds only people with the games J21 asks for, and no more wins than games", () => {
    expect(board([{ ...BEN, games: CLASSIC_LEADERBOARD_MIN_GAMES - 1 }]).success).toBe(false);
    expect(board([{ ...ANN, wins: 13 }]).success).toBe(false);
  });

  it.each([
    ["rank 0", { rank: 0 }],
    ["a fractional rank", { rank: 1.5 }],
    ["negative wins", { wins: -1 }],
    ["a win rate above 1", { winRate: 1.01 }],
    ["a negative win rate", { winRate: -0.1 }],
    ["no avatar", { avatar: null }],
    ["a missing name", { displayName: undefined }],
    ["an empty name", { displayName: "" }]
  ])("refuses %s", (_name, change) => {
    expect(board([{ ...ANN, ...change }]).success).toBe(false);
  });

  it("is at most a page of the size the server allows, by default and at most 100 like MP's", () => {
    expect(CLASSIC_LEADERBOARD_MAX).toBe(100);
    expect(CLASSIC_LEADERBOARD_MIN_GAMES).toBe(10);
    expect(board(Array.from({ length: CLASSIC_LEADERBOARD_MAX + 1 }, (_, at) => ({ ...BEN, rank: at + 1 }))).success).toBe(false);
  });
});

describe("GET /classic/stats/me body", () => {
  it("is a person's Classic numbers as the server sends them", () => {
    expect(stats(STATS)).toEqual({ success: true, data: STATS });
  });

  it("is all zeros for an account that never played Classic", () => {
    const none: ClassicStats = { games: 0, wins: 0, winRate: 0, points: 0, roundsWon: 0, places: [0, 0, 0, 0], rated: { games: 0, wins: 0 } };
    expect(stats(none).success).toBe(true);
  });

  it.each([
    ["more wins than games", { wins: 8 }],
    ["more places than games (a left game has no place)", { places: [2, 1, 1, 4] }],
    ["three places", { places: [2, 1, 1] }],
    ["more rated games than games", { rated: { games: 8, wins: 0 } }],
    ["more rated wins than rated games", { rated: { games: 1, wins: 2 } }],
    ["negative points", { points: -1 }],
    ["a win rate above 1", { winRate: 2 }]
  ])("refuses %s", (_name, change) => {
    expect(stats({ ...STATS, ...change }).success).toBe(false);
  });
});
