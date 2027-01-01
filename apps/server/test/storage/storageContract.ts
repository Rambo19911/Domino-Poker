import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Seat } from "@domino-poker/core/classic";
import type { MultiplayerEvent } from "@domino-poker/core/multiplayer";
import { CRYSTAL_LEVELS, CRYSTAL_PRICE, crystalIncome, crystalLevel, FRIENDS_CONFIG, INVITE_COINS, inviteCodeSchema, league, parseClientMessage, parsePublicKey, TEAM_CONFIG, TEAM_PRICE, WALLET_LIMIT, type ChatMessage, type KeptOpening, type social } from "@domino-poker/shared";
import { z } from "zod";

import type { AdminStore } from "../../src/admin/AdminStore.js";
import type { AuthStore, UserRecord } from "../../src/auth/AuthStore.js";
import { integer } from "../../src/cup/cupRows.js";
import { FASTEST_BOSS_GAME_MS, finishBossTicket, startBossTicket } from "../../src/sp/bossTicket.js";
import { MpStatsRecorder } from "../../src/stats/MpStatsRecorder.js";
import { PlayerStatsService } from "../../src/stats/PlayerStatsService.js";
import { isCoinStore, type CoinStore, type LedgerPart, type SpendInput } from "../../src/storage/CoinStore.js";
import type { BossTicketPurchase, BossTicketStore } from "../../src/storage/BossTicketStore.js";
import type { EntryHoldStore } from "../../src/storage/EntryHoldStore.js";
import { isFinishedGamesStore, type FinishedGamesStore } from "../../src/storage/finishedGames.js";
import { askToBeFriends, FriendStore, type FriendPerson } from "../../src/storage/FriendStore.js";
import { letterSums, LetterStore, type NewLetter, type Written } from "../../src/storage/LetterStore.js";
import type { LoadoutStore } from "../../src/storage/LoadoutStore.js";
import { OutcomeRecorder } from "../../src/storage/OutcomeRecorder.js";
import { ParcelStore } from "../../src/storage/ParcelStore.js";
import type { PatronStore } from "../../src/storage/PatronStore.js";
import type { ProfileStore } from "../../src/storage/ProfileStore.js";
import type { GameResultRecord, PlayerStatsStore } from "../../src/storage/PlayerStatsStore.js";
import { PuzzleStore } from "../../src/storage/PuzzleStore.js";
import { isPyramidStore, type PyramidDayRecord, type PyramidSettlement, type PyramidStore } from "../../src/storage/PyramidStore.js";
import { ReferralStore } from "../../src/storage/ReferralStore.js";
import type { ReleaseNotesStore } from "../../src/storage/ReleaseNotesStore.js";
import type { ReviewStore } from "../../src/storage/ReviewStore.js";
import { holdWallets, moveCoins, rowsOf, type Script, type ScriptRunner } from "../../src/storage/script.js";
import type { SlotStore } from "../../src/storage/SlotStore.js";
import { isSoloGameStore, type NewSoloGame, type SoloGameStore } from "../../src/storage/SoloGameStore.js";
import type { SpTokenRecord, SpTokenStore } from "../../src/storage/SpTokenStore.js";
import type { MatchStartedRecord, StoragePort } from "../../src/storage/StoragePort.js";
import { SwitchStore, type SwitchChange } from "../../src/storage/SwitchStore.js";
import { TeamChatStore } from "../../src/storage/TeamChatStore.js";
import { lastSight, TeamStore, type AccountDeletion, type Founded, type Left, type NewTeam, type Presence } from "../../src/storage/TeamStore.js";
import { VerdictStore, type UnjudgedGame, type Verdict } from "../../src/storage/VerdictStore.js";
import { isWheelStore, type DrawnWheelSpin, type WheelStore } from "../../src/storage/WheelStore.js";
import type { CrestStore } from "../../src/teams/crestImage.js";
import { AWAY_MS } from "../../src/teams/nextLeader.js";
import { utcDayKey, utcDayStart } from "../../src/time/utcDay.js";
import { BEST, somePuzzle } from "../puzzles/somePuzzle.js";

/**
 * Parametrizēta `StoragePort` kontrakt-svīta (Fāze 3, 13. punkts). Vienas un tās
 * pašas uzvedības asercijas tiek palaistas pret KATRU backendu (SQLite vienmēr;
 * PostgreSQL, kad `TEST_POSTGRES_DATABASE_URL` iestatīts), lai pierādītu, ka abi
 * dod IDENTISKUS rezultātus. Tā ir parity drošības tīkls pirms shēmas dedublēšanas.
 *
 * Kontrakts pieskaras `StoragePort` + `getUserStats`/`createUser` (`AuthStore`) +
 * `CoinStore` (zelta maks) + `PlayerStatsStore` (padziļinātā statistika), jo to FK
 * prasa esošu lietotāju — tāpēc `Setup` atgriež `StoragePort & AuthStore & CoinStore &
 * PlayerStatsStore` (visi backendi implementē visus).
 */
export type ContractStorage = StoragePort &
  AuthStore &
  CoinStore &
  BossTicketStore &
  EntryHoldStore &
  SlotStore &
  SpTokenStore &
  ReleaseNotesStore &
  LoadoutStore &
  ProfileStore &
  PatronStore &
  ReviewStore &
  PlayerStatsStore &
  FinishedGamesStore &
  SoloGameStore &
  PyramidStore &
  WheelStore &
  AdminStore &
  CrestStore &
  AccountDeletion &
  ScriptRunner;

/** sha256-garuma (64 hex) palīgs admin OTP/sesijas hash testiem. */
function hex(seed: string): string {
  return seed.repeat(64).slice(0, 64);
}

/** Izveido svaigu, izolētu glabātuvi un atgriež arī tās teardown (SQLite: close; PG: close + drop schema). */
export type ContractSetup = () => Promise<{
  readonly storage: ContractStorage;
  /** Runs SQL on the same database, for a table no store method reads. */
  readonly query: (sql: string) => Promise<readonly unknown[]>;
  readonly teardown: () => Promise<void>;
}>;

function makeMatch(overrides: Partial<MatchStartedRecord> = {}): MatchStartedRecord {
  return {
    matchId: "room-1",
    seed: "seed-abc",
    numberOfRounds: 7,
    players: [
      { seatIndex: 0, corePlayerId: "1", kind: "human", displayId: "P-100" },
      { seatIndex: 1, corePlayerId: "2", kind: "bot" }
    ],
    startedAt: 1000,
    ...overrides
  };
}

function bidEvent(seq: number): MultiplayerEvent {
  return {
    type: "BID_ACCEPTED",
    gameId: "room-1",
    eventSeq: seq,
    playerId: "1",
    turnId: `turn-${seq}`,
    bid: 2
  };
}

function chat(id: string, serverNow: number): ChatMessage {
  return { id, authorDisplayId: "P-100", text: `hello ${id}`, serverNow };
}

function makeUser(overrides: Partial<UserRecord> = {}): UserRecord {
  return {
    id: "user-1",
    username: "Rihards",
    usernameNorm: "rihards",
    email: undefined,
    emailNorm: undefined,
    passwordHash: "scrypt$fake",
    avatar: "default",
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides
  };
}

/**
 * Reģistrē `describe` bloku ar identiskām `StoragePort` uzvedības asercijām pret
 * doto backendu. Izsauc šo no katra backenda test faila ar attiecīgo `setup`.
 */
export function runStoragePortContract(label: string, setup: ContractSetup): void {
  describe(`StoragePort contract: ${label}`, () => {
    let storage: ContractStorage;
    let query: (sql: string) => Promise<readonly unknown[]>;
    let teardown: () => Promise<void>;

    beforeEach(async () => {
      ({ storage, query, teardown } = await setup());
    });

    afterEach(async () => {
      await teardown();
    });

    describe("fresh boot", () => {
      it("returns empty reads on a freshly migrated database", async () => {
        expect(await storage.listRecentMatches(10)).toEqual([]);
        expect(await storage.loadRecentChatMessages(10)).toEqual([]);
        expect(await storage.loadUnfinishedMatch("nope")).toBeUndefined();
        expect(await storage.getPlayerStats("nobody")).toBeUndefined();
      });
    });

    describe("matches + event log", () => {
      it("saves a started match and loads it as unfinished with its events", async () => {
        await storage.saveMatchStarted(makeMatch());
        await storage.appendMatchEvent("room-1", { seq: 1, event: bidEvent(1) });
        await storage.appendMatchEvent("room-1", { seq: 2, event: bidEvent(2) });

        const loaded = await storage.loadUnfinishedMatch("room-1");
        expect(loaded?.match.seed).toBe("seed-abc");
        expect(loaded?.match.numberOfRounds).toBe(7);
        expect(loaded?.match.players).toHaveLength(2);
        expect(loaded?.events.map((entry) => entry.seq)).toEqual([1, 2]);
        expect(loaded?.events[0]?.event.type).toBe("BID_ACCEPTED");
      });

      it("keeps the seats that play with Lightning; a match that names none was saved before it", async () => {
        await storage.saveMatchStarted(makeMatch({ lightningSeats: [1, 3] }));
        await storage.saveMatchStarted(makeMatch({ matchId: "room-2", lightningSeats: [] }));
        await storage.saveMatchStarted(makeMatch({ matchId: "room-3" }));

        const loaded = async (matchId: string) => (await storage.loadUnfinishedMatch(matchId))!.match;
        expect((await loaded("room-1")).lightningSeats).toEqual([1, 3]);
        expect((await loaded("room-2")).lightningSeats).toEqual([]);
        expect(await loaded("room-3")).not.toHaveProperty("lightningSeats");
      });

      it("keeps which seats play with Crystal Eye and in which of the teams there; a match that names none has none", async () => {
        await storage.saveMatchStarted(makeMatch({ eyeTeams: [0, null, 1, 0] }));
        await storage.saveMatchStarted(makeMatch({ matchId: "room-2" }));

        const loaded = async (matchId: string) => (await storage.loadUnfinishedMatch(matchId))!.match;
        expect((await loaded("room-1")).eyeTeams).toEqual([0, null, 1, 0]);
        expect(await loaded("room-2")).not.toHaveProperty("eyeTeams");
      });

      it("keeps the match of every player the protocol lets in, whatever id their page has chosen", async () => {
        const chosen = ["7f1f0a52-9b1c-4a53-8f0e-0d5b7a3a9f11", "client-mb2k3x1a-4fz81kq0", "Jānis 🁣", "id\u0001x", "id\ud800x", "id\udc00x", "id\0x"];
        const letIn = chosen.filter((clientId) => parseClientMessage({ type: "HELLO", protocolVersion: "1", clientBuild: "test", clientId }).success);
        expect(letIn).toEqual(expect.arrayContaining(chosen.slice(0, 3)));

        for (const [index, clientId] of letIn.entries()) {
          const matchId = `room-${index}`;
          const players = [{ seatIndex: 0, corePlayerId: "1", kind: "human" as const, clientId, displayId: "P-100" }];
          await storage.saveMatchStarted(makeMatch({ matchId, players }));
          await storage.incrementPlayerStats({ playerId: clientId, gamesPlayedDelta: 1, gamesWonDelta: 0, updatedAt: 100 });

          expect((await storage.loadUnfinishedMatch(matchId))?.match.players).toEqual(players);
          expect(await storage.getPlayerStats(clientId)).toMatchObject({ playerId: clientId, gamesPlayed: 1 });
        }
      });

      it("is idempotent for repeated match starts and events", async () => {
        await storage.saveMatchStarted(makeMatch());
        await storage.saveMatchStarted(makeMatch({ seed: "DIFFERENT" }));
        await storage.appendMatchEvent("room-1", { seq: 1, event: bidEvent(1) });
        await storage.appendMatchEvent("room-1", { seq: 1, event: bidEvent(1) });

        const loaded = await storage.loadUnfinishedMatch("room-1");
        // Pirmais starts paliek (idempotents), dublētais seq netiek pievienots.
        expect(loaded?.match.seed).toBe("seed-abc");
        expect(loaded?.events).toHaveLength(1);
      });

      it("hides a finished match from loadUnfinishedMatch and keeps the result", async () => {
        await storage.saveMatchStarted(makeMatch());
        await storage.appendMatchEvent("room-1", { seq: 1, event: bidEvent(1) });
        await storage.saveMatchFinished({ matchId: "room-1", winnerPlayerId: "1", finishedAt: 5000 });

        expect(await storage.loadUnfinishedMatch("room-1")).toBeUndefined();

        const [summary] = await storage.listRecentMatches(10);
        expect(summary?.finishedAt).toBe(5000);
        expect(summary?.winnerPlayerId).toBe("1");
        expect(summary?.eventCount).toBe(1);
      });

      it("lists recent matches newest first", async () => {
        await storage.saveMatchStarted(makeMatch({ matchId: "room-1", startedAt: 1000 }));
        await storage.saveMatchStarted(makeMatch({ matchId: "room-2", startedAt: 3000 }));
        await storage.saveMatchStarted(makeMatch({ matchId: "room-3", startedAt: 2000 }));

        const recent = await storage.listRecentMatches(2);
        expect(recent.map((row) => row.matchId)).toEqual(["room-2", "room-3"]);
      });
    });

    describe("a match for its review", () => {
      const json = (value: unknown): unknown => (typeof value === "string" ? JSON.parse(value) : value);

      it("gives the match on and over, with its seats and its events in order, and nothing for one it does not have", async () => {
        const { players } = makeMatch();
        await storage.saveMatchStarted(makeMatch({ lightningSeats: [1, 3] }));
        await storage.saveMatchStarted(makeMatch({ matchId: "room-2" }));
        await storage.appendMatchEvent("room-1", { seq: 2, event: bidEvent(2) });
        await storage.appendMatchEvent("room-1", { seq: 1, event: bidEvent(1) });
        await storage.appendMatchEvent("room-2", { seq: 1, event: bidEvent(1) });

        const on = (await storage.getReviewMatch("room-1"))!;
        expect({ ...on, players: json(on.players), lightningSeats: json(on.lightningSeats) }).toEqual({ seed: "seed-abc", rounds: 7, isOver: false, players, lightningSeats: [1, 3], eyeTeams: null });
        await storage.saveMatchFinished({ matchId: "room-1", finishedAt: 5000 });
        expect((await storage.getReviewMatch("room-1"))!.isOver).toBe(true);
        expect((await storage.getReviewMatch("room-2"))!.lightningSeats).toBeNull();
        expect(await storage.getReviewMatch("room-3")).toBeUndefined();
        expect((await storage.getReviewEvents("room-1")).map(json)).toEqual([bidEvent(1), bidEvent(2)]);
        expect(await storage.getReviewEvents("room-3")).toEqual([]);
      });

      it("gives what was opened with Crystal Eye in order, each round and seat once, and to nobody while the match is on", async () => {
        const opening = (round: number, by: Seat, afterEvent: number, side2 = 6): KeptOpening => ({ round, by, target: 2, tile: { side1: 3, side2 }, afterEvent });
        const eyed = [opening(1, 0, 12), opening(1, 3, 7), opening(2, 0, 41)];
        await storage.saveMatchStarted(makeMatch({ eyeTeams: [0, null, null, 0] }));
        await storage.saveMatchStarted(makeMatch({ matchId: "room-2", eyeTeams: [0, null, null, 0] }));
        for (const one of eyed) await storage.saveMatchEye("room-1", one);
        // Written again after a failure in between, the first one stays.
        await storage.saveMatchEye("room-1", opening(1, 0, 13, 4));
        await storage.saveMatchEye("room-2", opening(1, 0, 3));

        expect(json((await storage.getReviewMatch("room-1"))!.eyeTeams)).toEqual([0, null, null, 0]);
        expect(await storage.getReviewEyes("room-1")).toEqual([]);
        await storage.saveMatchFinished({ matchId: "room-1", finishedAt: 5000 });
        expect(await storage.getReviewEyes("room-1")).toEqual([eyed[1], eyed[0], eyed[2]]);
        expect(await storage.getReviewEyes("room-2")).toEqual([]);
        expect(await storage.getReviewEyes("room-3")).toEqual([]);
      });

      it("lists the account's own finished multiplayer games, the latest first", async () => {
        const played = async (matchId: string, userId: string, completedAt: number, placement = 2) => {
          await storage.saveMatchStarted(makeMatch({ matchId, numberOfRounds: 3 }));
          await storage.recordGameResult({ id: `mp:${matchId}:${userId}`, userId, mode: "mp", placement, roundCount: 1, bidMet: 1, bidExceeded: 0, bidMissed: 0, completedAt });
        };
        await storage.createUser(makeUser());
        await storage.createUser(makeUser({ id: "user-2", username: "Other", usernameNorm: "other" }));
        for (const [matchId, at] of [["b", 200], ["d", 400], ["a", 100], ["c:2", 300]] as const) {
          await played(matchId, "user-1", at);
          await storage.saveMatchFinished({ matchId, finishedAt: at + 1 });
        }
        await played("theirs", "user-2", 500);
        await storage.saveMatchFinished({ matchId: "theirs", finishedAt: 500 });
        await played("not-yet", "user-1", 600);
        await storage.recordGameResult({ id: "sp:e", userId: "user-1", mode: "sp", difficulty: "hard", placement: 1, roundCount: 1, bidMet: 1, bidExceeded: 0, bidMissed: 0, completedAt: 700 });

        expect(await storage.listRecentReviews("user-1", 3)).toEqual([
          { matchId: "d", finishedAt: 401, rounds: 3, placement: 2 },
          { matchId: "c:2", finishedAt: 301, rounds: 3, placement: 2 },
          { matchId: "b", finishedAt: 201, rounds: 3, placement: 2 }
        ]);
        expect(await storage.listRecentReviews("nobody", 3)).toEqual([]);
      });
    });

    describe("player stats", () => {
      it("upserts player stats", async () => {
        await storage.savePlayerStats({ playerId: "P-1", gamesPlayed: 1, gamesWon: 0, updatedAt: 100 });
        await storage.savePlayerStats({ playerId: "P-1", gamesPlayed: 2, gamesWon: 1, updatedAt: 200 });

        expect(await storage.getPlayerStats("P-1")).toEqual({
          playerId: "P-1",
          gamesPlayed: 2,
          gamesWon: 1,
          updatedAt: 200
        });
      });

      it("increments player stats and keeps the max updatedAt", async () => {
        await storage.incrementPlayerStats({ playerId: "P-1", gamesPlayedDelta: 1, gamesWonDelta: 0, updatedAt: 100 });
        await storage.incrementPlayerStats({ playerId: "P-1", gamesPlayedDelta: 1, gamesWonDelta: 1, updatedAt: 200 });
        await storage.incrementPlayerStats({ playerId: "P-1", gamesPlayedDelta: 1, gamesWonDelta: 0, updatedAt: 150 });

        expect(await storage.getPlayerStats("P-1")).toEqual({
          playerId: "P-1",
          gamesPlayed: 3,
          gamesWon: 1,
          updatedAt: 200 // max, ne pēdējais
        });
      });
    });

    describe("chat history", () => {
      it("returns recent messages in chronological order", async () => {
        await storage.appendChatMessage(chat("m1", 100));
        await storage.appendChatMessage(chat("m2", 200));
        await storage.appendChatMessage(chat("m3", 300));

        const recent = await storage.loadRecentChatMessages(2);
        expect(recent.map((message) => message.id)).toEqual(["m2", "m3"]);
      });

      it("ignores duplicate message ids", async () => {
        await storage.appendChatMessage(chat("m1", 100));
        await storage.appendChatMessage(chat("m1", 999));

        const recent = await storage.loadRecentChatMessages(10);
        expect(recent).toHaveLength(1);
        expect(recent[0]?.serverNow).toBe(100);
      });
    });

    describe("user match outcomes + stats (atomic, idempotent)", () => {
      it("records exactly one outcome per match per user and increments user_stats atomically", async () => {
        expect(await storage.createUser(makeUser())).toBe("created");
        expect(await storage.getUserStats("user-1")).toBeUndefined();

        // Pirmais iznākums: tiek ierakstīts + stats inkrementēts.
        expect(await storage.recordUserMatchOutcome("match-A", "user-1", "win", 100)).toBe(true);
        expect(await storage.getUserStats("user-1")).toEqual({
          userId: "user-1",
          gamesPlayed: 1,
          wins: 1,
          losses: 0,
          updatedAt: 100
        });

        // Tas pats (match, user): idempotents — atgriež false, stats nemainās (anti-cheat 5.7).
        expect(await storage.recordUserMatchOutcome("match-A", "user-1", "win", 150)).toBe(false);
        expect(await storage.getUserStats("user-1")).toMatchObject({ gamesPlayed: 1, wins: 1, losses: 0 });

        // Cita partija, zaudējums: jauns ieraksts + inkrements.
        expect(await storage.recordUserMatchOutcome("match-B", "user-1", "lose", 200)).toBe(true);
        expect(await storage.getUserStats("user-1")).toEqual({
          userId: "user-1",
          gamesPlayed: 2,
          wins: 1,
          losses: 1,
          updatedAt: 200
        });
      });
    });

    describe("player game results (sp + mp deep stats)", () => {
      beforeEach(async () => {
        expect(await storage.createUser(makeUser())).toBe("created");
      });

      it("returns an empty aggregate before any games", async () => {
        expect(await storage.getPlayerGameStats("user-1")).toEqual([]);
      });

      it("looks up the owner of a recorded game by id (for /sp/complete replay)", async () => {
        expect(await storage.getGameResultOwner("sp:tok-x")).toBeUndefined();
        await storage.recordGameResult({
          id: "sp:tok-x", userId: "user-1", mode: "sp", difficulty: "medium",
          placement: 1, roundCount: 3, bidMet: 3, bidExceeded: 0, bidMissed: 0, completedAt: 1
        });
        expect(await storage.getGameResultOwner("sp:tok-x")).toBe("user-1");
      });

      it("records sp + mp games idempotently and aggregates by mode/difficulty/placement", async () => {
        // SP medium, 1. vieta: 5 met / 1 exceeded / 1 missed pa 7 raundiem.
        expect(
          await storage.recordGameResult({
            id: "sp:tok-1", userId: "user-1", mode: "sp", difficulty: "medium",
            placement: 1, roundCount: 7, bidMet: 5, bidExceeded: 1, bidMissed: 1, completedAt: 100
          })
        ).toBe(true);
        // Tas pats `id` → idempotents no-op.
        expect(
          await storage.recordGameResult({
            id: "sp:tok-1", userId: "user-1", mode: "sp", difficulty: "medium",
            placement: 1, roundCount: 7, bidMet: 5, bidExceeded: 1, bidMissed: 1, completedAt: 999
          })
        ).toBe(false);
        // Otra SP spēle, hard, 3. vieta.
        expect(
          await storage.recordGameResult({
            id: "sp:tok-2", userId: "user-1", mode: "sp", difficulty: "hard",
            placement: 3, roundCount: 5, bidMet: 4, bidExceeded: 0, bidMissed: 1, completedAt: 200
          })
        ).toBe(true);
        // MP spēle (bez difficulty), 2. vieta.
        expect(
          await storage.recordGameResult({
            id: "mp:match-A:user-1", userId: "user-1", mode: "mp",
            placement: 2, roundCount: 7, bidMet: 3, bidExceeded: 2, bidMissed: 2, completedAt: 300
          })
        ).toBe(true);
        await storage.recordUserMatchOutcome("match-A", "user-1", "win", 300);

        const agg = [...(await storage.getPlayerGameStats("user-1"))].sort((a, b) =>
          `${a.mode}|${a.difficulty}|${a.placement}`.localeCompare(
            `${b.mode}|${b.difficulty}|${b.placement}`
          )
        );
        expect(agg).toEqual([
          { mode: "mp", difficulty: null, placement: 2, rated: true, games: 1, bidMet: 3, bidExceeded: 2, bidMissed: 2 },
          { mode: "sp", difficulty: "hard", placement: 3, rated: false, games: 1, bidMet: 4, bidExceeded: 0, bidMissed: 1 },
          { mode: "sp", difficulty: "medium", placement: 1, rated: false, games: 1, bidMet: 5, bidExceeded: 1, bidMissed: 1 }
        ]);
      });

      it("sums multiple games within the same (mode, difficulty, placement) group", async () => {
        for (const [i, ts] of [100, 200].entries()) {
          expect(
            await storage.recordGameResult({
              id: `sp:dup-${i}`, userId: "user-1", mode: "sp", difficulty: "epic",
              placement: 1, roundCount: 4, bidMet: 2, bidExceeded: 1, bidMissed: 1, completedAt: ts
            })
          ).toBe(true);
        }
        expect(await storage.getPlayerGameStats("user-1")).toEqual([
          { mode: "sp", difficulty: "epic", placement: 1, rated: false, games: 2, bidMet: 4, bidExceeded: 2, bidMissed: 2 }
        ]);
      });

      it("rejects invalid records (sum mismatch, mode/difficulty mismatch, range) without writing", async () => {
        const base = {
          id: "sp:bad", userId: "user-1", mode: "sp" as const, difficulty: "medium" as const,
          placement: 1, roundCount: 7, bidMet: 5, bidExceeded: 1, bidMissed: 1, completedAt: 1
        };
        // Solījumu summa != raundu skaits.
        await expect(storage.recordGameResult({ ...base, id: "sp:bad1", bidMissed: 99 })).rejects.toThrow();
        // SP bez difficulty.
        await expect(storage.recordGameResult({ ...base, id: "sp:bad2", difficulty: undefined })).rejects.toThrow();
        // MP ar difficulty.
        await expect(storage.recordGameResult({ ...base, id: "mp:bad3", mode: "mp" })).rejects.toThrow();
        // Placement ārpus 1..4.
        await expect(storage.recordGameResult({ ...base, id: "sp:bad4", placement: 5 })).rejects.toThrow();
        // Negatīvs / frakcionāls ilgums.
        await expect(storage.recordGameResult({ ...base, id: "sp:bad5", durationMs: -1 })).rejects.toThrow();
        await expect(storage.recordGameResult({ ...base, id: "sp:bad6", durationMs: 1.5 })).rejects.toThrow();
        // Neviens nederīgais ieraksts nedrīkst būt ierakstīts.
        expect(await storage.getPlayerGameStats("user-1")).toEqual([]);
      });

      describe("what the advanced statistics are made of", () => {
        const DAY = 24 * 60 * 60 * 1000;
        const SINCE = Date.UTC(2026, 11, 28);
        const game = {
          userId: "user-1", mode: "sp" as const, difficulty: "epic" as const,
          placement: 1, roundCount: 2, bidMet: 1, bidExceeded: 0, bidMissed: 1,
          rounds: [{ bid: 3, made: true }, { bid: 0, made: false }]
        };

        it("counts games and wins by kind and week, and everything before the first week together", async () => {
          expect(await storage.createUser(makeUser({ id: "user-2", username: "Other", usernameNorm: "other" }))).toBe("created");
          for (const [id, change] of Object.entries({
            before: { completedAt: SINCE - 1 },
            "long before": { completedAt: 5, placement: 2 },
            "first moment": { completedAt: SINCE },
            "last moment": { completedAt: SINCE + 7 * DAY - 1, placement: 3 },
            next: { completedAt: SINCE + 7 * DAY, placement: 2 },
            boss: { completedAt: SINCE + 7 * DAY, variant: "weekly_bosses" as const },
            other: { completedAt: SINCE, userId: "user-2" }
          })) {
            await storage.recordGameResult({ ...game, id, ...change });
          }
          const { difficulty: _difficulty, ...mp } = game;
          await storage.recordGameResult({ ...mp, id: "mp:m:user-1", mode: "mp", completedAt: SINCE + 8 * DAY, placement: 4 });
          await storage.recordUserMatchOutcome("m", "user-1", "lose", SINCE + 8 * DAY);

          const rows = await storage.getResultsByWeek("user-1", SINCE);
          const byKind = (row: (typeof rows)[number]): string => `${row.mode} ${row.difficulty} ${row.variant} ${row.week}: ${row.wins}/${row.games}`;
          expect(rows.map(byKind).sort()).toEqual([
            "mp null null 1: 0/1",
            "sp epic null 0: 1/2",
            "sp epic null 1: 1/1",
            "sp epic null null: 2/2",
            "sp epic weekly_bosses 1: 1/1"
          ]);
        });

        it("reads the account's own bids", async () => {
          expect(await storage.getBidStats("user-1")).toEqual([]);
          await storage.recordGameResult({ ...game, id: "a", completedAt: 1 });
          await storage.recordGameResult({ ...game, id: "b", completedAt: 2 });
          expect([...(await storage.getBidStats("user-1"))].sort((a, b) => a.bid - b.bid)).toEqual([
            { mode: "sp", bid: 0, played: 2, made: 0 },
            { mode: "sp", bid: 3, played: 2, made: 2 }
          ]);
          expect(await storage.getBidStats("user-2")).toEqual([]);
        });
      });

      describe("multiplayer games, as the server records them when they end", () => {
        const NOTHING = { bidAccuracy: { met: 0, exceeded: 0, missed: 0 }, mp: { p1: 0, p2: 0, p3: 0, p4: 0 }, bids: [], games: 0, longestWinRun: 0 };
        const FOUR = ["user-1", "user-2", "user-3", "user-4"];
        let service: PlayerStatsService;

        beforeEach(async () => {
          for (const id of FOUR.slice(1)) await storage.createUser(makeUser({ id, username: id, usernameNorm: id }));
          service = new PlayerStatsService({ store: storage });
        });

        /** A match of one round to its end; `seats`: accounts, guests and bots, in the order of their places. All bid 3, and only the first makes it. */
        const play = async (matchId: string, seats: readonly string[], at = 5000): Promise<void> => {
          const written: Promise<boolean>[] = [];
          const kept = (write: Promise<boolean>): Promise<boolean> => (written.push(write), write);
          const outcomes = new OutcomeRecorder({ storage: { recordUserMatchOutcome: (...told) => kept(storage.recordUserMatchOutcome(...told)) }, clock: () => at });
          const results = new MpStatsRecorder({ store: { recordGameResult: (record) => kept(storage.recordGameResult(record)) }, clock: () => at });
          const players = seats.map((seat, seatIndex) => ({
            seatIndex,
            corePlayerId: String(seatIndex + 1),
            kind: seat === "bot" ? ("bot" as const) : ("human" as const),
            ...(seat.startsWith("user-") ? { userId: seat } : {})
          }));
          const started = makeMatch({ matchId, players });
          const standings = players.map(({ corePlayerId }) => corePlayerId);
          await storage.saveMatchStarted(started);
          for (const recorder of [outcomes, results]) recorder.matchStarted(started);
          const playerResults = standings.map((playerId) => ({ playerId, bid: 3, tricksWon: playerId === "1" ? 3 : 0 }));
          results.recordEvents([{ seq: 1, event: { type: "ROUND_RESULT", gameId: matchId, eventSeq: 1, round: 1, playerResults } }]);
          outcomes.gameOver(matchId, standings);
          results.gameOver(matchId, standings, []);
          await Promise.all(written);
          await storage.saveMatchFinished({ matchId, finishedAt: at });
        };

        /** What the tab Statistics, with the part that is sold, and the card tell of the player's multiplayer games. */
        const shown = async (userId = "user-1") => {
          const { bidAccuracy, mpPlacement: mp } = await service.getStats(userId);
          const { bids, weeks } = await service.getAdvanced(userId, 5000);
          return {
            bidAccuracy,
            mp,
            bids: bids.mp.flatMap(({ played, made }, bid) => (played === 0 ? [] : [{ bid, played, made }])),
            games: weeks.reduce((sum, week) => sum + week.mp.games, 0),
            longestWinRun: (await storage.getProfileOf(userId))!.longestWinRun
          };
        };

        it("count in the statistics when four different registered players sat down, and only then", async () => {
          await play("bots", ["user-1", "bot", "bot", "bot"]);
          await play("one bot", ["user-1", "user-2", "user-3", "bot"]);
          await play("a guest", ["user-1", "user-2", "user-3", "guest"]);
          await play("one account twice", ["user-1", "user-2", "user-3", "user-3"]);
          for (const userId of FOUR) expect(await shown(userId)).toEqual(NOTHING);

          await play("four", FOUR);
          expect(await shown()).toEqual({
            bidAccuracy: { met: 1, exceeded: 0, missed: 0 },
            mp: { p1: 1, p2: 0, p3: 0, p4: 0 },
            bids: [{ bid: 3, played: 1, made: 1 }],
            games: 1,
            longestWinRun: 1
          });
          expect(await shown("user-4")).toEqual({
            bidAccuracy: { met: 0, exceeded: 0, missed: 1 },
            mp: { p1: 0, p2: 0, p3: 0, p4: 1 },
            bids: [{ bid: 3, played: 1, made: 0 }],
            games: 1,
            longestWinRun: 0
          });
        });

        it("neither lengthen nor end a run of wins on the card when they do not count", async () => {
          await play("won 1", FOUR, 1000);
          await play("lost with bots", ["bot", "user-1", "bot", "bot"], 2000);
          await play("won 2", FOUR, 3000);
          expect((await shown()).longestWinRun).toBe(2);
          for (const at of [4000, 4001]) await play(`won with bots ${at}`, ["user-1", "bot", "bot", "bot"], at);
          expect((await shown()).longestWinRun).toBe(2);
        });

        it("are played games all the same: for the tasks, the days, the friends, the list of the Match Analyst and an admin's export", async () => {
          await play("bots", ["user-1", "bot", "bot", "bot"]);
          await play("four", FOUR, 6000);
          expect(await storage.countMpFinishedSince("user-1", 0, 9000)).toBe(2);
          expect(await storage.countFinishedGames("user-1", 0, 9000)).toBe(2);
          expect(await storage.countServerGames("user-1")).toBe(2);
          expect((await storage.listRecentReviews("user-1", 9)).map(({ matchId }) => matchId)).toEqual(["four", "bots"]);
          expect((await storage.getPlayerGameStats("user-1")).reduce((sum, row) => sum + row.games, 0)).toBe(2);
        });
      });

      describe("the bids of a game", () => {
        const bidStats = () => query(`SELECT user_id, mode, bid, played, made FROM player_bid_stats ORDER BY mode, bid`);
        const game = {
          id: "sp:bids-1", userId: "user-1", mode: "sp" as const, difficulty: "medium" as const,
          placement: 1, roundCount: 4, bidMet: 2, bidExceeded: 1, bidMissed: 1, completedAt: 1,
          rounds: [
            { bid: 7, made: false },
            { bid: 2, made: true },
            { bid: 0, made: true },
            { bid: 2, made: false }
          ]
        };

        it("adds each round to its bid, and a game recorded twice only once", async () => {
          expect(await storage.recordGameResult(game)).toBe(true);
          expect(await storage.recordGameResult(game)).toBe(false);
          expect(await bidStats()).toEqual([
            { user_id: "user-1", mode: "sp", bid: 0, played: 1, made: 1 },
            { user_id: "user-1", mode: "sp", bid: 2, played: 2, made: 1 },
            { user_id: "user-1", mode: "sp", bid: 7, played: 1, made: 0 }
          ]);
        });

        it("adds the next game to the same rows and keeps multiplayer apart", async () => {
          await storage.recordGameResult(game);
          await storage.recordGameResult({ ...game, id: "sp:bids-2" });
          await storage.recordGameResult({
            id: "mp:match-1:user-1", userId: "user-1", mode: "mp",
            placement: 2, roundCount: 1, bidMet: 1, bidExceeded: 0, bidMissed: 0, completedAt: 2,
            rounds: [{ bid: 2, made: true }]
          });
          expect(await bidStats()).toEqual([
            { user_id: "user-1", mode: "mp", bid: 2, played: 1, made: 1 },
            { user_id: "user-1", mode: "sp", bid: 0, played: 2, made: 2 },
            { user_id: "user-1", mode: "sp", bid: 2, played: 4, made: 2 },
            { user_id: "user-1", mode: "sp", bid: 7, played: 2, made: 0 }
          ]);
        });

        it("records a game without them as before", async () => {
          const { rounds: _rounds, ...withoutRounds } = game;
          expect(await storage.recordGameResult(withoutRounds)).toBe(true);
          expect(await storage.getPlayerGameStats("user-1")).toHaveLength(1);
          expect(await bidStats()).toEqual([]);
        });

        it("counts every one of many games that end at the same moment", async () => {
          const backwards = [...game.rounds].reverse();
          await Promise.all(
            Array.from({ length: 12 }, (_, i) =>
              storage.recordGameResult({ ...game, id: `sp:same-${i}`, rounds: i % 2 === 0 ? game.rounds : backwards })
            )
          );
          expect(await bidStats()).toEqual([
            { user_id: "user-1", mode: "sp", bid: 0, played: 12, made: 12 },
            { user_id: "user-1", mode: "sp", bid: 2, played: 24, made: 12 },
            { user_id: "user-1", mode: "sp", bid: 7, played: 12, made: 0 }
          ]);
        });

        it("does not keep the game when its bids cannot be written, so a retry can add both", async () => {
          await query(`ALTER TABLE player_bid_stats RENAME TO away`);
          await expect(storage.recordGameResult(game)).rejects.toThrow();
          expect(await storage.getPlayerGameStats("user-1")).toEqual([]);

          await query(`ALTER TABLE away RENAME TO player_bid_stats`);
          expect(await storage.recordGameResult(game)).toBe(true);
          expect(await bidStats()).toHaveLength(3);
        });

        it("refuses bids that do not fit the game, without writing", async () => {
          const [first, ...rest] = game.rounds;
          for (const rounds of [
            rest,
            [{ ...first!, made: true }, ...rest],
            [{ ...first!, bid: 8 }, ...rest],
            [{ ...first!, bid: -1 }, ...rest],
            [{ ...first!, bid: 1.5 }, ...rest]
          ]) {
            await expect(storage.recordGameResult({ ...game, rounds })).rejects.toThrow("rounds");
          }
          expect(await storage.getPlayerGameStats("user-1")).toEqual([]);
          expect(await bidStats()).toEqual([]);
        });

        it("go with the account", async () => {
          await storage.recordGameResult(game);
          expect(await storage.hardDeleteUser("user-1")).toBe("deleted");
          expect(await bidStats()).toEqual([]);
        });
      });

      it("countSpWinsSince: filters by difficulty, placement<=2, [since,until) window, min duration, and min rounds", async () => {
        const win = (
          id: string,
          difficulty: "medium" | "hard" | "epic",
          placement: number,
          completedAt: number,
          durationMs: number | undefined,
          rounds = 4
        ) =>
          storage.recordGameResult({
            id, userId: "user-1", mode: "sp", difficulty,
            placement, roundCount: rounds, bidMet: rounds, bidExceeded: 0, bidMissed: 0,
            completedAt, ...(durationMs === undefined ? {} : { durationMs })
          });

        // Logs = [1000, 2000). Min ilgums = 5000. Raundi variē round-gate pārbaudei.
        await win("sp:w1", "epic", 1, 1000, 9000, 30); // skaitās (30 raundi)
        await win("sp:w2", "epic", 2, 1500, 5000, 50); // skaitās (placement 2, ilgums == min, 50 raundi)
        await win("sp:w3", "epic", 3, 1200, 9000, 50); // NE (placement 3)
        await win("sp:w4", "hard", 1, 1200, 9000, 50); // cita grūtība (epic vaicājumam NE; hard vaicājumam der)
        await win("sp:w5", "epic", 1, 999, 9000, 50);  // NE (pirms loga)
        await win("sp:w6", "epic", 1, 2000, 9000, 50); // NE (untilMs ekskluzīvs)
        await win("sp:w7", "epic", 1, 1300, 4000, 50); // NE (ilgums < min)
        await win("sp:w8", "epic", 1, 1400, undefined, 50); // NE (legacy/NULL ilgums)

        // minRounds=1: w1 (30) + w2 (50) kvalificējas.
        expect(await storage.countSpWinsSince("user-1", "epic", 1000, 2000, 5000, 1)).toBe(2);
        // minRounds=30: gan w1 (30), gan w2 (50) der (>=30).
        expect(await storage.countSpWinsSince("user-1", "epic", 1000, 2000, 5000, 30)).toBe(2);
        // minRounds=50: tikai w2 (50); w1 (30) izkrīt.
        expect(await storage.countSpWinsSince("user-1", "epic", 1000, 2000, 5000, 50)).toBe(1);
        // minRounds=51: neviena spēle nesasniedz.
        expect(await storage.countSpWinsSince("user-1", "epic", 1000, 2000, 5000, 51)).toBe(0);
        expect(await storage.countSpWinsSince("user-1", "hard", 1000, 2000, 5000, 1)).toBe(1);
        expect(await storage.countSpWinsSince("user-2", "epic", 1000, 2000, 5000, 1)).toBe(0);
      });

      it("preserves the original duration_ms on idempotent duplicate insert", async () => {
        expect(
          await storage.recordGameResult({
            id: "sp:dur", userId: "user-1", mode: "sp", difficulty: "epic",
            placement: 1, roundCount: 4, bidMet: 4, bidExceeded: 0, bidMissed: 0,
            completedAt: 1500, durationMs: 8000
          })
        ).toBe(true);
        // Atkārtots ieraksts ar CITU ilgumu → no-op, oriģinālais duration_ms paliek.
        expect(
          await storage.recordGameResult({
            id: "sp:dur", userId: "user-1", mode: "sp", difficulty: "epic",
            placement: 1, roundCount: 4, bidMet: 4, bidExceeded: 0, bidMissed: 0,
            completedAt: 1500, durationMs: 1
          })
        ).toBe(false);
        // Ja oriģinālais 8000 tiktu pārrakstīts uz 1, šis skaits būtu 0.
        expect(await storage.countSpWinsSince("user-1", "epic", 1000, 2000, 5000, 1)).toBe(1);
      });

      it("countMpFinishedSince: counts mp rows (any placement) in [since,until), excluding sp", async () => {
        const mp = (id: string, placement: number, completedAt: number) =>
          storage.recordGameResult({
            id, userId: "user-1", mode: "mp",
            placement, roundCount: 5, bidMet: 5, bidExceeded: 0, bidMissed: 0, completedAt
          });
        await mp("mp:m1:user-1", 1, 1000); // skaitās
        await mp("mp:m2:user-1", 4, 1500); // skaitās (jebkura vieta = pabeigta)
        await mp("mp:m3:user-1", 2, 999);  // NE (pirms loga)
        await mp("mp:m4:user-1", 2, 2000); // NE (untilMs ekskluzīvs)
        // SP spēle logā — NEskaitās mp vaicājumam.
        await storage.recordGameResult({
          id: "sp:x", userId: "user-1", mode: "sp", difficulty: "epic",
          placement: 1, roundCount: 4, bidMet: 4, bidExceeded: 0, bidMissed: 0, completedAt: 1200
        });

        expect(await storage.countMpFinishedSince("user-1", 1000, 2000)).toBe(2);
        expect(await storage.countMpFinishedSince("user-2", 1000, 2000)).toBe(0);
      });

      it("countSpTaskWins: exact rounds, placement<=max, min duration, and variant NULL vs weekly_bosses", async () => {
        const win = (
          id: string,
          placement: number,
          rounds: number,
          completedAt: number,
          durationMs: number,
          variant?: "weekly_bosses"
        ) =>
          storage.recordGameResult({
            id, userId: "user-1", mode: "sp", difficulty: "epic",
            placement, roundCount: rounds, bidMet: rounds, bidExceeded: 0, bidMissed: 0,
            completedAt, durationMs, ...(variant === undefined ? {} : { variant })
          });

        // Logs = [1000, 2000). Min ilgums = 5000.
        await win("sp:s1", 1, 50, 1000, 9000);                    // standard, 50r, uzvara
        await win("sp:s2", 2, 50, 1100, 9000);                    // standard, 50r, uzvara (placement 2)
        await win("sp:s3", 1, 30, 1200, 9000);                    // standard, 30r (NE 50-vaicājumam)
        await win("sp:b1", 1, 50, 1300, 9000, "weekly_bosses");   // speciālā, 50r, uzvara
        await win("sp:b2", 1, 30, 1400, 9000, "weekly_bosses");   // speciālā, 30r, uzvara
        await win("sp:s4", 3, 50, 1500, 9000);                    // standard, placement 3 (NE)
        await win("sp:s5", 1, 50, 1600, 4000);                    // standard, ilgums < min (NE)

        const max = 2;
        // Uzd. 2: standard (variant=null), epic, tieši 50 raundi, placement<=2 → s1, s2.
        expect(await storage.countSpTaskWins("user-1", "epic", null, 50, 1000, 2000, 5000, max)).toBe(2);
        // Uzd. 4: speciālā, tieši 50 → b1.
        expect(await storage.countSpTaskWins("user-1", "epic", "weekly_bosses", 50, 1000, 2000, 5000, max)).toBe(1);
        // Uzd. 3: speciālā, tieši 30 → b2.
        expect(await storage.countSpTaskWins("user-1", "epic", "weekly_bosses", 30, 1000, 2000, 5000, max)).toBe(1);
        // Standard 30 → tikai s3.
        expect(await storage.countSpTaskWins("user-1", "epic", null, 30, 1000, 2000, 5000, max)).toBe(1);
        // Cits lietotājs.
        expect(await storage.countSpTaskWins("user-2", "epic", null, 50, 1000, 2000, 5000, max)).toBe(0);
      });

      it("persists variant and preserves it on idempotent duplicate; rejects invalid variants", async () => {
        // Speciālās istabas rinda ar variantu.
        expect(
          await storage.recordGameResult({
            id: "sp:v1", userId: "user-1", mode: "sp", difficulty: "epic",
            placement: 1, roundCount: 50, bidMet: 50, bidExceeded: 0, bidMissed: 0,
            completedAt: 1500, durationMs: 9000, variant: "weekly_bosses"
          })
        ).toBe(true);
        // Atkārtots ieraksts BEZ varianta → no-op; oriģinālais variant paliek (citādi skaits būtu 0).
        expect(
          await storage.recordGameResult({
            id: "sp:v1", userId: "user-1", mode: "sp", difficulty: "epic",
            placement: 1, roundCount: 50, bidMet: 50, bidExceeded: 0, bidMissed: 0,
            completedAt: 1500, durationMs: 9000
          })
        ).toBe(false);
        expect(await storage.countSpTaskWins("user-1", "epic", "weekly_bosses", 50, 1000, 2000, 5000, 2)).toBe(1);

        const base = {
          id: "sp:vbad", userId: "user-1", mode: "sp" as const, difficulty: "epic" as const,
          placement: 1, roundCount: 4, bidMet: 4, bidExceeded: 0, bidMissed: 0, completedAt: 1
        };
        // MP ar variantu — noraidīts.
        await expect(
          storage.recordGameResult({
            ...base, id: "mp:vbad1", mode: "mp", difficulty: undefined,
            variant: "weekly_bosses"
          })
        ).rejects.toThrow();
        // Nederīgs SP variants — noraidīts.
        await expect(
          storage.recordGameResult({ ...base, id: "sp:vbad2", variant: "nope" as never })
        ).rejects.toThrow();
      });
    });

    describe("finished games (what each kind of game wrote down, as one list)", () => {
      const DAY = 86_400_000;
      const TODAY = Date.UTC(2026, 11, 24);
      const count = (from = TODAY, to = TODAY + DAY, userId = "user-1") => storage.countFinishedGames(userId, from, to);
      const poker = (id: string, completedAt: number, more: Partial<GameResultRecord> = {}) =>
        storage.recordGameResult({ id, userId: "user-1", mode: "mp", placement: 4, roundCount: 7, bidMet: 7, bidExceeded: 0, bidMissed: 0, completedAt, ...more });
      const alone = (id: string, completedAt: number, durationMs?: number) => poker(id, completedAt, { mode: "sp", difficulty: "hard", durationMs });
      const classic = async (matches: readonly { id: string; endedAt: number; outcome?: "finished" | "left"; normally?: 0 | 1 }[]) => {
        for (const { id, endedAt, outcome = "finished", normally = 1 } of matches) {
          await query(
            `INSERT INTO classic_matches (id, room_id, seed, target, fee, pot, started_at, ended_at, ended_normally)
             VALUES ('${id}', 'r', 's', 100, 0, 0, 0, ${endedAt}, ${normally}) RETURNING id`
          );
          await query(
            `INSERT INTO classic_results (match_id, seat, player, user_id, place, points, rounds_won, outcome)
             VALUES ('${id}', 0, 'human', 'user-1', 4, 0, 0, '${outcome}') RETURNING match_id`
          );
        }
      };

      beforeEach(async () => {
        await storage.createUser(makeUser());
        await storage.createUser(makeUser({ id: "user-2", username: "Two", usernameNorm: "two" }));
      });

      it("is asked of a storage that can answer", () => {
        expect(isFinishedGamesStore(storage)).toBe(true);
        for (const other of [undefined, null, {}]) expect(isFinishedGamesStore(other)).toBe(false);
      });

      it("has none for an account that finished none", async () => {
        expect([await count(), await storage.listPlayedDays("user-1", 0)]).toEqual([0, []]);
      });

      it("has the games an account played to their end, in any place, and none that a script, the seat's bot or giving up ended", async () => {
        await alone("sp:last-place", TODAY + 1, 300_000);
        await poker("sp:script", TODAY + 2, { mode: "sp", difficulty: "epic", roundCount: 50, bidMet: 50, durationMs: 12_000 });
        await alone("sp:old", TODAY + 3);
        await poker("mp:x:u", TODAY + DAY - 1);
        await poker("mp:y:u", TODAY + DAY);
        await poker("mp:idle:u", TODAY + 10, { away: 1 });

        await classic([{ id: "m", endedAt: TODAY + 5 }, { id: "l", endedAt: TODAY + 6, outcome: "left" }, { id: "cut", endedAt: TODAY + 6, normally: 0 }]);

        await storage.applyLedger({ id: "start", userId: "user-1", delta: 1_000, reason: "signup", ref: "user-1", now: 1 });
        const buy = (uuid: string) => storage.buyBossTicket({ ledgerId: uuid, userId: "user-1", uuid, kind: "boss_ticket", item: "silver", price: 300, target: "arena", now: 1 });
        const start = (id: string, now: number) => storage.changeBossTicket("user-1", id, (ticket) => startBossTicket(ticket, now));
        await buy("played");
        await start("played", TODAY + 7 - FASTEST_BOSS_GAME_MS);
        expect(await storage.changeBossTicket("user-1", "played", (ticket) => finishBossTicket(ticket, 4, TODAY + 7))).toBe("settled");
        expect(await storage.changeBossTicket("user-1", "played", (ticket) => ({ ticket, answer: ticket }))).toMatchObject({ status: "lost", settledAt: TODAY + 7, finishedAt: TODAY + 7 });
        await buy("given-up");
        for (const now of [1, 2, TODAY + 8]) await start("given-up", now);

        for (const id of ["done", "left"]) await storage.startSoloGame({ id, userId: "user-1", rules: "classic", seed: "s", target: 100, level: "hard" }, TODAY);
        await storage.finishSoloGame("user-1", "done", 3, TODAY + 9);

        for (const day of ["20261223", "20261224"]) {
          await storage.ensurePyramidDay({ day, seed: "s", deal: "0-0", par: 3, createdAt: 1 });
          await storage.openPyramidRun("user-1", day, TODAY - 1);
        }
        await storage.settlePyramidRun({ ledgerId: "cleared", userId: "user-1", day: "20261223", parks: 3, undos: 0, moves: "t0", now: TODAY + 11 });

        expect(await count()).toBe(6);
        expect(await storage.listPlayedDays("user-1", 0)).toEqual(["20261224", "20261225"]);
        for (const at of [1, 5, 7, 9, 11, DAY - 1]) expect(await count(TODAY + at, TODAY + at + 1), `${at}`).toBe(1);
        expect(await count(TODAY, TODAY + DAY, "user-2")).toBe(0);
        // At the server's tables: both of the poker room, and the Classic one that was played to its end.
        expect(await storage.countServerGames("user-1")).toBe(3);
      });

      it("counts apart the games the server judged: none a browser reports, none that was left", async () => {
        for (let game = 0; game < 19; game += 1) await poker(`mp:${game}:u`, TODAY + game, game === 7 ? { away: 1 } : {});
        for (let game = 0; game < 30; game += 1) await alone(`sp:${game}`, TODAY + game, 300_000);
        expect([await storage.countServerGames("user-1"), await storage.countServerGames("user-2")]).toEqual([18, 0]);
        expect(await count()).toBe(48);
      });

      /** A cup with two heats that are over and a final that is not: "user-1" took a place in the first, "user-2" none in the second. */
      const cup = async () => {
        await query(
          `INSERT INTO cups (id, game, local_start, tz, starts_at, state, entry_fee, guarantee, seed, seed_commit)
           VALUES ('c', 'domino_poker', 'x', 'UTC', 1, 'finished', 1, 0, 's', 'c') RETURNING id`
        );
        await query(
          `INSERT INTO cup_entries (cup_id, user_id, attempt, state) VALUES ('c', 'user-1', 1, 'finalist'), ('c', 'user-2', 1, 'finalist') RETURNING user_id`
        );
        await query(
          `INSERT INTO cup_stages (cup_id, idx, rule, players, tables, rounds, state)
           VALUES ('c', 0, 'heats', 8, 2, 1, 'running'), ('c', 1, 'final', 4, 1, 1, 'pending') RETURNING idx`
        );
        await query(
          `INSERT INTO cup_tables (cup_id, stage_idx, table_no, state, completed_at)
           VALUES ('c', 0, 1, 'complete', ${TODAY + 1}), ('c', 0, 2, 'complete', ${TODAY + 2}), ('c', 1, 1, 'running', NULL) RETURNING table_no`
        );
        await query(
          `INSERT INTO cup_seats (cup_id, stage_idx, table_no, seat, user_id, place)
           VALUES ('c', 0, 1, 0, 'user-1', 4), ('c', 0, 2, 0, 'user-2', NULL), ('c', 1, 1, 0, 'user-1', 1) RETURNING seat`
        );
      };

      it("has a cup's table once it is complete, for the people who took a place there", async () => {
        await cup();
        expect([await count(), await count(TODAY, TODAY + DAY, "user-2")]).toEqual([1, 0]);
        expect([await storage.countServerGames("user-1"), await storage.countServerGames("user-2")]).toEqual([1, 0]);
      });

      it("a cup's table whose end the autopilot played is none of the server's games, and a finished one like any other", async () => {
        await cup();
        await poker("mp:1:u", TODAY + 3);
        const played = async () => [await storage.countServerGames("user-1"), await count(), await storage.listPlayedDays("user-1", TODAY)];
        // As the release before writes a seat: it says nothing of who played it.
        expect(await played()).toEqual([2, 2, ["20261224"]]);
        for (const [away, serverGames] of [[1, 1], [0, 2]]) {
          await query(`UPDATE cup_seats SET away = ${away} WHERE user_id = 'user-1' AND stage_idx = 0 RETURNING seat`);
          expect(await played(), `${away}`).toEqual([serverGames, 2, ["20261224"]]);
        }
      });

      /** A run of the weekly league for each of these days, begun at noon. `endedAt`: when its last move was saved. */
      const leagueRuns = async (runs: readonly { userId?: string; day: number; state: "playing" | "finished" | "expired"; endedAt?: number }[]) => {
        await query(`INSERT INTO league_weeks (week, state, bands) VALUES ('20261221', 'open', '[]') RETURNING week`);
        await query(`INSERT INTO league_groups (id, week, band, nr, seed) VALUES ('g', '20261221', 0, 0, 's') RETURNING id`);
        for (const day of new Set(runs.map((run) => utcDayKey(run.day)))) {
          await query(`INSERT INTO league_days (group_id, day, seed, dealers) VALUES ('g', '${day}', 's', '[]') RETURNING day`);
        }
        for (const { userId = "user-1", day, state, endedAt } of runs) {
          await query(
            `INSERT INTO league_runs (user_id, day, group_id, state, actions, hints, started_at, finished_at, points)
             VALUES ('${userId}', '${utcDayKey(day)}', 'g', '${state}', '[]', '[]', ${day + DAY / 2}, ${endedAt ?? "NULL"}, ${endedAt === undefined ? "NULL" : -12}) RETURNING day`
          );
        }
      };

      it("has a finished game of the weekly league, and none that ran out or is still played", async () => {
        const evening = TODAY + 20 * 3_600_000;
        await leagueRuns([
          { day: TODAY - DAY, state: "expired" },
          { day: TODAY, state: "finished", endedAt: evening },
          { day: TODAY + DAY, state: "playing" },
          { userId: "user-2", day: TODAY, state: "expired" }
        ]);
        expect([await count(0, TODAY), await count(), await count(TODAY + DAY, TODAY + 9 * DAY)]).toEqual([0, 1, 0]);
        expect([await count(TODAY, evening), await count(evening, evening + 1)]).toEqual([0, 1]);
        expect([await count(0, TODAY + 9 * DAY, "user-2"), await storage.listPlayedDays("user-2", 0)]).toEqual([0, []]);
        expect(await storage.listPlayedDays("user-1", 0)).toEqual(["20261224"]);
        expect([await storage.countServerGames("user-1"), await storage.countServerGames("user-2")]).toEqual([1, 0]);
      });

      it("a game of the weekly league whose last move was saved in the moment of midnight belongs to its own day", async () => {
        await leagueRuns([{ day: TODAY, state: "finished", endedAt: TODAY + DAY }, { day: TODAY + DAY, state: "finished", endedAt: TODAY + 2 * DAY - 1 }]);
        expect([await count(), await count(TODAY + DAY, TODAY + 2 * DAY)]).toEqual([1, 1]);
        expect(await storage.listPlayedDays("user-1", 0)).toEqual(["20261224", "20261225"]);
      });

      it("a game of the weekly league is no online game: not for the weekly tasks, the statistics or the Leaderboard", async () => {
        await poker("mp:1:u", TODAY + 1);
        await storage.recordUserMatchOutcome("m", "user-1", "win", TODAY + 1);
        const others = () =>
          Promise.all([
            storage.countMpFinishedSince("user-1", 0, TODAY + DAY),
            storage.getPlayerGameStats("user-1"),
            storage.getResultsByWeek("user-1", TODAY),
            storage.getUserStats("user-1"),
            storage.getLeaderboard(10, 1)
          ]);
        const before = await others();
        await leagueRuns([{ day: TODAY, state: "finished", endedAt: TODAY + 5 }]);
        expect(await count()).toBe(2);
        expect(await others()).toEqual(before);
        expect(before[0]).toBe(1);
      });

      it("believes a game against bots from 20 seconds a round", async () => {
        await alone("sp:fast", TODAY, 7 * 20_000 - 1);
        expect(await count()).toBe(0);
        await alone("sp:slow", TODAY, 7 * 20_000);
        expect(await count()).toBe(1);
      });

      it("names each played day once, the oldest first, from the moment asked for", async () => {
        for (const [game, at] of [TODAY + 30 * DAY, TODAY, TODAY + 5].entries()) await poker(`mp:${game}:u`, at);
        await classic([{ id: "m", endedAt: TODAY - DAY }]);
        expect(await storage.listPlayedDays("user-1", TODAY - DAY)).toEqual(["20261223", "20261224", "20270123"]);
        expect(await storage.listPlayedDays("user-1", TODAY)).toEqual(["20261224", "20270123"]);
      });
    });

    describe("solo games (a match against bots, from its start to its place)", () => {
      const HOUR = 3_600_000;
      const game = (id: string, over: Partial<NewSoloGame> = {}): NewSoloGame => ({ id, userId: "user-1", rules: "classic", seed: `seed-${id}`, target: 100, level: "hard", ...over });
      const start = (id: string, now: number, over: Partial<NewSoloGame> = {}) => storage.startSoloGame(game(id, over), now);
      const ids = async () => ((await query("SELECT id FROM solo_games ORDER BY id")) as { id: string }[]).map(({ id }) => id).join(" ");

      beforeEach(async () => {
        await storage.createUser(makeUser());
        await storage.createUser(makeUser({ id: "user-2", username: "Two", usernameNorm: "two" }));
      });

      it("are asked of a storage that keeps them", () => {
        expect(isSoloGameStore(storage)).toBe(true);
        for (const other of [undefined, null, {}]) expect(isSoloGameStore(other)).toBe(false);
      });

      it("one is found as it was started, by its own player only", async () => {
        await start("a", 1_000);
        expect(await storage.findSoloGame("user-1", "a")).toEqual({ ...game("a"), startedAt: 1_000 });
        expect(await storage.findSoloGame("user-2", "a")).toBeUndefined();
        expect(await storage.findSoloGame("user-1", "b")).toBeUndefined();
      });

      it("a fourth start removes the player's oldest open game, never a finished one and nobody else's", async () => {
        await start("other", 1, { userId: "user-2" });
        await start("done", 2);
        await storage.finishSoloGame("user-1", "done", 4, 3);
        // Their names are not in the order they were started in.
        for (const [now, id] of ["c", "a", "b"].entries()) await start(id, 10 + now);
        expect(await ids()).toBe("a b c done other");
        await start("d", 20);
        expect(await ids()).toBe("a b d done other");
        await start("e", 21);
        expect(await ids()).toBe("b d done e other");
      });

      it("a start removes open games older than six hours, never a finished one", async () => {
        await start("done", 0);
        await storage.finishSoloGame("user-1", "done", 1, 1);
        await start("a", 0);
        await start("b", 6 * HOUR);
        expect(await ids()).toBe("a b done");
        await start("c", 6 * HOUR + 1);
        expect(await ids()).toBe("b c done");
      });

      it("many starts at once leave three open games", async () => {
        const all = Array.from({ length: 8 }, (_unused, n) => n);
        // Opens the database's connections first: starts that wait for one of their own come one after another.
        await Promise.all(all.map(() => storage.findSoloGame("user-1", "none")));
        await Promise.all(all.map((n) => start(`g${n}`, n)));
        expect((await ids()).split(" ")).toHaveLength(3);
      });

      it("a start that fails removes nothing", async () => {
        for (const [now, id] of ["a", "b", "c"].entries()) await start(id, now);
        await expect(start("d", 7 * HOUR, { target: 0 })).rejects.toThrow();
        expect(await ids()).toBe("a b c");
      });

      it("finishing twice keeps the first place and time, and the other games stay open", async () => {
        await start("a", 1_000);
        await start("b", 1_000);
        const finished = { ...game("a"), startedAt: 1_000, finished: { place: 2, at: 5_000 } };
        expect(await storage.finishSoloGame("user-1", "a", 2, 5_000)).toEqual(finished);
        expect(await storage.finishSoloGame("user-1", "a", 1, 6_000)).toEqual(finished);
        expect(await storage.findSoloGame("user-1", "a")).toEqual(finished);
        expect(await storage.findSoloGame("user-1", "b")).toEqual({ ...game("b"), startedAt: 1_000 });
      });

      it("two finishes at once are answered with the same place", async () => {
        await start("a", 1_000);
        const [first, second] = await Promise.all([1, 2].map((place) => storage.finishSoloGame("user-1", "a", place, 5_000)));
        expect(first).toMatchObject({ finished: { at: 5_000 } });
        expect(second).toEqual(first);
      });

      it("a game that is not there, or is somebody else's, is not finished", async () => {
        await start("a", 1_000);
        expect(await storage.finishSoloGame("user-1", "b", 1, 5_000)).toBeUndefined();
        expect(await storage.finishSoloGame("user-2", "a", 1, 5_000)).toBeUndefined();
        expect(await storage.findSoloGame("user-1", "a")).toEqual({ ...game("a"), startedAt: 1_000 });
      });

      it("the table itself takes no state that means nothing", async () => {
        const insert = (values: string) => query(`INSERT INTO solo_games (id, user_id, rules, seed, level, target, started_at, finished_at, place) VALUES ('a', 'user-1', 'classic', 's', 'hard', ${values}) RETURNING id`);
        const impossible = ["0, 5, NULL, NULL", "100, 5, 6, NULL", "100, 5, NULL, 1", "100, 5, 4, 1", "100, 5, 6, 0", "100, 5, 6, 5"];
        for (const values of impossible) await expect(insert(values), values).rejects.toThrow();
        expect(await insert("1, 5, 5, 4")).toEqual([{ id: "a" }]);
      });

      it("go with their account", async () => {
        await start("a", 1);
        await start("b", 1, { userId: "user-2" });
        expect(await storage.hardDeleteUser("user-1")).toBe("deleted");
        expect(await ids()).toBe("b");
      });
    });

    describe("the Daily Pyramid (a day's deal, and each account's one run of it)", () => {
      const DAY = "20261224";
      const deal = (day = DAY, over: Partial<PyramidDayRecord> = {}): PyramidDayRecord => ({ day, seed: `seed-${day}`, deal: "0-0 0-1", par: 4, createdAt: 1, ...over });
      const settlement = (over: Partial<PyramidSettlement> = {}): PyramidSettlement => ({ ledgerId: "l1", userId: "user-1", day: DAY, parks: 5, undos: 2, moves: "p21 t22", now: 9_000, ...over });
      const cleared = { userId: "user-1", day: DAY, startedAt: 1_000, cleared: { at: 9_000, parks: 5, undos: 2, moves: "p21 t22" } };
      const ledger = () => query("SELECT id FROM coin_ledger");
      /** An account that cleared the day; its key is given so that a test can say which of two comes first. */
      const clear = async (userId: string, parks: number, startedAt: number, now: number, key = userId.slice(-1).repeat(32)) => {
        await storage.createUser(makeUser({ id: userId, username: `Name ${userId}`, usernameNorm: userId, updatedAt: 77 }));
        await query(`UPDATE users SET public_key = '${key}' WHERE id = '${userId}' RETURNING id`);
        await storage.openPyramidRun(userId, DAY, startedAt);
        await storage.settlePyramidRun(settlement({ ledgerId: userId, userId, parks, now }));
      };
      const top = async (limit = 10) => (await storage.listPyramidTop(DAY, limit)).map(({ userId }) => userId).join(" ");

      beforeEach(async () => {
        await storage.createUser(makeUser());
        await storage.createUser(makeUser({ id: "user-2", username: "Two", usernameNorm: "two" }));
      });

      it("is asked of a storage that keeps it", () => {
        expect(isPyramidStore(storage)).toBe(true);
        for (const other of [undefined, null, {}]) expect(isPyramidStore(other)).toBe(false);
      });

      it("settling twice pays 1,000 once and keeps the first result", async () => {
        await storage.ensurePyramidDay(deal());
        await storage.openPyramidRun("user-1", DAY, 1_000);
        await storage.applyLedger({ id: "start", userId: "user-1", delta: 50, reason: "signup", ref: "user-1", now: 1 });

        expect(await storage.settlePyramidRun(settlement())).toEqual({ run: cleared, coins: 1_000, balance: 1_050 });
        const better = settlement({ ledgerId: "l2", parks: 4, undos: 0, moves: "t22", now: 9_500 });
        expect(await storage.settlePyramidRun(better)).toEqual({ run: cleared, coins: 0, balance: 1_050 });
        expect(await storage.findPyramidRun("user-1", DAY)).toEqual(cleared);
        expect(await storage.listLedgerRefs("user-1", "pyramid_reward")).toEqual([`pyramid:${DAY}`]);
        expect(await storage.getBalance("user-1")).toBe(1_050);
      });

      it("settling many times at the same moment pays 1,000 once, and all are answered with one result", async () => {
        await storage.ensurePyramidDay(deal());
        await storage.openPyramidRun("user-1", DAY, 1_000);
        // A wallet that is there already: calls that make it wait for each other for that alone.
        await storage.applyLedger({ id: "start", userId: "user-1", delta: 50, reason: "signup", ref: "user-1", now: 1 });
        const all = Array.from({ length: 8 }, (_unused, n) => n);
        // Opens the database's connections first: calls that wait for one of their own come one after another.
        await Promise.all(all.map(() => storage.findPyramidRun("user-1", DAY)));

        const answers = await Promise.all(all.map((n) => storage.settlePyramidRun(settlement({ ledgerId: `l${n}`, parks: 4 + n }))));

        expect(answers.map((answer) => answer?.coins).sort()).toEqual([0, 0, 0, 0, 0, 0, 0, 1_000]);
        const kept = await storage.findPyramidRun("user-1", DAY);
        expect(kept?.cleared?.at).toBe(9_000);
        for (const answer of answers) expect(answer).toMatchObject({ run: kept, balance: 1_050 });
        expect(await storage.getBalance("user-1")).toBe(1_050);
        expect(await ledger()).toHaveLength(2);
      });

      it("each day is paid by itself", async () => {
        for (const day of [DAY, "20261225"]) {
          await storage.ensurePyramidDay(deal(day));
          await storage.openPyramidRun("user-1", day, 1_000);
        }
        await storage.settlePyramidRun(settlement());
        expect(await storage.findPyramidRun("user-1", "20261225")).toEqual({ userId: "user-1", day: "20261225", startedAt: 1_000 });
        expect(await storage.settlePyramidRun(settlement({ ledgerId: "l2", day: "20261225" }))).toMatchObject({ coins: 1_000, balance: 2_000 });
      });

      it("a day the account has not opened is not settled, and nothing is paid", async () => {
        await storage.ensurePyramidDay(deal());
        await storage.openPyramidRun("user-2", DAY, 1_000);
        expect(await storage.settlePyramidRun(settlement())).toBeUndefined();
        expect(await ledger()).toEqual([]);
        expect(await storage.findPyramidRun("user-2", DAY)).toEqual({ userId: "user-2", day: DAY, startedAt: 1_000 });
      });

      it("a result the table does not take pays nothing", async () => {
        await storage.ensurePyramidDay(deal());
        await storage.openPyramidRun("user-1", DAY, 1_000);
        await expect(storage.settlePyramidRun(settlement({ parks: null as unknown as number }))).rejects.toThrow();
        expect(await ledger()).toEqual([]);
        expect(await storage.getBalance("user-1")).toBe(0);
      });

      it("the first deal of a day stays, also when several are made at the same moment", async () => {
        expect(await storage.findPyramidDay(DAY)).toBeUndefined();
        const made = await Promise.all(["a", "b", "c"].map((seed, n) => storage.ensurePyramidDay(deal(DAY, { seed, deal: `deal ${seed}`, par: 3 + n, createdAt: n }))));
        const kept = await storage.findPyramidDay(DAY);
        expect(kept).toMatchObject({ day: DAY, deal: `deal ${kept?.seed}` });
        for (const answer of made) expect(answer).toEqual(kept);
        expect(await storage.ensurePyramidDay(deal(DAY, { seed: "late" }))).toEqual(kept);
        expect(await storage.ensurePyramidDay(deal("20261225"))).toEqual(deal("20261225"));
      });

      it("only a par of 3 to 6 is a day's", async () => {
        for (const par of [2, 7]) await expect(storage.ensurePyramidDay(deal(DAY, { par })), `${par}`).rejects.toThrow();
        for (const par of [3, 6]) expect(await storage.ensurePyramidDay(deal(`day-${par}`, { par }))).toMatchObject({ par });
      });

      it("opening starts the clock once, for a day that is there", async () => {
        await expect(storage.openPyramidRun("user-1", DAY, 1_000)).rejects.toThrow();
        await storage.ensurePyramidDay(deal());
        expect(await storage.findPyramidRun("user-1", DAY)).toBeUndefined();
        const open = { userId: "user-1", day: DAY, startedAt: 1_000 };
        expect(await storage.openPyramidRun("user-1", DAY, 1_000)).toEqual(open);
        expect(await storage.openPyramidRun("user-1", DAY, 2_000)).toEqual(open);
        expect(await storage.openPyramidRun("user-2", DAY, 3_000)).toEqual({ ...open, userId: "user-2", startedAt: 3_000 });
        await storage.settlePyramidRun(settlement());
        expect(await storage.openPyramidRun("user-1", DAY, 10_000)).toEqual(cleared);
      });

      it("the list goes by parks, then time, then who was done first, then the public key; an open run has no place", async () => {
        await storage.ensurePyramidDay(deal());
        await storage.openPyramidRun("user-1", DAY, 1);
        expect([await top(), await storage.pyramidPlace("user-1", DAY)]).toEqual(["", undefined]);
        // Made in an order that is not the list's, and with names that would sort another way.
        await clear("p-1", 5, 0, 100);
        await clear("p-5", 4, 1_000, 1_200, "b".repeat(32));
        await clear("p-2", 4, 1_000, 1_200, "a".repeat(32));
        await clear("p-3", 4, 900, 1_100, "c".repeat(32));
        await clear("p-4", 4, 5_000, 5_199);
        await clear("p-6", 0, 0, 9_000_000_000_000);
        await query("UPDATE users SET avatar = 'custom' WHERE id = 'p-6' RETURNING id");

        const order = ["p-6", "p-4", "p-3", "p-2", "p-5", "p-1"];
        expect(await top()).toBe(order.join(" "));
        for (const [n, userId] of order.entries()) expect(await storage.pyramidPlace(userId, DAY), userId).toBe(n + 1);
        expect(await top(2)).toBe("p-6 p-4");
        expect((await storage.listPyramidTop(DAY, 2)).at(0)).toEqual({ userId: "p-6", place: 1, publicKey: "6".repeat(32), username: "Name p-6", avatar: `custom:${"6".repeat(32)}:77`, parks: 0, timeMs: 9_000_000_000_000 });
        expect([await storage.listPyramidTop("20261225", 10), await storage.pyramidPlace("p-6", "20261225")]).toEqual([[], undefined]);
      });

      it("an account that has no public key yet is given one when it is listed", async () => {
        await storage.ensurePyramidDay(deal());
        await clear("p-1", 5, 0, 100);
        await query("UPDATE users SET public_key = NULL WHERE id = 'p-1' RETURNING id");
        const [entry] = await storage.listPyramidTop(DAY, 10);
        expect(parsePublicKey(entry?.publicKey)).not.toBeNull();
        expect(await storage.listPyramidTop(DAY, 10)).toEqual([entry]);
      });

      it("a run goes with its account, the day stays", async () => {
        await storage.ensurePyramidDay(deal());
        for (const userId of ["user-1", "user-2"]) await storage.openPyramidRun(userId, DAY, 1_000);
        expect(await storage.hardDeleteUser("user-1")).toBe("deleted");
        expect(await query("SELECT user_id FROM pyramid_runs")).toEqual([{ user_id: "user-2" }]);
        expect(await storage.findPyramidDay(DAY)).toEqual(deal());
      });
    });

    describe("the Daily Wheel's spins (each drawn and paid once)", () => {
      const DAY = "20261224";
      const FIRST = `wheel:${DAY}:1`;
      const spin = (over: Partial<DrawnWheelSpin> = {}): DrawnWheelSpin => ({ ledgerId: "l1", userId: "user-1", day: DAY, ref: FIRST, stops: [{ sector: 5 }, { sector: 0 }, { ring: 2 }], coins: 10_500, ...over });
      const golden = (n: number, over: Partial<DrawnWheelSpin> = {}) => spin({ ledgerId: `gold-${n}`, day: null, ref: `wheel:gold:${n}`, stops: [{ ring: 0 }], coins: 50_000, ...over });
      const first = { ref: FIRST, stops: [{ sector: 5 }, { sector: 0 }, { ring: 2 }], coins: 10_500 };
      const ledger = () => query("SELECT user_id, ref, delta FROM coin_ledger WHERE reason = 'wheel_prize'");
      const refs = async (userId: string, day: string) => (await storage.listWheelSpins(userId, day)).map(({ ref }) => ref);

      beforeEach(async () => {
        await storage.createUser(makeUser());
        await storage.createUser(makeUser({ id: "user-2", username: "Two", usernameNorm: "two" }));
      });

      it("is asked of a storage that keeps it", () => {
        expect(isWheelStore(storage)).toBe(true);
        for (const other of [undefined, null, {}]) expect(isWheelStore(other)).toBe(false);
      });

      it("different draws for one ref at the same moment give one row and one credit, and all are answered with one spin", async () => {
        // A wallet that is there already: calls that make it wait for each other for that alone.
        await storage.applyLedger({ id: "start", userId: "user-1", delta: 50, reason: "signup", ref: "user-1", now: 1 });
        const all = Array.from({ length: 8 }, (_unused, n) => n);
        // Opens the database's connections first: calls that wait for one of their own come one after another.
        await Promise.all(all.map(() => storage.findWheelSpin("user-1", FIRST)));

        const answers = await Promise.all(all.map((n) => storage.settleWheelSpin(spin({ ledgerId: `l${n}`, stops: [{ sector: n }], coins: 1_000 + n }), 9_000 + n)));

        const kept = await storage.findWheelSpin("user-1", FIRST);
        const coins = kept?.coins ?? 0;
        expect(kept).toEqual({ ref: FIRST, stops: [{ sector: coins - 1_000 }], coins });
        for (const answer of answers) expect(answer).toEqual({ spin: kept, balance: 50 + coins });
        expect(await query("SELECT ref FROM wheel_spins")).toHaveLength(1);
        expect(await ledger()).toEqual([{ user_id: "user-1", ref: FIRST, delta: coins }]);
        expect(await storage.getBalance("user-1")).toBe(50 + coins);
      });

      it("a ref sent again changes nothing: the stored spin with the balance of now", async () => {
        expect(await storage.findWheelSpin("user-1", FIRST)).toBeUndefined();
        expect(await storage.settleWheelSpin(spin(), 9_000)).toEqual({ spin: first, balance: 10_500 });
        await storage.applyLedger({ id: "spent", userId: "user-1", delta: -500, reason: "store_purchase", ref: "x", now: 9_100 });
        const rows = await query("SELECT * FROM wheel_spins");

        expect(await storage.settleWheelSpin(spin({ ledgerId: "l2", day: "20261225", stops: [{ sector: 6 }], coins: 6_000 }), 9_500)).toEqual({ spin: first, balance: 10_000 });

        expect(await storage.findWheelSpin("user-1", FIRST)).toEqual(first);
        expect(await query("SELECT * FROM wheel_spins")).toEqual(rows);
        expect(await ledger()).toHaveLength(1);
      });

      it("each ref and each account is paid by itself", async () => {
        await storage.settleWheelSpin(spin(), 1);
        expect(await storage.settleWheelSpin(spin({ ledgerId: "l2", ref: `wheel:${DAY}:2` }), 2)).toMatchObject({ balance: 21_000 });
        expect(await storage.findWheelSpin("user-2", FIRST)).toBeUndefined();
        expect(await storage.settleWheelSpin(spin({ ledgerId: "l3", userId: "user-2", coins: 700 }), 3)).toEqual({ spin: { ...first, coins: 700 }, balance: 700 });
      });

      it("a spin the table does not take is not paid, and one that can not be paid is not kept", async () => {
        for (const refused of [{ coins: 0 }, { userId: "nobody" }]) await expect(storage.settleWheelSpin(spin(refused), 1)).rejects.toThrow();
        expect(await query("SELECT id FROM coin_ledger")).toEqual([]);

        await query("ALTER TABLE coin_ledger RENAME TO away");
        await expect(storage.settleWheelSpin(spin(), 1)).rejects.toThrow();
        expect(await query("SELECT ref FROM wheel_spins")).toEqual([]);
        expect(await storage.getBalance("user-1")).toBe(0);
      });

      it("lists a day's spins in their order, without golden ones and other accounts'", async () => {
        expect(await storage.listWheelSpins("user-1", DAY)).toEqual([]);
        for (const n of [2, 1, 3]) await storage.settleWheelSpin(spin({ ledgerId: `l${n}`, ref: `wheel:${DAY}:${n}` }), 10 - n);
        await storage.settleWheelSpin(spin({ ledgerId: "next", day: "20261225", ref: "wheel:20261225:1" }), 20);
        await storage.settleWheelSpin(golden(1), 21);
        await storage.settleWheelSpin(spin({ ledgerId: "two", userId: "user-2" }), 22);
        expect(await refs("user-1", DAY)).toEqual([1, 2, 3].map((n) => `wheel:${DAY}:${n}`));
        expect((await storage.listWheelSpins("user-1", DAY))[0]).toEqual(first);
        expect(await refs("user-1", "20261225")).toEqual(["wheel:20261225:1"]);
      });

      it("counts the days with an ordinary spin and the golden spins used, each account's own", async () => {
        const counts = async (userId: string) => [await storage.wheelDays(userId), await storage.goldenSpinsUsed(userId)];
        expect(await counts("user-1")).toEqual([0, 0]);
        await storage.settleWheelSpin(golden(1), 1);
        expect(await counts("user-1")).toEqual([0, 1]);
        for (const ref of [FIRST, `wheel:${DAY}:2`, `wheel:${DAY}:3`]) await storage.settleWheelSpin(spin({ ledgerId: ref, ref }), 2);
        for (const day of ["20261225", "20270101"]) await storage.settleWheelSpin(spin({ ledgerId: day, day, ref: `wheel:${day}:1` }), 3);
        await storage.settleWheelSpin(golden(2), 4);
        expect(await counts("user-1")).toEqual([3, 2]);
        expect(await counts("user-2")).toEqual([0, 0]);
      });

      it("spins go with their account", async () => {
        await storage.settleWheelSpin(spin(), 1);
        await storage.settleWheelSpin(spin({ ledgerId: "l2", userId: "user-2" }), 1);
        expect(await storage.hardDeleteUser("user-1")).toBe("deleted");
        expect(await query("SELECT user_id FROM wheel_spins")).toEqual([{ user_id: "user-2" }]);
      });

      it("spins and the deletion of their account at once end with neither the account nor a trace of it", async () => {
        for (let round = 0; round < 10; round += 1) {
          await storage.createUser(makeUser());
          await storage.applyLedger({ id: "start", userId: "user-1", delta: 50, reason: "signup", ref: "user-1", now: 1 });
          const spins = [1, 2, 3].map((n) => storage.settleWheelSpin(spin({ ledgerId: `l${n}`, ref: `wheel:${DAY}:${n}` }), 2));
          const [deleted, ...spun] = await Promise.allSettled([storage.hardDeleteUser("user-1"), ...spins]);

          expect(deleted).toEqual({ status: "fulfilled", value: "deleted" });
          // A spin that comes too late finds no account. None may be ended because the two waited for each other.
          for (const answer of spun) expect(answer.status === "rejected" ? String(answer.reason) : "").not.toContain("deadlock");
          expect(await query("SELECT user_id FROM wheel_spins UNION ALL SELECT user_id FROM coin_ledger")).toEqual([]);
        }
      });
    });

    describe("scripts: a transaction written once", () => {
      const LATER = 1_800_000_000_000;
      const START = [{ user_id: "user-1", delta: 100 }, { user_id: "user-2", delta: 100 }];

      beforeEach(async () => {
        for (const id of ["user-1", "user-2"]) {
          expect(await storage.createUser(makeUser({ id, username: id, usernameNorm: id }))).toBe("created");
          await start(id);
        }
      });

      const start = (userId: string) => storage.applyLedger({ id: `start-${userId}`, userId, delta: 100, reason: "signup", ref: userId, now: 1 });
      const ledger = () => query("SELECT user_id, delta FROM coin_ledger ORDER BY created_at, user_id, delta");
      const sales = () => query("SELECT uuid, price FROM store_spends ORDER BY uuid");

      interface Sale {
        readonly uuid: string;
        readonly price?: number;
        /** Said after the coins and the row, or by a script that does not look whether it was paid. */
        readonly says?: "sold" | "no";
        readonly looks?: boolean;
      }

      /** user-1 buys: the coins, then a row of its own. */
      function* sell({ uuid, price = 40, says = "sold", looks = true }: Sale): Script<"sold" | "again" | "poor" | "no"> {
        const paid = yield* moveCoins({ userId: "user-1", delta: -price, reason: "store_purchase", ref: uuid, now: 2 });
        if (looks && !paid.ok) return "poor";
        if (paid.ok && !paid.applied) return "again";
        yield {
          sql: `INSERT INTO store_spends (user_id, uuid, kind, item, price, target, created_at) VALUES (@1, @2, 'gift', 'rose', @3, '', @4)`,
          values: ["user-1", uuid, price, LATER]
        };
        return says;
      }
      const buy = (sale: Sale) => storage.runScript(sell(sale), (answer) => answer === "sold" || answer === "again");

      /** Both accounts are paid, or neither. */
      function* payBoth(ref: string, userIds: readonly string[]): Script<readonly number[]> {
        const before = yield* holdWallets(userIds, 3);
        for (const userId of userIds) yield* moveCoins({ userId, delta: 10, reason: "admin_adjust", ref, now: 3 });
        return userIds.map((userId) => before.get(userId)!);
      }
      const pay = (ref: string, ...userIds: readonly string[]) => storage.runScript(payBoth(ref, userIds), () => true);

      it("a script that takes coins, writes its row and then says no leaves neither", async () => {
        expect(await buy({ uuid: "a", says: "no" })).toBe("no");
        expect(await sales()).toEqual([]);
        expect(await ledger()).toEqual(START);
        expect(await storage.getBalance("user-1")).toBe(100);
      });

      it("what it says yes to stays, once for the same uuid, also at the same moment", async () => {
        const answers = await Promise.all([1, 2, 3].map(() => buy({ uuid: "a" })));
        expect(answers.sort()).toEqual(["again", "again", "sold"]);
        expect(await buy({ uuid: "a" })).toBe("again");
        expect(await sales()).toEqual([{ uuid: "a", price: 40 }]);
        expect(await ledger()).toEqual([...START, { user_id: "user-1", delta: -40 }]);
        expect(await storage.getBalance("user-1")).toBe(60);
      });

      it("a debit without cover leaves nothing behind, also when the script did not look and says yes", async () => {
        expect(await buy({ uuid: "a", price: 101 })).toBe("poor");
        await expect(buy({ uuid: "b", price: 101, looks: false })).rejects.toThrow("without cover");
        expect(await sales()).toEqual([]);
        expect(await ledger()).toEqual(START);
        expect(await storage.getBalance("user-1")).toBe(100);
      });

      it("an error on the way takes back what was done before it", async () => {
        await buy({ uuid: "a" });
        function* sellTwice(): Script<string> {
          yield* sell({ uuid: "b" });
          yield { sql: `INSERT INTO store_spends SELECT * FROM store_spends WHERE uuid = @1`, values: ["a"] };
          return "sold";
        }
        await expect(storage.runScript(sellTwice(), () => true)).rejects.toThrow();
        expect(await sales()).toEqual([{ uuid: "a", price: 40 }]);
        expect(await storage.getBalance("user-1")).toBe(60);
        // The storage goes on as before: no transaction was left open.
        expect(await buy({ uuid: "b" })).toBe("sold");
      });

      it("a time read back is a number, and a write tells whether it wrote", async () => {
        const saleRow = z.object({ uuid: z.string(), created_at: integer });
        function* sellOnce(uuid: string): Script<readonly number[]> {
          const written = yield* rowsOf(saleRow, {
            sql: `INSERT INTO store_spends (user_id, uuid, kind, item, price, target, created_at) VALUES (@1, @2, 'gift', 'rose', 1, '', @3)
                  ON CONFLICT DO NOTHING RETURNING uuid, created_at`,
            values: ["user-1", uuid, LATER]
          });
          return written.map((sale) => sale.created_at + 1);
        }
        const once = () => storage.runScript(sellOnce("a"), () => true);
        expect([await once(), await once()]).toEqual([[LATER + 1], []]);
      });

      it("a row held for an update is changed by one script after the other", async () => {
        await buy({ uuid: "a", price: 1 });
        function* raise(): Script<number> {
          const [sale] = yield* rowsOf(z.object({ price: integer }), { sql: `SELECT price FROM store_spends WHERE uuid = @1`, values: ["a"], lock: "FOR UPDATE" });
          yield { sql: `UPDATE store_spends SET price = @2 WHERE uuid = @1`, values: ["a", sale!.price + 1] };
          return sale!.price;
        }
        const prices = await Promise.all(Array.from({ length: 8 }, () => storage.runScript(raise(), () => true)));
        expect(prices.sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
        expect(await sales()).toEqual([{ uuid: "a", price: 9 }]);
      });

      it("the wallet of nobody's account can not be held", async () => {
        await expect(storage.runScript(holdWallets(["nobody"], 3), () => true)).rejects.toThrow(/foreign key/iu);
      });

      it("two that pay the same two accounts, named the other way round, do not wait for each other", async () => {
        for (let round = 0; round < 10; round += 1) {
          const paid = await Promise.all([pay(`a${round}`, "user-1", "user-2"), pay(`b${round}`, "user-2", "user-1")]);
          const [first, second] = [100 + 20 * round, 110 + 20 * round];
          expect(paid.sort()).toEqual([[first, first], [second, second]]);
        }
        expect([await storage.getBalance("user-1"), await storage.getBalance("user-2")]).toEqual([300, 300]);
      });

      it("scripts and the deletion of an account at once end with neither the account nor a trace of it", async () => {
        for (let round = 0; round < 10; round += 1) {
          await storage.createUser(makeUser({ id: "user-1", username: "user-1", usernameNorm: "user-1" }));
          await start("user-1");
          const scripts = [buy({ uuid: "a" }), pay(`a${round}`, "user-1", "user-2"), pay(`b${round}`, "user-2", "user-1"), buy({ uuid: "b" })];
          const [deleted, ...ended] = await Promise.allSettled([storage.hardDeleteUser("user-1"), ...scripts]);

          expect(deleted).toEqual({ status: "fulfilled", value: "deleted" });
          // A script that comes too late finds no account. None may be ended because the two waited for each other.
          for (const answer of ended) expect(answer.status === "rejected" ? String(answer.reason) : "").not.toContain("deadlock");
          expect(await query("SELECT user_id FROM store_spends UNION ALL SELECT user_id FROM coin_ledger WHERE user_id = 'user-1'")).toEqual([]);
        }
      });
    });

    describe("coin wallet (atomic, idempotent)", () => {
      beforeEach(async () => {
        expect(await storage.createUser(makeUser())).toBe("created");
      });

      it("returns 0 balance for a wallet with no ledger entries", async () => {
        expect(await storage.getBalance("user-1")).toBe(0);
      });

      it("rejects a first-ever debit on a wallet with no balance row (insufficient, not an error)", async () => {
        const res = await storage.applyLedger({
          id: "d1",
          userId: "user-1",
          delta: -100,
          reason: "mp_entry",
          ref: "entry-A",
          now: 100
        });
        expect(res).toEqual({ ok: false, reason: "insufficient" });
        expect(await storage.getBalance("user-1")).toBe(0);
      });

      it("applies a credit and reflects it in the balance", async () => {
        const res = await storage.applyLedger({
          id: "led-1",
          userId: "user-1",
          delta: 5000,
          reason: "signup",
          ref: "user-1",
          now: 100
        });
        expect(res).toEqual({ ok: true, applied: true, balance: 5000 });
        expect(await storage.getBalance("user-1")).toBe(5000);
      });

      it("is idempotent per (user, reason, ref): the second apply is a no-op", async () => {
        await storage.applyLedger({
          id: "led-1",
          userId: "user-1",
          delta: 5000,
          reason: "signup",
          ref: "user-1",
          now: 100
        });
        // Tā pati atslēga (cits id, cits delta) → idempotents no-op, bilance nemainās.
        const repeat = await storage.applyLedger({
          id: "led-2",
          userId: "user-1",
          delta: 999,
          reason: "signup",
          ref: "user-1",
          now: 200
        });
        expect(repeat).toEqual({ ok: true, applied: false, balance: 5000 });
        expect(await storage.getBalance("user-1")).toBe(5000);
      });

      it("debits when funds are sufficient and accumulates across distinct refs", async () => {
        await storage.applyLedger({ id: "c1", userId: "user-1", delta: 5000, reason: "signup", ref: "user-1", now: 100 });
        const debit = await storage.applyLedger({
          id: "d1",
          userId: "user-1",
          delta: -300,
          reason: "mp_entry",
          ref: "entry-A",
          now: 200
        });
        expect(debit).toEqual({ ok: true, applied: true, balance: 4700 });
        const debit2 = await storage.applyLedger({
          id: "d2",
          userId: "user-1",
          delta: -700,
          reason: "mp_entry",
          ref: "entry-B",
          now: 300
        });
        expect(debit2).toEqual({ ok: true, applied: true, balance: 4000 });
      });

      it("sums ledger deltas by (user, reason) since a timestamp (daily-cap support)", async () => {
        await storage.applyLedger({ id: "s1", userId: "user-1", delta: 100, reason: "sp_reward", ref: "g1", now: 1000 });
        await storage.applyLedger({ id: "s2", userId: "user-1", delta: 300, reason: "sp_reward", ref: "g2", now: 2000 });
        await storage.applyLedger({ id: "s3", userId: "user-1", delta: 5000, reason: "signup", ref: "user-1", now: 1500 });
        // Visi sp_reward kopš laika 0.
        expect(await storage.sumLedgerSince("user-1", "sp_reward", 0)).toBe(400);
        // Tikai kopš 1500 → izslēdz g1 (now=1000).
        expect(await storage.sumLedgerSince("user-1", "sp_reward", 1500)).toBe(300);
        // Cits reason netiek jaukts.
        expect(await storage.sumLedgerSince("user-1", "signup", 0)).toBe(5000);
        // Nav rindu → 0.
        expect(await storage.sumLedgerSince("user-1", "mp_payout", 0)).toBe(0);
      });

      it("lists the rows of one reason, the oldest first, each with its ref, delta and time", async () => {
        const at = Date.UTC(2026, 11, 24);
        const move = (reason: "signup" | "tree_step" | "tree_fruit", ref: string, delta: number, now: number, userId = "user-1") =>
          storage.applyLedger({ id: `${userId}-${reason}-${ref}`, userId, delta, reason, ref, now });
        await storage.createUser(makeUser({ id: "user-2", username: "Bob", usernameNorm: "bob" }));
        await move("signup", "user-1", 500_000, 1);
        await move("tree_step", "tree:step:2", -300_000, at + 1);
        await move("tree_fruit", "tree:20261224", 1_000, at + 2);
        await move("tree_step", "tree:step:1", -100_000, at);
        await move("tree_fruit", "tree:20261222", 1_000, at + 4);
        await move("tree_fruit", "tree:20261223", 1_000, at + 3);
        await move("tree_fruit", "tree:20261225", 3_000, at + 3, "user-2");

        expect(await storage.listLedgerRows("user-1", "tree_step")).toEqual([
          { ref: "tree:step:1", delta: -100_000, createdAt: at },
          { ref: "tree:step:2", delta: -300_000, createdAt: at + 1 }
        ]);
        // The time decides, not the ref.
        expect((await storage.listLedgerRows("user-1", "tree_fruit")).map((row) => row.ref)).toEqual(["tree:20261224", "tree:20261223", "tree:20261222"]);
        expect(await storage.listLedgerRows("user-2", "tree_step")).toEqual([]);
      });

      it("rejects a debit that would breach the minBalance guard and leaves balance + ledger untouched", async () => {
        await storage.applyLedger({ id: "c1", userId: "user-1", delta: 100, reason: "signup", ref: "user-1", now: 100 });
        const tooBig = await storage.applyLedger({
          id: "d1",
          userId: "user-1",
          delta: -500,
          reason: "mp_entry",
          ref: "entry-A",
          now: 200
        });
        expect(tooBig).toEqual({ ok: false, reason: "insufficient" });
        expect(await storage.getBalance("user-1")).toBe(100);
        // Sargs atritināja ledger rindu → tā PATI atslaga ar pieņemamu summu tagad piemērojas.
        const ok = await storage.applyLedger({
          id: "d2",
          userId: "user-1",
          delta: -40,
          reason: "mp_entry",
          ref: "entry-A",
          now: 300
        });
        expect(ok).toEqual({ ok: true, applied: true, balance: 60 });
      });

      it("accepts the admin_adjust reason after 0010 dropped the coin_ledger reason CHECK (D6)", async () => {
        // Pierāda, ka migrācija 0010 noņēma `reason` CHECK enum ABOS dialektos — citādi
        // `admin_adjust` insert mestu CHECK pārkāpumu. (Iemeslu tagad enforcē TS domēna slānis.)
        const credit = await storage.applyLedger({
          id: "a1",
          userId: "user-1",
          delta: 250,
          reason: "admin_adjust",
          ref: "adj-1",
          now: 100
        });
        expect(credit).toEqual({ ok: true, applied: true, balance: 250 });
        // Idempotents pēc (user, admin_adjust, ref): atkārtots adj-1 = no-op.
        const repeat = await storage.applyLedger({
          id: "a2",
          userId: "user-1",
          delta: 250,
          reason: "admin_adjust",
          ref: "adj-1",
          now: 200
        });
        expect(repeat).toEqual({ ok: true, applied: false, balance: 250 });
        // minBalance sargs joprojām strādā uz admin debetu (bilance < 0 nedrīkst).
        const overdraw = await storage.applyLedger({
          id: "a3",
          userId: "user-1",
          delta: -1000,
          reason: "admin_adjust",
          ref: "adj-2",
          minBalance: 0,
          now: 300
        });
        expect(overdraw).toEqual({ ok: false, reason: "insufficient" });
        expect(await storage.getBalance("user-1")).toBe(250);
      });
    });

    describe("several rows of the ledger at once (all of them or none)", () => {
      const row = (ref: string, price: number, over: Partial<LedgerPart> = {}): LedgerPart => ({ id: `row-${ref}`, delta: -price, reason: "store_purchase", ref, now: 200, ...over });
      const FOUR = [row("back", 225), row("frame", 270), row("emblem", 225), row("banner", 135)];
      const rows = () => query("SELECT id, user_id, delta, reason, ref FROM coin_ledger WHERE reason <> 'signup' ORDER BY id");
      const start = (balance: number, userId = "user-1") => storage.applyLedger({ id: `start-${userId}`, userId, delta: balance, reason: "signup", ref: userId, now: 100 });

      beforeEach(async () => {
        expect(await storage.createUser(makeUser())).toBe("created");
      });

      it("writes every row and takes the sum, down to the last coin", async () => {
        await start(855);
        expect(await storage.applyLedgers("user-1", FOUR)).toEqual({ ok: true, balance: 0 });
        expect(await storage.getBalance("user-1")).toBe(0);
        expect(await rows()).toEqual(
          [["back", -225], ["banner", -135], ["emblem", -225], ["frame", -270]].map(([ref, delta]) => ({ id: `row-${ref}`, user_id: "user-1", delta, reason: "store_purchase", ref }))
        );
        expect(await storage.listLedgerRows("user-1", "store_purchase")).toContainEqual({ ref: "frame", delta: -270, createdAt: 200 });
      });

      it.each([854, 720, 0])("with %i coins, too few for all four, takes nothing and writes nothing", async (balance) => {
        if (balance > 0) await start(balance);
        expect(await storage.applyLedgers("user-1", FOUR)).toEqual({ ok: false, reason: "insufficient" });
        expect([await storage.getBalance("user-1"), await rows()]).toEqual([balance, []]);
      });

      it("a dear row that is not covered takes the cheap ones after it along", async () => {
        await start(300);
        expect(await storage.applyLedgers("user-1", [row("dear", 400), row("cheap", 100)])).toEqual({ ok: false, reason: "insufficient" });
        expect([await storage.getBalance("user-1"), await rows()]).toEqual([300, []]);
      });

      it.each(["back", "emblem", "banner"])("with the row of the %s there already it says so and takes nothing, whatever the balance", async (ref) => {
        await start(1_000);
        await storage.applyLedger({ ...row(ref, 250), id: "alone", userId: "user-1" });
        const before = await rows();
        // 750 is not enough for the four: that they are no longer the four counts first.
        expect(await storage.applyLedgers("user-1", FOUR)).toEqual({ ok: false, reason: "changed" });
        await storage.applyLedger({ id: "more", userId: "user-1", delta: 9_250, reason: "signup", ref: "more", now: 100 });
        expect(await storage.applyLedgers("user-1", FOUR)).toEqual({ ok: false, reason: "changed" });
        expect([await storage.getBalance("user-1"), await rows()]).toEqual([10_000, before]);
      });

      it("asked again it takes nothing more", async () => {
        await start(2_000);
        await storage.applyLedgers("user-1", FOUR);
        expect(await storage.applyLedgers("user-1", FOUR.map((part) => ({ ...part, id: `${part.id}-again` })))).toEqual({ ok: false, reason: "changed" });
        expect(await storage.getBalance("user-1")).toBe(1_145);
        expect(await rows()).toHaveLength(4);
      });

      it("the same row twice in one call is refused, not paid once or twice", async () => {
        await start(2_000);
        expect(await storage.applyLedgers("user-1", [row("back", 225), row("back", 225, { id: "twin" })])).toEqual({ ok: false, reason: "changed" });
        expect([await storage.getBalance("user-1"), await rows()]).toEqual([2_000, []]);
      });

      it("a last row that can not be written takes back the ones before it", async () => {
        await start(2_000);
        // Neither database takes a row without a ref: PostgreSQL throws, SQLite skips the row.
        const broken = storage.applyLedgers("user-1", [...FOUR.slice(0, 3), row("banner", 135, { ref: undefined as never })]);
        expect(await broken.catch(() => ({ ok: false }))).toMatchObject({ ok: false });
        expect([await storage.getBalance("user-1"), await rows()]).toEqual([2_000, []]);
        expect(await storage.applyLedgers("user-1", FOUR)).toEqual({ ok: true, balance: 1_145 });
      });

      it("a storage that can not do it is no wallet", () => {
        expect(isCoinStore(storage)).toBe(true);
        expect(isCoinStore(Object.assign(Object.create(storage) as object, { applyLedgers: undefined }))).toBe(false);
      });

      it("no rows at all is a mistake of the caller, not a purchase", async () => {
        await expect(storage.applyLedgers("user-1", [])).rejects.toThrow("No rows");
      });

      it("one account's rows are nothing to another", async () => {
        expect(await storage.createUser(makeUser({ id: "user-2", username: "Two", usernameNorm: "two" }))).toBe("created");
        await start(1_000);
        await start(1_000, "user-2");
        await storage.applyLedgers("user-1", FOUR);
        expect(await storage.applyLedgers("user-2", FOUR.map((part) => ({ ...part, id: `${part.id}-2` })))).toEqual({ ok: true, balance: 145 });
        expect(await storage.getBalance("user-1")).toBe(145);
      });
    });

    describe("spends that can be repeated (the debit and what it was for, in one transaction)", () => {
      const UUID = "11111111-1111-4111-8111-111111111111";
      let ids = 0;
      const spend = (over: Partial<SpendInput> = {}) =>
        storage.spend({ ledgerId: `spend-${(ids += 1)}`, userId: "user-1", uuid: UUID, kind: "gift", item: "gift.rose", price: 1_500, target: "room-1:2", now: 200, ...over });
      const refs = () => storage.listLedgerRefs("user-1", "store_spend");

      beforeEach(async () => {
        expect(await storage.createUser(makeUser())).toBe("created");
        await storage.applyLedger({ id: "start", userId: "user-1", delta: 2_000, reason: "signup", ref: "user-1", now: 100 });
      });

      it("takes the price once: the same uuid for the same thing is told it was paid, and when", async () => {
        expect(await spend()).toEqual({ status: "paid", balance: 500, paidAt: 200 });
        expect(await spend({ now: 900 })).toEqual({ status: "already", balance: 500, paidAt: 200 });
        expect(await refs()).toEqual([`gift:${UUID}`]);
        expect(await storage.sumLedgerSince("user-1", "store_spend", 0)).toBe(-1_500);
      });

      it.each<[string, Partial<SpendInput>]>([
        ["another item", { item: "gift.espresso" }],
        ["another price", { price: 500 }],
        ["another target", { target: "room-1:3" }]
      ])("the same uuid for %s is a mismatch and takes nothing", async (_what, other) => {
        await spend({ price: 600 });
        expect(await spend({ price: 600, ...other })).toEqual({ status: "mismatch" });
        expect(await storage.getBalance("user-1")).toBe(1_400);
        expect(await refs()).toHaveLength(1);
      });

      it("too few coins take nothing and leave no trace, so the same uuid may be paid later", async () => {
        expect(await spend({ price: 2_001 })).toEqual({ status: "insufficient_coins" });
        expect([await storage.getBalance("user-1"), await refs()]).toEqual([2_000, []]);
        expect(await spend({ price: 2_000 })).toEqual({ status: "paid", balance: 0, paidAt: 200 });
      });

      it("a wallet with no row yet has too few coins", async () => {
        expect(await storage.createUser(makeUser({ id: "user-2", username: "Two", usernameNorm: "two" }))).toBe("created");
        expect(await spend({ userId: "user-2" })).toEqual({ status: "insufficient_coins" });
      });

      it("a uuid is its account's own: another account that sends it pays for its own", async () => {
        expect(await storage.createUser(makeUser({ id: "user-2", username: "Two", usernameNorm: "two" }))).toBe("created");
        await storage.applyLedger({ id: "start-2", userId: "user-2", delta: 2_000, reason: "signup", ref: "user-2", now: 100 });
        await spend();
        expect(await spend({ userId: "user-2" })).toMatchObject({ status: "paid", balance: 500 });
      });

      it("a write that fails halfway takes nothing: the debit and its row are one", async () => {
        await spend({ ledgerId: "same-id", price: 500 });
        // The ledger's own id is taken, so the second debit cannot be written.
        const second = { ledgerId: "same-id", uuid: "22222222-2222-4222-8222-222222222222", price: 500 };
        await expect(spend(second)).rejects.toThrow();
        expect(await storage.getBalance("user-1")).toBe(1_500);
        expect(await spend({ ...second, ledgerId: "own-id" })).toMatchObject({ status: "paid", balance: 1_000 });
      });

      it("go with their account", async () => {
        await spend();
        const rows = () => query("SELECT user_id, uuid, kind, item, price, target FROM store_spends");
        expect(await rows()).toEqual([{ user_id: "user-1", uuid: UUID, kind: "gift", item: "gift.rose", price: 1_500, target: "room-1:2" }]);
        expect(await storage.hardDeleteUser("user-1")).toBe("deleted");
        expect(await rows()).toEqual([]);
      });
    });

    describe("boss tickets (the coins, what they were for and the ticket, in one transaction)", () => {
      let ids = 0;
      const buy = (id: string, over: Partial<BossTicketPurchase> = {}) =>
        storage.buyBossTicket({ ledgerId: `ticket-${(ids += 1)}`, userId: "user-1", uuid: id, kind: "boss_ticket", item: "silver", price: 300, target: "arena", now: 200, ...over });
      const start = (id: string, now: number, userId = "user-1") => storage.changeBossTicket(userId, id, (ticket) => startBossTicket(ticket, now));
      const rows = () => query("SELECT user_id, id, tier, status, starts FROM boss_tickets ORDER BY user_id, id");
      const paid = async () => [await storage.getBalance("user-1"), (await storage.listLedgerRefs("user-1", "store_spend")).length, (await query("SELECT uuid FROM store_spends")).length];
      const fresh = (id: string) => ({ id, tier: "silver", status: "open", starts: 0 });

      beforeEach(async () => {
        expect(await storage.createUser(makeUser())).toBe("created");
        await storage.applyLedger({ id: "start", userId: "user-1", delta: 1_000, reason: "signup", ref: "user-1", now: 100 });
      });

      it("one is paid for and there at once, and found again by its uuid without paying", async () => {
        expect(await storage.openBossTicket("user-1")).toBeUndefined();
        expect(await buy("a")).toEqual({ status: "paid", ticket: fresh("a"), balance: 700 });
        expect(await storage.openBossTicket("user-1")).toEqual(fresh("a"));
        expect(await buy("a", { now: 900, price: 500 })).toEqual({ status: "already", ticket: fresh("a"), balance: 700 });
        expect(await buy("a", { item: "obsidian" })).toEqual({ status: "mismatch" });
        expect(await paid()).toEqual([700, 1, 1]);
      });

      it("a uuid that paid for something else buys no ticket, and a ticket's uuid pays for nothing else", async () => {
        const gift = { ledgerId: "gift", userId: "user-1", kind: "gift", item: "gift.rose", price: 100, target: "room:2", now: 200 } as const;
        await storage.spend({ ...gift, uuid: "a" });
        expect(await buy("a")).toEqual({ status: "mismatch" });
        await buy("b");
        expect(await storage.spend({ ...gift, ledgerId: "gift-2", uuid: "b" })).toEqual({ status: "mismatch" });
        expect([await paid(), await rows()]).toEqual([[600, 2, 2], [{ user_id: "user-1", ...fresh("b") }]]);
      });

      it("another is sold only when the open one is used up, which it closes; without the coins nothing changes", async () => {
        await buy("a");
        expect(await buy("b")).toEqual({ status: "ticket_open" });
        await start("a", 300);
        await start("a", 400);
        const usedUp = { id: "a", tier: "silver", status: "open", starts: 2, startedAt: 400 };
        expect(await buy("b", { price: 701 })).toEqual({ status: "insufficient_coins" });
        expect(await storage.openBossTicket("user-1")).toEqual(usedUp);
        expect(await paid()).toEqual([700, 1, 1]);
        expect(await buy("b", { now: 500 })).toEqual({ status: "paid", ticket: fresh("b"), balance: 400 });
        expect(await storage.openBossTicket("user-1")).toEqual(fresh("b"));
        expect(await storage.changeBossTicket("user-1", "a", (ticket) => ({ ticket, answer: ticket }))).toEqual({ ...usedUp, status: "lost", settledAt: 500 });
      });

      it("a write that fails halfway takes no coins and leaves no ticket", async () => {
        // The ledger's own id is taken, so the debit cannot be written.
        await expect(buy("a", { ledgerId: "start" })).rejects.toThrow();
        expect([await paid(), await rows()]).toEqual([[1_000, 0, 0], []]);
        expect(await buy("a")).toMatchObject({ status: "paid" });
      });

      it("a change is asked for by its owner, and one that fails writes nothing", async () => {
        expect(await storage.createUser(makeUser({ id: "user-2", username: "Two", usernameNorm: "two" }))).toBe("created");
        await buy("a");
        expect(await start("a", 300, "user-2")).toBeUndefined();
        expect(await start("b", 300)).toBeUndefined();
        expect(await start("a", 300)).toBe("started");
        const failing = storage.changeBossTicket("user-1", "a", () => {
          throw new Error("no rule");
        });
        await expect(failing).rejects.toThrow("no rule");
        expect(await rows()).toEqual([{ user_id: "user-1", ...fresh("a"), starts: 1 }]);
      });

      it("the ones won are counted by their tier, each account's own", async () => {
        expect(await storage.wonBossTickets("user-1")).toEqual({ silver: 0, obsidian: 0 });
        const played = [["a", "won", "silver"], ["b", "lost", "silver"], ["c", "won", "silver"], ["d", "won", "obsidian"]] as const;
        for (const [id, status, item] of played) {
          expect(await buy(id, { item, price: 100 })).toMatchObject({ status: "paid" });
          await storage.changeBossTicket("user-1", id, ({ tier }) => ({ ticket: { id, tier, status, starts: 1, startedAt: 1, settledAt: 2 }, answer: status }));
        }
        expect(await storage.wonBossTickets("user-1")).toEqual({ silver: 2, obsidian: 1 });
        expect(await storage.wonBossTickets("user-2")).toEqual({ silver: 0, obsidian: 0 });
      });

      it("the table itself takes no second open ticket and no state that means nothing", async () => {
        await buy("a");
        const insert = (values: string) => query(`INSERT INTO boss_tickets (user_id, id, tier, status, starts, created_at, started_at, settled_at) VALUES ('user-1', ${values}) RETURNING id`);
        const impossible = [
          "'b', 'silver', 'open', 0, 1, NULL, NULL",
          "'b', 'silver', 'won', 0, 1, NULL, 2",
          "'b', 'silver', 'won', 1, 1, 1, NULL",
          "'b', 'silver', 'lost', 1, 1, NULL, 2",
          "'b', 'gold', 'won', 1, 1, 1, 2",
          "'b', 'silver', 'won', 3, 1, 1, 2"
        ];
        for (const values of impossible) await expect(insert(values), values).rejects.toThrow();
        expect(await insert("'b', 'silver', 'won', 1, 1, 1, 2")).toEqual([{ id: "b" }]);
      });

      it("go with their account", async () => {
        await buy("a");
        expect(await rows()).toHaveLength(1);
        expect(await storage.hardDeleteUser("user-1")).toBe("deleted");
        expect(await rows()).toEqual([]);
      });
    });

    describe("release notes", () => {
      it("keeps the first record of every release, whoever writes again", async () => {
        const first = { version: "8.4", appliedAt: 1_766_300_000_000, appliedWith: null };
        const second = { version: "8.5", appliedAt: 1_766_400_000_000, appliedWith: "8.6" };
        expect(await storage.listAppliedReleases()).toEqual([]);
        await storage.recordAppliedReleases([]);
        await storage.recordAppliedReleases([first]);
        await storage.recordAppliedReleases([{ ...first, appliedAt: 5, appliedWith: "9.0" }, second]);
        expect([...(await storage.listAppliedReleases())].sort((a, b) => a.appliedAt - b.appliedAt)).toEqual([first, second]);
      });

      it("keeps one translation of a version in a language, the newest", async () => {
        const lv = { version: "8.4", lang: "lv", sourceHash: "h1", sections: { new: ["Čats — **jauns** \"x\""], fixes: [], changes: [] } };
        await storage.putReleaseNoteTranslation(lv);
        await storage.putReleaseNoteTranslation({ ...lv, lang: "de" });
        await storage.putReleaseNoteTranslation({ ...lv, version: "8.5" });
        expect(await storage.getReleaseNoteTranslations("lv", ["8.4", "8.3"])).toEqual([lv]);
        const newer = { ...lv, sourceHash: "h2", sections: { new: [], fixes: ["b"], changes: [] } };
        await storage.putReleaseNoteTranslation(newer);
        expect(await storage.getReleaseNoteTranslations("lv", ["8.4"])).toEqual([newer]);
        expect(await storage.getReleaseNoteTranslations("lv", [])).toEqual([]);
        expect(await storage.getReleaseNoteTranslations("fr", ["8.4"])).toEqual([]);
      });

      it("raises an account's last seen release and never lowers it, 8.10 being after 8.9", async () => {
        expect(await storage.createUser(makeUser())).toBe("created");
        expect(await storage.createUser(makeUser({ id: "user-2", username: "Otrs", usernameNorm: "otrs" }))).toBe("created");
        expect(await storage.getLastSeenRelease("user-1")).toBeNull();
        for (const [version, seen] of [["8.9", "8.9"], ["8.10", "8.10"], ["8.9", "8.10"], ["8.10", "8.10"], ["9.0", "9.0"], ["8.99", "9.0"]] as const) {
          await storage.raiseLastSeenRelease("user-1", version);
          expect(await storage.getLastSeenRelease("user-1")).toBe(seen);
        }
        expect(await storage.getLastSeenRelease("user-2")).toBeNull();
        await storage.raiseLastSeenRelease("nobody", "8.4");
        expect(await storage.getLastSeenRelease("nobody")).toBeNull();
      });

      it("ends at the newest when two devices say what they saw at once", async () => {
        expect(await storage.createUser(makeUser())).toBe("created");
        await Promise.all(["8.4", "8.10", "8.9", "8.2"].map((version) => storage.raiseLastSeenRelease("user-1", version)));
        expect(await storage.getLastSeenRelease("user-1")).toBe("8.10");
      });
    });

    describe("what a player wears", () => {
      beforeEach(async () => {
        expect(await storage.createUser(makeUser())).toBe("created");
        expect(await storage.createUser(makeUser({ id: "user-2", username: "Otrs", usernameNorm: "otrs" }))).toBe("created");
      });

      it("keeps one choice for each account, the last, an empty one too", async () => {
        expect(await storage.getLoadout("user-1")).toBeUndefined();
        await storage.putLoadout("user-1", { frame: "frame.gold-casino", theme: "theme.bubbles" }, 1_766_300_000_000);
        await storage.putLoadout("user-2", { title: "title.night-owl" }, 1_766_300_000_000);
        expect(await storage.getLoadout("user-1")).toEqual({ frame: "frame.gold-casino", theme: "theme.bubbles" });
        await storage.putLoadout("user-1", {}, 1_766_300_000_001);
        expect(await storage.getLoadout("user-1")).toEqual({});
        expect(await storage.getLoadout("user-2")).toEqual({ title: "title.night-owl" });
      });

      it("goes with the account when it is deleted", async () => {
        await storage.putLoadout("user-1", { frame: "frame.gold-casino" }, 1);
        await storage.putLoadout("user-2", { title: "title.night-owl" }, 1);
        expect(await storage.hardDeleteUser("user-1")).toBe("deleted");
        expect(await storage.getLoadout("user-1")).toBeUndefined();
        expect(await storage.getLoadout("user-2")).toEqual({ title: "title.night-owl" });
      });
    });

    describe("a player's profile", () => {
      const NEW = { publicStats: true, showcase: null, games: 0, wins: 0, classicWins: 0, ratedClassicWins: 0, cupsWon: 0, longestWinRun: 0, patron: false, team: null, hasFoundedTeam: false, keptLevels: [] };
      const facts = async (userId = "user-1") => (await storage.getProfileOf(userId))!;
      /** Multiplayer games one after the other, by the place taken in each. */
      const play = async (places: readonly number[], more: { readonly userId?: string; readonly mode?: "sp" | "mp"; readonly from?: number } = {}) => {
        const { userId = "user-1", mode = "mp", from = 0 } = more;
        for (const [at, placement] of places.entries()) {
          if (mode === "mp") await storage.recordUserMatchOutcome(String(from + at), userId, placement <= 2 ? "win" : "lose", from + at);
          await storage.recordGameResult({
            id: `${mode}:${from + at}:${userId}`,
            userId,
            mode,
            ...(mode === "sp" ? { difficulty: "epic" as const } : {}),
            placement,
            roundCount: 1,
            bidMet: 1,
            bidExceeded: 0,
            bidMissed: 0,
            completedAt: from + at
          });
        }
      };

      beforeEach(async () => {
        await storage.createUser(makeUser({ avatar: "avatar-07", updatedAt: 4242 }));
        await storage.createUser(makeUser({ id: "user-2", username: "Otrs", usernameNorm: "otrs" }));
      });

      it("is there for every account, found by its public key and by nothing else", async () => {
        const { publicKey } = (await storage.getUserById("user-1"))!;
        const profile = { userId: "user-1", username: "Rihards", avatar: "avatar-07", avatarVersion: 4242, ...NEW };
        expect(await storage.getProfileByKey(publicKey)).toEqual(profile);
        expect(await storage.getProfileOf("user-1")).toEqual(profile);

        expect(await storage.getProfileByKey("user-1" as typeof publicKey)).toBeUndefined();
        expect(await storage.getProfileOf(publicKey)).toBeUndefined();
      });

      it("keeps one choice for each account, the last, however often it is sent", async () => {
        const choice = { publicStats: false, showcase: ["trophy.win-streak", "trophy.vault-master"] };
        await storage.putProfileChoice("user-1", choice);
        await storage.putProfileChoice("user-1", choice);
        expect(await facts()).toMatchObject(choice);
        expect(await facts("user-2")).toMatchObject({ publicStats: true, showcase: null });
        for (const showcase of [[], null]) {
          await storage.putProfileChoice("user-1", { publicStats: true, showcase });
          expect(await facts()).toMatchObject({ publicStats: true, showcase });
        }
      });

      it("a row that names no trophies has none chosen", async () => {
        await query("INSERT INTO user_profile (user_id, public_stats) VALUES ('user-1', false) RETURNING user_id");
        expect(await facts()).toMatchObject({ publicStats: false, showcase: null });
      });

      it("goes with the account when it is deleted", async () => {
        const { publicKey } = (await storage.getUserById("user-1"))!;
        await storage.putProfileChoice("user-1", { publicStats: false, showcase: null });
        await storage.putProfileChoice("user-2", { publicStats: false, showcase: [] });
        expect(await storage.hardDeleteUser("user-1")).toBe("deleted");
        expect(await storage.getProfileByKey(publicKey)).toBeUndefined();
        expect(await query("SELECT user_id FROM user_profile")).toEqual([{ user_id: "user-2" }]);
      });

      it("counts multiplayer and Classic games", async () => {
        await storage.recordUserMatchOutcome("m1", "user-1", "win", 1);
        await storage.recordUserMatchOutcome("m2", "user-1", "lose", 2);
        await storage.recordUserMatchOutcome("m1", "user-2", "lose", 1);
        await query(
          `INSERT INTO classic_user_stats (user_id, games, place1, place2, rated_games, rated_wins, last_rated_win_at, updated_at)
           VALUES ('user-1', 9, 7, 2, 5, 4, 1, 1) RETURNING user_id`
        );
        expect(await facts()).toMatchObject({ games: 2, wins: 1, classicWins: 7, ratedClassicWins: 4 });
        expect(await facts("user-2")).toMatchObject({ games: 1, wins: 0, classicWins: 0, ratedClassicWins: 0 });
      });

      it("finds the longest run of multiplayer wins, wherever it is; a second place ends it", async () => {
        await play([1, 1, 2, 1, 1, 1, 4, 1]);
        await play([1, 1, 1, 1, 1], { mode: "sp", from: 100 });
        await play([1, 1, 1, 1], { userId: "user-2", from: 200 });
        expect((await facts()).longestWinRun).toBe(3);
        await play([1, 1, 1, 1], { from: 8 });
        expect((await facts()).longestWinRun).toBe(5);
        expect((await facts("user-2")).longestWinRun).toBe(4);
      });

      it("counts a cup's first place once the cup is settled", async () => {
        await query(
          `INSERT INTO cups (id, game, local_start, tz, starts_at, state, entry_fee, guarantee, seed, seed_commit)
           VALUES ('c1', 'domino_poker', 'x', 'UTC', 1, 'finished', 1, 0, 's', 'c'), ('c2', 'domino_poker', 'x', 'UTC', 2, 'paid', 1, 0, 's', 'c')
           RETURNING id`
        );
        await query(
          `INSERT INTO cup_entries (cup_id, user_id, attempt, state, final_place)
           VALUES ('c1', 'user-1', 1, 'finalist', 1), ('c2', 'user-1', 1, 'finalist', 2), ('c2', 'user-2', 1, 'finalist', 1)
           RETURNING user_id`
        );
        expect((await facts()).cupsWon).toBe(0);
        expect((await facts("user-2")).cupsWon).toBe(1);
        await query("UPDATE cups SET state = 'paid' WHERE id = 'c1' RETURNING id");
        expect((await facts()).cupsWon).toBe(1);
      });

      it("tells a patron of a cup by what is in its fund: the badge until it is paid, the reward from then on, and neither of a cup that was cancelled", async () => {
        const told = async (userId = "user-1") => [(await facts(userId)).patron, await storage.isClubPatron(userId)];
        await query(
          `INSERT INTO cups (id, game, local_start, tz, starts_at, state, entry_fee, guarantee, seed, seed_commit, stage_idx, cancel_reason)
           VALUES ('c1', 'poker', 'x', 'UTC', 1, 'registration', 1, 0, NULL, NULL, NULL, NULL) RETURNING id`
        );
        const seen = async (donation: string, cups: readonly string[]) => {
          await query(`UPDATE cup_donations SET state = '${donation}' RETURNING id`);
          const at: Record<string, unknown> = {};
          for (const state of cups) {
            const [seed, stage, reason] = [state === "registration" ? "NULL" : "'s'", state === "running" ? "0" : "NULL", state === "cancelled" || state === "refunded" ? "'admin'" : "NULL"];
            await query(`UPDATE cups SET state = '${state}', seed = ${seed}, seed_commit = ${seed}, stage_idx = ${stage}, cancel_reason = ${reason} WHERE id = 'c1' RETURNING id`);
            at[state] = await told();
          }
          return at;
        };
        await query(
          `INSERT INTO cup_donations (user_id, id, cup_id, display_name, amount, state, created_at)
           VALUES ('user-1', 'd1', 'c1', 'x', 50000, 'pending', 1), ('user-1', 'd2', 'c1', 'x', 50000, 'pending', 2) RETURNING id`
        );
        const nothing = [false, false];
        const states = ["registration", "check_in", "running", "finished", "paid", "cancelled", "refunded"];
        const none = Object.fromEntries(states.map((state) => [state, nothing]));
        expect(await seen("pending", states)).toEqual(none);
        expect(await seen("refunded", states)).toEqual(none);
        expect(await seen("confirmed", states)).toEqual({
          registration: [true, false],
          check_in: [true, false],
          running: [true, false],
          finished: [true, false],
          paid: [false, true],
          cancelled: nothing,
          refunded: nothing
        });
        expect(await told("user-2")).toEqual(nothing);
      });
    });

    describe("SP reward tokens (survive a restart)", () => {
      beforeEach(async () => {
        expect(await storage.createUser(makeUser())).toBe("created");
        expect(
          await storage.createUser(
            makeUser({ id: "user-2", username: "Otrs", usernameNorm: "otrs" })
          )
        ).toBe("created");
      });

      const record = (token: string, userId: string, issuedAt: number): SpTokenRecord => ({
        token,
        userId,
        difficulty: "hard",
        roundCount: 7,
        issuedAt
      });

      it("finds a stored token without consuming it, variant included", async () => {
        const weekly: SpTokenRecord = { ...record("tok-A", "user-1", 500), variant: "weekly_bosses" };
        await storage.putSpToken(weekly);
        await storage.putSpToken(record("tok-B", "user-1", 600));

        expect(await storage.findSpToken("tok-A")).toEqual(weekly);
        expect(await storage.findSpToken("tok-A")).toEqual(weekly);
        expect(await storage.findSpToken("tok-B")).toEqual(record("tok-B", "user-1", 600));
        expect(await storage.findSpToken("missing")).toBeUndefined();
      });

      it("takes a token exactly once, and only for its owner", async () => {
        await storage.putSpToken(record("tok-A", "user-1", 500));

        expect(await storage.takeSpToken("tok-A", "user-2")).toBeUndefined();
        expect(await storage.findSpToken("tok-A")).toBeDefined();

        const [first, second] = await Promise.all([
          storage.takeSpToken("tok-A", "user-1"),
          storage.takeSpToken("tok-A", "user-1")
        ]);
        expect([first, second].filter((taken) => taken !== undefined)).toEqual([
          record("tok-A", "user-1", 500)
        ]);
        expect(await storage.findSpToken("tok-A")).toBeUndefined();
      });

      it("lists one user's tokens oldest first", async () => {
        await storage.putSpToken(record("tok-new", "user-1", 700));
        await storage.putSpToken(record("tok-old", "user-1", 500));
        await storage.putSpToken(record("tok-other", "user-2", 100));

        expect((await storage.listSpTokens("user-1")).map((entry) => entry.token)).toEqual([
          "tok-old",
          "tok-new"
        ]);
      });

      it("deletes tokens issued at or before a cutoff", async () => {
        await storage.putSpToken(record("tok-1", "user-1", 500));
        await storage.putSpToken(record("tok-2", "user-1", 600));
        await storage.putSpToken(record("tok-3", "user-2", 601));

        await storage.deleteSpTokensIssuedUpTo(600);

        expect(await storage.findSpToken("tok-1")).toBeUndefined();
        expect(await storage.findSpToken("tok-2")).toBeUndefined();
        expect(await storage.findSpToken("tok-3")).toBeDefined();
      });
    });

    describe("paid entry holds (escrow that survives a restart)", () => {
      beforeEach(async () => {
        expect(await storage.createUser(makeUser())).toBe("created");
        expect(
          await storage.createUser(
            makeUser({ id: "user-2", username: "Otrs", usernameNorm: "otrs" })
          )
        ).toBe("created");
      });

      const fee = (entryId: string, userId: string) => ({ id: `fee-${entryId}-${userId}`, userId, delta: -100, reason: "mp_entry" as const, ref: entryId, minBalance: 0, now: 500 });
      const give = (userId: string, delta: number, ref: string) => storage.applyLedger({ id: `gift-${ref}`, userId, delta, reason: "signup", ref, now: 400 });

      /** An account that had just enough for the fee has paid it. */
      const hold = async (entryId: string, userId: string, roomId: string): Promise<void> => {
        await give(userId, 100, entryId);
        expect(await storage.takeEntryFee(fee(entryId, userId), roomId)).toEqual({ ok: true, applied: true, balance: 0 });
      };

      it("starts with no holds", async () => {
        expect(await storage.listEntryHolds()).toEqual([]);
      });

      it("keeps a held entry until it is released", async () => {
        await hold("entry-A", "user-1", "room-1");

        expect(await storage.listEntryHolds()).toEqual([
          { entryId: "entry-A", userId: "user-1", roomId: "room-1", fee: 100, createdAt: 500 }
        ]);

        await storage.releaseEntryHold("entry-A");
        expect(await storage.listEntryHolds()).toEqual([]);
      });

      it("takes and holds the same fee only once (idempotent)", async () => {
        await give("user-1", 250, "start");
        expect(await storage.takeEntryFee(fee("entry-A", "user-1"), "room-1")).toEqual({ ok: true, applied: true, balance: 150 });

        expect(await storage.takeEntryFee({ ...fee("entry-A", "user-1"), id: "again", now: 900 }, "room-2")).toEqual({ ok: true, applied: false, balance: 150 });

        expect(await storage.listEntryHolds()).toEqual([
          { entryId: "entry-A", userId: "user-1", roomId: "room-1", fee: 100, createdAt: 500 }
        ]);
      });

      it("holds nothing where the coins do not cover the fee", async () => {
        await give("user-1", 99, "start");

        expect(await storage.takeEntryFee(fee("entry-A", "user-1"), "room-1")).toEqual({ ok: false, reason: "insufficient" });

        expect(await storage.getBalance("user-1")).toBe(99);
        expect(await storage.listLedgerRefs("user-1", "mp_entry")).toEqual([]);
        expect(await storage.listEntryHolds()).toEqual([]);
      });

      it("takes nothing where the hold can not be written", async () => {
        await hold("entry-A", "user-1", "room-1");
        await give("user-2", 100, "start");

        // There is one hold for each entry, and this one is another's.
        await expect(storage.takeEntryFee(fee("entry-A", "user-2"), "room-1")).rejects.toThrow();

        expect(await storage.getBalance("user-2")).toBe(100);
        expect(await storage.listLedgerRefs("user-2", "mp_entry")).toEqual([]);
        expect((await storage.listEntryHolds()).map((entry) => entry.userId)).toEqual(["user-1"]);
      });

      it("releases every hold of one room and leaves other rooms alone", async () => {
        await hold("entry-A", "user-1", "room-1");
        await hold("entry-B", "user-2", "room-1");
        await hold("entry-C", "user-2", "room-2");

        await storage.releaseRoomEntryHolds("room-1");

        expect((await storage.listEntryHolds()).map((entry) => entry.entryId)).toEqual(["entry-C"]);
      });

      const share = (userId: string, amount: number, id = `pay-${userId}`) => ({
        id,
        userId,
        delta: amount,
        reason: "mp_payout" as const,
        ref: "room-1",
        now: 600
      });

      it("settles a room: its holds go and its shares are paid together, once", async () => {
        await hold("entry-A", "user-1", "room-1");
        await hold("entry-B", "user-2", "room-1");
        await hold("entry-C", "user-2", "room-2");

        const people = ["user-2", "user-1"];
        expect(await storage.settleRoomHolds("room-1", people, () => [share("user-2", 140), share("user-1", 60)])).toEqual([
          { userId: "user-2", amount: 140, balance: 140 },
          { userId: "user-1", amount: 60, balance: 60 }
        ]);

        expect((await storage.listEntryHolds()).map((entry) => entry.entryId)).toEqual(["entry-C"]);
        expect(await storage.getBalance("user-1")).toBe(60);

        expect(await storage.settleRoomHolds("room-1", people, () => [share("user-2", 140, "again")])).toEqual([{ userId: "user-2", amount: 140, balance: 140 }]);
      });

      it("a pot is divided among those whose account is still there, in the order they were named in", async () => {
        await storage.createUser(makeUser({ id: "user-3", username: "Trešais", usernameNorm: "trešais" }));
        await hold("entry-A", "user-1", "room-1");
        await hold("entry-B", "user-2", "room-1");
        await hold("entry-C", "user-3", "room-1");
        await storage.hardDeleteUser("user-2");
        const asked: (readonly string[])[] = [];

        const paid = await storage.settleRoomHolds("room-1", ["user-3", "user-2", "user-1"], (there) => {
          asked.push(there);
          return there.map((userId) => share(userId, 150));
        });

        expect(asked).toEqual([["user-3", "user-1"]]);
        expect(paid.map(({ userId, balance }) => [userId, balance])).toEqual([["user-3", 150], ["user-1", 150]]);
        expect(await storage.listEntryHolds()).toEqual([]);
      });

      it("a settlement that fails half way pays nobody and keeps every hold", async () => {
        await hold("entry-A", "user-1", "room-1");

        await expect(storage.settleRoomHolds("room-1", ["user-1"], () => [share("user-1", 60), share("user-9", 40)])).rejects.toThrow();

        expect(await storage.getBalance("user-1")).toBe(0);
        expect((await storage.listEntryHolds()).map((entry) => entry.entryId)).toEqual(["entry-A"]);
      });

      it("refunds a hold with its row, and nothing where the hold is gone", async () => {
        await hold("entry-A", "user-1", "room-1");
        const refund = (id: string) => ({ id, userId: "user-1", delta: 100, reason: "mp_refund" as const, ref: "entry-A", now: 600 });

        expect(await storage.refundEntryHold(refund("r1"))).toBe(100);
        expect(await storage.listEntryHolds()).toEqual([]);
        expect(await storage.refundEntryHold(refund("r2"))).toBeUndefined();
        expect(await storage.getBalance("user-1")).toBe(100);
      });

      it("a hold whose fee was already refunded only goes: the fee is not paid twice", async () => {
        await hold("entry-A", "user-1", "room-1");
        const refund = { id: "r1", userId: "user-1", delta: 100, reason: "mp_refund" as const, ref: "entry-A", now: 600 };
        await storage.applyLedger(refund);

        expect(await storage.refundEntryHold({ ...refund, id: "r2" })).toBe(100);

        expect(await storage.getBalance("user-1")).toBe(100);
        expect(await storage.listEntryHolds()).toEqual([]);
      });

      it("treats releasing an unknown entry or room as a no-op", async () => {
        await storage.releaseEntryHold("missing");
        await storage.releaseRoomEntryHolds("missing");
        expect(await storage.listEntryHolds()).toEqual([]);
      });
    });

    describe("slot spins (single-transaction bet + payout, idempotent)", () => {
      /** Ērtības apvalks: fiksēts režģis/laiks, tikai mainīgie parametri atklāti. */
      const settle = (
        overrides: Partial<Parameters<ContractStorage["settleSlotSpin"]>[0]> = {}
      ): Promise<Awaited<ReturnType<ContractStorage["settleSlotSpin"]>>> =>
        storage.settleSlotSpin({
          spinId: "spin-1",
          userId: "user-1",
          lineBet: 20,
          totalBet: 220,
          payout: 0,
          gridJson: '["WILD"]',
          winsJson: "[]",
          mathVersion: "domino-slots-math-v3",
          betLedgerId: "lb-1",
          payoutLedgerId: "lp-1",
          now: 1000,
          ...overrides
        });

      beforeEach(async () => {
        expect(await storage.createUser(makeUser())).toBe("created");
        await storage.applyLedger({
          id: "seed",
          userId: "user-1",
          delta: 5000,
          reason: "signup",
          ref: "user-1",
          now: 1
        });
      });

      it("debits the bet and credits the payout in one settlement", async () => {
        const result = await settle({ payout: 500 });
        expect(result).toMatchObject({ ok: true, applied: true, balance: 5000 - 220 + 500 });
        expect(await storage.getBalance("user-1")).toBe(5280);
        // Abas kustības ir atsevišķas ledger rindas ar `ref = spinId`.
        expect(await storage.listLedgerRefs("user-1", "slot_bet")).toEqual(["spin-1"]);
        expect(await storage.listLedgerRefs("user-1", "slot_payout")).toEqual(["spin-1"]);
      });

      it("writes no payout ledger row for a losing spin (delta <> 0 CHECK)", async () => {
        const result = await settle({ payout: 0 });
        expect(result).toMatchObject({ ok: true, applied: true, balance: 4780 });
        expect(await storage.listLedgerRefs("user-1", "slot_bet")).toEqual(["spin-1"]);
        expect(await storage.listLedgerRefs("user-1", "slot_payout")).toEqual([]);
        // Grieziens joprojām ir ierakstīts — zaudējums ir auditējams.
        expect(await storage.getSlotSpin("user-1", "spin-1")).toMatchObject({ payout: 0 });
      });

      it("replays the recorded spin instead of settling again", async () => {
        const first = await settle({ payout: 500, gridJson: '["FIRST"]' });
        expect(first).toMatchObject({ ok: true, applied: true, balance: 5280 });
        // Tas pats spinId ar CITU režģi: naudai nav jākustas, un atgriežas PIRMAIS režģis.
        const replay = await settle({
          payout: 999999,
          gridJson: '["SECOND"]',
          betLedgerId: "lb-2",
          payoutLedgerId: "lp-2",
          now: 2000
        });
        expect(replay).toMatchObject({ ok: true, applied: false, balance: 5280 });
        if (!replay.ok) throw new Error("unreachable");
        expect(replay.spin.gridJson).toBe('["FIRST"]');
        expect(replay.spin.payout).toBe(500);
        expect(replay.spin.createdAt).toBe(1000);
        expect(await storage.getBalance("user-1")).toBe(5280);
      });

      it("rejects a bet larger than the balance and writes nothing at all", async () => {
        const result = await settle({ totalBet: 99999, payout: 500 });
        expect(result).toEqual({ ok: false, reason: "insufficient", balance: 5000 });
        expect(await storage.getBalance("user-1")).toBe(5000);
        // Kritiski: neviena daļēja rinda — ne audits, ne likme, ne izmaksa.
        expect(await storage.getSlotSpin("user-1", "spin-1")).toBeUndefined();
        expect(await storage.listLedgerRefs("user-1", "slot_bet")).toEqual([]);
        expect(await storage.listLedgerRefs("user-1", "slot_payout")).toEqual([]);
      });

      it("allows a spin that spends the balance down to exactly zero", async () => {
        const result = await settle({ totalBet: 5000, payout: 0 });
        expect(result).toMatchObject({ ok: true, applied: true, balance: 0 });
        expect(await storage.getBalance("user-1")).toBe(0);
      });

      it("scopes the spin id per user so one account cannot read another's spin", async () => {
        expect(
          await storage.createUser(
            makeUser({ id: "user-2", username: "Second", usernameNorm: "second" })
          )
        ).toBe("created");
        await storage.applyLedger({
          id: "seed-2",
          userId: "user-2",
          delta: 5000,
          reason: "signup",
          ref: "user-2",
          now: 1
        });
        await settle({ payout: 500, gridJson: '["USER1"]' });
        // Tas pats spinId, cits lietotājs → JAUNS grieziens, ne user-1 ieraksts.
        const other = await settle({
          userId: "user-2",
          payout: 0,
          gridJson: '["USER2"]',
          betLedgerId: "lb-u2",
          payoutLedgerId: "lp-u2"
        });
        expect(other).toMatchObject({ ok: true, applied: true, balance: 4780 });
        if (!other.ok) throw new Error("unreachable");
        expect(other.spin.gridJson).toBe('["USER2"]');
        expect(await storage.getSlotSpin("user-1", "spin-1")).toMatchObject({
          gridJson: '["USER1"]'
        });
      });

      it("returns undefined for an unknown spin", async () => {
        expect(await storage.getSlotSpin("user-1", "nope")).toBeUndefined();
      });

      it("rolls back the audit row and the bet when the payout insert fails", async () => {
        // ŠIS ir viss Fāzes 2 iemesls: likme, izmaksa un audits ir VIENĀ transakcijā,
        // tāpēc kļūme PĒC pirmajiem diviem ierakstiem nedrīkst atstāt paņemtu likmi.
        // Kļūmi izraisām, aizņemot `payoutLedgerId` (coin_ledger.id ir PK) — izmaksas
        // INSERT tad krīt ar PK pārkāpumu, kad audits un likme jau ir ierakstīti.
        await storage.applyLedger({
          id: "collide",
          userId: "user-1",
          delta: 10,
          reason: "admin_adjust",
          ref: "unrelated",
          now: 1
        });
        const balanceBefore = await storage.getBalance("user-1");

        await expect(settle({ payout: 500, payoutLedgerId: "collide" })).rejects.toThrow();

        expect(await storage.getBalance("user-1")).toBe(balanceBefore);
        expect(await storage.getSlotSpin("user-1", "spin-1")).toBeUndefined();
        expect(await storage.listLedgerRefs("user-1", "slot_bet")).toEqual([]);
        expect(await storage.listLedgerRefs("user-1", "slot_payout")).toEqual([]);
        // Glabātuve paliek lietojama pēc atritināšanas (transakcija tika korekti aizvērta).
        const retry = await settle({ payout: 500, payoutLedgerId: "lp-retry" });
        expect(retry).toMatchObject({ ok: true, applied: true });
      });

      it("keeps concurrent settlements of one spinId to a single applied winner", async () => {
        // Katrs pretendents piedāvā CITU režģi; tikai viens drīkst tikt piemērots, un
        // visiem pārējiem jāatgriež tieši tas pats ierakstītais iznākums.
        const attempts = await Promise.all(
          Array.from({ length: 8 }, (_unused, i) =>
            settle({
              payout: 500,
              gridJson: `["G${i}"]`,
              betLedgerId: `lb-${i}`,
              payoutLedgerId: `lp-${i}`
            })
          )
        );
        const applied = attempts.filter((r) => r.ok && r.applied);
        expect(applied).toHaveLength(1);
        const grids = new Set(attempts.map((r) => (r.ok ? r.spin.gridJson : "rejected")));
        expect(grids.size).toBe(1);
        expect(await storage.getBalance("user-1")).toBe(5280);
      });
    });

    describe("admin player writes (account, stats, credentials)", () => {
      beforeEach(async () => {
        expect(
          await storage.createUser(
            makeUser({ email: "old@example.com", emailNorm: "old@example.com" })
          )
        ).toBe("created");
      });

      it("updates account fields (display name, email, avatar) atomically", async () => {
        const result = await storage.adminUpdateAccount("user-1", {
          username: "NewName",
          usernameNorm: "newname",
          email: "new@example.com",
          emailNorm: "new@example.com",
          avatar: "avatar-3",
          updatedAt: 2000
        });
        expect(result).toBe("updated");
        const user = await storage.getUserById("user-1");
        expect(user?.username).toBe("NewName");
        expect(user?.email).toBe("new@example.com");
        expect(user?.avatar).toBe("avatar-3");
      });

      it("deletes the orphan custom avatar blob when admin switches to a preset", async () => {
        await storage.setUserAvatar({
          userId: "user-1",
          contentType: "image/png",
          bytes: new Uint8Array([1, 2, 3]),
          updatedAt: 1500
        });
        expect(await storage.getUserAvatar("user-1")).toBeDefined();
        // Admin pārslēdz uz preset → blob jādzēš (citādi hasCustomAvatar paliek true).
        await storage.adminUpdateAccount("user-1", {
          username: "Rihards",
          usernameNorm: "rihards",
          email: undefined,
          emailNorm: undefined,
          avatar: "avatar-5",
          updatedAt: 2500
        });
        expect(await storage.getUserAvatar("user-1")).toBeUndefined();
      });

      it("keeps the custom avatar blob when admin update leaves avatar = 'custom'", async () => {
        await storage.setUserAvatar({
          userId: "user-1",
          contentType: "image/png",
          bytes: new Uint8Array([9, 9]),
          updatedAt: 1500
        });
        await storage.adminUpdateAccount("user-1", {
          username: "Renamed",
          usernameNorm: "renamed",
          email: undefined,
          emailNorm: undefined,
          avatar: "custom",
          updatedAt: 2500
        });
        expect(await storage.getUserAvatar("user-1")).toBeDefined();
      });

      it("reports conflict when the new username collides with another account", async () => {
        await storage.createUser(
          makeUser({ id: "user-2", username: "Taken", usernameNorm: "taken" })
        );
        const result = await storage.adminUpdateAccount("user-1", {
          username: "Taken",
          usernameNorm: "taken",
          email: "old@example.com",
          emailNorm: "old@example.com",
          avatar: "default",
          updatedAt: 2000
        });
        expect(result).toBe("conflict");
      });

      it("reports not_found for an unknown account", async () => {
        const result = await storage.adminUpdateAccount("ghost", {
          username: "X",
          usernameNorm: "x",
          email: undefined,
          emailNorm: undefined,
          avatar: "default",
          updatedAt: 2000
        });
        expect(result).toBe("not_found");
      });

      it("sets the user_stats aggregate (overwrite, not increment) and upserts when missing", async () => {
        await storage.adminSetUserStats("user-1", { gamesPlayed: 5, wins: 3, losses: 2 }, 1000);
        expect(await storage.getUserStats("user-1")).toMatchObject({
          gamesPlayed: 5,
          wins: 3,
          losses: 2
        });
        // Otrā korekcija PĀRRAKSTA (NE inkrements).
        await storage.adminSetUserStats("user-1", { gamesPlayed: 10, wins: 7, losses: 3 }, 2000);
        expect(await storage.getUserStats("user-1")).toMatchObject({
          gamesPlayed: 10,
          wins: 7,
          losses: 3
        });
      });

      it("invalidates credentials: changes the password hash and revokes all auth tokens", async () => {
        await storage.createAuthToken({
          tokenHash: hex("t"),
          userId: "user-1",
          createdAt: 100,
          lastUsedAt: 100,
          expiresAt: 9_000_000
        }, "scrypt$fake");
        await storage.adminInvalidateCredentials("user-1", "scrypt$brand-new", 3000);
        const user = await storage.getUserById("user-1");
        expect(user?.passwordHash).toBe("scrypt$brand-new");
        // Visas sesijas atsauktas (piespiedu izlogošana).
        expect(await storage.getAuthToken(hex("t"))).toBeUndefined();
      });
    });

    describe("bans (Phase 3.1)", () => {
      beforeEach(async () => {
        expect(await storage.createUser(makeUser())).toBe("created");
      });

      function banRecord(over: Partial<Parameters<ContractStorage["createBan"]>[0]> = {}) {
        return {
          id: "ban-1",
          userId: "user-1",
          ip: undefined,
          reason: "cheating",
          kind: "permanent" as const,
          durationLabel: "Permanent",
          expiresAt: undefined,
          createdAt: 1000,
          revokedAt: undefined,
          createdBy: "admin",
          ...over
        };
      }

      it("creates and reads a ban back by id", async () => {
        await storage.createBan(banRecord());
        const ban = await storage.getBanById("ban-1");
        expect(ban).toMatchObject({ id: "ban-1", userId: "user-1", kind: "permanent", reason: "cheating" });
      });

      it("finds an active permanent user ban and stops finding it after revoke", async () => {
        await storage.createBan(banRecord());
        expect(await storage.findActiveUserBan("user-1", 5000)).toMatchObject({ id: "ban-1" });
        // Atsaukšana → vairs nav aktīvs; idempotents (otrā revoke → false).
        expect(await storage.revokeBan("ban-1", 6000)).toBe(true);
        expect(await storage.revokeBan("ban-1", 7000)).toBe(false);
        expect(await storage.findActiveUserBan("user-1", 8000)).toBeUndefined();
      });

      it("treats a temporary ban as active only before expiry", async () => {
        await storage.createBan(
          banRecord({ id: "ban-t", kind: "temporary", durationLabel: "7 days", expiresAt: 10_000 })
        );
        expect(await storage.findActiveUserBan("user-1", 9_999)).toMatchObject({ id: "ban-t" });
        // Tieši pēc beigām → vairs nav aktīvs (auto-beidzas, owner D1 lēmums).
        expect(await storage.findActiveUserBan("user-1", 10_001)).toBeUndefined();
        // Revoke uz JAU-beigušos banu → false (not_active; tikai aktīvus var atsaukt — Codex).
        expect(await storage.revokeBan("ban-t", 10_002)).toBe(false);
      });

      it("finds an active ip ban (user_id NULL)", async () => {
        await storage.createBan(
          banRecord({ id: "ban-ip", userId: undefined, ip: "9.9.9.9" })
        );
        expect(await storage.findActiveIpBan("9.9.9.9", 5000)).toMatchObject({ id: "ban-ip", ip: "9.9.9.9" });
        expect(await storage.findActiveIpBan("1.2.3.4", 5000)).toBeUndefined();
      });

      it("finds, lists and lifts a ban kept in another spelling, as earlier releases wrote it", async () => {
        await storage.createBan(banRecord({ id: "ban-long", userId: undefined, ip: "2001:0DB8:0:0:0:0:0:AB" }));
        await storage.createBan(banRecord({ id: "ban-mapped", userId: undefined, ip: "::ffff:9.9.9.9" }));
        expect(await storage.findActiveIpBan("2001:db8::ab", 5000)).toMatchObject({ id: "ban-long", ip: "2001:db8::ab" });
        expect(await storage.findActiveIpBan("9.9.9.9", 5000)).toMatchObject({ id: "ban-mapped", ip: "9.9.9.9" });
        expect(await storage.findActiveIpBan("2001:db8::ac", 5000)).toBeUndefined();
        expect((await storage.listBans(10, 0)).map(({ ip }) => ip).sort()).toEqual(["2001:db8::ab", "9.9.9.9"]);

        expect(await storage.revokeBan("ban-long", 6000)).toBe(true);
        expect(await storage.findActiveIpBan("2001:db8::ab", 7000)).toBeUndefined();
      });

      it("finds the newest of two bans of one address, and never one that has ended", async () => {
        await storage.createBan(banRecord({ id: "older", userId: undefined, ip: "2001:db8::ab", createdAt: 1000 }));
        await storage.createBan(banRecord({ id: "newer", userId: undefined, ip: "2001:DB8::AB", createdAt: 2000, kind: "temporary", expiresAt: 5000 }));
        expect(await storage.findActiveIpBan("2001:db8::ab", 4999)).toMatchObject({ id: "newer" });
        expect(await storage.findActiveIpBan("2001:db8::ab", 5001)).toMatchObject({ id: "older" });
      });

      it("lists bans newest-first incl. revoked", async () => {
        await storage.createBan(banRecord({ id: "b1", createdAt: 1000 }));
        await storage.createBan(banRecord({ id: "b2", createdAt: 3000, userId: undefined, ip: "8.8.8.8" }));
        const bans = await storage.listBans(10, 0);
        expect(bans.map((b) => b.id)).toEqual(["b2", "b1"]);
        const player = await storage.getUserById("user-1");
        expect(bans.map((b) => b.username), "an address has no name").toEqual([undefined, player!.username]);
      });

      it("gives each ban on exactly one page, also when all were made at the same moment", async () => {
        const ids = ["b3", "b1", "b5", "b2", "b4"];
        for (const id of ids) await storage.createBan(banRecord({ id, userId: undefined, ip: `10.0.0.${id.slice(1)}`, createdAt: 1000 }));
        const pages = [await storage.listBans(2, 0), await storage.listBans(2, 2), await storage.listBans(2, 4)];
        expect(pages.map((page) => page.map(({ id }) => id))).toEqual([["b5", "b4"], ["b3", "b2"], ["b1"]]);
      });

      it("deletes all of a user's auth tokens (ban → forced HTTP logout)", async () => {
        await storage.createAuthToken({
          tokenHash: hex("a"), userId: "user-1", createdAt: 1, lastUsedAt: 1, expiresAt: 9_000_000
        }, "scrypt$fake");
        await storage.createAuthToken({
          tokenHash: hex("b"), userId: "user-1", createdAt: 1, lastUsedAt: 1, expiresAt: 9_000_000
        }, "scrypt$fake");
        await storage.deleteUserAuthTokens("user-1");
        expect(await storage.getAuthToken(hex("a"))).toBeUndefined();
        expect(await storage.getAuthToken(hex("b"))).toBeUndefined();
      });
    });

    describe("analytics + governance (Phase 4)", () => {
      it("computes overview aggregates over users / logins / coins", async () => {
        await storage.createUser(makeUser({ id: "u-old", username: "Old", usernameNorm: "old", createdAt: 1000 }));
        await storage.createUser(makeUser({ id: "u-new", username: "New", usernameNorm: "new", createdAt: 50_000 }));
        await storage.appendLoginAttempt({
          id: "la-1", userId: "u-new", usernameTried: "New", source: "password", success: true, createdAt: 50_000
        });
        await storage.appendLoginAttempt({
          id: "la-2", userId: "u-new", usernameTried: "New", source: "password", success: true, createdAt: 50_001
        });
        await storage.applyLedger({ id: "c1", userId: "u-old", delta: 5000, reason: "signup", ref: "u-old", now: 1 });
        expect(await storage.countUsers()).toBe(2);
        expect(await storage.countNewUsers(40_000)).toBe(1); // tikai u-new
        // Atšķirīgi aktīvie konti (2 login no u-new → 1 atšķirīgs lietotājs).
        expect(await storage.countActiveUsers(40_000)).toBe(1);
        expect(await storage.sumCoins()).toEqual({ purses: 5000, banks: 0 });
        expect(await storage.countActiveBans(99_999)).toBe(0);
        const regs = await storage.dailyRegistrations(0);
        expect(regs.reduce((a, b) => a + b.count, 0)).toBe(2);
      });

      it("segments: new / inactive / suspicious", async () => {
        await storage.createUser(makeUser({ id: "u-1", username: "Fresh", usernameNorm: "fresh", createdAt: 90_000 }));
        await storage.createUser(makeUser({ id: "u-2", username: "Ghost", usernameNorm: "ghost", createdAt: 1000 }));
        // u-2 daudz neveiksmīgu login → aizdomīgs; u-2 nav veiksmīga login → neaktīvs.
        for (let i = 0; i < 6; i += 1) {
          await storage.appendLoginAttempt({
            id: `f-${i}`, userId: "u-2", usernameTried: "Ghost", source: "password", success: false, createdAt: 80_000 + i
          });
        }
        expect((await storage.listNewPlayers(50_000, 10)).map((p) => p.id)).toContain("u-1");
        expect((await storage.listInactivePlayers(50_000, 10)).map((p) => p.id)).toEqual(
          expect.arrayContaining(["u-1", "u-2"])
        );
        const susp = await storage.listSuspiciousPlayers(50_000, 5, 10);
        expect(susp.find((p) => p.id === "u-2")?.failedAttempts).toBe(6);
      });

      it("geo/platform segments: distinct (user,ip) + (user,ua) pairs for successful logins only", async () => {
        await storage.createUser(makeUser({ id: "u-a", username: "A", usernameNorm: "a", createdAt: 1000 }));
        await storage.createUser(makeUser({ id: "u-b", username: "B", usernameNorm: "b", createdAt: 1000 }));
        // u-a: 3 veiksmīgi login no 2 IP ar to pašu UA — DISTINCT dod 2 IP pārus + 1 UA pāri.
        await storage.appendLoginAttempt({ id: "g1", userId: "u-a", usernameTried: "A", ip: "8.8.8.8", userAgent: "M-UA", source: "password", success: true, createdAt: 50_000 });
        await storage.appendLoginAttempt({ id: "g2", userId: "u-a", usernameTried: "A", ip: "8.8.4.4", userAgent: "M-UA", source: "password", success: true, createdAt: 50_001 });
        await storage.appendLoginAttempt({ id: "g3", userId: "u-a", usernameTried: "A", ip: "8.8.8.8", userAgent: "M-UA", source: "password", success: true, createdAt: 50_002 });
        // u-b: viens veiksmīgs login BEZ UA (NULL spainis).
        await storage.appendLoginAttempt({ id: "g4", userId: "u-b", usernameTried: "B", ip: "1.1.1.1", source: "password", success: true, createdAt: 50_003 });
        // Neveiksmīgs login — NEDRĪKST parādīties.
        await storage.appendLoginAttempt({ id: "g5", userId: "u-b", usernameTried: "B", ip: "2.2.2.2", userAgent: "X", source: "password", success: false, createdAt: 50_004 });
        // Pirms loga — izslēgts.
        await storage.appendLoginAttempt({ id: "g6", userId: "u-a", usernameTried: "A", ip: "9.9.9.9", source: "password", success: true, createdAt: 40_000 });

        const ips = await storage.successfulLoginUserIps(50_000, 1000);
        expect(ips.map((r) => `${r.userId}|${r.ip}`).sort()).toEqual(["u-a|8.8.4.4", "u-a|8.8.8.8", "u-b|1.1.1.1"]);

        const uas = await storage.successfulLoginUserAgents(50_000, 1000);
        expect(uas.map((r) => `${r.userId}|${r.userAgent ?? "∅"}`).sort()).toEqual(["u-a|M-UA", "u-b|∅"]);
      });

      it("who registers was there that day, and signed in nowhere", async () => {
        await storage.createUser(makeUser({ createdAt: 50_000 }));
        const came = { userId: "user-1", usernameTried: "Rihards", ip: "8.8.8.8", userAgent: "M-UA", success: true };
        await storage.appendLoginAttempt({ ...came, id: "r1", source: "register", createdAt: 50_000 });
        expect(await storage.countActiveUsers(50_000)).toBe(1);
        expect(await storage.successfulLoginUserIps(50_000, 10)).toEqual([{ userId: "user-1", ip: "8.8.8.8" }]);
        expect(await storage.successfulLoginUserAgents(50_000, 10)).toEqual([{ userId: "user-1", userAgent: "M-UA" }]);
        expect(await storage.listInactivePlayers(50_000, 10)).toEqual([]);
        expect((await storage.searchPlayers("user-1", 10, 0)).map(({ lastLoginAt }) => lastLoginAt)).toEqual([50_000]);
        expect(await storage.dailyLogins(0), "the curve of the sign-ins").toEqual([]);
        await storage.appendLoginAttempt({ ...came, id: "p1", source: "password", createdAt: 60_000 });
        expect(await storage.dailyLogins(0)).toEqual([{ day: 0, count: 1 }]);
        expect((await storage.getPlayerLoginHistory("user-1", 10, 0)).map(({ source }) => source)).toEqual(["password", "register"]);
      });

      it("deleting the account takes the name, the address and the browser from its registration too", async () => {
        await storage.createUser(makeUser());
        await storage.appendLoginAttempt({ id: "r1", userId: "user-1", usernameTried: "Rihards", ip: "8.8.8.8", userAgent: "M-UA", source: "register", success: true, createdAt: 5 });
        expect(await storage.hardDeleteUser("user-1")).toBe("deleted");
        expect(await query("SELECT user_id, username_tried, ip, user_agent, source FROM login_attempts")).toEqual([
          { user_id: null, username_tried: "[deleted]", ip: null, user_agent: null, source: "register" }
        ]);
      });

      it("exports full per-user data (no limit) for ledger / logins / bans", async () => {
        await storage.createUser(makeUser());
        await storage.applyLedger({ id: "l1", userId: "user-1", delta: 5000, reason: "signup", ref: "user-1", now: 1 });
        await storage.applyLedger({ id: "l2", userId: "user-1", delta: -100, reason: "mp_entry", ref: "e1", now: 2 });
        await storage.appendLoginAttempt({
          id: "la", userId: "user-1", usernameTried: "Rihards", source: "password", success: true, createdAt: 5
        });
        await storage.createBan({
          id: "b", userId: "user-1", reason: "x", kind: "permanent", durationLabel: "Permanent", createdAt: 3, createdBy: "admin"
        });
        expect(await storage.exportUserLedger("user-1")).toHaveLength(2);
        expect(await storage.exportUserLoginHistory("user-1")).toHaveLength(1);
        expect(await storage.exportUserBans("user-1")).toHaveLength(1);
      });

      it("anonymizeUserInMatches removes userId+clientId (keeps replay fields, idempotent, others untouched)", async () => {
        await storage.createUser(makeUser());
        await storage.saveMatchStarted({
          matchId: "m-1",
          seed: "s",
          numberOfRounds: 7,
          players: [
            { seatIndex: 0, corePlayerId: "1", kind: "human", clientId: "c-1", displayId: "P-100", userId: "user-1" },
            { seatIndex: 1, corePlayerId: "2", kind: "human", clientId: "c-2", displayId: "P-200", userId: "other" }
          ],
          startedAt: 1000
        });
        expect(await storage.anonymizeUserInMatches("user-1")).toBe(1);
        const loaded = await storage.loadUnfinishedMatch("m-1");
        const seats = loaded!.match.players;
        const mine = seats.find((s) => s.corePlayerId === "1")!;
        // userId + clientId DZĒSTI (undefined, NE null) — replay lauki saglabāti.
        expect(mine.userId).toBeUndefined();
        expect(mine.clientId).toBeUndefined();
        expect(mine.displayId).toBe("P-100");
        expect(mine.seatIndex).toBe(0);
        // Cita spēlētāja sēdvieta NETIEK aiztikta.
        expect(seats.find((s) => s.corePlayerId === "2")!.userId).toBe("other");
        // Idempotents: atkārtots → 0.
        expect(await storage.anonymizeUserInMatches("user-1")).toBe(0);
      });

      it("anonymizeUserInMatches takes the name away too, and leaves everyone else's", async () => {
        const seat = { kind: "human" } as const;
        const players = [
          { ...seat, seatIndex: 0, corePlayerId: "1", displayId: "#00001", userId: "user-1", name: "Marta" },
          { ...seat, seatIndex: 1, corePlayerId: "2", displayId: "#00002", userId: "user-2", name: "Peteris" }
        ];
        await storage.saveMatchStarted(makeMatch({ players }));
        expect(await storage.anonymizeUserInMatches("user-1")).toBe(1);
        expect((await storage.loadUnfinishedMatch("room-1"))!.match.players).toEqual([{ ...seat, seatIndex: 0, corePlayerId: "1", displayId: "#00001" }, players[1]]);
      });

      it("hardDeleteUser cascades dependents but keeps login_attempts (user_id → NULL)", async () => {
        await storage.createUser(makeUser());
        await storage.applyLedger({ id: "l1", userId: "user-1", delta: 5000, reason: "signup", ref: "user-1", now: 1 });
        await storage.createBan({
          id: "b", userId: "user-1", reason: "x", kind: "permanent", durationLabel: "Permanent", createdAt: 1, createdBy: "admin"
        });
        await storage.appendLoginAttempt({
          id: "la", userId: "user-1", usernameTried: "Rihards", source: "password", success: true, createdAt: 5
        });
        expect(await storage.hardDeleteUser("user-1")).toBe("deleted");
        // Konts + FK CASCADE rindas pazudušas.
        expect(await storage.getUserById("user-1")).toBeUndefined();
        expect(await storage.getBalance("user-1")).toBe(0);
        expect(await storage.exportUserBans("user-1")).toEqual([]);
        // login_attempts rinda PALIEK (SET NULL): vairs nesaista uz user-1, bet skaitās globāli.
        expect(await storage.exportUserLoginHistory("user-1")).toEqual([]);
        expect((await storage.dailyLogins(0)).reduce((a, b) => a + b.count, 0)).toBe(1);
        // Atkārtots hard-delete uz neesošu → false.
        expect(await storage.hardDeleteUser("user-1")).toBe("not_found");
      });
    });

    describe("when an account was last here", () => {
      /** Each account's time; PostgreSQL gives a BIGINT as text, SQLite as a number. */
      const lastSeen = async () => {
        const rows = (await query("SELECT last_seen_at FROM users ORDER BY id")) as readonly { readonly last_seen_at: unknown }[];
        return rows.map(({ last_seen_at: at }) => (at === null ? null : Number(at)));
      };

      beforeEach(async () => {
        await storage.createUser(makeUser());
        await storage.createUser(makeUser({ id: "user-2", username: "Two", usernameNorm: "two" }));
      });

      it("is unknown until it is seen, never goes back, and leaves the avatar's version as it was", async () => {
        expect(await lastSeen()).toEqual([null, null]);
        for (const [at, kept] of [[5000, 5000], [4999, 5000], [5000, 5000], [9000, 9000], [1, 9000]] as const) {
          await storage.seen("user-1", at);
          expect(await lastSeen()).toEqual([kept, null]);
        }
        expect((await storage.getUserById("user-1"))!.updatedAt).toBe(1000);
      });

      it("ends at the latest when several say it at once", async () => {
        await Promise.all([3000, 9000, 7000, 1000].map((at) => storage.seen("user-1", at)));
        expect(await lastSeen()).toEqual([9000, null]);
      });

      it("says nothing of an account that is gone", async () => {
        await storage.hardDeleteUser("user-1");
        await storage.seen("user-1", 5000);
        expect(await lastSeen()).toEqual([null]);
      });
    });

    describe("switches of the parts of the game", () => {
      const off: SwitchChange = { key: "social", on: false, reason: "Too many connections", changedBy: "admin", changedAt: 1_800_000_000_000 };
      const on: SwitchChange = { ...off, on: true, reason: "All is well again", changedBy: "somebody else", changedAt: 1_800_000_060_000 };
      let switches: SwitchStore;

      beforeEach(() => {
        switches = new SwitchStore(storage);
      });

      it("keeps the last change of each, and every change in the audit log", async () => {
        expect(await switches.list()).toEqual([]);
        await switches.set(off, "10.0.0.1");
        expect(await switches.list()).toEqual([off]);
        await switches.set({ ...off, key: "inviteBonus" }, undefined);
        await switches.set(on, "10.0.0.1");

        const byKey = Object.fromEntries((await switches.list()).map((change) => [change.key, change]));
        expect(byKey).toEqual({ social: on, inviteBonus: { ...off, key: "inviteBonus" } });
        const entries = await storage.listAdminAudit(10, 0);
        expect(entries).toHaveLength(3);
        expect(entries[0]).toMatchObject({
          action: "switch.on",
          targetType: "switch",
          targetId: "social",
          summary: "Switched social on: All is well again",
          diff: { on: true, reason: "All is well again" },
          ip: "10.0.0.1",
          createdAt: 1_800_000_060_000
        });
        expect(entries.slice(1).map(({ action, targetId, ip }) => [action, targetId, ip]).sort()).toEqual([
          ["switch.off", "inviteBonus", undefined],
          ["switch.off", "social", "10.0.0.1"]
        ]);
      });

      it.each(["admin_audit_log", "site_switches"])("writes the change and its entry together, or neither: without %s", async (table) => {
        await query(`ALTER TABLE ${table} RENAME TO away`);
        await expect(switches.set(off, "10.0.0.1")).rejects.toThrow();
        await query(`ALTER TABLE away RENAME TO ${table}`);

        expect([await switches.list(), await storage.listAdminAudit(10, 0)]).toEqual([[], []]);
      });

      it("leaves out what a later release has switched, and keeps it", async () => {
        await query("INSERT INTO site_switches (key, is_on, reason, changed_by, changed_at) VALUES ('toString', 0, 'Of a later release', 'admin', 1)");
        await switches.set(off, undefined);
        expect(await switches.list()).toEqual([off]);
        expect(await query("SELECT key FROM site_switches ORDER BY changed_at")).toEqual([{ key: "toString" }, { key: "social" }]);
      });
    });

    describe("friends and blocks", () => {
      const NOW = 1_800_000_000_000;
      const MAX = FRIENDS_CONFIG.maxFriends;
      let friends: FriendStore;

      beforeEach(async () => {
        friends = new FriendStore(storage);
        for (const id of ["ann", "bob", "cat"]) await join(id);
      });

      const join = (id: string) => storage.createUser(makeUser({ id, username: id, usernameNorm: id }));
      const befriend = async (one: string, ...others: readonly string[]) => {
        for (const other of others) {
          await friends.ask(one, other, NOW);
          expect(await friends.ask(other, one, NOW)).toEqual({ answer: "friends", news: "accepted" });
        }
      };
      /** `count` friends for `id`, written straight into the table: people nobody else in the test knows. */
      const fill = async (id: string, count: number) => {
        const people = Array.from({ length: count }, (_, n) => `${id}-friend-${n}`);
        await Promise.all(people.map(join));
        const rows = people.map((other) => `('${id}', '${other}', '${id}', 'friends', 1, 1)`);
        await query(`INSERT INTO friendships (user_a, user_b, asked_by, state, created_at, accepted_at) VALUES ${rows.join(", ")}`);
      };
      const rows = () => query("SELECT asked_by, state FROM friendships");
      /** The names on each list of an account that is not empty. */
      const lists = async (id: string) =>
        Object.fromEntries(Object.entries<readonly FriendPerson[]>({ ...(await friends.list(id)) }).flatMap(([kind, people]) => (people.length === 0 ? [] : [[kind, people.map(({ name }) => name)]])));

      it("two who ask each other at the same moment are friends, with one row for both", async () => {
        for (let round = 0; round < 10; round += 1) {
          const deeds = await Promise.all([friends.ask("ann", "bob", NOW), friends.ask("bob", "ann", NOW)]);
          expect(deeds.map(({ answer, news }) => `${answer}, ${news}`).sort()).toEqual(["asked, asked", "friends, accepted"]);
          expect(await rows()).toMatchObject([{ state: "friends" }]);
          expect([await lists("ann"), await lists("bob")]).toEqual([{ friends: ["bob"] }, { friends: ["ann"] }]);
          expect([await friends.friendsOf("ann"), await friends.friendsOf("bob")]).toEqual([["bob"], ["ann"]]);
          await friends.remove("ann", "bob", NOW);
        }
      });

      it("two asks in one transaction, one from each side, make friends there, or leave nothing when it fails", async () => {
        function* bothAsk(fails: boolean): Script<string> {
          yield* askToBeFriends("ann", "bob", NOW);
          const { answer } = yield* askToBeFriends("bob", "ann", NOW);
          if (fails) throw new Error("something later in the transaction");
          return answer;
        }
        await expect(storage.runScript(bothAsk(true), () => true)).rejects.toThrow("something later");
        expect(await rows()).toEqual([]);
        expect(await storage.runScript(bothAsk(false), () => true)).toBe("friends");
        expect(await lists("ann")).toEqual({ friends: ["bob"] });
      });

      it("who is asked says yes or no: only then are they friends, and after a no one may ask again", async () => {
        expect(await friends.ask("ann", "bob", NOW)).toEqual({ answer: "asked", news: "asked" });
        expect([await lists("ann"), await lists("bob"), await lists("cat")]).toEqual([{ asked: ["bob"] }, { asking: ["ann"] }, {}]);
        expect(await friends.friendsOf("ann")).toEqual([]);

        expect(await friends.answer("bob", "ann", false, NOW)).toEqual({ answer: "declined", news: "gone" });
        expect(await rows()).toEqual([]);
        expect(await friends.ask("ann", "bob", NOW)).toEqual({ answer: "asked", news: "asked" });
        expect(await friends.answer("bob", "ann", true, NOW)).toEqual({ answer: "friends", news: "accepted" });
        expect([await lists("ann"), await lists("bob")]).toEqual([{ friends: ["bob"] }, { friends: ["ann"] }]);
      });

      it("a deed done again changes nothing and tells nobody", async () => {
        await friends.ask("ann", "bob", NOW);
        expect(await friends.ask("ann", "bob", NOW)).toEqual({ answer: "asked", news: null });
        const accepted = await Promise.all([1, 2, 3].map(() => friends.answer("bob", "ann", true, NOW)));
        expect(accepted.map(({ news }) => news).sort()).toEqual(["accepted", null, null]);
        expect(new Set(accepted.map(({ answer }) => answer))).toEqual(new Set(["friends"]));
        for (const [one, other] of [["ann", "bob"], ["bob", "ann"]] as const) {
          expect(await friends.ask(one, other, NOW)).toEqual({ answer: "already_friends", news: null });
        }

        expect(await friends.remove("ann", "bob", NOW)).toEqual({ answer: "removed", news: "gone" });
        expect(await friends.remove("bob", "ann", NOW)).toEqual({ answer: "gone", news: null });
        expect(await friends.block("ann", "bob", NOW)).toEqual({ answer: "blocked", news: null });
        await friends.ask("bob", "ann", NOW);
        expect(await friends.block("ann", "bob", NOW)).toEqual({ answer: "blocked", news: null });
        expect(await lists("bob")).toEqual({ asked: ["ann"] });
        expect(await friends.unblock("ann", "bob", NOW)).toEqual({ answer: "unblocked", news: null });
        expect(await friends.unblock("ann", "bob", NOW)).toEqual({ answer: "gone", news: null });
      });

      it("nobody answers for another, and nobody is a friend of oneself", async () => {
        const gone = { answer: "gone", news: null };
        await friends.ask("ann", "bob", NOW);
        // Not one's own ask, not one that is not there, and an ask somebody made is declined, not removed.
        expect([await friends.answer("ann", "bob", true, NOW), await friends.answer("ann", "bob", false, NOW)]).toEqual([gone, gone]);
        expect([await friends.answer("cat", "ann", true, NOW), await friends.answer("cat", "ann", false, NOW)]).toEqual([gone, gone]);
        expect(await friends.remove("bob", "ann", NOW)).toEqual(gone);
        expect(await rows()).toEqual([{ asked_by: "ann", state: "asked" }]);
        // The one who asked may take it back.
        expect(await friends.remove("ann", "bob", NOW)).toEqual({ answer: "removed", news: "gone" });
        expect(await rows()).toEqual([]);

        // A no that comes after the yes does not end the friendship.
        await befriend("ann", "bob");
        expect([await friends.answer("bob", "ann", false, NOW), await friends.answer("ann", "bob", false, NOW)]).toEqual([gone, gone]);
        expect(await lists("ann")).toEqual({ friends: ["bob"] });

        const oneself = { answer: "yourself", news: null };
        expect([await friends.ask("ann", "ann", NOW), await friends.block("ann", "ann", NOW)]).toEqual([oneself, oneself]);
        expect(await lists("ann")).toEqual({ friends: ["bob"] });
      });

      it("a block ends the friendship; what was asked before it is gone too, whoever asked", async () => {
        await befriend("ann", "bob");
        expect(await friends.block("ann", "bob", NOW)).toEqual({ answer: "blocked", news: "gone" });
        expect([await lists("ann"), await lists("bob")]).toEqual([{ blocked: ["bob"] }, {}]);
        expect([await friends.friendsOf("ann"), await friends.friendsOf("bob")]).toEqual([[], []]);
        expect(await friends.ask("ann", "bob", NOW)).toEqual({ answer: "you_blocked", news: null });

        await friends.ask("ann", "cat", NOW);
        expect(await friends.block("ann", "cat", NOW)).toEqual({ answer: "blocked", news: "gone" });
        await friends.ask("cat", "bob", NOW);
        expect(await friends.block("bob", "cat", NOW)).toEqual({ answer: "blocked", news: "gone" });
        expect(await rows()).toEqual([]);
      });

      it("the blocked one gets the answers and sees the lists of somebody who only does not answer", async () => {
        // To bob ann and cat do the same, but ann blocks him where cat removes him or declines.
        const both = async <T>(deed: (other: string) => Promise<T>) => [await deed("ann"), await deed("cat")] as const;
        const told: (string | null)[] = [];
        const same = async (answer: string, deed: (other: string) => Promise<{ readonly answer: string; readonly news: string | null }>, shown: object) => {
          const [ann, cat] = await both(deed);
          expect([ann.answer, cat.answer]).toEqual([answer, answer]);
          told.push(ann.news);
          expect(await lists("bob")).toEqual(shown);
        };
        await befriend("bob", "ann", "cat");
        expect(await friends.block("ann", "bob", NOW)).toMatchObject({ news: "gone" });
        expect(await friends.remove("cat", "bob", NOW)).toMatchObject({ news: "gone" });

        await same("gone", (other) => friends.remove("bob", other, NOW), {});
        await same("asked", (other) => friends.ask("bob", other, NOW), { asked: ["ann", "cat"] });
        await same("asked", (other) => friends.ask("bob", other, NOW), { asked: ["ann", "cat"] });
        await same("gone", (other) => friends.answer("bob", other, true, NOW), { asked: ["ann", "cat"] });
        await same("gone", (other) => friends.answer("bob", other, false, NOW), { asked: ["ann", "cat"] });
        await same("removed", (other) => friends.remove("bob", other, NOW), {});
        await same("asked", (other) => friends.ask("bob", other, NOW), { asked: ["ann", "cat"] });
        expect(await lists("ann")).toEqual({ blocked: ["bob"] });
        await same("blocked", (other) => friends.block("bob", other, NOW), { blocked: ["ann", "cat"] });
        await same("you_blocked", (other) => friends.ask("bob", other, NOW), { blocked: ["ann", "cat"] });
        await same("unblocked", (other) => friends.unblock("bob", other, NOW), {});
        // Nothing of all this reached ann.
        expect(new Set(told)).toEqual(new Set([null]));
        expect(await lists("ann")).toEqual({ blocked: ["bob"] });

        // An ask that waited is gone the same way, declined or blocked.
        await friends.unblock("ann", "bob", NOW);
        await both((other) => friends.ask("bob", other, NOW));
        expect(await friends.block("ann", "bob", NOW)).toMatchObject({ news: "gone" });
        expect(await friends.answer("cat", "bob", false, NOW)).toMatchObject({ news: "gone" });
        expect(await lists("bob")).toEqual({});
      });

      it("an ask made during a block can not be accepted; it is there when the block is taken back", async () => {
        await friends.block("ann", "bob", NOW);
        await friends.ask("bob", "ann", NOW);
        expect(await friends.answer("ann", "bob", true, NOW)).toEqual({ answer: "gone", news: null });
        expect(await friends.friendsOf("ann")).toEqual([]);

        await friends.block("cat", "bob", NOW);
        await friends.unblock("ann", "bob", NOW);
        expect([await lists("ann"), await lists("bob")]).toEqual([{ asking: ["bob"] }, { asked: ["ann"] }]);
        expect(await lists("cat")).toEqual({ blocked: ["bob"] });
        expect(await friends.ask("ann", "bob", NOW)).toEqual({ answer: "friends", news: "accepted" });
      });

      it(`a list holds ${MAX} friends: the next one is refused on either side, and an ask that waits goes on waiting`, async () => {
        await friends.ask("bob", "ann", NOW);
        await friends.ask("ann", "cat", NOW);
        await fill("ann", MAX);
        await join("dan");
        const own = { answer: "own_full", news: null };
        const their = { answer: "their_full", news: null };

        expect(await friends.answer("ann", "bob", true, NOW)).toEqual(own);
        expect(await friends.ask("ann", "bob", NOW)).toEqual(own);
        expect(await friends.answer("cat", "ann", true, NOW)).toEqual(their);
        expect(await friends.ask("cat", "ann", NOW)).toEqual(their);
        expect([await friends.ask("ann", "dan", NOW), await friends.ask("dan", "ann", NOW)]).toEqual([own, their]);
        await friends.block("ann", "dan", NOW);
        expect(await friends.ask("dan", "ann", NOW)).toEqual(their);
        expect(await friends.friendsOf("ann")).toHaveLength(MAX);
        expect(await lists("ann")).toMatchObject({ asking: ["bob"], asked: ["cat"], blocked: ["dan"] });
        expect(await lists("dan")).toEqual({});

        await friends.remove("ann", "ann-friend-0", NOW);
        expect(await friends.answer("ann", "bob", true, NOW)).toEqual({ answer: "friends", news: "accepted" });
        expect(await friends.friendsOf("ann")).toHaveLength(MAX);
      });

      it("asks take no place: with one place left many may be asked, and they may ask", async () => {
        await fill("ann", MAX - 1);
        await join("dan");
        const asked = { answer: "asked", news: "asked" };
        expect([await friends.ask("ann", "bob", NOW), await friends.ask("ann", "cat", NOW), await friends.ask("dan", "ann", NOW)]).toEqual([asked, asked, asked]);
        expect(await friends.answer("cat", "ann", true, NOW)).toEqual({ answer: "friends", news: "accepted" });
      });

      it("of two at once for the last place one gets it, whoever says yes", async () => {
        await fill("ann", MAX - 1);
        for (let round = 0; round < 5; round += 1) {
          for (const [asks, full] of [[(other: string) => friends.ask("ann", other, NOW), "their_full"], [(other: string) => friends.ask(other, "ann", NOW), "own_full"]] as const) {
            await Promise.all(["bob", "cat"].map(asks));
            const say = (other: string) => (full === "own_full" ? friends.answer("ann", other, true, NOW) : friends.answer(other, "ann", true, NOW));
            const answers = (await Promise.all(["bob", "cat"].map(say))).map(({ answer }) => answer);
            expect(answers.sort()).toEqual(["friends", full]);
            expect(await friends.friendsOf("ann")).toHaveLength(MAX);
            await Promise.all(["bob", "cat"].flatMap((other) => [friends.remove("ann", other, NOW), friends.remove(other, "ann", NOW)]));
          }
        }
      });

      it("names people as others are told of them, on each list the first first", async () => {
        await storage.setUserAvatar({ userId: "bob", contentType: "image/webp", bytes: new Uint8Array([1]), updatedAt: 7000 });
        await friends.ask("cat", "ann", NOW);
        await friends.ask("bob", "ann", NOW + 1);
        const { publicKey } = (await storage.getUserById("bob"))!;
        const { asking } = await friends.list("ann");
        expect(asking.map(({ userId }) => userId)).toEqual(["cat", "bob"]);
        expect(asking[1]).toEqual({ userId: "bob", publicKey, name: "bob", avatar: `custom:${publicKey}:7000` });
      });

      it("the tables themselves take no row that means nothing", async () => {
        const friendship = (values: string) => query(`INSERT INTO friendships (user_a, user_b, asked_by, state, created_at, accepted_at) VALUES (${values})`);
        await expect(friendship("'ann', 'ann', 'ann', 'asked', 1, NULL")).rejects.toThrow();
        await expect(friendship("'ann', 'bob', 'cat', 'asked', 1, NULL")).rejects.toThrow();
        await expect(friendship("'ann', 'bob', 'ann', 'declined', 1, NULL")).rejects.toThrow();
        await expect(friendship("'ann', 'bob', 'ann', 'asked', 1, 1")).rejects.toThrow();
        await expect(friendship("'ann', 'bob', 'ann', 'friends', 1, NULL")).rejects.toThrow();
        await expect(query("INSERT INTO user_blocks (user_id, blocked_id, created_at) VALUES ('ann', 'ann', 1)")).rejects.toThrow();
        expect([await rows(), await query("SELECT user_id FROM user_blocks")]).toEqual([[], []]);
      });

      it("with an account that is gone every deed is answered and nothing is written; another fault is not hidden", async () => {
        const gone = { answer: "gone", news: null };
        const deeds = (one: string, other: string) => [
          friends.ask(one, other, NOW),
          friends.answer(one, other, true, NOW),
          friends.remove(one, other, NOW),
          friends.block(one, other, NOW),
          friends.unblock(one, other, NOW)
        ];
        expect(await Promise.all([...deeds("ann", "nobody"), ...deeds("nobody", "ann")])).toEqual(Array.from({ length: 10 }, () => gone));
        expect(await lists("ann")).toEqual({});

        await query("DROP TABLE user_blocks");
        await expect(friends.ask("ann", "bob", NOW)).rejects.toThrow("user_blocks");
      });

      it("deeds and the deletion of an account at once end with neither the account nor a trace of it, and each is answered", async () => {
        for (let round = 0; round < 10; round += 1) {
          await join("bob");
          await befriend("bob", "ann");
          await friends.ask("cat", "bob", NOW);
          const deeds = [
            friends.answer("bob", "cat", true, NOW),
            friends.ask("bob", "cat", NOW),
            friends.remove("ann", "bob", NOW),
            friends.block("bob", "ann", NOW),
            friends.block("cat", "bob", NOW)
          ];
          const [deleted, ...ended] = await Promise.allSettled([storage.hardDeleteUser("bob"), ...deeds]);

          expect(deleted).toEqual({ status: "fulfilled", value: "deleted" });
          expect(ended.filter(({ status }) => status === "rejected")).toEqual([]);
          expect([await rows(), await query("SELECT user_id FROM user_blocks")]).toEqual([[], []]);
          expect([await lists("ann"), await lists("cat")]).toEqual([{}, {}]);
        }
      });
    });

    describe("who invited whom, and what waits for them for it", () => {
      const DAY = 86_400_000;
      const NOW = 1_800_000_000_000;
      const { paidFriends, paidDays, maxFriends } = FRIENDS_CONFIG;
      const { joined, played, inviter } = INVITE_COINS;
      let referrals: ReferralStore;
      let friends: FriendStore;
      /** The code of ann, who has been here for long. */
      let code: string;

      beforeEach(async () => {
        referrals = new ReferralStore(storage);
        friends = new FriendStore(storage);
        await join("ann", NOW - 90 * DAY);
        code = await referrals.codeOf("ann", NOW - 80 * DAY);
      });

      const join = (id: string, createdAt = NOW) => storage.createUser(makeUser({ id, username: id, usernameNorm: id, createdAt }));
      /** New accounts that came by ann's link and have played enough at `at`. */
      const invite = async (ids: readonly string[], at = NOW) => {
        for (const id of ids) {
          await join(id, at);
          expect(await referrals.claim(id, code, at)).toMatchObject({ answer: "claimed" });
          await referrals.played(id, at);
        }
      };
      const named = (name: string, count: number) => Array.from({ length: count }, (_, n) => `${name}-${n}`);
      /** Every bonus that was laid ready, as "whose: ref coins". */
      const gifts = async () => {
        const rows = (await query("SELECT user_id, ref, coins FROM parcels WHERE reason = 'invite_bonus'")) as readonly { user_id: string; ref: string; coins: number | string }[];
        return rows.map((row) => `${row.user_id}: ${row.ref} ${row.coins}`).sort();
      };
      /** The coins of all that was laid ready for an account. */
      const waiting = async (id: string) => (await gifts()).filter((line) => line.startsWith(`${id}: `)).reduce((sum, line) => sum + Number(line.split(" ").at(-1)), 0);
      /** What each gift says, as it was written down with the event. */
      const words = async (id: string) =>
        ((await query(`SELECT params FROM parcels WHERE user_id = '${id}' ORDER BY ref`)) as readonly { params: unknown }[]).map(({ params }): unknown => (typeof params === "string" ? JSON.parse(params) : params));
      /** So many ask the database at once from now on: else those that come first are done before the others are connected. */
      const openLines = () => Promise.all(Array.from({ length: 6 }, () => storage.getUserById("ann")));
      // Whatever happens here, a bonus is in nobody's purse: it is paid when it is opened.
      afterEach(async () => {
        expect(await query("SELECT user_id FROM coin_ledger WHERE reason = 'invite_bonus'")).toEqual([]);
      });
      const rows = () => query("SELECT invited_id, inviter_id FROM referrals ORDER BY created_at, invited_id");
      const ban = (userId: string) =>
        storage.createBan({ id: `ban-${userId}`, userId, ip: undefined, reason: "x", kind: "permanent", durationLabel: "Permanent", expiresAt: undefined, createdAt: 1, revokedAt: undefined, createdBy: "admin" });

      it("lays a gift ready for the friend for coming and again for playing, for the inviter once, with what it is for, and for a repeat nothing", async () => {
        await join("bob");
        expect(await referrals.claim("bob", code, NOW)).toEqual({ answer: "claimed", inviterId: "ann", friends: true });
        expect(await gifts()).toEqual([`bob: bob:joined ${joined}`]);
        expect([await waiting("bob"), await waiting("ann")]).toEqual([5_000, 0]);
        expect([await friends.friendsOf("ann"), await friends.friendsOf("bob")]).toEqual([["bob"], ["ann"]]);
        expect(await referrals.waitingInviters(NOW)).toEqual([]);

        expect(await referrals.played("bob", NOW + DAY)).toEqual([{ userId: "bob", coins: 10_000 }, { userId: "ann", coins: 25_000 }]);
        const laid = [`ann: bob:played ${inviter}`, `bob: bob:joined ${joined}`, `bob: bob:played ${played}`];
        expect(await gifts()).toEqual(laid);
        expect([await words("bob"), await words("ann")]).toEqual([[{ of: "invitedBy", name: "ann" }, { of: "fiveGames" }], [{ of: "bonusCame", name: "bob" }]]);

        expect(await referrals.played("bob", NOW + 2 * DAY)).toEqual([]);
        expect(await referrals.claim("bob", code, NOW + 1)).toEqual({ answer: "already" });
        expect(await gifts()).toEqual(laid);
        expect([await waiting("bob"), await waiting("ann")]).toEqual([15_000, 25_000]);
      });

      it("takes a claim only from an account younger than a day that was not there before the link", async () => {
        const madeAt = NOW - 80 * DAY;
        const claimAfter = async (id: string, createdAt: number, age: number) => {
          await join(id, createdAt);
          return (await referrals.claim(id, code, createdAt + age)).answer;
        };
        expect(await claimAfter("old", NOW, DAY)).toBe("too_late");
        expect(await claimAfter("before", madeAt - 1, 2)).toBe("too_late");
        expect([await rows(), await gifts(), await friends.friendsOf("ann")]).toEqual([[], [], []]);
        expect(await claimAfter("just", NOW, DAY - 1)).toBe("claimed");
        expect(await claimAfter("with", madeAt, 0)).toBe("claimed");
      });

      it("nobody invites themself, two new accounts not each other, and a code of nobody nobody", async () => {
        await join("bob");
        const own = await referrals.codeOf("bob", NOW);
        expect(await referrals.claim("bob", own, NOW)).toEqual({ answer: "yourself" });
        expect(await referrals.claim("bob", "NOBODY", NOW)).toEqual({ answer: "gone" });
        expect(await referrals.claim("nobody", code, NOW)).toEqual({ answer: "gone" });

        await join("cat", NOW + 1);
        expect(await referrals.claim("cat", own, NOW + 2)).toMatchObject({ answer: "claimed" });
        expect(await referrals.claim("bob", await referrals.codeOf("cat", NOW + 2), NOW + 3)).toEqual({ answer: "too_late" });
        expect(await gifts()).toEqual([`cat: cat:joined ${joined}`]);
      });

      it("one inviter for an account and one bonus, however many claims come at once", async () => {
        await join("cat", NOW - DAY);
        const other = await referrals.codeOf("cat", NOW - DAY);
        for (let round = 0; round < 5; round += 1) {
          const id = `new-${round}`;
          await join(id);
          const answers = (await Promise.all([code, other, code, other].map((link) => referrals.claim(id, link, NOW)))).map(({ answer }) => answer);
          expect(answers.sort()).toEqual(["already", "already", "already", "claimed"]);
          expect(await waiting(id)).toBe(joined);
          expect(await friends.friendsOf(id)).toHaveLength(1);
        }
        expect(await rows()).toHaveLength(5);
      });

      it("played enough, said several times at once, brings one gift", async () => {
        for (let round = 0; round < 5; round += 1) {
          const id = `new-${round}`;
          await join(id);
          await referrals.claim(id, code, NOW);
          const paid = await Promise.all([1, 2, 3].map(() => referrals.played(id, NOW)));
          expect(paid.map((bonuses) => bonuses.length).sort()).toEqual([0, 0, 2]);
          expect([await waiting(id), await waiting("ann")]).toEqual([joined + played, inviter * (round + 1)]);
        }
      });

      it("the coins do not hang on the friendship: with a full list or a block there is none, and neither is told why", async () => {
        const people = named("known", maxFriends);
        await Promise.all(people.map((id) => join(id)));
        const fill = (id: string) =>
          query(`INSERT INTO friendships (user_a, user_b, asked_by, state, created_at, accepted_at) VALUES ${people.map((other) => `('${id}', '${other}', '${id}', 'friends', 1, 1)`).join(", ")}`);
        const lists = async (id: string) => {
          const { friends: all, asked, asking } = await friends.list(id);
          return [all.length, asked.length, asking.length];
        };
        const hindered: Readonly<Record<string, (id: string) => Promise<unknown>>> = {
          "the inviter has blocked them": (id) => friends.block("ann", id, NOW),
          "they have blocked the inviter": (id) => friends.block(id, "ann", NOW),
          "their own list is full": fill,
          "the inviter's list is full": () => fill("ann")
        };
        for (const [n, [why, hinder]] of Object.entries(hindered).entries()) {
          const id = `new-${n}`;
          await join(id);
          await hinder(id);
          const before = [await lists(id), await lists("ann")];
          expect(await referrals.claim(id, code, NOW), why).toEqual({ answer: "claimed", inviterId: "ann", friends: false });
          expect([await lists(id), await lists("ann")], why).toEqual(before);
          expect(await referrals.played(id, NOW), why).toEqual([{ userId: id, coins: played }, { userId: "ann", coins: inviter }]);
        }
      });

      it("an ask that waited between them is answered by the link, whoever asked", async () => {
        for (const id of ["bob", "cat"]) await join(id);
        await friends.ask("ann", "bob", NOW);
        await friends.ask("cat", "ann", NOW);
        for (const id of ["bob", "cat"]) expect(await referrals.claim(id, code, NOW)).toMatchObject({ friends: true });
        await join("dan");
        await friends.ask("dan", "ann", NOW);
        await friends.ask("ann", "dan", NOW);
        expect(await referrals.claim("dan", code, NOW)).toMatchObject({ friends: true });
        expect((await friends.friendsOf("ann")).length).toBe(3);
      });

      it("a ban of the inviter changes nothing: the gift waits, and nobody can open it meanwhile", async () => {
        await ban("ann");
        await invite(["bob"]);
        expect(await gifts()).toEqual([`ann: bob:played ${inviter}`, `bob: bob:joined ${joined}`, `bob: bob:played ${played}`]);
      });

      it("a friend gets their own bonus also when the inviter's account is deleted meanwhile", async () => {
        await join("bob");
        await referrals.claim("bob", code, NOW);
        await storage.hardDeleteUser("ann");
        expect(await referrals.played("bob", NOW)).toEqual([{ userId: "bob", coins: played }]);
        expect([await referrals.waitingInviters(NOW), await referrals.payInviter("ann", NOW)]).toEqual([[], []]);
        expect(await referrals.ofAccount("bob")).toMatchObject({ inviter: { person: null, coins: joined + played }, invited: [] });
        // The link is gone with its owner.
        await join("cat");
        expect(await referrals.claim("cat", code, NOW)).toEqual({ answer: "gone" });
      });

      it("an account deleted before it has played brings nothing, one deleted later still counts and keeps its place", async () => {
        await invite(named("new", paidFriends));
        await join("bob");
        await referrals.claim("bob", code, NOW);
        for (const id of ["bob", "new-0", "new-1"]) expect(await storage.hardDeleteUser(id)).toBe("deleted");
        expect(await referrals.played("bob", NOW)).toEqual([]);
        expect(await referrals.friendsPlayed("ann")).toBe(paidFriends);

        // The same person with a new account is a new friend: the start for it, and no place for the inviter.
        await join("bob-again");
        expect(await referrals.claim("bob-again", code, NOW)).toMatchObject({ answer: "claimed" });
        expect(await referrals.played("bob-again", NOW)).toEqual([{ userId: "bob-again", coins: played }]);
        expect(await waiting("ann")).toBe(paidFriends * inviter);
      });

      it(`pays an inviter for ${paidFriends} friends in ${paidDays} days: the next ones count, get their own, and wait for a free place in their order`, async () => {
        await invite(["first"], NOW);
        await invite(named("new", paidFriends - 1), NOW + DAY);
        await invite(["late", "later"], NOW + 2 * DAY);
        await invite(["latest"], NOW + 3 * DAY);
        const full = paidFriends * inviter;
        expect(await waiting("ann")).toBe(full);
        for (const id of ["late", "later", "latest"]) expect(await waiting(id)).toBe(joined + played);
        expect(await referrals.friendsPlayed("ann")).toBe(paidFriends + 3);

        const free = NOW + paidDays * DAY;
        expect([await referrals.waitingInviters(free - 1), await referrals.payInviter("ann", free - 1)]).toEqual([[], []]);
        expect(await referrals.waitingInviters(free)).toEqual(["ann"]);
        // Who has just played does not go before those who wait.
        await invite(["just-now"], free);
        expect((await gifts()).filter((line) => /^ann: (late|later|latest|just-now):/u.test(line))).toEqual([`ann: late:played ${inviter}`]);
        expect(await referrals.waitingInviters(free)).toEqual([]);

        // The places of the second day are free: all who wait are paid, once.
        expect(await referrals.waitingInviters(free + DAY)).toEqual(["ann"]);
        const paid = await Promise.all([1, 2, 3].map(() => referrals.payInviter("ann", free + DAY)));
        expect(paid.map((bonuses) => bonuses.length).sort()).toEqual([0, 0, 3]);
        expect(await waiting("ann")).toBe(full + 4 * inviter);
        expect([await referrals.waitingInviters(free + 90 * DAY), await referrals.payInviter("ann", free + 90 * DAY)]).toEqual([[], []]);
      });

      it("of several at once for the last free place one is paid", async () => {
        await invite(named("new", paidFriends - 1));
        const last = named("last", 4);
        for (const id of last) {
          await join(id);
          await referrals.claim(id, code, NOW);
        }
        await openLines();
        const paid = (await Promise.all(last.map((id) => referrals.played(id, NOW)))).flat();
        expect(paid.filter(({ userId }) => userId === "ann")).toEqual([{ userId: "ann", coins: inviter }]);
        expect(paid).toHaveLength(last.length + 1);
        expect(await waiting("ann")).toBe(paidFriends * inviter);
      });

      it("who has waited longest is named first, and the places of one inviter are not those of another", async () => {
        await invite(named("new", paidFriends + 1));
        for (const [n, id] of ["cat", "dan"].entries()) {
          await join(id, NOW - DAY);
          const own = await referrals.codeOf(id, NOW - DAY);
          await join(`${id}-friend`);
          await referrals.claim(`${id}-friend`, own, NOW);
          await query(`UPDATE referrals SET played_at = ${NOW + 5 - n} WHERE inviter_id = '${id}'`);
        }
        expect(await referrals.waitingInviters(NOW + 9)).toEqual(["dan", "cat"]);
        expect(await referrals.payInviter("dan", NOW + 9)).toEqual([{ userId: "dan", coins: inviter }]);
        expect(await referrals.waitingInviters(NOW + 9)).toEqual(["cat"]);
      });

      it("a purse that is full is no reason to wait: the gift is laid ready all the same", async () => {
        await join("bob");
        await referrals.claim("bob", code, NOW);
        await storage.applyLedger({ id: "much", userId: "ann", delta: WALLET_LIMIT + 1, reason: "admin_adjust", ref: "much", now: 1 });
        expect(await referrals.played("bob", NOW)).toEqual([{ userId: "bob", coins: played }, { userId: "ann", coins: inviter }]);
      });

      it("a claim while the bonus is switched off is written whole but for its gift, and that comes later, once", async () => {
        await join("bob");
        expect(await referrals.claim("bob", code, NOW, false)).toEqual({ answer: "claimed", inviterId: "ann", friends: true });
        expect([await gifts(), await referrals.openOf(["bob"])]).toEqual([[], [{ invitedId: "bob", inviterId: "ann", owesJoined: true }]]);
        expect(await Promise.all([1, 2, 3].map(() => referrals.payJoined("bob", NOW)))).toContainEqual([{ userId: "bob", coins: joined }]);
        expect([await gifts(), await words("bob"), await referrals.openOf(["bob"])]).toEqual([[`bob: bob:joined ${joined}`], [{ of: "invitedBy", name: "ann" }], [{ invitedId: "bob", inviterId: "ann", owesJoined: false }]]);
      });

      it("a name that is gone before the gift could be laid ready is not missed in its words", async () => {
        await join("bob");
        await referrals.claim("bob", code, NOW, false);
        await storage.hardDeleteUser("ann");
        await referrals.played("bob", NOW);
        expect(await words("bob")).toEqual([{ of: "friendInvited" }, { of: "fiveGames" }]);

        await join("cat", NOW - DAY);
        const own = await referrals.codeOf("cat", NOW - DAY);
        for (const id of named("new", paidFriends + 1)) {
          await join(id);
          await referrals.claim(id, own, NOW);
          await referrals.played(id, id === "new-0" ? NOW : NOW + 1);
        }
        await storage.hardDeleteUser(`new-${paidFriends}`);
        await referrals.payInviter("cat", NOW + paidDays * DAY);
        expect(await words("cat")).toContainEqual({ of: "friendsPlay", count: paidFriends + 1 });
        expect((await words("cat")).length).toBe(paidFriends + 1);
      });

      it("an account has one code, made when it is first asked for, and a taken one is not given twice", async () => {
        expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/u);
        expect(await referrals.codeOf("ann", NOW)).toBe(code);
        await join("bob");
        const codes = await Promise.all([1, 2, 3].map(() => referrals.codeOf("bob", NOW)));
        expect(new Set(codes).size).toBe(1);

        await join("cat");
        const drawn = [code, codes[0]!, "FREE22"];
        expect(await new ReferralStore(storage, () => drawn.shift()!).codeOf("cat", NOW)).toBe("FREE22");
        const { publicKey } = (await storage.getUserById("cat"))!;
        expect(await referrals.ownerOf("FREE22")).toEqual({ userId: "cat", publicKey, name: "cat", avatar: "default" });
        expect(await referrals.ownerOf("NOBODY")).toBeUndefined();
      });

      it("tells of an account who invited it, whom it invited, and what it was given for each", async () => {
        await join("bob");
        await referrals.claim("bob", code, NOW);
        const own = await referrals.codeOf("bob", NOW);
        for (const id of ["cat", "dan"]) {
          await join(id, NOW + 1);
          await referrals.claim(id, own, id === "cat" ? NOW + 2 : NOW + 1);
        }
        await referrals.played("dan", NOW + 7);
        await referrals.played("bob", NOW + 8);
        const { inviter: by, invited } = await referrals.ofAccount("bob");
        expect(by).toMatchObject({ person: { userId: "ann", name: "ann" }, createdAt: NOW, playedAt: NOW + 8, paidAt: NOW + 8, coins: joined + played });
        expect(invited.map(({ person }) => person?.name)).toEqual(["dan", "cat"]);
        expect(invited).toMatchObject([
          { createdAt: NOW + 1, playedAt: NOW + 7, paidAt: NOW + 7, coins: inviter },
          { createdAt: NOW + 2, playedAt: null, paidAt: null, coins: 0 }
        ]);
        expect([await referrals.friendsPlayed("bob"), await referrals.friendsPlayed("cat")]).toEqual([1, 0]);
        await storage.hardDeleteUser("dan");
        expect((await referrals.ofAccount("bob")).invited).toMatchObject([{ person: null, coins: inviter }, { person: { name: "cat" } }]);
        expect(await referrals.ofAccount("nobody")).toEqual({ inviter: null, invited: [] });
      });

      it("the tables themselves take no row that means nothing, and a parcel goes with its owner", async () => {
        const referral = (values: string) => query(`INSERT INTO referrals (invited_id, inviter_id, created_at, played_at, paid_at) VALUES (${values})`);
        await expect(referral("'ann', 'ann', 1, NULL, NULL")).rejects.toThrow();
        await expect(referral("'bob', 'ann', 1, NULL, 1")).rejects.toThrow();
        await expect(referral("'bob', 'nobody', 1, NULL, NULL")).rejects.toThrow();
        const parcel = (userId: string, kind: string, coins: number) =>
          query(`INSERT INTO parcels (user_id, ref, kind, coins, params, created_at) VALUES ('${userId}', 'r', '${kind}', ${coins}, '{}', 1)`);
        await expect(parcel("ann", "box", 1)).rejects.toThrow();
        await expect(parcel("ann", "small", -1)).rejects.toThrow();
        await expect(parcel("nobody", "small", 1)).rejects.toThrow();
        await parcel("ann", "small", 1);
        await expect(parcel("ann", "club", 1)).rejects.toThrow();
        await storage.hardDeleteUser("ann");
        expect([await rows(), await query("SELECT ref FROM parcels"), await query("SELECT code FROM invite_codes")]).toEqual([[], [], []]);
      });

      it("a fault of the database is not taken for a deleted account", async () => {
        await join("bob");
        await query("DROP TABLE friendships");
        await expect(referrals.claim("bob", code, NOW)).rejects.toThrow("friendships");
        expect([await gifts(), await rows()]).toEqual([[], []]);
      });

      it("everything at once with the deletion of either account is answered, and gives nothing to who is not there", async () => {
        for (let round = 0; round < 30; round += 1) {
          const [host, guest, next] = [`host-${round}`, `guest-${round}`, `next-${round}`];
          await join(host, NOW - DAY);
          const own = await referrals.codeOf(host, NOW - DAY);
          for (const id of [guest, next, `${guest}-waits`]) await join(id);
          for (const id of [guest, `${guest}-waits`]) await referrals.claim(id, own, NOW);
          await query(`UPDATE referrals SET played_at = ${NOW - 1} WHERE invited_id = '${guest}-waits'`);
          const deeds = [referrals.played(guest, NOW), referrals.claim(next, own, NOW), referrals.payInviter(host, NOW), referrals.played(guest, NOW)];
          const deleted = round % 2 === 0 ? host : guest;
          const [gone, ...ended] = await Promise.allSettled([storage.hardDeleteUser(deleted), ...deeds]);

          expect(gone).toEqual({ status: "fulfilled", value: "deleted" });
          expect(ended.filter(({ status }) => status === "rejected")).toEqual([]);
          expect((await gifts()).filter((line) => line.startsWith(`${deleted}: `))).toEqual([]);
          // The friend has the whole of their own, whatever became of the inviter.
          if (deleted === host) expect(await waiting(guest)).toBe(joined + played);
        }
      });
    });

    it("accounts that blocked each other are deleted at once, and none is refused because they waited for each other", async () => {
      for (let round = 0; round < 40; round += 1) {
        const ids = ["ann", "bob", "cat"].map((name) => `${name}-${round}`);
        for (const id of ids) await storage.createUser(makeUser({ id, username: id, usernameNorm: id }));
        for (const id of ids) {
          for (const other of ids.filter((one) => one !== id)) await query(`INSERT INTO user_blocks (user_id, blocked_id, created_at) VALUES ('${id}', '${other}', 1)`);
        }
        expect(await Promise.allSettled(ids.map((id) => storage.hardDeleteUser(id)))).toEqual(ids.map(() => ({ status: "fulfilled", value: "deleted" })));
      }
      expect(await query("SELECT user_id FROM user_blocks")).toEqual([]);
    });

    describe("the tables of Teams", () => {
      const NOW = 1_800_000_000_000;
      type Row = Readonly<Record<string, string | number | null>>;

      beforeEach(async () => {
        for (const id of ["ann", "bob"]) await storage.createUser(makeUser({ id, username: id, usernameNorm: id }));
      });

      const literal = (value: string | number | null) => (typeof value === "string" ? `'${value}'` : String(value));
      const add = (table: string, row: Row) => query(`INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).map(literal).join(", ")})`);
      /** One row that is right for each table. Each test changes in it only what it is about. */
      const RIGHT = {
        teams: { id: "owls", name: "Night Owls", name_key: "nightowls", tag: "OWL", tag_key: "owl", crest: "crest", leader_id: "ann", invite_code: "code", closed_through: "20270114", created_at: NOW },
        team_members: { user_id: "ann", team_id: "owls", joined_at: NOW },
        team_departures: { user_id: "ann", team_id: "owls", left_at: NOW, how: "left" },
        team_applications: { team_id: "owls", user_id: "ann", created_at: NOW },
        team_requests: { id: "request", team_id: "owls", user_id: "ann", amount: 5, reason: "The cup", state: "open", created_at: NOW },
        team_ledger: { id: "line", team_id: "owls", delta: 5, balance: 5, reason: "deposit", ref: "ref", member_id: "ann", by_id: "ann", created_at: NOW },
        team_days: { team_id: "owls", day: "20270115", active: 1, level: 0 },
        team_messages: { team_id: "owls", seq: 1, kind: "text", author_id: "ann", text: "Hello", sent_id: "sent", created_at: NOW },
        crystal_investments: { id: "invested", team_id: "owls", user_id: "ann", amount: 5, created_at: NOW },
        crystal_keepers: { user_id: "ann", level: 10, team_id: "owls", created_at: NOW }
      } as const satisfies Readonly<Record<string, Row>>;
      type Table = keyof typeof RIGHT;
      const write = (table: Table, change: Row = {}) => add(table, { ...RIGHT[table], ...change });
      const TABLES = Object.keys(RIGHT) as readonly Table[];
      /** How both databases say which rule a row broke. */
      const TAKEN = /unique constraint/iu;
      const WRONG = /check constraint/iu;
      const MISSING = /not.null constraint/iu;
      const NOBODY = /foreign key constraint/iu;

      it("an account is in one team", async () => {
        await write("teams");
        await write("teams", { id: "foxes", name_key: "foxes", tag_key: "fox", invite_code: "other" });
        await write("team_members");

        await expect(write("team_members", { team_id: "foxes" })).rejects.toThrow(TAKEN);
        await write("team_members", { user_id: "bob" });
        expect(await query("SELECT user_id, team_id FROM team_members ORDER BY user_id")).toEqual([
          { user_id: "ann", team_id: "owls" },
          { user_id: "bob", team_id: "owls" }
        ]);
      });

      it("two open teams have neither one name nor one tag; a closed one frees both, and any number of closed ones may have had them", async () => {
        const again = (id: string, change: Row = {}) => write("teams", { id, invite_code: id, ...change });
        await write("teams");
        await expect(again("second", { tag: "TWO", tag_key: "two" })).rejects.toThrow(TAKEN);
        await expect(again("second", { name_key: "two", tag: "\u041eWL" })).rejects.toThrow(TAKEN);

        for (const [open, next] of [["owls", "second"], ["second", "third"]] as const) {
          await query(`UPDATE teams SET closed_at = ${NOW} WHERE id = '${open}'`);
          await again(next);
          await expect(again("too many")).rejects.toThrow(TAKEN);
        }
        expect(await query("SELECT id FROM teams WHERE closed_at IS NULL")).toEqual([{ id: "third" }]);
      });

      it("a bank holds more than a purse can, and never less than nothing; every time has room", async () => {
        const rich = 30_000_000_000;
        await write("teams", { bank: rich, invested: rich, leader_mail_for: NOW, disbands_at: NOW, payouts_from: NOW });
        await write("team_applications", { refused_at: NOW });
        await write("team_ledger", { delta: -rich, balance: rich });
        await write("team_days", { income: rich });
        await write("team_requests", { amount: rich, granted: rich, state: "approved", decided_at: NOW });
        await write("team_departures", { share: rich });
        await write("team_members", { back_until: rich });
        for (const [table, columns] of [["teams", ["bank", "invested"]], ["team_members", ["back_until"]], ["team_ledger", ["balance"]], ["team_days", ["income"]], ["team_requests", ["amount", "granted"]], ["team_departures", ["share"]]] as const) {
          const [row] = (await query(`SELECT ${columns.join(", ")} FROM ${table}`)) as readonly Record<string, unknown>[];
          expect(Object.values(row!).map((value) => integer.parse(value))).toEqual(columns.map(() => rich));
        }
        await expect(query(`UPDATE teams SET bank = bank - ${rich + 1}`)).rejects.toThrow(WRONG);
        await expect(query(`UPDATE teams SET invested = -1`)).rejects.toThrow(WRONG);
      });

      it("a new team has nothing yet, and a day whose books are closed is not paid until it says so", async () => {
        await write("teams");
        await write("team_members");
        await write("team_days");
        await write("team_departures");
        expect(await query("SELECT bank, invested, level, back_level, played_days, last_seq, disbands_at, disbands_by, payouts_from, leader_mail_for, closed_at FROM teams")).toMatchObject([
          { level: 0, back_level: 0, played_days: 0, last_seq: 0, disbands_at: null, disbands_by: null, payouts_from: null, leader_mail_for: null, closed_at: null }
        ]);
        expect(await query("SELECT id FROM teams WHERE bank = 0 AND invested = 0")).toHaveLength(1);
        expect(await query("SELECT read_seq, shown_day, shown_level FROM team_members WHERE back_until = 0")).toEqual([{ read_seq: 0, shown_day: null, shown_level: 0 }]);
        expect(await query("SELECT income FROM team_days")).toEqual([{ income: null }]);
        expect(await query("SELECT seen, share FROM team_departures")).toEqual([{ seen: 0, share: null }]);
      });

      it("nothing is written twice: not a day, a movement of the bank, an investment or how the last team ended", async () => {
        // Decided, or the rule of the one open request would answer for the key.
        const change = (table: Table): Row => (table === "team_requests" ? { state: "declined", decided_at: NOW } : {});
        for (const table of TABLES) {
          await write(table, change(table));
          await expect(write(table, change(table)), table).rejects.toThrow(TAKEN);
        }
      });

      it("an account has one open request, and as many decided ones as it likes", async () => {
        await write("teams");
        await write("team_requests", { id: "first", state: "declined", decided_at: NOW });
        await write("team_requests", { id: "second", state: "approved", granted: 3, decided_at: NOW });
        await write("team_requests");
        await expect(write("team_requests", { id: "third" })).rejects.toThrow(TAKEN);
        await write("team_requests", { id: "third", user_id: "bob" });
      });

      it("a message sent again is not there twice; another's may have the same mark, and what the house says has none", async () => {
        await write("teams");
        await write("team_messages");
        await expect(write("team_messages", { seq: 2 })).rejects.toThrow(TAKEN);
        await write("team_messages", { seq: 2, author_id: "bob" });
        for (const seq of [3, 4]) await write("team_messages", { seq, kind: "a kind of a later release", text: null, data: '{"coins":5}', sent_id: null });
        await expect(write("team_messages", { sent_id: "another" })).rejects.toThrow(TAKEN);
        expect(await query("SELECT seq, keep FROM team_messages ORDER BY seq")).toEqual([1, 2, 3, 4].map((seq) => ({ seq, keep: 0 })));
      });

      it("the tables themselves take no row that means nothing", async () => {
        await write("teams");
        const wrong: readonly (readonly [Table, Row])[] = [
          ["teams", { id: "b", name_key: "b", tag_key: "b", invite_code: "b", level: 31 }],
          ["teams", { id: "b", name_key: "b", tag_key: "b", invite_code: "b", level: -1 }],
          ["team_departures", { how: "bored" }],
          ["team_departures", { seen: 2 }],
          ["team_requests", { amount: 0 }],
          ["team_requests", { state: "lost", decided_at: NOW }],
          ["team_requests", { granted: 5 }],
          ["team_requests", { decided_at: NOW }],
          ["team_requests", { state: "approved", decided_at: NOW }],
          ["team_requests", { state: "declined" }],
          ["team_ledger", { delta: 0 }],
          ["team_ledger", { balance: -1 }],
          ["team_days", { active: 0 }],
          ["team_days", { active: 11 }],
          ["team_days", { income: -1 }],
          ["team_messages", { seq: 0 }],
          ["team_messages", { text: null }],
          ["team_messages", { kind: "joined" }],
          ["team_messages", { keep: 2 }],
          ["crystal_investments", { amount: 0 }]
        ];
        for (const [table, change] of wrong) await expect(write(table, change), `${table} ${JSON.stringify(change)}`).rejects.toThrow(WRONG);
        await expect(write("teams", { id: "b", name_key: "b", tag_key: "b" })).rejects.toThrow(TAKEN);
        for (const table of TABLES) {
          // A departure and a trophy outlive what is known of their team, so they only name it.
          if (table !== "teams" && table !== "team_departures" && table !== "crystal_keepers") await expect(write(table, { team_id: "nobody" }), table).rejects.toThrow(NOBODY);
        }
      });

      it("only what may be unknown can be left empty", async () => {
        await write("teams");
        const counted: Partial<Record<Table, readonly string[]>> = {
          teams: ["bank", "invested", "level", "back_level", "played_days", "last_seq"],
          team_members: ["read_seq", "shown_level", "back_until"],
          team_departures: ["seen"],
          team_messages: ["keep"]
        };
        const mayBeEmpty = ["team_ledger.member_id", "team_ledger.by_id", "team_messages.author_id", "team_messages.text", "team_messages.sent_id", "crystal_investments.user_id"];
        for (const table of TABLES) {
          for (const column of [...Object.keys(RIGHT[table]), ...(counted[table] ?? [])]) {
            const name = `${table}.${column}`;
            if (!mayBeEmpty.includes(name)) await expect(write(table, { [column]: null }), name).rejects.toThrow(MISSING);
          }
        }
      });

      it("a deleted account takes its own rows along, and the books, the chat and the crystal stay whole without its name", async () => {
        for (const table of TABLES) await write(table);
        await query("UPDATE teams SET last_seq = 2");
        await write("team_ledger", { id: "by bob", delta: -2, balance: 3, reason: "grant", by_id: "bob" });
        await write("team_ledger", { id: "of bob", delta: 4, balance: 7, member_id: "bob", by_id: "bob" });
        await write("team_messages", { seq: 2, author_id: "bob" });
        await write("team_members", { user_id: "bob" });

        expect(await storage.hardDeleteUser("ann")).toBe("deleted");

        expect(await query("SELECT user_id FROM team_members")).toEqual([{ user_id: "bob" }]);
        for (const table of ["team_departures", "team_applications", "team_requests", "crystal_keepers"]) expect(await query(`SELECT user_id FROM ${table}`), table).toEqual([]);
        const lines = (await query("SELECT id, delta, balance, member_id, by_id FROM team_ledger ORDER BY id")) as readonly Record<string, unknown>[];
        expect(lines.map((line) => ({ ...line, delta: integer.parse(line.delta), balance: integer.parse(line.balance) }))).toEqual([
          { id: "by bob", delta: -2, balance: 3, member_id: null, by_id: "bob" },
          { id: "line", delta: 5, balance: 5, member_id: null, by_id: null },
          { id: "of bob", delta: 4, balance: 7, member_id: "bob", by_id: "bob" }
        ]);
        // The last two say that Ann has left, and who leads now.
        expect(await query("SELECT seq, author_id, text FROM team_messages ORDER BY seq")).toEqual([
          { seq: 1, author_id: null, text: "Hello" },
          { seq: 2, author_id: "bob", text: "Hello" },
          { seq: 3, author_id: null, text: null },
          { seq: 4, author_id: "bob", text: null }
        ]);
        expect(await query("SELECT user_id, amount FROM crystal_investments")).toEqual([{ user_id: null, amount: 5 }]);
        expect(await query("SELECT id, leader_id FROM teams")).toEqual([{ id: "owls", leader_id: "bob" }]);
        expect(await query("SELECT day FROM team_days")).toEqual([{ day: "20270115" }]);
      });
    });

    describe("the pictures of crests", () => {
      const [OWLS, SMALL, NOBODYS] = ["2-8-3-7-4-6-v1", "2-8-3-7-4-1-v1", "3-7-12-4-11-2-v1"] as const;
      const pictures = (first: number) => ({ 96: Uint8Array.of(first, 0, 255), 256: Uint8Array.of(first, 1), 1024: Uint8Array.of(first, 2) });
      const wear = (id: string, crest: string, closedAt: number | null = null) =>
        query(`INSERT INTO teams (id, name, name_key, tag, tag_key, crest, leader_id, invite_code, closed_through, created_at, closed_at)
               VALUES ('${id}', '${id}', '${id}', '${id}', '${id}', '${crest}', 'ann', '${id}', '20270114', 1, ${closedAt})`);

      it("come back as they were kept, each in its width", async () => {
        await storage.keepTeamCrest(OWLS, pictures(7), 5);
        await storage.keepTeamCrest(SMALL, pictures(8), 6);
        for (const [code, first] of [[OWLS, 7], [SMALL, 8]] as const) {
          const kept = await Promise.all(([96, 256, 1024] as const).map((size) => storage.findTeamCrest(code, size)));
          expect(kept.map(({ bytes }) => [...bytes!])).toEqual([[first, 0, 255], [first, 1], [first, 2]]);
        }
        expect((await query("SELECT code, created_at FROM team_crests ORDER BY created_at")).map((row) => Object.values(row as object).map(String))).toEqual([[OWLS, "5"], [SMALL, "6"]]);
      });

      it("never change: two servers that draw one at once keep one, whole", async () => {
        await Promise.all([1, 2, 3, 4].map((first) => storage.keepTeamCrest(OWLS, pictures(first), first)));
        const [small, large] = await Promise.all([storage.findTeamCrest(OWLS, 96), storage.findTeamCrest(OWLS, 1024)]);
        expect(small.bytes![0]).toBe(large.bytes![0]);
        await storage.keepTeamCrest(OWLS, pictures(9), 9);
        expect((await storage.findTeamCrest(OWLS, 96)).bytes).toEqual(small.bytes);
      });

      it("that are not drawn yet are told from those no team has: by the crest itself, or by the one it stands for", async () => {
        const nothing = { bytes: null, isWorn: false };
        expect(await storage.findTeamCrest(OWLS, 96)).toEqual(nothing);
        await wear("owls", OWLS);
        const missing = { bytes: null, isWorn: true };
        expect(await storage.findTeamCrest(OWLS, 96)).toEqual(missing);
        expect(await storage.findTeamCrest(SMALL, 256, OWLS)).toEqual(missing);
        expect([await storage.findTeamCrest(SMALL, 256), await storage.findTeamCrest(NOBODYS, 1024)]).toEqual([nothing, nothing]);
        // Kept under the crest that stands for it, it is still not drawn itself.
        await storage.keepTeamCrest(OWLS, pictures(7), 5);
        expect(await storage.findTeamCrest(SMALL, 96, OWLS)).toEqual(missing);
      });

      it("are drawn for a closed team too: a page may still show it", async () => {
        await wear("owls", OWLS, 5);
        expect(await storage.findTeamCrest(OWLS, 96)).toEqual({ bytes: null, isWorn: true });
      });
    });

    describe("teams: founded, asked, let in, left and closed", () => {
      const NOW = 1_800_000_000_000;
      /** Since when who is here now has been. */
      const here = new Map<string, number>();
      /** The switch `crystal`. */
      let isCrystalOn: boolean;
      const presence: Presence = { onlineSince: (userId) => here.get(userId), absentSince: (now) => now - AWAY_MS, isCrystalOn: () => isCrystalOn };
      let teams: TeamStore;

      beforeEach(async () => {
        here.clear();
        isCrystalOn = true;
        teams = new TeamStore(storage, presence);
        for (const id of ["ann", "bob", "cat"]) await join(id);
      });

      const join = async (id: string, coins = TEAM_PRICE) => {
        await storage.createUser(makeUser({ id, username: id.toUpperCase(), usernameNorm: id }));
        await earn(id, coins);
      };
      const earn = (id: string, coins: number) => storage.applyLedger({ id: `${id}+${coins}`, userId: id, delta: coins, reason: "admin_adjust", ref: `${id}+${coins}`, now: 1 });
      const called = (text: string) => ({ ok: true, text, key: text.toLowerCase() }) as const;
      const found = (founderId: string, change: Partial<NewTeam> = {}) =>
        teams.found({ founderId, pressId: "press", name: called("Night Owls"), tag: called("OWL"), crest: "3-7-12-4-11-2-v1", ...change }, NOW);
      /** The team's id; it has a name and a tag of its own. */
      const teamOf = async (founderId: string): Promise<string> => {
        const answer = await found(founderId, { name: called(`Of ${founderId}`), tag: called(founderId) });
        if (typeof answer === "string") throw new Error(answer);
        return answer.teamId;
      };
      /** Makes somebody a member without asking anybody. */
      const put = (teamId: string, userId: string, joinedAt = NOW + 1) => query(`INSERT INTO team_members (user_id, team_id, joined_at) VALUES ('${userId}', '${teamId}', ${joinedAt})`);
      const leave = (userId: string, teamId: string) => teams.leave(userId, teamId, NOW + 5);
      /** As the server does it. `changed`: every team it was told of. */
      const deleteAccount = (userId: string, at = NOW + 5, changed: string[] = []) => storage.hardDeleteUser(userId, { ...presence, now: at, changed: (teamId) => void changed.push(teamId) });
      /** As a release does it that knows no teams. */
      const deleteWithoutTeam = (userId: string) => query(`DELETE FROM users WHERE id = '${userId}'`);
      const members = async () => ((await query("SELECT user_id FROM team_members ORDER BY user_id")) as readonly { user_id: string }[]).map((row) => row.user_id);
      const openTeams = async () => ((await query("SELECT name FROM teams WHERE closed_at IS NULL ORDER BY name")) as readonly { name: string }[]).map((row) => row.name);
      const leaderOf = async (teamId: string) => ((await query(`SELECT leader_id FROM teams WHERE id = '${teamId}'`)) as readonly { leader_id: string }[])[0]!.leader_id;
      const isClosed = async (teamId: string) => (await query(`SELECT id FROM teams WHERE id = '${teamId}' AND closed_at = ${NOW + 5}`)).length === 1;
      const paid = async () => ((await query("SELECT user_id, ref FROM coin_ledger WHERE reason = 'team_create' ORDER BY user_id")) as readonly { user_id: string; ref: string }[]).map((row) => `${row.user_id} ${row.ref}`);
      /** What the chat tells of a team, as "number kind, whose account, the name in it". */
      const lines = async (teamId: string) =>
        ((await query(`SELECT seq, kind, author_id, data FROM team_messages WHERE team_id = '${teamId}' ORDER BY seq`)) as readonly { seq: number; kind: string; author_id: string; data: unknown }[]).map(
          ({ seq, kind, author_id, data }) => `${seq} ${kind}, ${author_id}, ${((typeof data === "string" ? JSON.parse(data) : data) as { name: string }).name}`
        );
      /** The books of the bank, with every number read as one. */
      const books = async () =>
        ((await query("SELECT team_id, delta, balance, reason, ref, member_id, by_id, created_at FROM team_ledger")) as readonly { readonly team_id: string; readonly reason: string; readonly ref: string; readonly member_id: string | null; readonly by_id: string | null; readonly [column: string]: unknown }[]).map((row) => ({
          ...row,
          delta: integer.parse(row.delta),
          balance: integer.parse(row.balance),
          created_at: integer.parse(row.created_at)
        }));
      /** So many ask the database at once from now on: else those that come first are done before the others are connected. */
      const openLines = () => Promise.all(Array.from({ length: 6 }, () => storage.getUserById("ann")));
      const rejected = (answers: readonly PromiseSettledResult<unknown>[]) => answers.flatMap((answer) => (answer.status === "rejected" ? [String(answer.reason)] : []));

      it("with one coin too few there is no team and all coins are there", async () => {
        await join("dan", TEAM_PRICE - 1);
        expect(await found("dan")).toBe("insufficient_coins");
        expect(await storage.getBalance("dan")).toBe(9_999_999);
        expect([await openTeams(), await members(), await paid(), await query("SELECT seq FROM team_messages")]).toEqual([[], [], [], []]);

        // The same press again, once the coin is there.
        await earn("dan", 1);
        expect(await found("dan")).toMatchObject({ balance: 0, isNew: true });
      });

      it("a team costs 10,000,000 coins, which are gone, and its founder leads it alone", async () => {
        await earn("ann", 7);
        const answer = await found("ann");
        expect(answer).toEqual({ teamId: expect.any(String), balance: 7, isNew: true });
        const { teamId } = answer as Founded;

        const [team] = (await query("SELECT * FROM teams")) as readonly Record<string, unknown>[];
        expect({ ...team, bank: integer.parse(team!.bank), created_at: integer.parse(team!.created_at) }).toMatchObject({
          id: teamId, name: "Night Owls", name_key: "night owls", tag: "OWL", tag_key: "owl", crest: "3-7-12-4-11-2-v1", leader_id: "ann",
          bank: 0, level: 0, closed_through: "20270114", last_seq: 1, created_at: NOW, closed_at: null
        });
        expect(inviteCodeSchema.safeParse(team!.invite_code).success).toBe(true);
        expect(await query(`SELECT user_id, team_id, read_seq FROM team_members WHERE joined_at = ${NOW}`)).toEqual([{ user_id: "ann", team_id: teamId, read_seq: 1 }]);
        expect(await lines(teamId)).toEqual(["1 created, ann, ANN"]);

        expect(await storage.getBalance("ann")).toBe(7);
        expect(await storage.sumCoins()).toEqual({ purses: 2 * TEAM_PRICE + 7, banks: 0 });
        expect((await storage.coinFlows(NOW)).filter(({ reason }) => reason === "team_create")).toEqual([{ reason: "team_create", inflow: 0, outflow: 10_000_000, players: 1 }]);
        expect((await storage.exportUserLedger("ann")).filter(({ reason }) => reason === "team_create")).toMatchObject([{ delta: -10_000_000, ref: teamId, createdAt: NOW }]);
      });

      it("the same press is one team, sent again, sent many times at once, and also when its founder has left", async () => {
        await earn("ann", 2 * TEAM_PRICE);
        await openLines();
        const answers = (await Promise.all([1, 2, 3, 4].map(() => found("ann")))) as readonly Founded[];
        const { teamId } = answers[0]!;
        expect(answers.map(({ isNew }) => isNew).sort()).toEqual([false, false, false, true]);
        for (const answer of answers) expect(answer).toMatchObject({ teamId, balance: 2 * TEAM_PRICE });

        // An answer was lost, and the page has another name in its fields by now: it is told of the team there is.
        const again = { teamId, balance: 2 * TEAM_PRICE, isNew: false };
        expect(await found("ann", { name: called("Foxes"), tag: called("FOX") })).toEqual(again);
        await leave("ann", teamId);
        expect(await found("ann")).toEqual(again);
        expect([await openTeams(), await paid(), await members()]).toEqual([[], [`ann ${teamId}`], []]);

        // A press counts for one account: another's with the same id is a press of its own.
        expect(await found("bob")).toMatchObject({ teamId: expect.not.stringMatching(teamId), balance: 0, isNew: true });
      });

      it("two found one name at once, or one tag: one has the team and the other all coins", async () => {
        for (let round = 0; round < 10; round += 1) {
          const rivals = [`one-${round}`, `two-${round}`];
          for (const id of rivals) await join(id);
          await openLines();
          const isName = round % 2 === 0;
          const answers = await Promise.all(rivals.map((id) => found(id, isName ? { name: called(`Same ${round}`), tag: called(id) } : { name: called(id), tag: called(`T${round}`) })));
          expect(answers.filter((answer) => typeof answer === "string")).toEqual([isName ? "name_taken" : "tag_taken"]);
          expect((await Promise.all(rivals.map((id) => storage.getBalance(id)))).sort()).toEqual([0, TEAM_PRICE]);
        }
        expect([(await openTeams()).length, (await members()).length, (await paid()).length]).toEqual([10, 10, 10]);
      });

      it("one account founds one team, however many it asks for at once", async () => {
        await earn("ann", 9 * TEAM_PRICE);
        await openLines();
        const names = ["Owls", "Foxes", "Bears", "Wolves"];
        const answers = await Promise.all(names.map((name) => found("ann", { pressId: name, name: called(name), tag: called(name) })));
        expect(answers.filter((answer) => typeof answer === "string")).toEqual(["in_team", "in_team", "in_team"]);
        expect([(await openTeams()).length, await members(), (await paid()).length, await storage.getBalance("ann")]).toEqual([1, ["ann"], 1, 9 * TEAM_PRICE]);
      });

      it("says first what the player can do nothing about", async () => {
        await found("ann");
        await join("dan", 1);
        expect(await found("ann", { pressId: "another" })).toBe("in_team");
        expect(await found("dan")).toBe("name_taken");
        expect(await found("dan", { name: called("Foxes") })).toBe("tag_taken");
        expect(await found("dan", { name: called("Foxes"), tag: called("FOX") })).toBe("insufficient_coins");
        expect(await found("nobody", { name: called("Foxes"), tag: called("FOX") })).toBe("gone");
      });

      describe("another name, tag or crest by the house", () => {
        const mend = (teamId: string, name: string, tag?: string) => teams.mend({ teamId, name: called(name), tag: tag === undefined ? undefined : called(tag), reason: "A rude name", ip: "10.0.0.1" }, NOW + 5);
        const signs = async (teamId: string) => (await query(`SELECT name, name_key, tag, tag_key, crest FROM teams WHERE id = '${teamId}'`))[0];

        it("is written with one entry of the old and the new, and one line of the chat; who has asked to join is named to be told", async () => {
          const teamId = await teamOf("ann");
          await teams.apply("cat", teamId, NOW);
          await teams.apply("bob", teamId, NOW);
          await teams.refuse({ leaderId: "ann", teamId, applicantId: "bob" }, NOW);
          expect(await mend(teamId, "Foxes")).toEqual({ isNew: true, applicants: ["bob", "cat"] });
          expect(await signs(teamId)).toEqual({ name: "Foxes", name_key: "foxes", tag: "ann", tag_key: "ann", crest: "3-7-12-4-11-2-v1" });
          expect(await mend(teamId, "Foxes")).toEqual({ isNew: false, applicants: [] });
          expect(await storage.listAdminAudit(10, 0)).toMatchObject([
            { action: "team.mend", targetType: "team", targetId: teamId, ip: "10.0.0.1", createdAt: NOW + 5, summary: "Team “Of ann”: the name is “Foxes” now: A rude name", diff: { before: { name: "Of ann" }, after: { name: "Foxes" }, reason: "A rude name" } }
          ]);
          expect(await query(`SELECT seq, kind, author_id, text FROM team_messages WHERE seq > 1`)).toEqual([{ seq: 2, kind: "renamed", author_id: null, text: null }]);
        });

        it.each(["admin_audit_log", "team_messages"])("is written whole, or nothing of it: without %s", async (table) => {
          const teamId = await teamOf("ann");
          const before = await signs(teamId);
          await query(`ALTER TABLE ${table} RENAME TO away`);
          await expect(mend(teamId, "Foxes")).rejects.toThrow();
          await query(`ALTER TABLE away RENAME TO ${table}`);
          expect([await signs(teamId), await storage.listAdminAudit(10, 0), await query("SELECT seq FROM team_messages")]).toEqual([before, [], [{ seq: 1 }]]);
        });

        it("two teams never get the same name or tag, however close they come", async () => {
          const [ofAnn, ofBob] = [await teamOf("ann"), await teamOf("bob")];
          await openLines();
          for (let round = 0; round < 10; round += 1) {
            const answers = await Promise.allSettled([mend(ofAnn, `Foxes ${round}`, `F${round}`), mend(ofBob, `Foxes ${round}`, `F${round}`)]);
            expect(rejected(answers)).toEqual([]);
            expect(answers.map((answer) => (answer.status === "fulfilled" && typeof answer.value === "string" ? answer.value : "done")).sort(), `round ${round}`).toEqual(["done", "name_taken"]);
          }
          const answers = await Promise.allSettled([mend(ofAnn, "Night Owls"), found("cat")]);
          expect(rejected(answers)).toEqual([]);
          expect((await openTeams()).filter((name) => name === "Night Owls")).toHaveLength(1);
        });

        it("goes at once with whatever happens in the team, and with the deletion of whoever asks to join", async () => {
          const teamId = await teamOf("ann");
          await openLines();
          for (let round = 0; round < 10; round += 1) {
            const id = `new ${round}`;
            await join(id, 1);
            await teams.apply(id, teamId, NOW);
            const answers = await Promise.allSettled([mend(teamId, `Foxes ${round}`), teams.letIn({ leaderId: "ann", teamId, applicantId: id }, NOW), deleteAccount(id)]);
            expect(rejected(answers), `round ${round}`).toEqual([]);
          }
          expect((await signs(teamId) as { name: string }).name).toBe("Foxes 9");
        });
      });

      it("an invite code that another team has is drawn again, also when that team is closed", async () => {
        const codes = ["AAAAAA", "AAAAAA", "AAAAAA", "BBBBBB"];
        teams = new TeamStore(storage, presence, () => codes.shift()!);
        await leave("ann", await teamOf("ann"));
        await teamOf("bob");
        expect(await query("SELECT invite_code FROM teams ORDER BY invite_code")).toEqual([{ invite_code: "AAAAAA" }, { invite_code: "BBBBBB" }]);
        expect(await storage.getBalance("bob")).toBe(0);
      });

      it("who founds a team asks no other any more, and how their last one ended is over; after a refusal both are as they were", async () => {
        const teamId = await teamOf("ann");
        for (const id of ["bob", "cat"]) {
          await query(`INSERT INTO team_applications (team_id, user_id, created_at) VALUES ('${teamId}', '${id}', 1)`);
          await query(`INSERT INTO team_departures (user_id, team_id, left_at, how) VALUES ('${id}', 'gone', 1, 'removed')`);
        }
        const waiting = async () => [await query("SELECT user_id FROM team_applications ORDER BY user_id"), await query("SELECT user_id FROM team_departures ORDER BY user_id")];
        const [bob, cat] = [{ user_id: "bob" }, { user_id: "cat" }];
        expect(await found("bob", { name: called("Of ann") })).toBe("name_taken");
        expect(await waiting()).toEqual([[bob, cat], [bob, cat]]);
        await teamOf("bob");
        expect(await waiting()).toEqual([[cat], [cat]]);
      });

      it("who leaves takes nothing along: the bank stays, their open request ends, and what the others have is theirs", async () => {
        const teamId = await teamOf("ann");
        for (const id of ["bob", "cat"]) await put(teamId, id);
        // Cat was made the leader, and did not join first.
        await query(`UPDATE teams SET bank = 500, invested = 700, leader_id = 'cat' WHERE id = '${teamId}'`);
        const ask = (id: string, userId: string, state: string, decidedAt: number | null) =>
          query(`INSERT INTO team_requests (id, team_id, user_id, amount, reason, state, created_at, decided_at) VALUES ('${id}', '${teamId}', '${userId}', 5, 'x', '${state}', 1, ${decidedAt})`);
        await ask("old", "bob", "declined", 2);
        await ask("open", "bob", "open", null);
        await ask("of cat", "cat", "open", null);

        expect(await leave("bob", teamId)).toEqual({ closed: false });

        expect([await members(), await leaderOf(teamId), await lines(teamId)]).toEqual([["ann", "cat"], "cat", ["1 created, ann, ANN", "2 left, bob, BOB"]]);
        expect(await query(`SELECT id FROM teams WHERE bank = 500 AND invested = 700 AND closed_at IS NULL`)).toEqual([{ id: teamId }]);
        expect(await books()).toEqual([]);
        expect(await query(`SELECT id, state FROM team_requests WHERE decided_at IS NULL OR decided_at = ${NOW + 5} ORDER BY id`)).toEqual([{ id: "of cat", state: "open" }, { id: "open", state: "cancelled" }]);
        expect(await query(`SELECT user_id, team_id, how, share, reason, seen FROM team_departures WHERE left_at = ${NOW + 5}`)).toEqual([{ user_id: "bob", team_id: teamId, how: "left", share: null, reason: null, seen: 1 }]);
      });

      it("a leader who leaves, or whose account is gone, is followed by who joined first of those who are equally fresh", async () => {
        const teamId = await teamOf("ann");
        for (const id of ["dan", "eve"]) await join(id);
        await put(teamId, "bob", NOW + 3);
        await put(teamId, "eve", NOW + 2);
        await put(teamId, "dan", NOW + 2);
        await put(teamId, "cat", NOW + 4);

        expect(await leave("ann", teamId)).toEqual({ closed: false });
        expect([await leaderOf(teamId), await lines(teamId)]).toEqual(["dan", ["1 created, ann, ANN", "2 left, ann, ANN", "3 leader, dan, DAN"]]);

        await deleteAccount("dan");
        expect([await leaderOf(teamId), (await lines(teamId)).slice(3)]).toEqual(["eve", ["4 left, null, DAN", "5 leader, eve, EVE"]]);
      });

      const DAY = 86_400_000;
      const HOUR = DAY / 24;
      const seen = (id: string, at: number | null) => query(`UPDATE users SET last_seen_at = ${at} WHERE id = '${id}'`);
      const ban = (id: string, change: { readonly kind?: "temporary"; readonly expiresAt?: number; readonly revokedAt?: number } = {}) =>
        storage.createBan({ id: `ban of ${id}`, userId: id, ip: undefined, reason: "x", kind: "permanent", durationLabel: "x", expiresAt: undefined, createdAt: NOW, revokedAt: undefined, createdBy: "admin", ...change });

      it("a leader who was banned a second ago is followed by the freshest", async () => {
        const teamId = await teamOf("ann");
        for (const id of ["dan", "eve"]) await join(id);
        for (const [n, id] of ["bob", "cat", "dan", "eve"].entries()) await put(teamId, id, NOW + 1 + n);
        for (const [id, at] of [["ann", NOW + 4], ["bob", NOW + 1], ["cat", NOW + 3], ["dan", NOW + 2]] as const) await seen(id, at);
        await ban("ann");

        await leave("eve", teamId);

        expect([await leaderOf(teamId), await members(), (await lines(teamId)).at(-1)]).toEqual(["cat", ["ann", "bob", "cat", "dan"], "3 leader, cat, CAT"]);
      });

      const check = (teamId: string, at = NOW + 5) => teams.checkLeader(teamId, at);
      const handOver = (teamId: string, memberId: string, leaderId = "ann", at = NOW + 5) => teams.handOver({ leaderId, teamId, memberId }, at);

      it("a leader who is away for ten days is followed by the freshest, once; where all are away it is whoever comes first", async () => {
        const teamId = await teamOf("ann");
        for (const id of ["bob", "cat"]) await put(teamId, id);
        const at = NOW + 20 * DAY;
        await seen("ann", at - 10 * DAY + 1);
        await seen("bob", at - 2 * DAY);
        await seen("cat", at - DAY);
        expect([await check(teamId, at), await leaderOf(teamId)]).toEqual([{ isNew: false }, "ann"]);

        // Who is here now comes before who was seen last, and of two who are here the one who came last.
        here.set("bob", at - HOUR);
        expect([await check(teamId, at + 1), await leaderOf(teamId), await check(teamId, at + 1)]).toEqual([{ isNew: true }, "bob", { isNew: false }]);
        expect(await lines(teamId)).toEqual(["1 created, ann, ANN", "2 leader, bob, BOB"]);
        here.clear();
        expect([await check(teamId, at + 8 * DAY), await leaderOf(teamId)]).toEqual([{ isNew: true }, "cat"]);

        // The team sleeps. The one who comes first may be the leader, or not.
        const later = at + 60 * DAY;
        expect([await check(teamId, later), await leaderOf(teamId)]).toEqual([{ isNew: false }, "cat"]);
        await seen("cat", later);
        expect(await check(teamId, later)).toEqual({ isNew: false });
        await seen("ann", later + 30 * DAY);
        expect([await check(teamId, later + 30 * DAY), await leaderOf(teamId), await members()]).toEqual([{ isNew: true }, "ann", ["ann", "bob", "cat"]]);
      });

      it("a ban that is over, or was taken back, takes the team from nobody", async () => {
        const teamId = await teamOf("ann");
        await put(teamId, "bob");
        for (const id of ["ann", "bob"]) await seen(id, NOW);
        await ban("ann", { kind: "temporary", expiresAt: NOW + 5 });
        expect([await check(teamId), await leaderOf(teamId)]).toEqual([{ isNew: false }, "ann"]);
        expect([await check(teamId, NOW + 4), await leaderOf(teamId)]).toEqual([{ isNew: true }, "bob"]);
        await ban("bob", { revokedAt: NOW + 1 });
        expect([await check(teamId), await leaderOf(teamId)]).toEqual([{ isNew: false }, "bob"]);
      });

      it("a team whose leader's account is gone gets another; one in which nobody is, or that is closed, gets none", async () => {
        const teamId = await teamOf("ann");
        for (const id of ["bob", "cat"]) await put(teamId, id);
        await seen("cat", NOW);
        await deleteWithoutTeam("ann");
        // A last press of theirs, that was on its way.
        expect(await handOver(teamId, "bob")).toBe("not_leader");
        expect([await check(teamId), await leaderOf(teamId), (await lines(teamId)).at(-1)]).toEqual([{ isNew: true }, "cat", "2 leader, cat, CAT"]);

        for (const id of ["bob", "cat"]) await deleteWithoutTeam(id);
        expect([await check(teamId), await leaderOf(teamId), await check("no team")]).toEqual([{ isNew: false }, "cat", "gone"]);
        expect([await isClosed(teamId), await check(teamId)]).toEqual([true, "gone"]);
      });

      it("the leader hands the team over, stays a member, and can get it back", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        await put(owls, "cat");
        await join("dan");
        for (const [who, by] of [["bob", "ann"], ["dan", "ann"], ["nobody", "ann"]] as const) expect(await handOver(owls, who, by), who).toBe("not_member");
        for (const by of ["cat", "bob", "dan"]) expect(await handOver(owls, "cat", by), by).toBe("not_leader");
        expect([await handOver("no team", "cat"), await handOver(foxes, "bob")]).toEqual(["not_leader", "not_leader"]);
        expect(await handOver(owls, "ann")).toEqual({ isNew: false });
        expect([await leaderOf(owls), (await lines(owls)).length]).toEqual(["ann", 1]);

        expect(await handOver(owls, "cat")).toEqual({ isNew: true });

        expect([await leaderOf(owls), await leaderOf(foxes), await members()]).toEqual(["cat", "bob", ["ann", "bob", "cat"]]);
        expect(await handOver(owls, "cat")).toBe("not_leader");
        expect(await handOver(owls, "ann", "cat")).toEqual({ isNew: true });
        // Whom it is about, and who did it: the page says both.
        const told = (await query(`SELECT seq, kind, author_id, data FROM team_messages WHERE team_id = '${owls}' AND seq > 1 AND created_at = ${NOW + 5} ORDER BY seq`)) as readonly { data: unknown }[];
        expect(told.map(({ data, ...line }) => ({ ...line, data: typeof data === "string" ? JSON.parse(data) : data }))).toEqual([
          { seq: 2, kind: "leader", author_id: "cat", data: { name: "CAT", by: { id: "ann", name: "ANN" } } },
          { seq: 3, kind: "leader", author_id: "ann", data: { name: "ANN", by: { id: "cat", name: "CAT" } } }
        ]);
      });

      describe("a leader who is told that the team gets another", () => {
        const WEEK = 7 * DAY;
        /** When Ann, who leads, was last here. */
        const GONE = NOW + DAY;
        /** The absences that count at `at`: those that are a week old, and at most half a day older. */
        const absence = (at: number) => ({ after: at - WEEK - DAY / 2, until: at - WEEK });
        const due = (at = GONE + WEEK) => teams.withAbsentLeader(absence(at));
        const tell = (teamId: string, at = GONE + WEEK, by = teams) => by.noticeToLeader(teamId, absence(at), at);
        const mailFor = async (teamId: string) => integer.nullable().parse(((await query(`SELECT leader_mail_for FROM teams WHERE id = '${teamId}'`)) as readonly { leader_mail_for: unknown }[])[0]!.leader_mail_for);
        const address = (id: string, email: string | null = `${id}@post.example`) => query(`UPDATE users SET email = ${email === null ? "NULL" : `'${email}'`} WHERE id = '${id}'`);
        const ofAnn = { email: "ann@post.example", language: "en", team: "Of ann" };

        /** Bob was here an hour after Ann, and so he leads once she has been away for ten days. */
        const annsTeam = async (leader = "ann", member = "bob"): Promise<string> => {
          const teamId = await teamOf(leader);
          await put(teamId, member);
          await address(leader);
          await seen(leader, GONE);
          await seen(member, GONE + HOUR);
          return teamId;
        };

        it("is told once for each absence, from its seventh day on, by the name the team has then and in the language of the account", async () => {
          const teamId = await annsTeam();
          expect([await due(GONE + WEEK - 1), await tell(teamId, GONE + WEEK - 1), await mailFor(teamId)]).toEqual([[], undefined, null]);
          expect([await due(), await tell(teamId), await mailFor(teamId)]).toEqual([[teamId], ofAnn, GONE]);
          expect([await due(), await tell(teamId), await due(GONE + WEEK + HOUR), await tell(teamId, GONE + WEEK + HOUR)]).toEqual([[], undefined, [], undefined]);

          // She came, and stays away again.
          await seen("ann", GONE + WEEK);
          await seen("bob", GONE + WEEK + HOUR);
          await storage.setUserLanguage("ann", "lv", NOW);
          await query(`UPDATE teams SET name = 'Night Owls' WHERE id = '${teamId}'`);
          const again = GONE + 2 * WEEK;
          expect([await due(again), await tell(teamId, again)]).toEqual([[teamId], { ...ofAnn, language: "lv", team: "Night Owls" }]);
          // A language that only a newer release has.
          await query(`UPDATE user_preferences SET language = 'xx' WHERE user_id = 'ann'`);
          await query(`UPDATE teams SET leader_mail_for = NULL WHERE id = '${teamId}'`);
          expect(await tell(teamId, again)).toMatchObject({ language: "en" });
        });

        it("is told in the first half day or not at all: later fewer than three days are left", async () => {
          const teamId = await annsTeam();
          const late = GONE + WEEK + DAY / 2;
          expect([await due(late), await tell(teamId, late), await mailFor(teamId)]).toEqual([[], undefined, null]);
          expect([await due(late - 1), await tell(teamId, late - 1)]).toEqual([[teamId], ofAnn]);
        });

        it("is told nothing that will not come true: alone, or with others who are away longer or banned, they go on leading", async () => {
          const teamId = await annsTeam();
          const nobodyIsTold = async (why: string) => expect([await tell(teamId), await mailFor(teamId)], why).toEqual([undefined, null]);
          await seen("bob", GONE - 1);
          await nobodyIsTold("Bob is away longer");
          await seen("bob", null);
          await nobodyIsTold("nobody knows when Bob was here");
          here.set("bob", NOW);
          await ban("bob");
          await nobodyIsTold("Bob is banned");
          await query("DELETE FROM team_members WHERE user_id = 'bob'");
          await nobodyIsTold("alone");
          expect(await due()).toEqual([teamId]);

          await query("DELETE FROM bans");
          await put(teamId, "bob");
          expect(await tell(teamId)).toEqual(ofAnn);
        });

        it("nor is one who has no address, is banned, is here, does not lead any more, or whose team is closed or will be by then", async () => {
          const teamId = await annsTeam();
          const nobodyIsTold = async (why: string) => expect([await tell(teamId), await mailFor(teamId)], why).toEqual([undefined, null]);
          await address("ann", null);
          expect(await due()).toEqual([]);
          await nobodyIsTold("no address");
          await address("ann");
          await ban("ann");
          await nobodyIsTold("banned");
          await query("DELETE FROM bans");
          here.set("ann", GONE + WEEK - 1);
          await nobodyIsTold("here");
          here.clear();
          await query(`UPDATE teams SET disbands_at = ${GONE + 10 * DAY} WHERE id = '${teamId}'`);
          await nobodyIsTold("its last day is the tenth");
          await query(`UPDATE teams SET leader_id = 'bob' WHERE id = '${teamId}'`);
          await address("bob");
          await nobodyIsTold("Bob leads, and has been away for less than a week");
          await query(`UPDATE teams SET leader_id = 'gone' WHERE id = '${teamId}'`);
          await nobodyIsTold("who led it is deleted");
          await query(`UPDATE teams SET leader_id = 'ann', closed_at = ${NOW} WHERE id = '${teamId}'`);
          expect(await due()).toEqual([]);
          await nobodyIsTold("closed");
          expect(await tell("no team")).toBeUndefined();

          await query(`UPDATE teams SET disbands_at = ${GONE + 10 * DAY + 1}, closed_at = NULL WHERE id = '${teamId}'`);
          expect(await tell(teamId)).toEqual(ofAnn);
        });

        it("two leaders of one team are each told of their own absence, and nobody of an older one than was told of last", async () => {
          const teamId = await annsTeam();
          await tell(teamId);
          await address("bob");
          await put(teamId, "cat");
          await seen("cat", GONE + 2 * HOUR);
          await handOver(teamId, "bob");
          expect(await tell(teamId, GONE + WEEK + HOUR)).toEqual({ ...ofAnn, email: "bob@post.example" });
          // Ann leads again and has not been here meanwhile: she was told.
          await handOver(teamId, "ann", "bob");
          expect([await due(GONE + WEEK + HOUR), await tell(teamId, GONE + WEEK + HOUR)]).toEqual([[], undefined]);
        });

        it("who comes back as the team is looked at is not told", async () => {
          const teamId = await annsTeam();
          for (const after of [1, 2]) {
            await seen("ann", GONE);
            let asked = 0;
            const db: ScriptRunner = {
              runScript: (script, keep) =>
                storage.runScript(
                  (function* () {
                    let step = script.next();
                    while (!step.done) {
                      const answer = yield step.value;
                      asked += 1;
                      if (asked === after) yield { sql: `UPDATE users SET last_seen_at = @1 WHERE id = 'ann'`, values: [GONE + WEEK] };
                      step = script.next(answer);
                    }
                    return step.value;
                  })(),
                  keep
                )
            };
            expect([await tell(teamId, GONE + WEEK, new TeamStore(db, presence)), await mailFor(teamId)], `after ${after}`).toEqual([undefined, null]);
          }
        });

        it("by several servers at once is told by one of them, whoever leads the team by then", async () => {
          for (let turn = 0; turn < 10; turn += 1) {
            const [lead, next] = [`lead-${turn}`, `next-${turn}`];
            for (const id of [lead, next]) await join(id);
            const teamId = await annsTeam(lead, next);
            await openLines();
            const answers = await Promise.all([tell(teamId), tell(teamId), ...(turn % 2 === 0 ? [] : [handOver(teamId, next, lead)]), tell(teamId), tell(teamId)]);
            const told = answers.filter((answer) => answer !== undefined && typeof answer === "object" && "email" in answer);
            expect(told.length, `${turn}`).toBeLessThanOrEqual(1);
            if (turn % 2 === 0) expect(told).toEqual([{ ...ofAnn, email: `${lead}@post.example`, team: `Of ${lead}` }]);
            expect(await mailFor(teamId)).toBe(told.length === 1 ? GONE : null);
          }
        });

        it("at once with the deletion of the account, or of the one who would lead next: nobody waits in a circle", async () => {
          for (let turn = 0; turn < 10; turn += 1) {
            const [lead, next] = [`lead-${turn}`, `next-${turn}`];
            for (const id of [lead, next]) await join(id);
            const teamId = await annsTeam(lead, next);
            await openLines();
            const answers = await Promise.allSettled([tell(teamId), deleteAccount(turn % 2 === 0 ? lead : next, GONE + WEEK), tell(teamId)]);
            expect(rejected(answers)).toEqual([]);
            expect(await tell(teamId)).toBeUndefined();
          }
        });
      });

      it("nobody gets the team by hand from whom the game would take it at once: who is away, or banned", async () => {
        const teamId = await teamOf("ann");
        for (const id of ["bob", "cat"]) await put(teamId, id);
        const at = NOW + 20 * DAY;
        for (const [id, when] of [["ann", at], ["bob", at - 10 * DAY], ["cat", at]] as const) await seen(id, when);
        await ban("cat");
        for (const id of ["bob", "cat"]) expect(await handOver(teamId, id, "ann", at), id).toBe("away");
        expect([await leaderOf(teamId), (await lines(teamId)).length]).toEqual(["ann", 1]);
        await seen("bob", at - 10 * DAY + 1);
        expect(await handOver(teamId, "bob", "ann", at)).toEqual({ isNew: true });
      });

      it("handed to two at once, one has it; handed over as the leader or the next one is deleted, nobody waits in a circle, and somebody leads", async () => {
        for (let round = 0; round < 10; round += 1) {
          const [lead, next, other] = ["lead", "next", "other"].map((what) => `${what}-${round}`) as [string, string, string];
          for (const id of [lead, next, other]) await join(id);
          const teamId = await teamOf(lead);
          for (const id of [next, other]) await put(teamId, id);
          await openLines();
          const both = await Promise.all([handOver(teamId, next, lead), handOver(teamId, other, lead)]);
          expect(both).toEqual(expect.arrayContaining([{ isNew: true }, "not_leader"]));

          const leads = await leaderOf(teamId);
          const follows = leads === next ? other : next;
          const gone = round % 2 === 0 ? leads : follows;
          const answers = await Promise.allSettled([deleteAccount(gone), handOver(teamId, follows, leads), check(teamId), leave(lead, teamId)]);
          expect(rejected(answers)).toEqual([]);
          expect(await leaderOf(teamId)).toBe(gone === next ? other : next);
        }
      });

      it("random teams for 400 days, with two silences: none is without a leader, nor led by somebody absent while another is fresh", async () => {
        let seed = 11;
        const random = () => (seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff) / 0x7fffffff;
        const wrong: string[] = [];
        let [changes, asleep] = [0, 0];
        for (let team = 0; team < 2; team += 1) {
          let ids = Array.from({ length: 5 + team * 5 }, (_, n) => `${team}-${n}`);
          for (const id of ids) await join(id);
          const teamId = await teamOf(ids[0]!);
          for (const id of ids.slice(1)) await put(teamId, id);
          const lastSeen = new Map(ids.map((id) => [id, NOW]));
          const banned = new Set<string>();
          for (let day = 4; day <= 400; day += 4) {
            const at = NOW + day * DAY;
            here.clear();
            const isSilent = (day > 60 && day < 120) || (day > 230 && day < 290);
            for (const [n, id] of ids.entries()) {
              // The first of them come seldom, and hardly anybody every time.
              if (isSilent || random() > (n + 1) / (ids.length + 4)) continue;
              lastSeen.set(id, at - Math.floor(random() * DAY));
              if (random() < 0.3) here.set(id, lastSeen.get(id)!);
            }
            await query(`UPDATE users SET last_seen_at = CASE id ${[...lastSeen].map(([id, seenAt]) => `WHEN '${id}' THEN ${seenAt}`).join(" ")} END WHERE id LIKE '${team}-%'`);
            if (random() < 0.05 && ids.length - banned.size > 2) {
              const id = await leaderOf(teamId);
              if (!banned.has(id)) await ban(id);
              banned.add(id);
            }
            const before = await leaderOf(teamId);
            if (random() < 0.03 && ids.length > 2) {
              await teams.leave(before, teamId, at);
              ids = ids.filter((id) => id !== before);
              banned.delete(before);
            } else await check(teamId, at);

            const leader = await leaderOf(teamId);
            const isFresh = (id: string) => !banned.has(id) && (here.has(id) || at - lastSeen.get(id)! < 10 * DAY);
            const isAsleep = !ids.some(isFresh);
            if (!ids.includes(leader)) wrong.push(`${team}, day ${day}: nobody leads`);
            if (!isAsleep && !isFresh(leader)) wrong.push(`${team}, day ${day}: led by somebody absent`);
            if (leader !== before && ids.includes(before) && (isFresh(before) || (isAsleep && !banned.has(before)))) wrong.push(`${team}, day ${day}: changed for nothing`);
            changes += Number(leader !== before);
            asleep += Number(isAsleep);
          }
        }
        expect(wrong).toEqual([]);
        expect(changes).toBeGreaterThan(15);
        expect(asleep).toBeGreaterThan(30);
      });

      it("knows when anybody was last seen, or that nobody ever was", async () => {
        expect(await lastSight(storage)).toBeNull();
        await seen("ann", NOW + 1);
        await seen("bob", NOW);
        expect(await lastSight(storage)).toBe(NOW + 1);
      });

      it("with the last one the team closes: its bank is burned and written down, and its name is free", async () => {
        const rich = 30_000_000_000;
        const teamId = await teamOf("ann");
        await query(`UPDATE teams SET bank = ${rich} WHERE id = '${teamId}'`);

        expect(await leave("ann", teamId)).toEqual({ closed: true });

        expect(await isClosed(teamId)).toBe(true);
        expect(await query("SELECT id FROM teams WHERE bank = 0")).toEqual([{ id: teamId }]);
        expect(await books()).toEqual([{ team_id: teamId, delta: -rich, balance: 0, reason: "burned", ref: teamId, member_id: null, by_id: "ann", created_at: NOW + 5 }]);
        expect([await members(), await storage.getBalance("ann"), await lines(teamId)]).toEqual([[], 0, ["1 created, ann, ANN", "2 left, ann, ANN"]]);

        // Nothing in the bank is nothing to write down.
        const next = await found("bob", { name: called("Of ann"), tag: called("ann") });
        expect(await leave("bob", (next as Founded).teamId)).toEqual({ closed: true });
        expect(await books()).toHaveLength(1);
      });

      it("leaving is of one team: pressed again, or for a team one is not in, it changes nothing", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        await put(owls, "cat");
        await openLines();
        const answers = await Promise.all([1, 2, 3].map(() => leave("cat", owls)));
        expect(answers.filter((answer) => answer !== "not_member")).toEqual([{ closed: false }]);

        // The press comes a last time when its player is in another team already.
        await put(foxes, "cat");
        for (const [who, team] of [["cat", owls], ["ann", foxes], ["ann", "no team"], ["nobody", owls]] as const) expect(await leave(who, team), `${who} ${team}`).toBe("not_member");
        await leave("ann", owls);
        expect(await leave("ann", owls)).toBe("not_member");
        expect([await members(), (await lines(owls)).length, await lines(foxes)]).toEqual([["bob", "cat"], 3, ["1 created, bob, BOB"]]);
      });

      it("all leave at once: the last of them closes the team, once", async () => {
        for (let round = 0; round < 10; round += 1) {
          const ids = [1, 2, 3, 4].map((n) => `${round}-${n}`);
          for (const id of ids) await join(id);
          const teamId = await teamOf(ids[0]!);
          for (const id of ids.slice(1)) await put(teamId, id);
          await query(`UPDATE teams SET bank = 9 WHERE id = '${teamId}'`);
          await openLines();
          const answers = (await Promise.all(ids.map((id) => leave(id, teamId)))) as readonly Left[];
          expect(answers.filter(({ closed }) => closed)).toHaveLength(1);
          expect(await isClosed(teamId)).toBe(true);
        }
        expect(await books()).toHaveLength(10);
      });

      it("founded at once with the deletion of the account: neither waits for the other in a circle, and no coins are taken for nothing", async () => {
        for (let round = 0; round < 10; round += 1) {
          const id = `gone-${round}`;
          await join(id, 3 * TEAM_PRICE);
          await openLines();
          const press = (n: number) => found(id, { pressId: `${n}`, name: called(`${round} ${n}`), tag: called(`${round} ${n}`) });
          const [deleted, ...presses] = await Promise.allSettled([deleteAccount(id), press(1), press(1), press(2)]);

          expect(rejected([deleted, ...presses])).toEqual([]);
          const answers = presses.map((answer) => (answer.status === "fulfilled" && typeof answer.value === "string" ? answer.value : "founded"));
          for (const answer of answers) expect(["founded", "in_team", "gone"]).toContain(answer);
          expect(await query(`SELECT id FROM teams WHERE leader_id = '${id}'`)).toHaveLength(answers.includes("founded") ? 1 : 0);
        }
        expect([await members(), await paid()]).toEqual([[], []]);
      });

      it("left at once with the deletion of the account, or of who leads next: neither waits for the other in a circle, and nobody who is gone leads", async () => {
        for (let round = 0; round < 10; round += 1) {
          const [leader, next] = [`leader-${round}`, `next-${round}`];
          for (const id of [leader, next]) await join(id);
          const teamId = await teamOf(leader);
          await put(teamId, next);
          await openLines();
          const gone = round % 2 === 0 ? leader : next;
          const answers = await Promise.allSettled([deleteAccount(gone), leave(leader, teamId), leave(leader, teamId)]);

          expect(rejected(answers)).toEqual([]);
          const left = answers.slice(1).flatMap((answer) => (answer.status === "fulfilled" && typeof answer.value === "object" ? [answer.value as Left] : []));
          // Whoever goes last closes the team, by a press or with their account.
          expect(await isClosed(teamId)).toBe(gone === next);
          if (gone === leader) expect(await leaderOf(teamId)).toBe(next);
          else expect(left).toHaveLength(1);
        }
      });

      const apply = (userId: string, teamId: string, at = NOW + 1) => teams.apply(userId, teamId, at);
      const letIn = (teamId: string, applicantId: string, at = NOW + 2, leaderId = "ann") => teams.letIn({ leaderId, teamId, applicantId }, at);
      const refuse = (teamId: string, applicantId: string, at = NOW + 2, leaderId = "ann") => teams.refuse({ leaderId, teamId, applicantId }, at);
      const remove = (teamId: string, memberId: string, at = NOW + 5, leaderId = "ann") => teams.remove({ leaderId, teamId, memberId, reason: "We never saw you" }, at);
      const joinBy = async (teamId: string, userId: string, at = NOW + 1, leaderId = "ann") => {
        expect(await apply(userId, teamId, at)).toEqual({ isNew: true });
        expect(await letIn(teamId, userId, at, leaderId)).toEqual({ isNew: true });
      };
      /** Lets so many more in, past what anybody asks. */
      const fill = async (teamId: string, count: number) => {
        for (let n = 0; n < count; n += 1) {
          await join(`${teamId}-${n}`, 1);
          await put(teamId, `${teamId}-${n}`);
        }
      };
      const wait = async (userId: string, at = NOW + 3) => (await teams.applicationsOf(userId, at)).waiting.map(({ name }) => name);
      const refusals = async (userId: string, at = NOW + 3) => (await teams.applicationsOf(userId, at)).refusedBy.map(({ name }) => name);
      const askers = async (teamId: string, at = NOW + 3) => (await teams.applicants(teamId, at)).map(({ name }) => name);
      const applications = async () => ((await query("SELECT team_id, user_id FROM team_applications")) as readonly { team_id: string; user_id: string }[]).map((row) => `${row.user_id} ${row.team_id}`).sort();
      const departureOf = async (userId: string) => {
        const [row] = (await query(`SELECT team_id, left_at, how, share, reason, seen FROM team_departures WHERE user_id = '${userId}'`)) as readonly Record<string, unknown>[];
        return row && { ...row, left_at: integer.parse(row.left_at), share: row.share === null ? null : integer.parse(row.share) };
      };

      it("a team has ten members: the eleventh is refused, also when two are let in at once into the last place", async () => {
        const teamId = await teamOf("ann");
        await fill(teamId, TEAM_CONFIG.maxMembers - 2);
        for (const id of ["bob", "cat"]) expect(await apply(id, teamId)).toEqual({ isNew: true });
        await openLines();

        const answers = await Promise.all(["bob", "cat"].map((id) => letIn(teamId, id)));

        expect(answers).toContainEqual({ isNew: true });
        expect(answers).toContain("full");
        expect(await members()).toHaveLength(10);
        // The one who stayed outside goes on waiting, for a place may come free, and nobody else can ask now.
        const [outside] = answers[0] === "full" ? ["bob"] : ["cat"];
        expect(await wait(outside!)).toEqual(["Of ann"]);
        await join("dan", 1);
        expect(await apply("dan", teamId)).toBe("full");
        expect(await letIn(teamId, outside!)).toBe("full");

        await remove(teamId, `${teamId}-0`);
        expect(await letIn(teamId, outside!, NOW + 6)).toEqual({ isNew: true });
        expect(await members()).toHaveLength(10);
      });

      it("who was refused reads it once, also after a new login", async () => {
        const teamId = await teamOf("ann");
        await apply("bob", teamId);
        expect(await refuse(teamId, "bob")).toEqual({ isNew: true });
        expect([await wait("bob"), await askers(teamId)]).toEqual([[], []]);

        // Somewhere else, a month later: nobody has read it yet.
        teams = new TeamStore(storage, presence);
        const later = NOW + 30 * DAY;
        for (const _look of [1, 2]) expect(await teams.applicationsOf("bob", later)).toEqual({ waiting: [], refusedBy: [{ teamId, name: "Of ann" }] });
        await teams.sawRefusal("bob", teamId);
        expect(await teams.applicationsOf("bob", later)).toEqual({ waiting: [], refusedBy: [] });
        expect(await applications()).toEqual([]);
      });

      it("somebody asks any number of teams, and the first that lets them in ends the rest", async () => {
        const [owls, foxes, bears] = [await teamOf("ann"), await teamOf("bob"), await teamOf("cat")];
        for (const id of ["dan", "eve"]) await join(id, 1);
        await apply("dan", owls, NOW + 2);
        await apply("eve", owls, NOW + 1);
        for (const team of [foxes, bears]) await apply("dan", team);
        expect([(await wait("dan")).sort(), await askers(owls), await refuse(bears, "dan", NOW + 2, "cat")]).toEqual([["Of ann", "Of bob", "Of cat"], ["EVE", "DAN"], { isNew: true }]);
        await query(`INSERT INTO team_departures (user_id, team_id, left_at, how) VALUES ('dan', 'gone', 1, 'left')`);

        expect(await letIn(foxes, "dan", NOW + 3, "bob")).toEqual({ isNew: true });

        expect(await query(`SELECT team_id, read_seq FROM team_members WHERE user_id = 'dan' AND joined_at = ${NOW + 3}`)).toEqual([{ team_id: foxes, read_seq: 2 }]);
        expect(await lines(foxes)).toEqual(["1 created, bob, BOB", "2 joined, dan, DAN"]);
        expect([await applications(), await departureOf("dan"), await askers(owls)]).toEqual([[`eve ${owls}`], undefined, ["EVE"]]);
        expect(await letIn(owls, "dan")).toBe("in_team");
        expect(await apply("dan", owls)).toBe("in_team");
        expect(await apply("dan", foxes)).toBe("in_team");
      });

      it("what is done about one application touches no other: not of the same player, nor to the same team", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        for (const id of ["dan", "eve"]) {
          await join(id, 1);
          for (const team of [owls, foxes]) await apply(id, team);
        }
        await teams.cancelApplication("dan", owls);
        expect([await wait("dan"), (await wait("eve")).sort()]).toEqual([["Of bob"], ["Of ann", "Of bob"]]);

        await refuse(foxes, "eve", NOW + 2, "bob");
        await refuse(owls, "eve", NOW + 3);
        expect([await refusals("eve"), await wait("dan"), await refusals("dan")]).toEqual([["Of bob", "Of ann"], ["Of bob"], []]);
        await refuse(foxes, "dan", NOW + 4, "bob");
        await teams.sawRefusal("eve", foxes);
        expect([await refusals("eve"), await refusals("dan")]).toEqual([["Of ann"], ["Of bob"]]);
      });

      it("who is let in twice is in once, also by two teams at the same moment", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        for (let round = 0; round < 10; round += 1) {
          const id = `new-${round}`;
          await join(id, 1);
          for (const team of [owls, foxes]) await apply(id, team);
          await openLines();
          const answers = await Promise.all([letIn(owls, id), letIn(owls, id), letIn(foxes, id, NOW + 2, "bob")]);
          const isIn = await query(`SELECT team_id FROM team_members WHERE user_id = '${id}'`);
          expect(isIn).toHaveLength(1);
          expect(answers.filter((answer) => typeof answer === "object" && answer.isNew)).toHaveLength(1);
          const other = (isIn as readonly { team_id: string }[])[0]!.team_id === owls ? answers.slice(2) : answers.slice(0, 2);
          expect(new Set(other)).toEqual(new Set(["in_team"]));
          await teams.leave(id, (isIn as readonly { team_id: string }[])[0]!.team_id, NOW + 5);
        }
        expect(await applications()).toEqual([]);
        // The leader's press is sent again: the answer to the first was lost.
        await joinBy(owls, "cat");
        expect(await letIn(owls, "cat")).toEqual({ isNew: false });
        expect((await lines(owls)).filter((line) => line.includes("cat"))).toHaveLength(1);
      });

      it("an application taken back as the leader accepts it is one or the other, never both", async () => {
        const teamId = await teamOf("ann");
        for (let round = 0; round < 10; round += 1) {
          await apply("bob", teamId);
          await openLines();
          const answers = await Promise.all([letIn(teamId, "bob"), teams.cancelApplication("bob", teamId)]);
          const isIn = (await members()).includes("bob");
          expect(answers).toEqual(isIn ? [{ isNew: true }, "gone"] : ["gone", { isNew: true }]);
          if (isIn) await remove(teamId, "bob");
        }
      });

      it("an application is one, and ends when it is taken back, refused or over; then one can ask anew", async () => {
        const teamId = await teamOf("ann");
        const over = NOW + 1 + TEAM_CONFIG.requestDays * DAY;
        await apply("bob", teamId);
        // The same press again, and a later one: the first goes on, and does not last longer.
        expect(await apply("bob", teamId, NOW + 2 * DAY)).toEqual({ isNew: false });
        expect([await wait("bob", over - 1), await askers(teamId, over - 1)]).toEqual([["Of ann"], ["BOB"]]);
        expect([await wait("bob", over), await refusals("bob", over), await askers(teamId, over)]).toEqual([[], [], []]);
        expect([await letIn(teamId, "bob", over), await refuse(teamId, "bob", over)]).toEqual(["gone", "gone"]);

        expect(await apply("bob", teamId, over)).toEqual({ isNew: true });
        expect(await wait("bob", over + 1)).toEqual(["Of ann"]);
        expect(await teams.cancelApplication("bob", teamId)).toEqual({ isNew: true });
        expect(await teams.cancelApplication("bob", teamId)).toBe("gone");
        expect([await wait("bob", over + 1), await askers(teamId, over + 1), await letIn(teamId, "bob", over + 1)]).toEqual([[], [], "gone"]);

        await apply("bob", teamId, over);
        await refuse(teamId, "bob", over + 1);
        expect([await letIn(teamId, "bob", over + 1), await refuse(teamId, "bob", over + 1), await teams.cancelApplication("bob", teamId)]).toEqual(["gone", "gone", "gone"]);
        expect(await apply("bob", teamId, over + 2)).toEqual({ isNew: true });
        expect([await wait("bob", over + 3), await refusals("bob", over + 3), await askers(teamId, over + 3)]).toEqual([["Of ann"], [], ["BOB"]]);
        // What was not refused can not be read as a refusal.
        await teams.sawRefusal("bob", teamId);
        expect(await wait("bob", over + 3)).toEqual(["Of ann"]);
      });

      it("a team that closes lets nobody wait, and what it refused is still told", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        for (const id of ["dan", "eve"]) await join(id, 1);
        for (const id of ["cat", "dan"]) for (const team of [owls, foxes]) await apply(id, team);
        await apply("eve", owls);
        await refuse(owls, "eve");
        await leave("ann", owls);
        expect([await wait("cat"), await wait("dan"), await refusals("eve"), await applications()]).toEqual([["Of bob"], ["Of bob"], ["Of ann"], [`cat ${foxes}`, `dan ${foxes}`, `eve ${owls}`]]);
        for (const answer of [await apply("cat", owls), await apply("cat", "no team"), await apply("nobody", foxes), await teams.cancelApplication("dan", owls)]) expect(answer).toBe("gone");
      });

      it("only the leader answers and removes, and nobody removes themselves", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        await joinBy(owls, "cat");
        await join("dan", 1);
        await apply("dan", owls);
        for (const who of ["bob", "cat", "dan"]) {
          expect(await letIn(owls, "dan", NOW + 2, who), who).toBe("not_leader");
          expect(await refuse(owls, "dan", NOW + 2, who), who).toBe("not_leader");
          expect(await remove(owls, "cat", NOW + 2, who), who).toBe("not_leader");
        }
        expect(await remove(owls, "ann")).toBe("yourself");
        for (const who of ["dan", "bob", "nobody"]) expect(await remove(owls, who), who).toBe("not_member");
        for (const who of ["nobody", "cat"]) expect(await refuse(owls, who), who).toBe("gone");
        expect(await letIn(owls, "nobody")).toBe("gone");
        expect(await letIn(foxes, "dan", NOW + 2, "bob")).toBe("gone");
        expect([await members(), await askers(owls), (await lines(owls)).length]).toEqual([["ann", "bob", "cat"], ["DAN"], 2]);

        await leave("ann", owls);
        expect(await letIn(owls, "dan", NOW + 6)).toBe("not_leader");
        expect(await letIn(owls, "dan", NOW + 6, "cat")).toEqual({ isNew: true });
      });

      it("who is removed is told so with the reason, takes nothing along, and may join another team at once", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        await joinBy(owls, "cat");
        await query(`INSERT INTO team_requests (id, team_id, user_id, amount, reason, state, created_at) VALUES ('open', '${owls}', 'cat', 5, 'x', 'open', 1)`);

        expect(await remove(owls, "cat")).toEqual({ share: 0, balance: TEAM_PRICE });

        expect(await departureOf("cat")).toEqual({ team_id: owls, left_at: NOW + 5, how: "removed", share: 0, reason: "We never saw you", seen: 0 });
        expect([await members(), await leaderOf(owls), (await lines(owls)).at(-1)]).toEqual([["ann", "bob"], "ann", "3 removed, cat, CAT"]);
        expect(await query(`SELECT state FROM team_requests WHERE decided_at = ${NOW + 5}`)).toEqual([{ state: "cancelled" }]);
        expect(await remove(owls, "cat")).toBe("not_member");
        await joinBy(foxes, "cat", NOW + 6, "bob");
        expect(await departureOf("cat")).toBeUndefined();
      });

      it("who left waits seven days for another team, and can go back to the old one at once", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        await joinBy(owls, "cat");
        await leave("cat", owls);
        const free = NOW + 5 + TEAM_CONFIG.rejoinDays * DAY;
        expect(await apply("cat", foxes, NOW + 6)).toBe("waits");
        expect(await apply("cat", foxes, free - 1)).toBe("waits");
        // An application from before does not get round it.
        await query(`INSERT INTO team_applications (team_id, user_id, created_at) VALUES ('${foxes}', 'cat', ${NOW + 4})`);
        expect(await letIn(foxes, "cat", NOW + 6, "bob")).toBe("waits");
        await joinBy(owls, "cat", NOW + 7);

        await teams.leave("cat", owls, NOW + 5);
        expect(await apply("cat", foxes, free)).toEqual({ isNew: true });
        expect(await letIn(foxes, "cat", free, "bob")).toEqual({ isNew: true });
      });

      it("who founded a team after they left one can go back to that one when theirs has closed, and waits for every other from then on", async () => {
        const [owls, bears] = [await teamOf("ann"), await teamOf("bob")];
        await joinBy(owls, "cat");
        await leave("cat", owls);
        const closing = NOW + 5 + 6 * DAY;
        for (const n of [1, 2]) {
          await earn("cat", n * TEAM_PRICE);
          const foxes = (await found("cat", { pressId: `${n}`, name: called("Foxes"), tag: called("FOX") })) as Founded;
          expect(await teams.leave("cat", foxes.teamId, closing)).toEqual({ closed: true });
          expect(await departureOf("cat")).toEqual({ team_id: owls, left_at: closing, how: "left", share: null, reason: null, seen: 1 });
        }
        expect(await apply("cat", bears, closing + 2 * DAY)).toBe("waits");
        await joinBy(owls, "cat", closing + 1);
      });

      it("a team one founded and left to others is the old one now, and who was removed from it waits for none", async () => {
        const owls = await teamOf("ann");
        const foxOf = async (id: string) => ((await found(id, { name: called(`Foxes ${id}`), tag: called(`F${id}`) })) as Founded).teamId;
        for (const id of ["bob", "cat"]) await joinBy(owls, id);
        for (const id of ["bob", "cat"]) await leave(id, owls);
        const [bobs, cats] = [await foxOf("bob"), await foxOf("cat")];
        for (const [team, id] of [[bobs, "dan"], [cats, "eve"]] as const) {
          await join(id, 1);
          await put(team, id);
        }
        await leave("bob", bobs);
        expect([await departureOf("bob"), await apply("bob", owls, NOW + 6), await apply("bob", bobs, NOW + 6)]).toMatchObject([{ team_id: bobs, how: "left" }, "waits", { isNew: true }]);

        await query(`UPDATE teams SET leader_id = 'eve' WHERE id = '${cats}'`);
        expect(await remove(cats, "cat", NOW + 5, "eve")).toMatchObject({ share: 0 });
        expect([await departureOf("cat"), await apply("cat", owls, NOW + 6)]).toMatchObject([{ team_id: cats, how: "removed" }, { isNew: true }]);
      });

      it("one joins from a list: teams with a free place and somebody there, the highest level first, then the most members, then the oldest", async () => {
        const names = ["low", "young", "old", "large", "full", "asleep", "nearly", "unknown", "closed"];
        const ids = new Map<string, string>();
        for (const [n, id] of names.entries()) {
          await join(id);
          ids.set(id, await teamOf(id));
          await query(`UPDATE teams SET level = 3, created_at = ${NOW + (id === "young" ? 100 : n)} WHERE id = '${ids.get(id)}'`);
          await seen(id, NOW);
        }
        await query(`UPDATE teams SET level = 2 WHERE id = '${ids.get("low")}'`);
        await fill(ids.get("low")!, 4);
        await fill(ids.get("large")!, 8);
        await fill(ids.get("full")!, 9);
        await fill(ids.get("nearly")!, 1);
        const at = NOW + TEAM_CONFIG.awayDays * DAY;
        await seen("unknown", null);
        await leave("closed", ids.get("closed")!);
        // Of "nearly" a member was here a moment later than the leader of "asleep"; of the others somebody was here today.
        await seen(`${ids.get("nearly")}-0`, NOW + 1);
        for (const id of ["low", "young", "large", "full"]) await seen(id, at - HOUR);
        await seen("old", at - 2 * HOUR);

        const list = await teams.toJoin(50, at);
        expect(list.map(({ name }) => name)).toEqual(["Of large", "Of nearly", "Of old", "Of young", "Of low"]);
        expect(list[0]).toEqual({
          teamId: ids.get("large"), name: "Of large", tag: "large", crest: "3-7-12-4-11-2-v1", level: 3, members: 9, isAwake: true,
          leader: { name: "LARGE", lastSeenAt: at - HOUR }
        });
        expect(list.map(({ leader }) => leader!.lastSeenAt)).toEqual([at - HOUR, NOW, at - 2 * HOUR, at - HOUR, at - HOUR]);
        expect((await teams.toJoin(2, at)).map(({ name }) => name)).toEqual(["Of large", "Of nearly"]);
      });

      it("a leader's link leads to the team and to an application, not into the team", async () => {
        const teamId = await teamOf("ann");
        const [{ invite_code: code }] = (await query("SELECT invite_code FROM teams")) as [{ invite_code: string }];
        await query(`UPDATE users SET last_seen_at = ${NOW} WHERE id = 'ann'`);
        const team = { teamId, name: "Of ann", members: 1, isAwake: true, leader: { name: "ANN", lastSeenAt: NOW } };
        expect(await teams.byInvite(code, NOW)).toMatchObject(team);
        // Also when it is full or sleeps: the page has words for both.
        await fill(teamId, 9);
        expect(await teams.byInvite(code, NOW + 10 * DAY)).toMatchObject({ ...team, members: 10, isAwake: false });
        expect(await teams.byInvite("NOBODY", NOW)).toBeUndefined();
        await remove(teamId, `${teamId}-0`);

        await apply("bob", (await teams.byInvite(code, NOW))!.teamId);
        expect([await members(), await askers(teamId)]).toMatchObject([expect.not.arrayContaining(["bob"]), ["BOB"]]);
        // A leader whose account is gone answers nobody.
        await deleteWithoutTeam("ann");
        expect(await teams.applicationsOf("bob", NOW + 3)).toMatchObject({ waiting: [{ teamId, members: 8, leader: null }] });
      });

      it("the leader sees who asks as everybody sees them, and nobody who is in a team by now", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        await apply("cat", owls);
        const { publicKey } = (await storage.getUserById("cat"))!;
        expect(await teams.applicants(owls, NOW + 2)).toEqual([{ userId: "cat", publicKey, name: "CAT", avatar: expect.any(String) }]);
        // Two crossed: the application was written as the other leader let them in.
        await put(foxes, "cat");
        expect(await askers(owls)).toEqual([]);
      });

      it("asked, answered, taken back and removed at once with the deletion of the applicant: neither waits for the other in a circle", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        for (let round = 0; round < 10; round += 1) {
          const id = `gone-${round}`;
          await join(id, 5);
          await apply(id, owls);
          if (round % 2 === 1) await put(foxes, id);
          await openLines();
          const answers = await Promise.allSettled([
            deleteAccount(id), letIn(owls, id), apply(id, foxes), refuse(owls, id), teams.cancelApplication(id, owls), remove(foxes, id, NOW + 5, "bob")
          ]);
          expect(rejected(answers)).toEqual([]);
          for (const table of ["team_members", "team_applications", "team_departures"]) expect(await query(`SELECT user_id FROM ${table} WHERE user_id = '${id}'`), table).toEqual([]);
        }
        expect(await members()).toEqual(["ann", "bob"]);
      });

      it("a team closes at once with an application, an answer and the deletion of somebody who waits: nobody waits for a closed team", async () => {
        for (let round = 0; round < 10; round += 1) {
          const ids = ["lead", "goes", "asks", "waits"].map((what) => `${what}-${round}`);
          for (const id of ids) await join(id);
          const [lead, goes, asks, waits] = ids as [string, string, string, string];
          const teamId = await teamOf(lead);
          for (const id of [goes, waits]) await apply(id, teamId);
          await openLines();
          const answers = await Promise.allSettled([leave(lead, teamId), deleteAccount(goes), apply(asks, teamId), letIn(teamId, waits, NOW + 2, lead)]);
          expect(rejected(answers)).toEqual([]);
          const isLetIn = (await members()).includes(waits);
          expect(await isClosed(teamId)).toBe(!isLetIn);
          if (!isLetIn) expect(await query(`SELECT user_id FROM team_applications WHERE team_id = '${teamId}'`)).toEqual([]);
        }
      });

      const deposit = (userId: string, teamId: string, amount: number, pressId = `${userId}+${amount}`, at = NOW + 3) => teams.deposit({ userId, teamId, pressId, amount }, at);
      /** What the crystal will pay one day: coins of nobody. */
      const income = async (teamId: string, coins: number) => {
        await query(`UPDATE teams SET bank = bank + ${coins} WHERE id = '${teamId}'`);
        await query(`INSERT INTO team_ledger (id, team_id, delta, balance, reason, ref, created_at) SELECT 'of ${teamId}', id, ${coins}, bank, 'income', 'day', ${NOW + 4} FROM teams WHERE id = '${teamId}'`);
      };
      const bankOf = async (teamId: string) => integer.parse(((await query(`SELECT bank FROM teams WHERE id = '${teamId}'`)) as readonly { bank: unknown }[])[0]!.bank);
      /** Every coin there is, in purses and in banks. The books of each bank, row by row, have to lead to what is in it. */
      const allCoins = async () => {
        const rows = await books();
        let coins = integer.parse(((await query("SELECT COALESCE(SUM(balance), 0) AS coins FROM coin_balances")) as readonly { coins: unknown }[])[0]!.coins);
        for (const { id } of (await query("SELECT id FROM teams")) as readonly { id: string }[]) {
          let bank = 0;
          for (const { delta, balance } of rows.filter(({ team_id }) => team_id === id).sort((one, other) => one.created_at - other.created_at)) {
            bank += delta;
            expect(balance, `the books of ${id}`).toBe(bank);
          }
          expect(await bankOf(id), `the bank of ${id}`).toBe(bank);
          coins += bank;
        }
        const said = await storage.sumCoins();
        expect(said.purses + said.banks, "what the panel says").toBe(coins);
        return coins;
      };
      /** An account's own rows about banks, as "reason delta ref". */
      const purseRows = async (userId: string) => (await storage.exportUserLedger(userId)).filter(({ reason }) => reason === "team_deposit" || reason === "team_share");

      it("the same press puts coins into the bank once, sent again and sent many times at once, and the books have one row", async () => {
        const teamId = await teamOf("ann");
        await put(teamId, "bob");
        const all = await allCoins();
        await openLines();
        const answers = await Promise.all([1, 2, 3, 4].map(() => deposit("bob", teamId, 400, "press")));

        expect(answers.map((answer) => typeof answer === "object" && answer.isNew).sort()).toEqual([false, false, false, true]);
        for (const answer of answers) expect(answer).toMatchObject({ balance: TEAM_PRICE - 400 });
        const ref = `${teamId}:press`;
        expect(await books()).toEqual([{ team_id: teamId, delta: 400, balance: 400, reason: "deposit", ref, member_id: "bob", by_id: "bob", created_at: NOW + 3 }]);
        expect(await purseRows("bob")).toMatchObject([{ reason: "team_deposit", delta: -400, ref, createdAt: NOW + 3 }]);
        expect([await bankOf(teamId), await lines(teamId)]).toEqual([400, ["1 created, ann, ANN", "2 deposit, bob, BOB"]]);
        const [line] = (await query("SELECT data FROM team_messages WHERE kind = 'deposit'")) as readonly { data: unknown }[];
        expect(typeof line!.data === "string" ? JSON.parse(line!.data) : line!.data).toEqual({ name: "BOB", amount: 400 });

        // Another press is another deposit, and so is the same one of another account.
        expect(await deposit("bob", teamId, 400, "next")).toEqual({ balance: TEAM_PRICE - 800, isNew: true });
        await earn("ann", 5);
        expect(await deposit("ann", teamId, 5, "press")).toEqual({ balance: 0, isNew: true });
        expect([await bankOf(teamId), await allCoins()]).toEqual([805, all + 5]);
      });

      it.each([
        [5_000_000, 2_000_000],
        [300_000, 300_000],
        [0, 0]
      ])("nine members and 18,000,000 in the bank: who has put in %i gets %i when they are removed", async (putIn, share) => {
        const teamId = await teamOf("ann");
        await put(teamId, "bob");
        await fill(teamId, 7);
        if (putIn > 0) await deposit("bob", teamId, putIn);
        await income(teamId, 18_000_000 - putIn);
        const all = await allCoins();

        expect(await remove(teamId, "bob")).toEqual({ share, balance: TEAM_PRICE - putIn + share });

        expect([await storage.getBalance("bob"), await bankOf(teamId), await allCoins()]).toEqual([TEAM_PRICE - putIn + share, 18_000_000 - share, all]);
        expect(await departureOf("bob")).toMatchObject({ how: "removed", share });
        const paid = (await purseRows("bob")).filter(({ reason }) => reason === "team_share");
        if (share === 0) expect([paid, (await books()).filter(({ reason }) => reason === "share")]).toEqual([[], []]);
        else {
          expect(paid).toMatchObject([{ delta: share, ref: expect.stringMatching(new RegExp(`^${teamId}:removed:.{36}$`)), createdAt: NOW + 5 }]);
          expect((await books()).filter(({ reason }) => reason === "share")).toEqual([
            { team_id: teamId, delta: -share, balance: 18_000_000 - share, reason: "share", ref: paid[0]!.ref, member_id: "bob", by_id: "ann", created_at: NOW + 5 }
          ]);
        }
      });

      it("a share counts what the member has put into this bank and its crystal since they joined, and nobody gets a part of a coin", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        await joinBy(owls, "cat");
        await deposit("cat", owls, 1_000);
        const invest = (teamId: string, userId: string, amount: number, at: number) =>
          query(`INSERT INTO crystal_investments (id, team_id, user_id, amount, created_at) VALUES ('${teamId} ${userId} ${amount}', '${teamId}', '${userId}', ${amount}, ${at})`);
        await invest(owls, "cat", 2_000, NOW + 3);
        // Cat leaves, and comes back later: what they gave before is the team's.
        await leave("cat", owls);
        await joinBy(owls, "cat", NOW + 10);
        await deposit("cat", owls, 30, "again", NOW + 10);
        await invest(owls, "cat", 7, NOW + 10);
        await earn("ann", 100_000);
        await deposit("ann", owls, 100_000, "of another", NOW + 11);
        await invest(owls, "ann", 100_000, NOW + 11);
        await invest(foxes, "cat", 100_000, NOW + 11);
        // What they were given out of the bank is no part of it either.
        await query(`UPDATE teams SET bank = bank - 9 WHERE id = '${owls}'`);
        await query(`INSERT INTO team_ledger (id, team_id, delta, balance, reason, ref, member_id, created_at) SELECT 'given', id, -9, bank, 'grant', 'x', 'cat', ${NOW + 12} FROM teams WHERE id = '${owls}'`);
        expect(await remove(owls, "cat", NOW + 12)).toMatchObject({ share: 37 });

        await joinBy(owls, "cat", NOW + 13);
        await join("dan", 1);
        await put(owls, "dan");
        await deposit("cat", owls, 7, "once more", NOW + 14);
        await deposit("cat", owls, 100_001, "much", NOW + 14);
        const all = await allCoins();
        // Three members and 200,992 coins.
        expect(await remove(owls, "cat", NOW + 15)).toMatchObject({ share: 66_997 });
        expect([await bankOf(owls), await allCoins()]).toEqual([133_995, all]);
      });

      it("a share fills a purse no further than it may be filled: what does not fit stays in the bank", async () => {
        const teamId = await teamOf("ann");
        await fill(teamId, 7);
        for (const [id, room, paid] of [["bob", 100, 100], ["cat", -5, 0]] as const) {
          await put(teamId, id);
          await deposit(id, teamId, 5_000_000);
          await income(teamId, 18_000_000 - (await bankOf(teamId)));
          await earn(id, WALLET_LIMIT - room - (await storage.getBalance(id)));
          const all = await allCoins();

          expect(await remove(teamId, id)).toEqual({ share: paid, balance: WALLET_LIMIT - room + paid });

          expect([await storage.getBalance(id), await bankOf(teamId), await allCoins()]).toEqual([WALLET_LIMIT - room + paid, 18_000_000 - paid, all]);
          // What the person reads is what they were paid.
          expect(await departureOf(id)).toMatchObject({ share: paid });
          await query(`DELETE FROM team_ledger WHERE id = 'of ${teamId}'`);
          await query(`UPDATE teams SET bank = 0`);
          await query(`DELETE FROM team_ledger`);
        }
      });

      it("a deposit that is refused moves nothing: too few coins, another's team, a closed one, nobody's account", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        await put(owls, "cat");
        await deposit("cat", owls, 10, "done");
        const before = [await books(), await lines(owls), await lines(foxes), await allCoins()];

        expect(await deposit("cat", owls, TEAM_PRICE - 9)).toBe("insufficient_coins");
        for (const team of [foxes, "no team"]) expect(await deposit("cat", team, 1), team).toBe("not_member");
        // First what the player can do nothing about.
        expect(await deposit("cat", foxes, TEAM_PRICE + 1)).toBe("not_member");
        expect(await deposit("nobody", owls, 1)).toBe("gone");
        for (const amount of [0, -5, 1.5, Number.NaN]) await expect(deposit("cat", owls, amount), `${amount}`).rejects.toThrow("not an amount of coins");
        expect([await books(), await lines(owls), await lines(foxes), await allCoins()]).toEqual(before);

        // All coins can go in, and a press refused before may be sent again.
        expect(await deposit("cat", owls, TEAM_PRICE - 10, "all")).toEqual({ balance: 0, isNew: true });
        // A press that was done says so for ever: with an empty purse, after leaving, and when the team has closed.
        const done = { balance: 0, isNew: false };
        expect(await deposit("cat", owls, 10, "done")).toEqual(done);
        await leave("cat", owls);
        expect(await deposit("cat", owls, 10, "done")).toEqual(done);
        await leave("ann", owls);
        expect(await isClosed(owls)).toBe(true);
        expect(await deposit("cat", owls, 10, "done")).toEqual(done);
        expect(await deposit("ann", owls, 1)).toBe("not_member");
        expect(await bankOf(owls)).toBe(0);
      });

      it("a bank has room for more coins than a purse, and its books say so to the coin", async () => {
        const teamId = await teamOf("ann");
        await put(teamId, "bob");
        await income(teamId, 30_000_000_000);
        await deposit("bob", teamId, 3, "small", NOW + 5);
        expect(await bankOf(teamId)).toBe(30_000_000_003);
        expect((await teams.history("bob", 9)).map(({ delta, balance }) => [delta, balance])).toEqual([[3, 30_000_000_003], [30_000_000_000, 30_000_000_000]]);
        await allCoins();
        expect(await remove(teamId, "bob", NOW + 6)).toMatchObject({ share: 3 });

        // More deposits than one purse ever held.
        await put(teamId, "cat", NOW + 7);
        await earn("cat", WALLET_LIMIT - TEAM_PRICE);
        await deposit("cat", teamId, WALLET_LIMIT, "one", NOW + 8);
        await earn("cat", WALLET_LIMIT - 1);
        await deposit("cat", teamId, WALLET_LIMIT - 1, "two", NOW + 9);
        const all = await allCoins();
        expect(await remove(teamId, "cat", NOW + 10)).toEqual({ share: WALLET_LIMIT, balance: WALLET_LIMIT });
        expect(await allCoins()).toBe(all);
      });

      it("a member reads the books of their own bank by pages, the newest first, with who moved the coins and what was in the bank then", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        await put(owls, "cat");
        await deposit("cat", owls, 500, "cat's", NOW + 3);
        await income(owls, 40);
        await join("dan", 100);
        await put(owls, "dan");
        await deposit("dan", owls, 100, "dan's", NOW + 5);
        await remove(owls, "cat", NOW + 6);

        const face = (id: string) => ({ userId: id, name: id.toUpperCase(), publicKey: expect.any(String), avatar: expect.any(String) });
        const [removed, dans, paid, cats] = [
          { at: NOW + 6, delta: -213, balance: 427, reason: "share", member: face("cat"), by: face("ann") },
          { at: NOW + 5, delta: 100, balance: 640, reason: "deposit", member: face("dan"), by: face("dan") },
          { at: NOW + 4, delta: 40, balance: 540, reason: "income", member: null, by: null },
          { at: NOW + 3, delta: 500, balance: 500, reason: "deposit", member: face("cat"), by: face("cat") }
        ];
        expect(await teams.history("ann", 9)).toEqual([removed, dans, paid, cats]);
        expect(await teams.history("dan", 2)).toEqual([removed, dans]);
        expect(await teams.history("dan", 2, NOW + 5)).toEqual([paid, cats]);
        expect(await teams.history("dan", 2, NOW + 4)).toEqual([cats]);
        expect(await teams.history("dan", 2, NOW + 3)).toEqual([]);

        // Nobody outside reads them, not even who was a member a moment ago; another team has books of its own.
        for (const who of ["cat", "bob", "nobody"]) expect(await teams.history(who, 9), who).toEqual([]);
        await earn("bob", 1);
        await deposit("bob", foxes, 1);
        expect(await teams.history("bob", 9)).toMatchObject([{ delta: 1, balance: 1 }]);
        expect(await teams.history("ann", 9)).toHaveLength(4);

        // Who has deleted their account is not named any more; what they gave stays written down.
        await deleteAccount("dan");
        expect(await teams.history("ann", 9)).toEqual([removed, { ...dans, member: null, by: null }, paid, cats]);
      });

      it("the books stand in the order in which the coins came, also in one moment and when a clock goes back", async () => {
        const teamId = await teamOf("ann");
        await put(teamId, "bob");
        // Another team's books have times of their own.
        await earn("cat", 1);
        await deposit("cat", await teamOf("cat"), 1, "other", NOW + 50);
        await openLines();
        await Promise.all([1, 2, 3, 4, 5, 6].map((n) => deposit("bob", teamId, n, `${n}`, NOW + 3)));
        await deposit("bob", teamId, 7, "late", NOW + 2);
        await deposit("bob", teamId, 8, "later", NOW + 100);

        const all = await teams.history("bob", 99);
        expect(all.map(({ at }) => at - NOW)).toEqual([100, 9, 8, 7, 6, 5, 4, 3]);
        for (const [n, { delta, balance }] of all.entries()) expect(balance - delta).toBe(all[n + 1]?.balance ?? 0);
        // Page by page nothing is missing and nothing comes twice.
        const read = [];
        for (let page = await teams.history("bob", 3); page.length > 0 && read.length < 99; page = await teams.history("bob", 3, page.at(-1)!.at)) read.push(...page);
        expect(read).toEqual(all);
      });

      it("put in and removed at once with the deletion of either account: neither waits for the other in a circle, and no coin is lost or made", async () => {
        for (let round = 0; round < 10; round += 1) {
          const [lead, goes, stays] = [`lead-${round}`, `goes-${round}`, `stays-${round}`];
          for (const id of [lead, goes, stays]) await join(id);
          const teamId = await teamOf(lead);
          for (const id of [goes, stays]) await put(teamId, id);
          await deposit(goes, teamId, 700, "before");
          const gone = round % 2 === 0 ? goes : lead;
          const all = await allCoins();
          await openLines();
          const answers = await Promise.allSettled([
            deleteAccount(gone), deposit(goes, teamId, 300, "at once"), remove(teamId, goes, NOW + 5, lead), deposit(stays, teamId, 50), deposit(goes, teamId, 300, "at once")
          ]);
          expect(rejected(answers)).toEqual([]);

          expect(await storage.getUserById(gone)).toBeUndefined();
          expect(await storage.getBalance(stays)).toBe(TEAM_PRICE - 50);
          // What the one who goes has moved, as the books tell it: the purse of a deleted account is gone, and nothing else.
          const moved = (await books()).filter(({ team_id, ref, reason }) => team_id === teamId && (reason === "share" || ref !== `${teamId}:${stays}+50`)).reduce((sum, { delta }) => sum + delta, 0);
          expect(all - (await allCoins())).toBe(gone === goes ? TEAM_PRICE - moved : 0);
          if (gone !== goes) expect(await storage.getBalance(goes)).toBe(TEAM_PRICE - moved);
        }
      });

      it("put in as the others leave: the coins are in the bank, or burned with it in the books, or were never taken", async () => {
        for (let round = 0; round < 10; round += 1) {
          const ids = [1, 2, 3].map((n) => `${round}-${n}`);
          for (const id of ids) await join(id);
          const teamId = await teamOf(ids[0]!);
          for (const id of ids.slice(1)) await put(teamId, id);
          await openLines();
          const answers = await Promise.allSettled([...ids.map((id) => leave(id, teamId)), ...ids.slice(1).map((id) => deposit(id, teamId, 1_000))]);
          expect(rejected(answers)).toEqual([]);
          expect([await isClosed(teamId), await bankOf(teamId)]).toEqual([true, 0]);
          await allCoins();
          const taken = (await books()).filter(({ team_id, reason }) => team_id === teamId && reason === "deposit").length;
          const purses = await Promise.all(ids.map((id) => storage.getBalance(id)));
          expect(purses.reduce((sum, coins) => sum + coins, 0)).toBe(2 * TEAM_PRICE - taken * 1_000);
        }
      });

      const ask = (userId: string, teamId: string, amount: number, { pressId = `${userId}+${amount}`, reason = "The cup", at = NOW + 3 } = {}) => teams.request({ userId, teamId, pressId, amount, reason }, at);
      /** The id of a new request. */
      const asked = async (...wish: Parameters<typeof ask>): Promise<string> => {
        const answer = await ask(...wish);
        if (typeof answer === "string" || !answer.isNew) throw new Error(`Not a new request: ${JSON.stringify(answer)}`);
        return answer.requestId;
      };
      const grant = (teamId: string, items: readonly (readonly [requestId: string, amount: number])[], leaderId = "ann", at = NOW + 5) =>
        teams.grant({ leaderId, teamId, items: items.map(([requestId, amount]) => ({ requestId, amount })) }, at);
      /** To nobody by name: to each member. */
      const give = (teamId: string, memberId: string | null, amount: number, { pressId = "gift", leaderId = "ann", at = NOW + 5 } = {}) => teams.give({ leaderId, teamId, pressId, memberId, amount }, at);
      const decline = (teamId: string, requestId: string, leaderId = "ann", at = NOW + 5, answer: string | null = "Not now") => teams.decline({ leaderId, teamId, requestId, answer }, at);
      const cancel = (userId: string, teamId: string, requestId: string, at = NOW + 5) => teams.cancelRequest(userId, teamId, requestId, at);
      /** What became of the requests of a team, the first first, as "who amount state granted answer". */
      const requests = async (teamId: string) =>
        ((await query(`SELECT user_id, amount, state, granted, answer FROM team_requests WHERE team_id = '${teamId}' ORDER BY created_at, user_id`)) as readonly Record<string, unknown>[]).map((row) => Object.values(row).join(" ").trim());
      /** What was given out of banks, as "team who amount, by whom", the same in the books of the banks and of the purses. */
      const given = async (...userIds: readonly string[]) => {
        const rows = (await books()).filter(({ reason, member_id }) => reason === "grant" && userIds.includes(`${member_id}`));
        const purses = (await Promise.all(userIds.map((id) => storage.exportUserLedger(id)))).flat().filter(({ reason }) => reason === "team_grant");
        expect(purses.map(({ ref, delta }) => `${ref} ${delta}`).sort()).toEqual(rows.map(({ ref, delta }) => `${ref} ${-delta}`).sort());
        return rows.sort((one, other) => one.created_at - other.created_at).map(({ member_id, delta, by_id }) => `${member_id} ${-delta}, ${by_id}`);
      };
      /** The lines of the chat about coins, with all they tell. */
      const coinLines = async (teamId: string) =>
        ((await query(`SELECT kind, author_id, data, request_id FROM team_messages WHERE team_id = '${teamId}' AND kind IN ('request', 'granted', 'declined') ORDER BY seq`)) as readonly { readonly kind: string; readonly author_id: string; readonly request_id: string | null; readonly data: unknown }[]).map(({ data, ...line }) => ({
          ...line,
          data: typeof data === "string" ? JSON.parse(data) : data
        }));
      const paidTo = (...userIds: readonly string[]) => ({ paid: expect.toSatisfy((paid: readonly { userId: string }[]) => paid.map(({ userId }) => userId).sort().join() === [...userIds].sort().join()) });

      it("a request approved from two devices at once is paid once", async () => {
        const teamId = await teamOf("ann");
        await put(teamId, "bob");
        await income(teamId, 10_000);
        const all = await allCoins();
        const requestId = await asked("bob", teamId, 400);
        await openLines();

        const answers = await Promise.all([1, 2, 3, 4].map(() => grant(teamId, [[requestId, 400]])));

        expect(await storage.getBalance("bob")).toBe(TEAM_PRICE + 400);
        expect(answers.filter((answer) => typeof answer === "object" && "paid" in answer && answer.paid.length > 0)).toEqual([{ paid: [{ userId: "bob", balance: TEAM_PRICE + 400 }] }]);
        // The other devices are told that it is done, and so is a press that is sent again later.
        expect(answers.filter((answer) => typeof answer === "object" && "paid" in answer && answer.paid.length === 0)).toHaveLength(3);
        expect(await grant(teamId, [[requestId, 400]])).toEqual({ paid: [] });
        expect([await given("bob"), await bankOf(teamId), await allCoins(), await requests(teamId)]).toEqual([["bob 400, ann"], 9_600, all, ["bob 400 approved 400"]]);
      });

      it("ten members and coins for nine: nobody gets anything; one coin more for each, and all have theirs", async () => {
        const teamId = await teamOf("ann");
        await fill(teamId, 9);
        const everybody = await members();
        await income(teamId, 999);
        const purses = () => Promise.all(everybody.map((id) => storage.getBalance(id)));
        const before = [await purses(), await books(), await lines(teamId)];

        expect(await give(teamId, null, 100)).toBe("insufficient_bank");
        expect([await purses(), await books(), await lines(teamId), await bankOf(teamId)]).toEqual([...before, 999]);

        await query(`UPDATE teams SET bank = 1000 WHERE id = '${teamId}'`);
        await query(`UPDATE team_ledger SET delta = 1000, balance = 1000`);
        const all = await allCoins();
        expect(await give(teamId, null, 100)).toEqual(paidTo(...everybody));
        expect(await purses()).toEqual((before[0] as number[]).map((coins) => coins + 100));
        expect([await bankOf(teamId), await allCoins(), (await given(...everybody)).sort()]).toEqual([0, all, everybody.map((id) => `${id} 100, ann`).sort()]);
        // A row for each, in both books, with a name of its own.
        expect(new Set((await books()).map(({ ref }) => ref)).size).toBe(11);
        // The chat tells it once, with what each of them got.
        expect((await lines(teamId)).slice(1)).toEqual(["2 gaveEach, ann, ANN"]);
      });

      it("a member asks with a reason and waits, one request at a time, and the team reads of it", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        await put(owls, "cat");
        const requestId = await asked("cat", owls, 400, { pressId: "press", reason: "For the cup" });
        expect(await query(`SELECT id, team_id, user_id, reason, state FROM team_requests WHERE amount = 400 AND created_at = ${NOW + 3} AND decided_at IS NULL`)).toEqual([
          { id: requestId, team_id: owls, user_id: "cat", reason: "For the cup", state: "open" }
        ]);
        expect(await coinLines(owls)).toEqual([{ kind: "request", author_id: "cat", request_id: requestId, data: { name: "CAT", amount: 400 } }]);

        // The answer was lost: the same press is the same request.
        expect(await ask("cat", owls, 400, { pressId: "press" })).toEqual({ requestId, isNew: false });
        expect(await ask("cat", owls, 5)).toBe("one_request");
        // Only in one's own team; the same press of another account is another request.
        for (const [who, teamId] of [["cat", foxes], ["bob", owls], ["nobody", owls], ["ann", "no team"]] as const) expect(await ask(who, teamId, 5), who).toBe("not_member");
        expect(await asked("ann", owls, 5, { pressId: "press" })).not.toBe(requestId);
        for (const amount of [0, -5, 1.5, Number.NaN]) await expect(ask("bob", foxes, amount), `${amount}`).rejects.toThrow("not an amount of coins");
        expect([await requests(owls), await requests(foxes), (await coinLines(owls)).length, (await coinLines(foxes)).length]).toEqual([["ann 5 open", "cat 400 open"], [], 2, 0]);
      });

      it("a member asks many times at once: one request waits", async () => {
        const teamId = await teamOf("ann");
        await put(teamId, "bob");
        await openLines();
        const answers = await Promise.all([1, 2, 3, 3].map((n) => ask("bob", teamId, n)));
        expect(answers.filter((answer) => typeof answer === "object" && answer.isNew)).toHaveLength(1);
        expect([(await requests(teamId)).length, (await coinLines(teamId)).length]).toEqual([1, 1]);
      });

      it("a request ends after seven days without an answer: nobody can pay, decline or take it back, and one may ask anew", async () => {
        const teamId = await teamOf("ann");
        for (const id of ["bob", "cat"]) await put(teamId, id);
        await income(teamId, 1_000);
        const over = NOW + 3 + 7 * DAY;
        const [bobs, cats] = [await asked("bob", teamId, 400), await asked("cat", teamId, 300)];
        expect(await ask("bob", teamId, 5, { at: over - 1 })).toBe("one_request");
        expect(await grant(teamId, [[cats, 300]], "ann", over - 1)).toEqual(paidTo("cat"));

        expect([await grant(teamId, [[bobs, 400]], "ann", over), await decline(teamId, bobs, "ann", over), await cancel("bob", teamId, bobs, over)]).toEqual(["gone", "gone", "gone"]);
        expect(await asked("bob", teamId, 5, { at: over })).not.toBe(bobs);
        // What was answered long ago stays as it is.
        await asked("cat", teamId, 6, { at: over + 1 });
        expect(await requests(teamId)).toEqual(["bob 400 expired", "cat 300 approved 300", "bob 5 open", "cat 6 open"]);
        expect(await query(`SELECT id FROM team_requests WHERE decided_at = ${over}`)).toEqual([{ id: bobs }]);
        expect(await bankOf(teamId)).toBe(700);
      });

      it("the leader declines with a reason or without one, the member takes back, and then the member can ask again", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        for (const id of ["cat", "dan"]) {
          if (id === "dan") await join("dan");
          await put(owls, id);
        }
        await income(owls, 1_000);
        const first = await asked("cat", owls, 1);
        const dans = await asked("dan", owls, 9);
        for (const who of ["cat", "bob", "nobody"]) expect(await decline(owls, first, who), who).toBe("not_leader");
        // The leader of another team, about a request that is not of theirs.
        expect([await decline(foxes, first, "bob"), await decline(owls, "no request")]).toEqual(["gone", "gone"]);
        for (const [who, teamId] of [["dan", owls], ["ann", owls], ["cat", foxes], ["nobody", owls], ["cat", "no team"]] as const) expect(await cancel(who, teamId, first), who).toBe("gone");
        expect(await requests(owls)).toEqual(["cat 1 open", "dan 9 open"]);

        expect(await decline(owls, first)).toEqual({ isNew: true });
        expect((await coinLines(owls)).at(-1)).toEqual({ kind: "declined", author_id: "cat", request_id: first, data: { by: { id: "ann", name: "ANN" }, name: "CAT", amount: 1 } });
        const second = await asked("cat", owls, 2, { at: NOW + 6 });
        expect(await decline(owls, second, "ann", NOW + 7, null)).toEqual({ isNew: true });
        const third = await asked("cat", owls, 3, { at: NOW + 8 });
        expect(await cancel("cat", owls, third, NOW + 9)).toEqual({ isNew: true });

        // What has been answered is answered: nobody is paid for it, and it is not answered anew.
        for (const id of [first, second, third]) expect([await decline(owls, id), await cancel("cat", owls, id), await grant(owls, [[id, 1]])]).toEqual(["gone", "gone", "gone"]);
        expect(await requests(owls)).toEqual(["cat 1 declined  Not now", "dan 9 open", "cat 2 declined", "cat 3 cancelled"]);
        expect(await query(`SELECT id FROM team_requests WHERE decided_at = ${NOW + 9}`)).toEqual([{ id: third }]);
        // A request taken back is seen as such where it stands in the chat: it needs no line of its own.
        expect((await coinLines(owls)).map(({ request_id: id }) => id)).toEqual([first, dans, first, second, second, third]);
        expect([await bankOf(owls), await given("cat", "dan")]).toEqual([1_000, []]);
      });

      it("the leader gives as much as was asked or less, never more, and the team reads who gave how much to whom", async () => {
        const teamId = await teamOf("ann");
        await put(teamId, "bob");
        await income(teamId, 1_000);
        const requestId = await asked("bob", teamId, 400);
        const before = [await books(), await lines(teamId), await requests(teamId)];
        expect(await grant(teamId, [[requestId, 401]])).toBe("more_than_asked");
        for (const amount of [0, -5, 1.5, Number.NaN]) await expect(grant(teamId, [[requestId, amount]]), `${amount}`).rejects.toThrow("not an amount of coins");
        expect([await books(), await lines(teamId), await requests(teamId)]).toEqual(before);

        expect(await grant(teamId, [[requestId, 150]])).toEqual({ paid: [{ userId: "bob", balance: TEAM_PRICE + 150 }] });

        expect(await requests(teamId)).toEqual(["bob 400 approved 150"]);
        expect((await books()).at(-1)).toEqual({ team_id: teamId, delta: -150, balance: 850, reason: "grant", ref: `${teamId}:${requestId}`, member_id: "bob", by_id: "ann", created_at: NOW + 5 });
        expect((await coinLines(teamId)).at(-1)).toEqual({ kind: "granted", author_id: "bob", request_id: requestId, data: { name: "BOB", by: { id: "ann", name: "ANN" }, amount: 150 } });
        const face = (id: string) => ({ userId: id, name: id.toUpperCase(), publicKey: expect.any(String), avatar: expect.any(String) });
        expect((await teams.history("bob", 1))[0]).toEqual({ at: NOW + 5, delta: -150, balance: 850, reason: "grant", member: face("bob"), by: face("ann") });
        // What was left out is not owed: Bob asks anew.
        expect(await ask("bob", teamId, 250)).toMatchObject({ isNew: true });
      });

      it("all requests are approved with one press: what nobody waits for any more is left out, and coins for all but one are for none", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        await fill(owls, 5);
        const ids = [0, 1, 2, 3, 4].map((n) => `${owls}-${n}`);
        await put(foxes, "cat");
        await income(owls, 599);
        await income(foxes, 5_000);
        const foxs = await asked("cat", foxes, 7);
        const own = await Promise.all(ids.map((id, n) => asked(id, owls, 100 * (n + 1))));
        // The page of the leader still shows all five.
        await cancel(ids[3]!, owls, own[3]!);
        await decline(owls, own[4]!);
        const items = own.map((id, n) => [id, 100 * (n + 1)] as const);
        const before = [await books(), await lines(owls), await requests(owls), await allCoins()];

        expect(await grant(owls, items)).toBe("insufficient_bank");
        expect([await books(), await lines(owls), await requests(owls), await allCoins()]).toEqual(before);
        for (const by of [ids[0]!, "bob", "nobody"]) expect(await grant(owls, items, by), by).toBe("not_leader");
        for (const nothing of [[], [["no request", 5]], [[foxs, 7]]] as const) expect(await grant(owls, nothing)).toBe("gone");

        await query(`UPDATE teams SET bank = 600 WHERE id = '${owls}'`);
        await query(`UPDATE team_ledger SET delta = 600, balance = 600 WHERE team_id = '${owls}'`);
        // The same request twice in one press is one request.
        expect(await grant(owls, [...items, items[0]!])).toEqual(paidTo(...ids.slice(0, 3)));

        expect((await given(...ids, "cat")).sort()).toEqual([`${ids[0]} 100, ann`, `${ids[1]} 200, ann`, `${ids[2]} 300, ann`]);
        expect([await bankOf(owls), await bankOf(foxes), await requests(foxes)]).toEqual([0, 5_000, ["cat 7 open"]]);
        expect((await requests(owls)).map((row) => row.split(" ")[2])).toEqual(["approved", "approved", "approved", "cancelled", "declined"]);
        expect(await grant(owls, items)).toEqual({ paid: [] });
        // One that has been paid among others that wait: only these are paid now.
        await query(`UPDATE teams SET bank = 99 WHERE id = '${owls}'`);
        await query(`INSERT INTO team_ledger (id, team_id, delta, balance, reason, ref, created_at) VALUES ('later', '${owls}', 99, 99, 'income', 'day', ${NOW + 50})`);
        const again = await asked(ids[3]!, owls, 99, { at: NOW + 51 });
        expect(await grant(owls, [items[0]!, [again, 99], items[1]!], "ann", NOW + 52)).toEqual(paidTo(ids[3]!));
        await allCoins();
      });

      it("requests wait for whoever leads: the next leader approves them, and the one before can not any more", async () => {
        const teamId = await teamOf("ann");
        for (const id of ["bob", "cat"]) await put(teamId, id);
        await income(teamId, 1_000);
        const [bobs, cats] = [await asked("bob", teamId, 10), await asked("cat", teamId, 20)];
        expect(await grant(teamId, [[bobs, 10]])).toEqual(paidTo("bob"));
        await give(teamId, "cat", 5, { pressId: "before" });
        expect(await handOver(teamId, "bob")).toEqual({ isNew: true });

        for (const answer of [await grant(teamId, [[cats, 20]]), await decline(teamId, cats), await give(teamId, "ann", 1)]) expect(answer).toBe("not_leader");
        // The press of the old leader that had been done is told so, and so is nobody else's.
        expect([await grant(teamId, [[bobs, 10]]), await give(teamId, "cat", 5, { pressId: "before" })]).toEqual([{ paid: [] }, { paid: [] }]);
        expect([await grant(teamId, [[bobs, 10]], "cat"), await grant(teamId, [[bobs, 10]], "bob")]).toEqual(["not_leader", "gone"]);
        expect(await grant(teamId, [[cats, 20]], "bob")).toEqual(paidTo("cat"));
        expect(await given("ann", "bob", "cat")).toEqual(["bob 10, ann", "cat 5, ann", "cat 20, bob"]);
      });

      it("who leaves or is removed takes the request back with it: nobody can pay it, also when they are in the team again", async () => {
        const teamId = await teamOf("ann");
        await income(teamId, 1_000);
        for (const goes of [() => leave("bob", teamId), () => remove(teamId, "bob")]) {
          await put(teamId, "bob");
          const requestId = await asked("bob", teamId, 400, { pressId: `${goes}` });
          await goes();
          expect(await grant(teamId, [[requestId, 400]])).toBe("gone");
          await put(teamId, "bob");
          expect(await grant(teamId, [[requestId, 400]])).toBe("gone");
          await query(`DELETE FROM team_members WHERE user_id = 'bob'`);
        }
        expect([await requests(teamId), await bankOf(teamId)]).toEqual([["bob 400 cancelled", "bob 400 cancelled"], 1_000]);
      });

      it("the leader gives any sum to a member who has not asked, or to themself, the whole bank too", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        await put(owls, "cat");
        // A press of their own that put coins in is no press that gave some.
        await earn("ann", 1);
        await deposit("ann", owls, 1, "own");
        await income(owls, 1_000);
        await income(foxes, 50);
        const cats = await asked("cat", owls, 77);
        const before = [await books(), await lines(owls)];
        for (const by of ["cat", "bob", "nobody"]) for (const to of ["cat", by, null]) expect(await give(owls, to, 1, { leaderId: by }), by).toBe("not_leader");
        for (const to of ["bob", "nobody"]) expect(await give(owls, to, 1), to).toBe("not_member");
        expect([await give("no team", "ann", 1), await give(owls, "cat", 1_002)]).toEqual(["not_leader", "insufficient_bank"]);
        for (const amount of [0, -5, 1.5, Number.NaN]) await expect(give(owls, "cat", amount), `${amount}`).rejects.toThrow("not an amount of coins");
        expect([await books(), await lines(owls)]).toEqual(before);

        expect(await give(owls, "cat", 300)).toEqual({ paid: [{ userId: "cat", balance: TEAM_PRICE + 300 }] });
        expect(await give(owls, "ann", 701, { pressId: "own" })).toEqual({ paid: [{ userId: "ann", balance: 701 }] });

        expect((await books()).filter(({ reason }) => reason === "grant")).toEqual([
          { team_id: owls, delta: -300, balance: 701, reason: "grant", ref: `${owls}:gift`, member_id: "cat", by_id: "ann", created_at: NOW + 5 },
          { team_id: owls, delta: -701, balance: 0, reason: "grant", ref: `${owls}:own`, member_id: "ann", by_id: "ann", created_at: NOW + 6 }
        ]);
        const by = { id: "ann", name: "ANN" };
        expect((await coinLines(owls)).slice(1)).toEqual([
          { kind: "granted", author_id: "cat", request_id: null, data: { name: "CAT", by, amount: 300 } },
          // Taken by who leads: nobody gave it to them.
          { kind: "granted", author_id: "ann", request_id: null, data: { name: "ANN", amount: 701 } }
        ]);
        // A gift answers no request.
        expect([await requests(owls), await cancel("cat", owls, cats), await bankOf(foxes)]).toEqual([["cat 77 open"], { isNew: true }, 50]);
        await allCoins();
      });

      it("one press gives once: sent many times at once, and again when somebody has joined, left, or another leads", async () => {
        const teamId = await teamOf("ann");
        for (const id of ["bob", "cat"]) await put(teamId, id);
        await income(teamId, 10_000);
        const all = await allCoins();
        await openLines();
        const toEach = () => give(teamId, null, 100, { pressId: "each" });
        const one = () => give(teamId, "bob", 10, { pressId: "one" });
        const answers = await Promise.all([toEach(), one(), toEach(), one(), toEach(), one()]);
        expect(answers.filter((answer) => typeof answer === "object" && "paid" in answer && answer.paid.length > 0)).toHaveLength(2);
        expect(answers.filter((answer) => typeof answer === "string")).toEqual([]);
        const done = ["ann 100, ann", "bob 10, ann", "bob 100, ann", "cat 100, ann"];
        expect([(await given("ann", "bob", "cat")).sort(), await bankOf(teamId), await allCoins()]).toEqual([done, 9_690, all]);

        // The answer was lost, and now others are in the team than those who were paid.
        await join("dan", 1);
        await put(teamId, "dan");
        await leave("cat", teamId);
        expect([await toEach(), await one()]).toEqual([{ paid: [] }, { paid: [] }]);
        await handOver(teamId, "bob");
        expect([await toEach(), await one()]).toEqual([{ paid: [] }, { paid: [] }]);
        // Another press gives again, and that of another leader is another one.
        expect(await give(teamId, null, 100, { pressId: "each", leaderId: "bob" })).toEqual(paidTo("ann", "bob", "dan"));
        expect((await given("ann", "bob", "cat", "dan")).filter((row) => row.endsWith(", ann")).sort()).toEqual(done);
      });

      it("a purse that has no room for so much: nobody gets anything, and the leader reads whose it is and how much it can take", async () => {
        const teamId = await teamOf("ann");
        // Eve has never had a coin.
        await storage.createUser(makeUser({ id: "eve", username: "EVE", usernameNorm: "eve" }));
        for (const id of ["bob", "cat", "eve"]) await put(teamId, id);
        const purses = () => query("SELECT user_id FROM coin_balances ORDER BY user_id");
        expect(await purses()).toHaveLength(3);
        await income(teamId, 5_000_000_000);
        await earn("bob", WALLET_LIMIT - 1_000 - TEAM_PRICE);
        await earn("cat", WALLET_LIMIT - 500 - TEAM_PRICE);
        const [bobs, cats, anns] = [await asked("bob", teamId, 1_001), await asked("cat", teamId, 400), await asked("ann", teamId, 5)];
        const all = await allCoins();
        const before = [await books(), await lines(teamId), await requests(teamId)];

        expect(await give(teamId, "bob", 1_001)).toEqual({ walletFull: { name: "BOB", room: 1_000 } });
        // More than PostgreSQL has room for in a purse.
        expect(await give(teamId, "bob", 2_500_000_000)).toEqual({ walletFull: { name: "BOB", room: 1_000 } });
        expect(await grant(teamId, [[anns, 5], [bobs, 1_001], [cats, 400]])).toEqual({ walletFull: { name: "BOB", room: 1_000 } });
        // So much each of them can take.
        expect(await give(teamId, null, 1_001)).toEqual({ walletFull: { name: "CAT", room: 500 } });
        expect([await books(), await lines(teamId), await requests(teamId), await allCoins(), (await purses()).length]).toEqual([...before, all, 3]);

        expect(await give(teamId, null, 500)).toEqual(paidTo("ann", "bob", "cat", "eve"));
        expect(await grant(teamId, [[bobs, 500]])).toEqual({ paid: [{ userId: "bob", balance: WALLET_LIMIT }] });
        // Prizes have made it fuller than coins of a bank may.
        await earn("bob", 7);
        expect(await give(teamId, "bob", 1, { pressId: "one more" })).toEqual({ walletFull: { name: "BOB", room: 0 } });
        expect([await storage.getBalance("cat"), await bankOf(teamId), await allCoins()]).toEqual([WALLET_LIMIT, 5_000_000_000 - 2_500, all + 7]);
      });

      it("coins that a purse does not take stay in the bank: a gift under the number of a request takes that request's place", async () => {
        const teamId = await teamOf("ann");
        await put(teamId, "bob");
        await income(teamId, 1_000);
        const requestId = await asked("bob", teamId, 400);
        expect(await give(teamId, "bob", 1, { pressId: requestId })).toEqual(paidTo("bob"));
        await expect(grant(teamId, [[requestId, 400]])).rejects.toThrow("did not take");
        expect([await bankOf(teamId), await requests(teamId)]).toEqual([999, ["bob 400 open"]]);
        await allCoins();
      });

      it("grants that cross, named in either order, and others who pay the same purses: nobody waits in a circle, and each is paid once", async () => {
        const teamId = await teamOf("ann");
        await fill(teamId, 6);
        const ids = Array.from({ length: 6 }, (_, n) => `${teamId}-${n}`);
        await income(teamId, 1_000_000);
        for (let round = 0; round < 10; round += 1) {
          const all = await allCoins();
          const at = NOW + 10 + 10 * round;
          const items = await Promise.all(ids.map(async (id) => [await asked(id, teamId, 100 + round, { at }), 100 + round] as const));
          const before = await Promise.all(ids.map((id) => storage.getBalance(id)));
          /** Like the prizes of a cup: many purses, and no team. */
          function* prizes(): Script<boolean> {
            yield* holdWallets([...ids].reverse(), at);
            for (const userId of ids) yield* moveCoins({ userId, delta: 1, reason: "cup_prize", ref: `${round}`, now: at });
            return true;
          }
          await openLines();
          const answers = await Promise.allSettled([
            grant(teamId, items, "ann", at), storage.runScript(prizes(), Boolean), grant(teamId, [...items].reverse(), "ann", at), give(teamId, null, 10, { pressId: `each ${round}`, at }), grant(teamId, items.slice(2, 4), "ann", at)
          ]);
          expect(rejected(answers)).toEqual([]);
          expect(await Promise.all(ids.map((id) => storage.getBalance(id)))).toEqual(before.map((coins) => coins + 111 + round));
          expect(await allCoins()).toBe(all + 6);
        }
      });

      it("given, approved, declined and taken back at once with the deletion of an account: neither waits for the other in a circle, and no coin is lost or made", async () => {
        for (let round = 0; round < 10; round += 1) {
          const [lead, goes, stays] = [`lead-${round}`, `goes-${round}`, `stays-${round}`];
          for (const id of [lead, goes, stays]) await join(id);
          const teamId = await teamOf(lead);
          for (const id of [goes, stays]) await put(teamId, id);
          await query(`INSERT INTO team_ledger (id, team_id, delta, balance, reason, ref, created_at) VALUES ('of ${teamId}', '${teamId}', 10000, 10000, 'income', 'day', ${NOW + 2})`);
          await query(`UPDATE teams SET bank = 10000 WHERE id = '${teamId}'`);
          const [wish, other] = [await asked(goes, teamId, 700), await asked(stays, teamId, 50)];
          const gone = round % 2 === 0 ? goes : lead;
          const all = await allCoins();
          await openLines();
          const both = () => grant(teamId, [[wish, 700], [other, 50]], lead);
          const answers = await Promise.allSettled([
            deleteAccount(gone), both(), give(teamId, null, 10, { leaderId: lead }), give(teamId, goes, 1, { pressId: "one", leaderId: lead }),
            round % 4 < 2 ? decline(teamId, wish, lead) : cancel(goes, teamId, wish), both(), ask(goes, teamId, 3)
          ]);
          expect(rejected(answers)).toEqual([]);

          expect(await storage.getUserById(gone)).toBeUndefined();
          // The purse of the deleted account is gone with what it had been given, and nothing else.
          const moved = (await books()).filter(({ team_id, reason }) => team_id === teamId && reason === "grant");
          const [ofStays, ofOther] = [moved.filter(({ member_id }) => member_id === stays), moved.filter(({ member_id }) => member_id !== stays)].map((rows) => rows.reduce((sum, { delta }) => sum - delta, 0));
          expect(await storage.getBalance(stays)).toBe(TEAM_PRICE + ofStays!);
          expect(await bankOf(teamId)).toBe(10_000 - ofStays! - ofOther!);
          if (gone === goes) {
            expect(await storage.getBalance(lead)).toBe(moved.some(({ delta }) => delta === -10) ? 10 : 0);
            expect(all - (await allCoins())).toBe(TEAM_PRICE + ofOther! - (await storage.getBalance(lead)));
            // A press that is sent again finds what it has given, whoever was left out of it.
            if (moved.some(({ delta }) => delta === -10)) expect(await give(teamId, null, 10, { leaderId: lead })).toEqual({ paid: [] });
          } else {
            const ofLead = ofOther! - ((await storage.getBalance(goes)) - TEAM_PRICE);
            expect(ofLead === 0 || ofLead === 10).toBe(true);
            expect(all - (await allCoins())).toBe(ofLead);
            // A last press of a leader whose account is gone.
            for (const answer of [await both(), await give(teamId, null, 10, { pressId: "late", leaderId: lead }), await give(teamId, stays, 1, { pressId: "late", leaderId: lead })]) expect(answer).toBe("not_leader");
          }
        }
      });

      it("approved at once with the member leaving, being removed or taking it back: they are paid and it is approved, or neither", async () => {
        for (let round = 0; round < 12; round += 1) {
          const [lead, goes] = [`lead-${round}`, `goes-${round}`];
          for (const id of [lead, goes]) await join(id);
          const teamId = await teamOf(lead);
          await put(teamId, goes);
          await earn(lead, 1_000);
          await deposit(lead, teamId, 1_000);
          const wish = await asked(goes, teamId, 300);
          const all = await allCoins();
          await openLines();
          const end = [() => leave(goes, teamId), () => remove(teamId, goes, NOW + 5, lead), () => cancel(goes, teamId, wish)][round % 3]!;
          const answers = await Promise.allSettled([end(), grant(teamId, [[wish, 300]], lead), end()]);
          expect(rejected(answers)).toEqual([]);
          const isPaid = (await storage.getBalance(goes)) === TEAM_PRICE + 300;
          expect(await requests(teamId)).toEqual([isPaid ? `${goes} 300 approved 300` : `${goes} 300 cancelled`]);
          expect([await bankOf(teamId), await allCoins()]).toEqual([isPaid ? 700 : 1_000, all]);
        }
      });

      /** The day of `NOW`, and the ones after it. */
      const [FRIDAY, SATURDAY, SUNDAY, MONDAY] = [0, 1, 2, 3].map((n) => utcDayStart(NOW) + n * DAY) as [number, number, number, number];
      let games = 0;
      /** They finish a game at that moment. */
      const play = async (at: number, ...userIds: readonly string[]) => {
        for (const userId of userIds) {
          games += 1;
          await storage.recordGameResult({ id: `game ${games}`, userId, mode: "mp", placement: 4, roundCount: 1, bidMet: 1, bidExceeded: 0, bidMissed: 0, completedAt: at });
        }
      };
      /** The closed days of a team, as "day: active, level, income". */
      const days = async (teamId: string) =>
        ((await query(`SELECT day, active, level, income FROM team_days WHERE team_id = '${teamId}' ORDER BY day`)) as readonly Record<string, unknown>[]).map(({ day, active, level, income }) => `${day}: ${active}, ${level}, ${income}`);
      /** What the team itself says of them. */
      const counted = async (teamId: string) => (await query(`SELECT closed_through, played_days, level FROM teams WHERE id = '${teamId}'`))[0];

      it("after three days without a server the days are closed once each, with the members of then", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        for (const id of ["dan", "eve"]) await join(id);
        await put(owls, "cat");
        await put(owls, "dan", SUNDAY + 5);
        await play(FRIDAY + 9 * HOUR, "ann", "cat", "dan", "eve");
        await play(SATURDAY + HOUR, "cat", "cat", "bob");
        await play(SUNDAY + HOUR, "ann", "cat", "dan");
        await play(MONDAY + HOUR, "ann");

        for (let again = 0; again < 3; again += 1) {
          for (const teamId of [owls, foxes]) await teams.closeDays(teamId, MONDAY + 2 * HOUR);
          expect(await days(owls)).toEqual(["20270115: 2, 0, 0", "20270116: 1, 0, 0", "20270117: 3, 0, 0"]);
          expect(await counted(owls)).toEqual({ closed_through: "20270117", played_days: 3, level: 0 });
          expect([await days(foxes), await counted(foxes)]).toEqual([["20270116: 1, 0, 0"], { closed_through: "20270117", played_days: 1, level: 0 }]);
        }
      });

      it("a day counts who finished a game between its first moment and its last, against bots too, and also before they joined on that day", async () => {
        const teamId = await teamOf("ann");
        await join("dan");
        await put(teamId, "bob");
        await put(teamId, "cat", SATURDAY + 9 * HOUR);
        await put(teamId, "dan", SUNDAY);
        const against = { mode: "sp" as const, difficulty: "hard" as const, placement: 4, roundCount: 1, bidMet: 1, bidExceeded: 0, bidMissed: 0 };
        await storage.recordGameResult({ ...against, id: "bots", userId: "ann", durationMs: 60_000, completedAt: SATURDAY - 1 });
        await play(SATURDAY, "bob");
        await play(SATURDAY + HOUR, "cat", "dan");
        // The game played on without them.
        await storage.recordGameResult({ ...against, mode: "mp", difficulty: undefined, id: "away", userId: "ann", away: 1, completedAt: SATURDAY + HOUR });

        await teams.closeDays(teamId, SATURDAY - 1);
        expect([await days(teamId), await counted(teamId)]).toEqual([[], { closed_through: "20270114", played_days: 0, level: 0 }]);
        await teams.closeDays(teamId, SATURDAY);
        expect(await days(teamId)).toEqual(["20270115: 1, 0, 0"]);
        await teams.closeDays(teamId, SUNDAY);
        expect([await days(teamId), await counted(teamId)]).toEqual([["20270115: 1, 0, 0", "20270116: 2, 0, 0"], { closed_through: "20270116", played_days: 2, level: 0 }]);
        // A clock that goes back opens nothing.
        await teams.closeDays(teamId, SATURDAY);
        expect(await counted(teamId)).toEqual({ closed_through: "20270116", played_days: 2, level: 0 });
      });

      it("whoever comes, goes or is removed after midnight closes the day before first: it counts the members it had", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        for (const id of ["dan", "eve"]) await join(id);
        for (const id of ["cat", "dan"]) await put(owls, id);
        for (const day of [FRIDAY, SATURDAY, SUNDAY]) await play(day + 9 * HOUR, "ann", "bob", "cat", "dan", "eve");
        const books = async () => [await days(owls), await days(foxes)];

        // What is refused leaves the books as they were.
        expect(await leave("cat", foxes)).toBe("not_member");
        expect([await teams.leave("nobody", owls, SATURDAY), await letIn(owls, "eve", SATURDAY), await remove(owls, "bob", SATURDAY)]).toEqual(["not_member", "gone", "not_member"]);
        expect(await books()).toEqual([[], []]);

        expect(await teams.leave("cat", owls, SATURDAY)).toEqual({ closed: false });
        expect(await books()).toEqual([["20270115: 3, 0, 0"], []]);
        // One who changes teams within a day counts in the one they are in at its end.
        await query("DELETE FROM team_departures");
        await joinBy(foxes, "cat", SATURDAY + 1, "bob");
        expect(await books()).toEqual([["20270115: 3, 0, 0"], ["20270115: 1, 0, 0"]]);
        expect(await remove(owls, "dan", SUNDAY)).toMatchObject({ share: 0 });
        await joinBy(owls, "eve", MONDAY);
        await teams.closeDays(foxes, MONDAY);
        expect(await books()).toEqual([["20270115: 3, 0, 0", "20270116: 2, 0, 0", "20270117: 1, 0, 0"], ["20270115: 1, 0, 0", "20270116: 2, 0, 0", "20270117: 2, 0, 0"]]);

        // The last one leaves: their last day is written down, and nothing after it.
        await play(MONDAY, "bob", "cat");
        await teams.leave("cat", foxes, MONDAY + 1);
        expect(await teams.leave("bob", foxes, MONDAY + DAY)).toEqual({ closed: true });
        await teams.closeDays(foxes, MONDAY + 9 * DAY);
        expect([(await days(foxes)).slice(3), await counted(foxes)]).toEqual([["20270118: 1, 0, 0"], { closed_through: "20270118", played_days: 4, level: 0 }]);
      });

      it("a level that waits for days comes with the last of them, and that day itself is still written with the one before", async () => {
        const teamId = await teamOf("ann");
        // As a later release leaves it, before the way back to this one: coins for the third level, one played day short of the second.
        await query(`UPDATE teams SET invested = 6000000, played_days = 2, level = 1 WHERE id = '${teamId}'`);
        for (const day of [FRIDAY, SUNDAY]) await play(day + 9 * HOUR, "ann");
        await teams.closeDays(teamId, SATURDAY);
        expect([await days(teamId), await counted(teamId)]).toEqual([["20270115: 1, 1, 4600"], { closed_through: "20270115", played_days: 3, level: 2 }]);
        await teams.closeDays(teamId, MONDAY);
        expect([await days(teamId), await counted(teamId)]).toEqual([["20270115: 1, 1, 4600", "20270117: 1, 2, 11500"], { closed_through: "20270117", played_days: 4, level: 2 }]);

        // Several levels within one long absence: each day has the one it had then.
        for (let n = 3; n < 8; n += 1) await play(FRIDAY + n * DAY, "ann");
        await teams.closeDays(teamId, FRIDAY + 9 * DAY);
        expect((await days(teamId)).slice(2)).toEqual(["20270118: 1, 2, 11500", "20270119: 1, 2, 11500", "20270120: 1, 2, 11500", "20270121: 1, 3, 20700", "20270122: 1, 3, 20700"]);
        expect(await counted(teamId)).toEqual({ closed_through: "20270123", played_days: 9, level: 3 });
      });

      it("random people in random teams for 60 days, with silences and with the loop or without: every day counts whoever was there at its end", async () => {
        let seed = 7;
        const random = () => (seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff) / 0x7fffffff;
        const oneOf = <T>(all: readonly T[]): T => all[Math.floor(random() * all.length)]!;
        const people = Array.from({ length: 9 }, (_, n) => `p${n}`);
        for (const id of people) await join(id);
        const leaders = people.slice(0, 3);
        const teamIds: string[] = [];
        for (const id of leaders) teamIds.push(await teamOf(id));
        const teamOfPerson = new Map(leaders.map((id, n) => [id, teamIds[n]!]));
        const expected = new Map<string, string[]>(teamIds.map((id) => [id, []]));
        let moves = 0;
        for (let day = 0; day < 60; day += 1) {
          const start = FRIDAY + day * DAY;
          const isSilent = day > 20 && day < 30;
          const played = new Set<string>();
          for (let hour = day === 0 ? 9 : 0; hour < 24; hour += 3) {
            const at = start + hour * HOUR;
            const who = oneOf(people);
            if (!isSilent && random() < 0.6) {
              await play(at + Math.floor(random() * 3 * HOUR), who);
              played.add(who);
            }
            if (isSilent || leaders.includes(who) || random() < 0.7) continue;
            const from = teamOfPerson.get(who);
            const [team, leader] = from === undefined ? [oneOf(teamIds), ""] : [from, leaders[teamIds.indexOf(from)]!];
            await query("DELETE FROM team_departures");
            if (from === undefined) {
              await joinBy(team, who, at, leaders[teamIds.indexOf(team)]!);
              teamOfPerson.set(who, team);
            } else {
              const answer = random() < 0.5 ? await teams.leave(who, from, at) : await remove(from, who, at, leader);
              expect(typeof answer).toBe("object");
              teamOfPerson.delete(who);
            }
            moves += 1;
          }
          for (const teamId of teamIds) {
            const active = [...teamOfPerson].filter(([id, team]) => team === teamId && played.has(id)).length;
            if (active > 0) expected.get(teamId)!.push(`${utcDayKey(start)}: ${active}, 0, 0`);
          }
          // The server was away, or it was not.
          if (random() < 0.5) await Promise.all([...teamIds, ...teamIds].map((teamId) => teams.closeDays(teamId, start + DAY + 2 * 60_000)));
        }
        for (const teamId of teamIds) {
          await teams.closeDays(teamId, FRIDAY + 60 * DAY);
          expect(await days(teamId)).toEqual(expected.get(teamId));
          expect(await counted(teamId)).toEqual({ closed_through: "20270315", played_days: expected.get(teamId)!.length, level: 0 });
        }
        expect(moves).toBeGreaterThan(50);
      });

      it("closed many times at once, with members who come and go and one whose account is deleted: each day once, and nobody waits in a circle", async () => {
        for (let round = 0; round < 10; round += 1) {
          const [lead, goes, comes, stays] = ["lead", "goes", "comes", "stays"].map((what) => `${what}-${round}`) as [string, string, string, string];
          for (const id of [lead, goes, comes, stays]) await join(id);
          const teamId = await teamOf(lead);
          for (const id of [goes, stays]) await put(teamId, id);
          expect(await apply(comes, teamId, FRIDAY + 9 * HOUR)).toEqual({ isNew: true });
          for (const day of [FRIDAY, SATURDAY]) await play(day + 9 * HOUR, lead, goes, comes, stays);
          await openLines();
          const close = () => teams.closeDays(teamId, SUNDAY + 1);
          const gone = round % 2 === 0 ? goes : stays;
          const answers = await Promise.allSettled([close(), deleteAccount(gone, SUNDAY + 1), close(), teams.leave(goes, teamId, SUNDAY + 1), letIn(teamId, comes, SUNDAY + 1, lead), close()]);
          expect(rejected(answers)).toEqual([]);
          await close();
          // Whoever is deleted on Sunday is counted, and whoever comes then is not.
          expect(await days(teamId)).toEqual(["20270115: 3, 0, 0", "20270116: 3, 0, 0"]);
          expect(await counted(teamId)).toEqual({ closed_through: "20270116", played_days: 2, level: 0 });
        }
      });

      it("the books of a team are asked for while a day that is over is open, and of a closed team never again", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        const open = async (at: number) => [...(await teams.withOpenDays(at))].sort();
        expect([await open(NOW), await open(SATURDAY - 1), await open(SATURDAY)]).toEqual([[], [], [owls, foxes].sort()]);
        await teams.closeDays(owls, SATURDAY);
        expect([await open(SATURDAY), await open(SUNDAY - 1), await open(SUNDAY)]).toEqual([[foxes], [foxes], [owls, foxes].sort()]);
        expect([...(await teams.openTeams())].sort()).toEqual([owls, foxes].sort());
        await teams.leave("bob", foxes, SATURDAY);
        expect([await open(MONDAY), await teams.openTeams()]).toEqual([[owls], [owls]]);
      });

      describe("the week of the table", () => {
        const MINUTE = 60_000;
        const [NEXT_SUNDAY, NEXT_MONDAY] = [MONDAY + 6 * DAY, MONDAY + 7 * DAY];
        const allAwake = (at: number) => query(`UPDATE users SET last_seen_at = ${at}`);
        /** What an account has of its personal rating at the end of a week. */
        const rate = (userId: string, rating: number, week = "20270104") => query(`INSERT INTO rating_weeks (user_id, week, before, online, league) VALUES ('${userId}', '${week}', ${rating}, 0, 0)`);
        /** A team of so many with the personal ratings given; `null`: they have none. The first leads it. */
        const rated = async (leader: string, ratings: readonly (number | null)[]): Promise<string> => {
          await join(leader);
          const teamId = await teamOf(leader);
          await fill(teamId, ratings.length - 1);
          for (const [n, rating] of ratings.entries()) if (rating !== null) await rate(n === 0 ? leader : `${teamId}-${n - 1}`, rating);
          await allAwake(MONDAY - HOUR);
          return teamId;
        };
        /** What the loop does in its first round of a day. */
        const closeAll = async (at: number) => {
          for (const teamId of await teams.withOpenDays(at)) await teams.closeDays(teamId, at);
        };
        /** The table as "leader rating, rank". */
        const table = async (at: number) => (await teams.weekTable(50, at)).map(({ name, rating, rank }) => `${name.slice(3)} ${rating}, ${rank}`);

        it("has the average of the personal ratings of who was in the team on Monday 00:00: removing a weak member on Sunday changes nothing", async () => {
          const owls = await rated("lead", [1_100, null, 900, 1_202]);
          await rated("other", [1_060, 1_060, 1_060]);
          await closeAll(MONDAY);
          await allAwake(NEXT_SUNDAY);
          const before = await table(NEXT_SUNDAY);
          expect(before).toEqual(["other 1060, 1", "lead 1051, 2"]);
          expect(await remove(owls, `${owls}-1`, NEXT_SUNDAY, "lead")).toMatchObject({ share: 0 });
          expect(await table(NEXT_SUNDAY + 1)).toEqual(before);
          await closeAll(NEXT_MONDAY);
          expect(await table(NEXT_MONDAY + HOUR)).toEqual(["lead 1101, 1", "other 1060, 2"]);
        });

        it.each([["on Wednesday", 2 * DAY], ["a moment after Monday began", 1]])("a team founded %s is in it from the next Monday on", async (_when, after) => {
          await rated("lead", [null, null, null]);
          await closeAll(MONDAY);
          await join("late");
          const answer = await teams.found({ founderId: "late", pressId: "press", name: called("Of late"), tag: called("late"), crest: "3-7-12-4-11-2-v1" }, MONDAY + after);
          const { teamId } = answer as Founded;
          await fill(teamId, 3);
          await query(`UPDATE teams SET level = 5 WHERE id = '${teamId}'`);
          for (let day = 1; day < 7; day += 1) await closeAll(MONDAY + day * DAY);
          await teams.keepTeamsOfNow(NEXT_SUNDAY);
          await allAwake(NEXT_SUNDAY);
          expect([await table(NEXT_SUNDAY), await teams.rankOf(teamId, NEXT_SUNDAY)]).toEqual([["lead 1000, 1"], null]);
          await closeAll(NEXT_MONDAY);
          expect([await table(NEXT_MONDAY + HOUR), await teams.rankOf(teamId, NEXT_MONDAY + HOUR)]).toEqual([["late 1000, 1", "lead 1000, 2"], 1]);
        });

        it("goes by the ratings of now, and the rank by those of Monday, whatever the week brings", async () => {
          const [owls, foxes, bears] = [await rated("owls", [1_050, 1_050, 1_050]), await rated("foxes", [1_000, 1_000, 1_000]), await rated("bears", [null, null, null])];
          await query(`UPDATE teams SET level = 3 WHERE id = '${foxes}'`);
          // What the running week has brought by its end counts on Monday too, but never more than 40 points.
          await rate("bears", 1_000, "20270111");
          await query("UPDATE rating_weeks SET league = -90000 WHERE user_id = 'bears' AND week = '20270111'");
          await closeAll(MONDAY);
          await allAwake(MONDAY + DAY);
          const ranks = async (at: number) => [await teams.rankOf(owls, at), await teams.rankOf(foxes, at), await teams.rankOf(bears, at)];
          expect([await table(MONDAY + DAY), await ranks(MONDAY + DAY)]).toEqual([["owls 1050, 1", "foxes 1000, 2", "bears 987, 3"], [1, 2, 3]]);

          await query(`INSERT INTO rating_weeks (user_id, week, before, online, league) SELECT user_id, '20270118', 1000, 39000, 0 FROM team_members WHERE team_id = '${bears}'`);
          await query(`UPDATE teams SET level = 9 WHERE id = '${bears}'`);
          expect([await table(MONDAY + 2 * DAY), await ranks(MONDAY + 2 * DAY)]).toEqual([["owls 1050, 1", "bears 1039, 3", "foxes 1000, 2"], [1, 2, 3]]);
        });

        it("of equal ones the higher level comes first, then the one with more members, then the older; the rank keeps to the level and the members of Monday", async () => {
          for (const [n, [leader, level, count]] of ([["many", 2, 4], ["young", 2, 3], ["old", 2, 3], ["older", 2, 3], ["oldest", 2, 3], ["high", 3, 3]] as const).entries()) {
            const teamId = await rated(leader, Array.from({ length: count }, () => null));
            await query(`UPDATE teams SET level = ${level}, created_at = ${NOW - n} WHERE id = '${teamId}'`);
          }
          await closeAll(MONDAY);
          await allAwake(MONDAY + DAY);
          expect(await table(MONDAY + DAY)).toEqual(["high 1000, 1", "many 1000, 2", "oldest 1000, 3", "older 1000, 4", "old 1000, 5", "young 1000, 6"]);
          await query("UPDATE teams SET level = 8 WHERE name = 'Of young'");
          expect(await table(MONDAY + DAY)).toEqual(["young 1000, 6", "high 1000, 1", "many 1000, 2", "oldest 1000, 3", "older 1000, 4", "old 1000, 5"]);
          expect((await teams.weekTable(2, MONDAY + DAY)).map(({ name }) => name)).toEqual(["Of young", "Of high"]);
        });

        it("two in a team are too few on Monday, also when a third comes on Tuesday; a team with three stays in it when one leaves", async () => {
          const [two, three] = [await rated("two", [null, null]), await rated("three", [null, null, null])];
          await closeAll(MONDAY);
          await put(two, "cat", MONDAY + DAY);
          expect(await teams.leave(`${three}-0`, three, MONDAY + DAY)).toEqual({ closed: false });
          await allAwake(MONDAY + 2 * DAY);
          expect([await table(MONDAY + 2 * DAY), await teams.rankOf(two, MONDAY + 2 * DAY)]).toEqual([["three 1000, 1"], null]);
          await closeAll(NEXT_MONDAY);
          expect(await table(NEXT_MONDAY + HOUR)).toEqual(["two 1000, 1"]);
        });

        it("a team that sleeps is not in it; the one that slept on Monday has no rank when it wakes, and takes nobody's", async () => {
          const [sleeper, tired] = [await rated("sleeper", [1_300, 1_300, 1_300]), await rated("tired", [1_200, 1_200, 1_200])];
          await rated("awake", [null, null, null]);
          await allAwake(MONDAY - TEAM_CONFIG.awayDays * DAY);
          await seen(`${tired}-1`, MONDAY - TEAM_CONFIG.awayDays * DAY + 1);
          await seen("awake", MONDAY - 1);
          await closeAll(MONDAY);
          const wednesday = MONDAY + 2 * DAY;
          expect([await table(wednesday), await teams.rankOf(tired, wednesday)]).toEqual([["awake 1000, 2"], 1]);
          await seen("sleeper", wednesday);
          expect([await table(wednesday), await teams.rankOf(sleeper, wednesday)]).toEqual([["sleeper 1300, null", "awake 1000, 2"], null]);
        });

        it("whoever comes or goes in the first moments of Monday comes or goes after it, whether the loop was there or not", async () => {
          const [owls, foxes] = [await rated("lead", [null, 700, null]), await rated("other", [null, null, null])];
          await join("comes");
          await rate("comes", 1_900);
          await joinBy(owls, "comes", MONDAY, "lead");
          await deleteAccount(`${foxes}-0`, MONDAY + 1);
          expect(await teams.leave(`${owls}-0`, owls, MONDAY + 2)).toEqual({ closed: false });
          await closeAll(MONDAY + 2 * MINUTE);
          await allAwake(MONDAY + HOUR);
          // Of an account that is deleted nothing stays, and with two a team is too small.
          expect(await table(MONDAY + HOUR)).toEqual(["lead 900, 1"]);
          expect(await query(`SELECT user_id FROM team_week_members WHERE team_id = '${foxes}' ORDER BY user_id`)).toEqual([{ user_id: `${foxes}-1` }, { user_id: "other" }].sort((one, two) => (one.user_id < two.user_id ? -1 : 1)));
        });

        it("a team that closes is out of it, and the others keep their rank", async () => {
          const teamId = await rated("first", [1_100, 1_100, 1_100]);
          await rated("second", [null, null, null]);
          await closeAll(MONDAY);
          await allAwake(MONDAY + DAY);
          for (const userId of [`${teamId}-0`, `${teamId}-1`, "first"]) await teams.leave(userId, teamId, MONDAY + DAY);
          expect(await table(MONDAY + DAY)).toEqual(["second 1000, 2"]);
        });

        it("the week before stands until its last results are counted, ten minutes after its end", async () => {
          await rated("lead", [null, null, null]);
          await teams.keepTeamsOfNow(SUNDAY);
          const late = await rated("late", [1_100, 1_100, 1_100]);
          await closeAll(MONDAY);
          await allAwake(MONDAY);
          const at = MONDAY + 10 * MINUTE;
          expect([await table(at - 1), await teams.rankOf(late, at - 1)]).toEqual([["lead 1000, 1"], null]);
          expect([await table(at), await teams.rankOf(late, at)]).toEqual([["late 1100, 1", "lead 1000, 2"], 1]);
        });

        it("a week that has no teams takes those of the moment, once; one that has them takes none", async () => {
          const teamId = await rated("lead", [null, 700, null]);
          await allAwake(NOW);
          expect(await table(NOW)).toEqual([]);
          await Promise.all([NOW, NOW].map((at) => teams.keepTeamsOfNow(at)));
          expect(await table(NOW)).toEqual(["lead 900, 1"]);
          await rated("late", [null, null, null]);
          await put(teamId, "cat", NOW);
          await teams.keepTeamsOfNow(NOW + 1);
          await allAwake(NOW);
          expect(await table(NOW)).toEqual(["lead 900, 1"]);
          // It does not stand in the way of the Monday that comes.
          await closeAll(MONDAY);
          expect(await table(MONDAY + HOUR)).toEqual(["late 1000, 1", "lead 925, 2"]);
        });

        it("a team that a week has already is not written into it a second time, with whoever came since", async () => {
          const teamId = await rated("lead", [null, 700, null]);
          // The books of Sunday could not be closed when the teams of the moment were taken.
          await teams.keepTeamsOfNow(MONDAY + HOUR);
          await put(teamId, "cat", MONDAY + HOUR);
          await closeAll(MONDAY + 2 * HOUR);
          await allAwake(MONDAY + 2 * HOUR);
          expect(await table(MONDAY + 2 * HOUR)).toEqual(["lead 900, 1"]);
        });

        it("begun by many at once, with members who go and accounts that are deleted: everybody of Monday once, and nobody waits in a circle", async () => {
          for (let round = 0; round < 10; round += 1) {
            const at = MONDAY + round * 7 * DAY;
            const [one, other] = [await rated(`one-${round}`, [null, null, null, null]), await rated(`other-${round}`, [null, null, null, null, null])];
            await openLines();
            const begin = () => (round % 2 === 0 ? teams.keepTeamsOfNow(at + 1) : closeAll(at + 1));
            const answers = await Promise.allSettled([deleteWithoutTeam(`${other}-3`), begin(), deleteAccount(`${one}-0`, at + 1), begin(), deleteAccount(`${other}-1`, at + 1), teams.leave(`${one}-1`, one, at + 1), deleteAccount(`other-${round}`, at + 1), begin()]);
            expect(rejected(answers)).toEqual([]);
            const week = utcDayKey(at);
            const kept = (await query(`SELECT user_id FROM team_week_members WHERE week = '${week}' AND team_id IN ('${one}', '${other}') ORDER BY user_id`)) as readonly { user_id: string }[];
            expect(kept.map(({ user_id }) => user_id).sort()).toEqual([`${one}-1`, `${one}-2`, `${other}-0`, `${other}-2`, `one-${round}`].sort());
          }
        });
      });

      describe("the crystal", () => {
        const invest = (userId: string, teamId: string, amount: number, pressId = `${userId}+${amount}`, at = NOW + 3, store = teams) => store.invest({ userId, teamId, pressId, amount }, at);
        /** What the crystal of a team holds, and its level. Every coin in it is on a row of who gave it. */
        const crystalOf = async (teamId: string) => {
          const [team] = (await query(`SELECT invested, level, played_days FROM teams WHERE id = '${teamId}'`)) as readonly Record<"invested" | "level" | "played_days", unknown>[];
          const [invested, level, days] = [integer.parse(team!.invested), integer.parse(team!.level), integer.parse(team!.played_days)];
          const [rows] = (await query(`SELECT COALESCE(SUM(amount), 0) AS coins FROM crystal_investments WHERE team_id = '${teamId}'`)) as readonly { coins: unknown }[];
          expect(integer.parse(rows!.coins), `who gave to ${teamId}`).toBe(invested);
          expect(level, `the level of ${teamId}`).toBe(crystalLevel(invested, days));
          return { invested, level };
        };
        /** What each member has given, as one of them reads it. */
        const givenIn = async (reader: string) => Object.fromEntries((await teams.ownTeam(reader, NOW + 9))!.investedBy);
        /** The lines of the levels, each as the level, with a sign if it is kept for good. */
        const levels = async (teamId: string) =>
          ((await query(`SELECT data, author_id, keep FROM team_messages WHERE team_id = '${teamId}' AND kind = 'level' ORDER BY seq`)) as readonly { data: unknown; author_id: string | null; keep: number }[]).map(({ data, author_id, keep }) => {
            expect(author_id).toBeNull();
            return `${(typeof data === "string" ? JSON.parse(data) : (data as { level: number })).level}${keep === 1 ? "!" : ""}`;
          });
        const upTo = (last: number, first = 1) => Array.from({ length: last - first + 1 }, (_, n) => `${first + n}${first + n > 20 ? "!" : ""}`);
        const kinds = async (teamId: string) => ((await query(`SELECT kind FROM team_messages WHERE team_id = '${teamId}' ORDER BY seq`)) as readonly { kind: string }[]).map(({ kind }) => kind);
        /** What the crystals have paid: coins that were nowhere before. Each day that brought some has its row in the books of the bank, and each such row its day. */
        const paidByCrystals = async () => {
          const paid = ((await query("SELECT team_id, day, active, level, income FROM team_days WHERE income IS NOT NULL")) as readonly { team_id: string; day: string; active: number; level: number; income: unknown }[]).map((row) => ({ ...row, income: integer.parse(row.income) }));
          for (const { day, active, level, income: coins } of paid) expect(coins, `for ${day}`).toBe(crystalIncome(level, active));
          const rows = (await books()).filter(({ reason }) => reason === "income").map(({ team_id, ref, delta }) => `${team_id} ${ref} ${delta}`);
          expect(rows.sort()).toEqual(paid.filter((row) => row.income > 0).map((row) => `${row.team_id} ${row.day} ${row.income}`).sort());
          return paid.reduce((sum, row) => sum + row.income, 0);
        };
        /** Every coin somebody had once and that is there: those in the crystals too, and those they have paid not. */
        const allWithCrystals = async () => {
          let coins = (await allCoins()) - (await paidByCrystals());
          for (const { id } of (await query("SELECT id FROM teams")) as readonly { id: string }[]) coins += (await crystalOf(id)).invested;
          return coins;
        };
        /** The team has played so many days before, on which nothing was invested. */
        const played = (teamId: string, count: number) => query(`UPDATE teams SET played_days = ${count} WHERE id = '${teamId}'`);

        it("keeps its coins and its level whoever leaves; who comes back has given nothing yet", async () => {
          const teamId = await teamOf("ann");
          for (const id of ["dan", "eve"]) await join(id);
          for (const id of ["bob", "cat", "dan", "eve"]) await put(teamId, id);
          expect(await invest("bob", teamId, 900_000)).toEqual({ amount: 900_000, balance: TEAM_PRICE - 900_000, isNew: true });
          await invest("bob", teamId, 50_000);
          await invest("cat", teamId, 50_000);
          await invest("dan", teamId, 30);
          const crystal = { invested: 1_000_030, level: 1 };
          expect([await crystalOf(teamId), await givenIn("eve")]).toEqual([crystal, { bob: 950_000, cat: 50_000, dan: 30 }]);

          await leave("bob", teamId);
          await remove(teamId, "cat");
          await deleteAccount("dan");
          expect([await crystalOf(teamId), await givenIn("eve")]).toEqual([crystal, {}]);
          for (const id of ["bob", "cat"]) await joinBy(teamId, id, NOW + 6);
          expect([await crystalOf(teamId), await givenIn("eve")]).toEqual([crystal, {}]);

          for (const press of ["once", "again"]) await invest("bob", teamId, 7, press, NOW + 7);
          expect([await crystalOf(teamId), await givenIn("bob")]).toEqual([{ invested: 1_000_044, level: 1 }, { bob: 14 }]);
          // Their share counts it with what they gave the bank, also when it was as much.
          await deposit("bob", teamId, 7, "bank", NOW + 7);
          const { crystal: read, forLeader } = (await teams.ownTeam("ann", NOW + 9))!;
          expect([read, forLeader!.given]).toEqual([{ invested: 1_000_044, playedDays: 0, knownLevel: 0, paid: null }, new Map([["bob", 21]])]);
        });

        it("the same press puts coins into it once, sent again and sent many times at once, also when its player has left and the team is closed", async () => {
          const teamId = await teamOf("ann");
          await put(teamId, "bob");
          const all = await allWithCrystals();
          await openLines();
          const answers = await Promise.all([1, 2, 3, 4].map((n) => invest("bob", teamId, 400, "press", NOW + 2 + n)));

          expect(answers.map((answer) => typeof answer === "object" && answer.isNew).sort()).toEqual([false, false, false, true]);
          for (const answer of answers) expect(answer).toMatchObject({ amount: 400, balance: TEAM_PRICE - 400 });
          const ledger = (await storage.exportUserLedger("bob")).filter(({ reason }) => reason === "crystal_invest");
          expect(ledger).toMatchObject([{ delta: -400, ref: `${teamId}:press` }]);
          expect((await query("SELECT team_id, user_id, amount, created_at FROM crystal_investments")).map((row) => ({ ...(row as object), created_at: 0 }))).toEqual([{ team_id: teamId, user_id: "bob", amount: 400, created_at: 0 }]);
          expect([await lines(teamId), await crystalOf(teamId), await bankOf(teamId), await books()]).toEqual([["1 created, ann, ANN", "2 invested, bob, BOB"], { invested: 400, level: 0 }, 0, []]);
          const [line] = (await query("SELECT data FROM team_messages WHERE kind = 'invested'")) as readonly { data: unknown }[];
          expect(typeof line!.data === "string" ? JSON.parse(line!.data) : line!.data).toEqual({ name: "BOB", amount: 400 });
          expect((await new TeamChatStore(storage).read("ann", NOW + 9))!.lines.at(-1)).toMatchObject({ kind: "invested", player: { name: "BOB" }, amount: 400 });
          // The page may have asked for something else meanwhile: the press is told what it has done.
          expect(await invest("bob", teamId, 999, "press")).toEqual({ amount: 400, balance: TEAM_PRICE - 400, isNew: false });

          // Another press is another investment, and so is the same one of another account.
          expect(await invest("bob", teamId, 400, "next")).toEqual({ amount: 400, balance: TEAM_PRICE - 800, isNew: true });
          await earn("ann", 5);
          expect(await invest("ann", teamId, 5, "press")).toEqual({ amount: 5, balance: 0, isNew: true });
          expect([await crystalOf(teamId), await allWithCrystals()]).toEqual([{ invested: 805, level: 0 }, all + 5]);

          await leave("bob", teamId);
          const done = { amount: 400, balance: TEAM_PRICE - 800, isNew: false };
          expect(await invest("bob", teamId, 400, "press")).toEqual(done);
          await leave("ann", teamId);
          expect(await isClosed(teamId)).toBe(true);
          expect([await invest("bob", teamId, 400, "press"), await crystalOf(teamId)]).toEqual([done, { invested: 805, level: 0 }]);
        });

        it("what is refused moves nothing: too few coins, another's team, a closed one, nobody's account, no amount", async () => {
          const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
          await put(owls, "cat");
          await invest("cat", owls, 10, "done");
          await play(FRIDAY + HOUR, "cat");
          const state = async () => [await lines(owls), await lines(foxes), await crystalOf(owls), await crystalOf(foxes), await counted(owls), await allWithCrystals()];
          const before = await state();

          // Asked on the next day: the day before is not closed by it either.
          expect(await invest("cat", owls, TEAM_PRICE - 9, "much", SATURDAY)).toBe("insufficient_coins");
          for (const team of [foxes, "no team"]) expect(await invest("cat", team, 1), team).toBe("not_member");
          // First what the player can do nothing about.
          expect(await invest("cat", foxes, TEAM_PRICE + 1)).toBe("not_member");
          expect(await invest("nobody", owls, 1)).toBe("gone");
          for (const amount of [0, -5, 1.5, Number.NaN]) await expect(invest("cat", owls, amount), `${amount}`).rejects.toThrow("not an amount of coins");
          expect(await state()).toEqual(before);

          // All coins can go in, and a press refused before may be sent again.
          expect(await invest("cat", owls, TEAM_PRICE - 10, "much")).toEqual({ amount: TEAM_PRICE - 10, balance: 0, isNew: true });
          await leave("cat", owls);
          await leave("ann", owls);
          await earn("cat", 5);
          expect([await isClosed(owls), await invest("cat", owls, 5), await storage.getBalance("cat")]).toEqual([true, "not_member", 5]);
        });

        it("ends at a billion coins: of the last investment only what it still lacks is taken, and then it takes nothing", async () => {
          const teamId = await teamOf("ann");
          for (const id of ["bob", "cat"]) await put(teamId, id);
          await played(teamId, 90);
          await earn("bob", CRYSTAL_PRICE);
          await invest("bob", teamId, CRYSTAL_PRICE - 10, "nearly all");
          expect(await crystalOf(teamId)).toEqual({ invested: 999_999_990, level: 29 });
          const all = await allWithCrystals();

          // More than she has, but not more than is taken.
          expect(await invest("cat", teamId, TEAM_PRICE + 25, "last")).toEqual({ amount: 10, balance: TEAM_PRICE - 10, isNew: true });
          expect([await crystalOf(teamId), await givenIn("ann"), await storage.getBalance("cat")]).toEqual([{ invested: CRYSTAL_PRICE, level: 30 }, { bob: 999_999_990, cat: 10 }, TEAM_PRICE - 10]);
          expect((await query("SELECT data FROM team_messages WHERE kind = 'invested' ORDER BY seq")).map((row) => (typeof (row as { data: unknown }).data === "string" ? JSON.parse((row as { data: string }).data) : (row as { data: unknown }).data))).toEqual([
            { name: "BOB", amount: 999_999_990 },
            { name: "CAT", amount: 10 }
          ]);
          expect([await invest("cat", teamId, 1), await invest("bob", teamId, 2 * CRYSTAL_PRICE)]).toEqual(["finished", "finished"]);
          expect(await invest("cat", teamId, TEAM_PRICE + 25, "last")).toEqual({ amount: 10, balance: TEAM_PRICE - 10, isNew: false });
          expect([await levels(teamId), await crystalOf(teamId), await allWithCrystals()]).toEqual([upTo(30), { invested: CRYSTAL_PRICE, level: 30 }, all]);
        });

        it("members who fill it at once put in what it lacks between them, to the coin", async () => {
          for (let round = 0; round < 10; round += 1) {
            const ids = [1, 2, 3, 4].map((n) => `${round}-${n}`);
            for (const id of ids) await join(id);
            const teamId = await teamOf(ids[0]!);
            await earn(ids[0]!, CRYSTAL_PRICE);
            for (const id of ids.slice(1)) await put(teamId, id);
            await played(teamId, 90);
            await invest(ids[0]!, teamId, CRYSTAL_PRICE - 10, "nearly all");
            const all = await allWithCrystals();
            await openLines();
            const answers = await Promise.all(ids.map((id, n) => invest(id, teamId, 4 + n, "at once")));
            const taken = answers.map((answer) => (typeof answer === "object" ? answer.amount : 0));
            expect(taken.reduce((sum, coins) => sum + coins, 0)).toBe(10);
            for (const [n, id] of ids.slice(1).entries()) expect(await storage.getBalance(id)).toBe(TEAM_PRICE - taken[n + 1]!);
            expect([await crystalOf(teamId), await levels(teamId), await allWithCrystals()]).toEqual([{ invested: CRYSTAL_PRICE, level: 30 }, upTo(30), all]);
          }
        });

        it("several levels in one step are one line each, after that of the investment; those that open a bonus are kept for good", async () => {
          const teamId = await teamOf("ann");
          await put(teamId, "bob");
          await played(teamId, 90);
          await earn("bob", 440_000_000);
          await invest("bob", teamId, 999_999);
          expect([await levels(teamId), await crystalOf(teamId)]).toEqual([[], { invested: 999_999, level: 0 }]);
          await invest("bob", teamId, 1);
          await invest("bob", teamId, 5_000_000);
          await invest("bob", teamId, 5);
          await invest("bob", teamId, 475_000_000 - 44_000_000);
          expect([await levels(teamId), (await crystalOf(teamId)).level]).toEqual([upTo(21), 21]);
          expect((await kinds(teamId)).slice(0, 9)).toEqual(["created", "invested", "invested", "level", "invested", "level", "level", "invested", "invested"]);
          expect((await kinds(teamId)).slice(9)).toEqual(Array(18).fill("level"));
          // They are read like any other line.
          const read = (await new TeamChatStore(storage).read("ann", NOW + 9))!.lines;
          expect(read.at(-1)).toEqual({ seq: 27, at: NOW + 3, kind: "level", level: 21 });
          expect((await teams.hearers(teamId, NOW + 9)).map(({ userId, unread }) => [userId, unread.team]).sort()).toEqual([["ann", 26], ["bob", 21 + 1]]);
        });

        it("coins enough and days missing: one goes on investing, and each level comes by itself on its day, once", async () => {
          const teamId = await teamOf("ann");
          await put(teamId, "bob");
          await invest("bob", teamId, 6_000_000);
          expect([await crystalOf(teamId), await levels(teamId)]).toEqual([{ invested: 6_000_000, level: 1 }, upTo(1)]);
          for (let n = 0; n < 7; n += 1) {
            const day = FRIDAY + n * DAY;
            await play(day + 9 * HOUR, "ann");
            // Whichever comes first after midnight, another server or a new start of this one closes the day too.
            const [close, again] = [() => teams.closeDays(teamId, day + DAY + HOUR), () => new TeamStore(storage, presence).closeDays(teamId, day + DAY + HOUR)];
            const give = () => invest("bob", teamId, 1, `day ${n}`, day + DAY + HOUR);
            for (const deed of n % 2 === 0 ? [close, give, again] : [give, again, close]) await deed();
            const level = n + 1 < 3 ? 1 : n + 1 < 7 ? 2 : 3;
            expect([await crystalOf(teamId), await levels(teamId)], `after ${n + 1} days`).toEqual([{ invested: 6_000_001 + n, level }, upTo(level)]);
          }
          // Each day stands with the level it had, and is paid by it.
          expect((await days(teamId)).map((row) => row.split(": ")[1])).toEqual([1, 1, 1, 2, 2, 2, 2].map((level) => `1, ${level}, ${level === 1 ? 4_600 : 11_500}`));
          expect(await storage.getBalance("bob")).toBe(TEAM_PRICE - 6_000_007);
        });

        it("the day before an investment has the level from before it, and the days of a long silence bring their levels one by one", async () => {
          const teamId = await teamOf("ann");
          await put(teamId, "bob");
          await play(FRIDAY + 9 * HOUR, "ann");
          await invest("bob", teamId, 6_000_000, "saturday", SATURDAY + 1);
          expect([await days(teamId), await levels(teamId)]).toEqual([["20270115: 1, 0, 0"], upTo(1)]);
          for (let n = 1; n < 9; n += 1) await play(FRIDAY + n * DAY, "ann");
          // The first who comes after it says so: who leaves, in the same moment.
          await teams.leave("bob", teamId, FRIDAY + 9 * DAY);
          expect((await days(teamId)).map((row) => row.split(", ")[1])).toEqual(["0", "1", "1", "2", "2", "2", "2", "3", "3"]);
          expect([await kinds(teamId), await levels(teamId), (await crystalOf(teamId)).level]).toEqual([["created", "invested", "level", "level", "level", "left"], upTo(3), 3]);
        });

        it("who is let in reads of the level that came with the day before, and it is no news to them", async () => {
          const teamId = await teamOf("ann");
          await earn("ann", 3_000_000);
          await played(teamId, 2);
          await invest("ann", teamId, 3_000_000);
          await play(FRIDAY + 9 * HOUR, "ann");
          await joinBy(teamId, "bob", SATURDAY);
          expect(await kinds(teamId)).toEqual(["created", "invested", "level", "level", "joined"]);
          expect((await teams.hearer("bob", SATURDAY))!.unread.team).toBe(0);
        });

        it("a team that closes with a level still to come says it, and its crystal goes with it", async () => {
          const teamId = await teamOf("ann");
          await put(teamId, "bob");
          await played(teamId, 2);
          await invest("bob", teamId, 3_000_000);
          await teams.disband("ann", teamId, NOW + 4);
          const end = NOW + 4 + TEAM_CONFIG.disbandDays * DAY;
          await play(FRIDAY + 9 * HOUR, "ann");
          // Until its day a disbanded team goes on as it was.
          expect(await invest("bob", teamId, 5, "late", end - 1)).toMatchObject({ isNew: true });
          expect([await kinds(teamId), await levels(teamId)]).toEqual([["created", "invested", "level", "disband", "level", "invested"], upTo(2)]);
          const all = await allWithCrystals();
          expect((await teams.closeDisbanded(teamId, end)).map(({ userId, balance }) => `${userId} ${balance}`).sort()).toEqual(["ann 2300", `bob ${TEAM_PRICE - 3_000_005 + 2_300}`]);
          expect([await invest("bob", teamId, 5, "too late", end), await crystalOf(teamId), await allWithCrystals()]).toEqual(["not_member", { invested: 3_000_005, level: 2 }, all]);
        });

        it("says whether a day has brought a level, and how many coins, so that it can be told", async () => {
          const teamId = await teamOf("ann");
          await earn("ann", 3_000_000);
          await played(teamId, 1);
          await invest("ann", teamId, 3_000_000);
          for (const day of [FRIDAY, SATURDAY]) await play(day + 9 * HOUR, "ann");
          const said = [];
          for (const at of [SATURDAY, SUNDAY, SUNDAY, MONDAY]) said.push(await teams.closeDays(teamId, at));
          expect(said).toEqual([{ isNew: false, income: 4_600 }, { isNew: true, income: 4_600 }, { isNew: false, income: 0 }, { isNew: false, income: 0 }]);
          expect(await teams.closeDays("no team", MONDAY)).toEqual({ isNew: false, income: 0 });
        });

        it("put in at once with the member leaving, being removed or deleted, and with the end of the team: no coin is lost or made, and nobody waits in a circle", async () => {
          const seen = new Set<string>();
          for (let round = 0; round < 15; round += 1) {
            const [lead, goes, stays] = [`lead-${round}`, `goes-${round}`, `stays-${round}`];
            for (const id of [lead, goes, stays]) await join(id);
            const teamId = await teamOf(lead);
            for (const id of [goes, stays]) await put(teamId, id);
            await played(teamId, 2);
            // A level waits for the day that is closed by whoever comes first.
            await invest(goes, teamId, 3_000_000, "before");
            await play(FRIDAY + 9 * HOUR, lead);
            if (round % 5 === 4) await teams.disband(lead, teamId, NOW);
            const at = round % 5 === 4 ? NOW + TEAM_CONFIG.disbandDays * DAY : SATURDAY + HOUR;
            const other = [
              () => teams.leave(goes, teamId, at), () => remove(teamId, goes, at, lead), () => deleteAccount(goes, at), () => deleteAccount(lead, at), () => teams.closeDisbanded(teamId, at)
            ][round % 5]!;
            const all = await allWithCrystals();
            await openLines();
            const [first, , second, , again] = await Promise.allSettled([invest(goes, teamId, 700, "at once", at), other(), invest(stays, teamId, 50, "stays", at), teams.closeDays(teamId, at), invest(goes, teamId, 700, "at once", at)]);
            expect(rejected([first, second, again])).toEqual([]);
            const tookBy = (answer: PromiseSettledResult<unknown>): number => (answer.status === "fulfilled" && typeof answer.value === "object" ? (answer.value as { readonly amount: number }).amount : 0);
            for (const press of [first, again]) if (tookBy(press) === 0) expect(["not_member", "gone"]).toContain((press as PromiseFulfilledResult<unknown>).value);
            // One press, sent twice, and either may be the one that comes first: an account that is deleted between the two hears nothing of its coins.
            const taken = [Math.max(tookBy(first), tookBy(again)), tookBy(second)];
            seen.add(`${round % 5} ${taken[0] !== 0}`);

            expect((await crystalOf(teamId)).invested).toBe(3_000_000 + taken[0]! + taken[1]!);
            expect([await levels(teamId), (await lines(teamId)).filter((line) => line.includes(" invested, ")).length]).toEqual([upTo(2), 1 + taken.filter((coins) => coins > 0).length]);
            // Gone is the purse of a deleted account, or the coin three could not share, and nothing else.
            const gone = { 2: TEAM_PRICE - 3_000_000 - taken[0]!, 4: 1 }[round % 5] ?? 0;
            expect(all - (await allWithCrystals())).toBe(gone);
            // Of the 4,600 of the day.
            const share = [1, 4].includes(round % 5) ? 1_533 : 0;
            if (round % 5 !== 2) expect(await storage.getBalance(goes)).toBe(TEAM_PRICE - 3_000_000 - taken[0]! + share);
          }
          expect(seen.size).toBeGreaterThanOrEqual(5);
        });

        it("random people who invest, play, come and go for 150 days, on two servers and with restarts: every coin is somewhere, and every level is told once, the lowest first", async () => {
          let seed = 11;
          const random = () => (seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff) / 0x7fffffff;
          const oneOf = <T>(all: readonly T[]): T => all[Math.floor(random() * all.length)]!;
          const people = Array.from({ length: 6 }, (_, n) => `p${n}`);
          for (const id of people) await join(id);
          const leaders = people.slice(0, 2);
          const teamIds: string[] = [];
          for (const id of leaders) teamIds.push(await teamOf(id));
          const teamOfPerson = new Map(leaders.map((id, n) => [id, teamIds[n]!]));
          const given = new Map<string, number>();
          let [earned, comings] = [0, 0];
          /** The levels the chat has told of, as they came: the oldest lines go in time. */
          const told = new Map(teamIds.map((id) => [id, { lastSeq: 0, levels: [] as string[] }]));
          const listen = async () => {
            for (const [id, heard] of told) {
              const rows = (await query(`SELECT seq, data FROM team_messages WHERE team_id = '${id}' AND kind = 'level' AND seq > ${heard.lastSeq} ORDER BY seq`)) as readonly { seq: number; data: unknown }[];
              for (const { seq, data } of rows) {
                heard.levels.push(String(typeof data === "string" ? JSON.parse(data).level : (data as { level: number }).level));
                heard.lastSeq = seq;
              }
            }
          };
          const all = await allWithCrystals();
          // The teams were founded in the middle of Friday.
          for (let day = 1; day <= 150; day += 1) {
            const start = FRIDAY + day * DAY;
            for (let step = 0; step < 4; step += 1) {
              const [at, who, store] = [start + step * 6 * HOUR + 1, oneOf(people), new TeamStore(storage, presence)];
              const team = teamOfPerson.get(who);
              if (random() < 0.9) await play(at, who);
              if (team === undefined) {
                await query("DELETE FROM team_departures");
                const n = Math.floor(random() * 2);
                await joinBy(teamIds[n]!, who, at, leaders[n]!);
                teamOfPerson.set(who, teamIds[n]!);
                comings += 1;
              } else if (random() < 0.7) {
                const amount = Math.floor(random() ** 3 * 15_000_000) + 1;
                await earn(who, amount + step + day * 10);
                earned += amount + step + day * 10;
                const press = () => invest(who, team, amount, `${day} ${step}`, at + 1, store);
                // Two servers at once, each with the press and with the loop.
                const answers = await Promise.all(random() < 0.5 ? [press(), store.closeDays(team, at + 1), teams.closeDays(team, at + 1), press()] : [press(), press()]);
                expect(answers.filter((answer) => typeof answer === "object" && "amount" in answer && answer.isNew)).toHaveLength(1);
                given.set(who, (given.get(who) ?? 0) + amount);
              } else if (!leaders.includes(who)) {
                await store.leave(who, team, at);
                teamOfPerson.delete(who);
                given.delete(who);
              }
              await listen();
            }
            if (random() < 0.3) for (const id of teamIds) await teams.closeDays(id, start + DAY + 2 * 60_000);
          }
          await listen();
          for (const [n, teamId] of teamIds.entries()) {
            const { level, invested } = await crystalOf(teamId);
            expect(told.get(teamId)!.levels).toEqual(Array.from({ length: level }, (_, before) => String(before + 1)));
            expect([invested > 100_000_000, level > 9]).toEqual([true, true]);
            const members = Object.fromEntries([...teamOfPerson].filter(([id, team]) => team === teamId && given.has(id)).map(([id]) => [id, given.get(id)]));
            expect(await givenIn(leaders[n]!)).toEqual(members);
          }
          expect([await allWithCrystals(), comings > 20]).toEqual([all + earned, true]);
        });

        /** The team has this level, and the coins and the days for it: from whom is not known any more. */
        const grownTo = async (teamId: string, level: number) => {
          const coins = CRYSTAL_LEVELS.slice(0, level).reduce((sum, { price }) => sum + price, 0);
          await query(`UPDATE teams SET level = ${level}, played_days = 90, invested = ${coins} WHERE id = '${teamId}'`);
          await query(`DELETE FROM crystal_investments WHERE id = 'of ${teamId}'`);
          if (coins > 0) await query(`INSERT INTO crystal_investments (id, team_id, user_id, amount, created_at) VALUES ('of ${teamId}', '${teamId}', NULL, ${coins}, 1)`);
          return coins;
        };

        describe("gives each member a tenth of their coins back at levels 5, 10, 15 and 20", () => {
          const CROWNS = { 10: 960_000, 20: 3_970_000 } as const;
          /** The team stands so many coins before a level, has the days for it, and has given back what it has to until then. */
          const before = async (teamId: string, level: number, coins: number) => {
            const lacks = CRYSTAL_LEVELS[level - 1]!.price - coins;
            const invested = (await grownTo(teamId, level - 1)) + lacks;
            await teams.closeDays(teamId, NOW + 1);
            await query(`UPDATE teams SET invested = ${invested} WHERE id = '${teamId}'`);
            const [given] = (await query(`SELECT COALESCE(SUM(amount), 0) AS coins FROM crystal_investments WHERE team_id = '${teamId}' AND id <> 'of ${teamId}'`)) as readonly { coins: unknown }[];
            await query(`UPDATE crystal_investments SET amount = ${invested - integer.parse(given!.coins)} WHERE id = 'of ${teamId}'`);
          };
          const parcels = () => new ParcelStore(storage);
          /** The boxes that wait for a player, as they read them: the team and the level, and the coins. By the level: some are laid in one moment. */
          const gifts = async (userId: string) =>
            (await parcels().waiting(userId, [], NOW))
              .flatMap(({ kind, coins, why }) => (why.of === "crystalBack" ? [{ level: why.level, box: `${why.team} ${why.level}: ${coins} ${kind}` }] : [{ level: 0, box: why.of }]))
              .sort((one, other) => one.level - other.level)
              .map(({ box }) => box);
          const coinsOf = async (userId: string) => (await parcels().waiting(userId, [], NOW)).reduce((sum, { coins }) => sum + coins, 0);
          /** Who keeps a trophy, as "level who". */
          const keepers = async () => ((await query("SELECT user_id, level FROM crystal_keepers ORDER BY level, user_id")) as readonly { user_id: string; level: number }[]).map((row) => `${row.level} ${row.user_id}`);
          const rich = async (coins: number, ...ids: readonly string[]) => {
            for (const id of ids) await earn(id, coins);
          };

          it("of 9,600,000 since level 5 that is 960,000, once, by the investment that brings level 10, and opened it is in the purse", async () => {
            const teamId = await teamOf("ann");
            for (const id of ["bob", "cat"]) await put(teamId, id);
            await rich(100_000_000, "bob", "cat");
            await before(teamId, 5, 1_000_000);
            await invest("bob", teamId, 1_000_000);
            expect([await gifts("ann"), await gifts("bob"), await gifts("cat")]).toEqual([[], ["Of ann 5: 100000 casket"], []]);

            await before(teamId, 10, 9_600_000 + 30);
            await invest("cat", teamId, 30);
            await invest("bob", teamId, 9_600_000 - 1);
            expect((await gifts("bob")).length).toBe(1);
            const purse = await storage.getBalance("bob");
            const all = await allWithCrystals();
            await invest("bob", teamId, 1);
            for (const at of [SATURDAY, SUNDAY]) await teams.closeDays(teamId, at);
            expect([await gifts("ann"), await gifts("bob"), await gifts("cat")]).toEqual([[], ["Of ann 5: 100000 casket", "Of ann 10: 960000 casket"], ["Of ann 10: 3 small"]]);
            // Nobody has them before the box is opened.
            expect([await storage.getBalance("bob"), await allWithCrystals()]).toEqual([purse - 1, all]);

            const box = (await parcels().waiting("bob", [], NOW)).find(({ coins }) => coins === 960_000);
            for (const awarded of [960_000, 0]) expect(await parcels().open("bob", box!.ref, NOW + 9)).toEqual({ awarded, balance: purse - 1 + 960_000 });
            expect((await storage.exportUserLedger("bob")).filter(({ reason }) => reason === "crystal_back")).toMatchObject([{ delta: 960_000, ref: `${teamId}:10` }]);
            expect(await gifts("bob")).toEqual(["Of ann 5: 100000 casket"]);
          });

          it("also when the level comes with a day and not with coins, whoever closes that day; and who goes then has theirs", async () => {
            for (const id of ["dan", "eve"]) await join(id);
            const deeds: Readonly<Record<string, (teamId: string, lead: string, mate: string) => Promise<unknown>>> = {
              loop: (teamId) => teams.closeDays(teamId, SATURDAY),
              leave: (teamId, _, mate) => teams.leave(mate, teamId, SATURDAY),
              letIn: (teamId, lead) => joinBy(teamId, "dan", SATURDAY, lead),
              invest: (teamId, lead) => invest(lead, teamId, 5, "press", SATURDAY),
              remove: (teamId, lead, mate) => remove(teamId, mate, SATURDAY, lead),
              keep: (teamId, _, mate) => teams.keep(mate, teamId, SATURDAY),
              end: (teamId) => teams.closeDisbanded(teamId, NOW + 4 + TEAM_CONFIG.disbandDays * DAY),
              deletion: async (_teamId, lead) => [await deleteAccount(lead, SATURDAY)]
            };
            for (const [deed, act] of Object.entries(deeds)) {
              const [lead, mate] = [`lead ${deed}`, `mate ${deed}`];
              for (const id of [lead, mate]) await join(id);
              const teamId = await teamOf(lead);
              await put(teamId, mate);
              await rich(9_600_000, lead, mate);
              await before(teamId, 10, 9_600_000);
              await played(teamId, 89);
              if (deed === "keep" || deed === "end") await teams.disband(lead, teamId, NOW + 4);
              await invest(mate, teamId, 9_600_000);
              await play(FRIDAY + 9 * HOUR, mate);
              // Refused, they close no day.
              for (const refused of [await teams.leave("eve", teamId, SATURDAY), await invest(mate, teamId, 5 * TEAM_PRICE, "much", SATURDAY), await remove(teamId, "eve", SATURDAY, lead)]) expect(refused, deed).toBeTypeOf("string");
              expect(await gifts(mate), deed).toEqual([]);
              expect(await act(teamId, lead, mate), deed).not.toBeTypeOf("string");
              expect(await gifts(mate), deed).toEqual([`Of ${lead} 10: 960000 casket`]);
              expect(await keepers(), deed).toContain(`10 ${mate}`);
              await teams.closeDays(teamId, SUNDAY);
              expect([await gifts(mate), deed === "deletion" ? [] : await gifts(lead)], deed).toEqual([[`Of ${lead} 10: 960000 casket`], []]);
            }
            // The last one who goes too.
            const teamId = await teamOf("eve");
            await rich(9_600_000, "eve");
            await before(teamId, 10, 9_600_000);
            await played(teamId, 89);
            await invest("eve", teamId, 9_600_000);
            await play(FRIDAY + 9 * HOUR, "eve");
            expect(await teams.leave("eve", teamId, SATURDAY)).toEqual({ closed: true });
            expect(await gifts("eve")).toEqual(["Of eve 10: 960000 casket"]);
          });

          it.each([
            [10, ["10 bob"]],
            [20, ["10 bob", "20 bob"]]
          ])("from level 4 to %i in one press is one tenth of all since they joined, and a trophy for each that was passed", async (level, trophies) => {
            const teamId = await teamOf("ann");
            for (const id of ["bob", "cat"]) await put(teamId, id);
            await grownTo(teamId, 4);
            await rich(400_000_000, "bob");
            await invest("cat", teamId, 1_000_000);
            await invest("bob", teamId, 10);
            const lacks = CRYSTAL_LEVELS.slice(4, level).reduce((sum, { price }) => sum + price, 0) - 1_000_010;
            await invest("bob", teamId, lacks);
            expect([(await crystalOf(teamId)).level, await gifts("bob"), await gifts("cat")]).toEqual([level, [`Of ann ${level}: ${(lacks + 10) / 10} casket`], [`Of ann ${level}: 100000 casket`]]);
            // Of what it had cost by level 10 she has given more than a hundredth, and of that by level 20 not.
            expect(await keepers()).toEqual([trophies[0]!, "10 cat", ...trophies.slice(1)]);
            await teams.closeDays(teamId, SATURDAY);
            expect([await gifts("bob"), await gifts("cat")].map((all) => all.length)).toEqual([1, 1]);
          });

          it("coins given in the same moment as those that bring a level count once: for this level what came before, for the next what came after", async () => {
            const teamId = await teamOf("ann");
            await put(teamId, "bob");
            await rich(100_000_000, "bob", "ann");
            await before(teamId, 5, 1_000_000);
            for (const [n, amount] of [400_000, 100_000, 500_000, 70_000, 30_000].entries()) await invest("bob", teamId, amount, `${n}`, NOW + 3);
            expect(await gifts("bob")).toEqual(["Of ann 5: 100000 casket"]);
            // The clock of the other server is behind.
            await invest("bob", teamId, 200_000, "behind", NOW + 2);
            await before(teamId, 10, 10);
            await invest("ann", teamId, 10);
            expect([await gifts("bob"), await gifts("ann")]).toEqual([["Of ann 5: 100000 casket", "Of ann 10: 30000 club"], ["Of ann 10: 1 small"]]);
          });

          it("fewer than ten coins bring no box, and are not forgotten: they count for the next level", async () => {
            const teamId = await teamOf("ann");
            for (const id of ["bob", "cat"]) await put(teamId, id);
            for (const [level, bobs, cats] of [[5, 9, 17], [10, 1, 2], [15, 9, 1], [20, 1, 30]] as const) {
              await before(teamId, level, bobs + cats);
              await invest("bob", teamId, bobs, `${level}`);
              await invest("cat", teamId, cats, `${level}`);
            }
            expect([await gifts("bob"), await gifts("cat"), await gifts("ann")]).toEqual([["Of ann 10: 1 small", "Of ann 20: 1 small"], ["Of ann 5: 1 small", "Of ann 15: 1 small", "Of ann 20: 3 small"], []]);
            expect((await query("SELECT coins FROM parcels WHERE coins = 0 AND reason IS NOT NULL")).length).toBe(0);
          });

          it("who left before the level has nothing of it, and who came back only of what they gave since; nobody waits for who is deleted", async () => {
            const teamId = await teamOf("ann");
            for (const id of ["dan", "eve"]) await join(id);
            for (const id of ["bob", "cat", "dan", "eve"]) await put(teamId, id);
            await rich(100_000_000, "bob", "cat", "dan", "eve");
            for (const id of ["bob", "cat", "dan", "eve"]) await invest(id, teamId, 1_000_000);
            await leave("bob", teamId);
            await remove(teamId, "cat");
            await deleteAccount("dan");
            // Let in by a server whose clock is behind that of the one that took her coins: they count no more all the same.
            await joinBy(teamId, "cat", NOW + 2);
            await before(teamId, 5, 700_000);
            await invest("cat", teamId, 700_000, "since", NOW + 2);
            expect([await gifts("bob"), await gifts("cat"), await gifts("eve")]).toEqual([[], ["Of ann 5: 70000 club"], ["Of ann 5: 100000 casket"]]);
            // And who has been given something back, and comes again, begins anew too.
            await remove(teamId, "cat", NOW + 6);
            await joinBy(teamId, "cat", NOW + 7);
            await before(teamId, 10, 300);
            await invest("cat", teamId, 300, "again", NOW + 8);
            expect([await coinsOf("cat"), await coinsOf("eve"), (await teams.ownTeam("ann", NOW + 9))!.investedBy]).toEqual([70_030, 100_000, new Map([["cat", 300], ["eve", 1_000_000]])]);
          });

          it("what was given stays theirs, by the name the team had then, whoever leaves and whatever becomes of the team", async () => {
            const teamId = await teamOf("ann");
            await put(teamId, "bob");
            await rich(100_000_000, "bob");
            await before(teamId, 10, 9_600_000);
            await invest("bob", teamId, 9_600_000);
            await teams.mend({ teamId, name: called("Day Owls"), reason: "A rude name" }, NOW + 4);
            for (const id of ["bob", "ann"]) await leave(id, teamId);
            expect([await isClosed(teamId), await gifts("bob"), await keepers()]).toEqual([true, ["Of ann 10: 960000 casket"], ["10 bob"]]);
            const [box] = await parcels().waiting("bob", [], NOW);
            expect(await parcels().open("bob", box!.ref, NOW + 9)).toMatchObject({ awarded: 960_000 });
            await deleteAccount("bob");
            expect(await keepers()).toEqual([]);
          });

          it("a trophy takes a hundredth of what the crystal has cost by then, to the coin, and is had once", async () => {
            const teamId = await teamOf("ann");
            for (const id of ["bob", "cat"]) await put(teamId, id);
            await rich(100_000_000, "bob", "cat");
            await before(teamId, 10, 2 * CROWNS[10] - 1);
            await invest("bob", teamId, CROWNS[10] - 1);
            expect(await keepers()).toEqual([]);
            await invest("cat", teamId, CROWNS[10]);
            expect(await keepers()).toEqual(["10 cat"]);
            // What came after the level is too late for it, and counts for the next.
            await invest("bob", teamId, 1, "late");
            await rich(CROWNS[20], "ann");
            await before(teamId, 20, 2 * (CROWNS[20] - CROWNS[10]) - 1 + CROWNS[20]);
            await invest("ann", teamId, CROWNS[20]);
            await invest("bob", teamId, CROWNS[20] - CROWNS[10] - 1);
            await invest("cat", teamId, CROWNS[20] - CROWNS[10], "cat");
            expect(await keepers()).toEqual(["10 cat", "20 ann", "20 cat"]);
            const kept = async (id: string) => (await storage.getProfileOf(id))!.keptLevels;
            expect([await kept("ann"), await kept("bob"), await kept("cat")]).toEqual([[20], [], [10, 20]]);

            // In another team she earns it again, and has it once, from the first time.
            await leave("cat", teamId);
            await query("DELETE FROM team_departures");
            const other = await teamOf("cat");
            await before(other, 10, CROWNS[10]);
            await invest("cat", other, CROWNS[10], "other", NOW + 9);
            expect(await keepers()).toEqual(["10 cat", "20 ann", "20 cat"]);
            expect(await query("SELECT level FROM crystal_keepers WHERE user_id = 'cat' AND team_id = '" + teamId + "' ORDER BY level")).toEqual([{ level: 10 }, { level: 20 }]);
          });

          it("the press that closes the day which brings a level counts for the next one", async () => {
            const teamId = await teamOf("ann");
            await put(teamId, "bob");
            await rich(100_000_000, "bob");
            await before(teamId, 10, 1_000);
            await played(teamId, 89);
            await invest("bob", teamId, 1_000);
            await play(FRIDAY + 9 * HOUR, "bob");
            await invest("bob", teamId, 70, "late", SATURDAY);
            expect(await gifts("bob")).toEqual(["Of ann 10: 100 small"]);
            await before(teamId, 15, 30);
            await invest("bob", teamId, 30, "next", SATURDAY);
            expect(await gifts("bob")).toEqual(["Of ann 10: 100 small", "Of ann 15: 10 small"]);
          });

          it("a level that a release reached which gives nothing back is found and paid for, once", async () => {
            const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
            await put(owls, "cat");
            expect(await teams.withOpenDays(NOW + 3)).toEqual([]);
            const old = async (teamId: string, userId: string, amount: number, level: number) => {
              await grownTo(teamId, level);
              await query(`INSERT INTO crystal_investments (id, team_id, user_id, amount, created_at) VALUES ('old ${teamId}', '${teamId}', '${userId}', ${amount}, ${NOW + 2})`);
              await query(`UPDATE teams SET invested = invested + ${amount} WHERE id = '${teamId}'`);
            };
            await old(owls, "cat", 1_000_000, 12);
            await old(foxes, "bob", 1_000_000, 4);
            expect(await teams.withOpenDays(NOW + 3)).toEqual([owls]);
            await openLines();
            const said = await Promise.all([teams, new TeamStore(storage, presence), teams].map((store) => store.closeDays(owls, NOW + 3)));
            expect(said.map(({ isNew, income: coins }) => `${isNew} ${coins}`).sort()).toEqual(["false 0", "false 0", "true 0"]);
            expect([await gifts("cat"), await gifts("bob"), await keepers(), await teams.withOpenDays(NOW + 3)]).toEqual([["Of ann 10: 100000 casket"], [], ["10 cat"], []]);

            // It goes on, now under this release and now under that: each of the levels is looked for.
            for (const [level, box] of [[16, "15: 1"], [20, "20: 2"]] as const) {
              const coins = level === 16 ? 10 : 20;
              await query(`INSERT INTO crystal_investments (id, team_id, user_id, amount, created_at) VALUES ('at ${level}', '${owls}', 'cat', ${coins}, ${NOW + 3})`);
              await query(`UPDATE teams SET level = ${level} WHERE id = '${owls}'`);
              expect(await teams.withOpenDays(NOW + 3)).toEqual([owls]);
              await teams.closeDays(owls, NOW + 3);
              expect(await gifts("cat")).toContain(`Of ann ${box} small`);
              expect(await teams.withOpenDays(NOW + 3)).toEqual([]);
            }

            // Closed, it owes nobody anything.
            await query(`UPDATE teams SET level = 5, closed_at = 1 WHERE id = '${foxes}'`);
            expect(await teams.withOpenDays(NOW + 3)).toEqual([]);
          });

          it("comes while the crystal is switched off too: the level is there, and the coins were given for it", async () => {
            const teamId = await teamOf("ann");
            await before(teamId, 5, 1_000_000);
            await played(teamId, 20);
            await earn("ann", 1_000_000);
            await invest("ann", teamId, 1_000_000);
            await play(FRIDAY + 9 * HOUR, "ann");
            isCrystalOn = false;
            expect(await teams.closeDays(teamId, SATURDAY)).toEqual({ isNew: true, income: 0 });
            expect(await gifts("ann")).toEqual(["Of ann 5: 100000 casket"]);
          });

          it("random people who invest, play, come, go and are removed for 90 days, on two servers: each has a tenth of what they gave up to the last of the four levels, to the coin", async () => {
            let seed = 7;
            const random = () => (seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff) / 0x7fffffff;
            const oneOf = <T>(all: readonly T[]): T => all[Math.floor(random() * all.length)]!;
            const people = Array.from({ length: 8 }, (_, n) => `p${n}`);
            for (const id of people) await join(id);
            const groups: { teamId: string; lead: string; backLevel: number; members: Map<string, { given: number; back: number }> }[] = [];
            for (const lead of people.slice(0, 2)) groups.push({ teamId: await teamOf(lead), lead, backLevel: 0, members: new Map([[lead, { given: 0, back: 0 }]]) });
            for (const [n, { teamId }] of groups.entries()) await played(teamId, [90, 30][n]!);
            const expected = new Map(people.map((id) => [id, 0]));
            let boxes = 0;
            /** What the four levels up to that of the team bring those who are in it. */
            const reckon = async (group: (typeof groups)[number]) => {
              const { level } = await crystalOf(group.teamId);
              const reached = [5, 10, 15, 20].filter((one) => one <= level).at(-1) ?? 0;
              if (reached === group.backLevel) return;
              group.backLevel = reached;
              for (const [id, member] of group.members) {
                const tenth = Math.floor((member.given - member.back) / 10);
                member.back += 10 * tenth;
                expected.set(id, expected.get(id)! + tenth);
                boxes += tenth > 0 ? 1 : 0;
              }
            };
            for (let day = 1; day <= 90; day += 1) {
              const start = FRIDAY + day * DAY;
              for (let step = 0; step < 4; step += 1) {
                const [who, store, at] = [oneOf(people), new TeamStore(storage, presence), start + step * 6 * HOUR + Math.floor(random() * 3) - 1];
                if (random() < 0.8) await play(start + step * 6 * HOUR + 5, who);
                // The day before is closed by whoever comes first; so it is before anybody goes or gives.
                for (const group of groups) {
                  await Promise.all([store.closeDays(group.teamId, at), teams.closeDays(group.teamId, at)]);
                  await reckon(group);
                }
                const group = groups.find(({ members: inIt }) => inIt.has(who));
                if (group === undefined) {
                  const next = oneOf(groups);
                  await query("DELETE FROM team_departures");
                  await joinBy(next.teamId, who, at, next.lead);
                  next.members.set(who, { given: 0, back: 0 });
                } else if (random() < 0.7) {
                  const amount = Math.floor(random() ** 4 * 18_000_000) + 1;
                  await earn(who, amount + day * 10 + step);
                  const press = (by: TeamStore) => invest(who, group.teamId, amount, `${day} ${step}`, at, by);
                  await Promise.all([press(store), teams.closeDays(group.teamId, at), press(teams)]);
                  group.members.get(who)!.given += amount;
                  await reckon(group);
                } else if (who !== group.lead) {
                  if (random() < 0.5) await store.leave(who, group.teamId, at);
                  else await store.remove({ leaderId: group.lead, teamId: group.teamId, memberId: who, reason: null }, at);
                  group.members.delete(who);
                }
              }
            }
            for (const id of people) expect(await coinsOf(id), id).toBe(expected.get(id));
            expect([groups.map(({ backLevel }) => backLevel), boxes]).toEqual([[20, 15], 21]);
          });
        });

        describe("pays the bank for each day", () => {
          /** The team of Ann with so many members, her too, at that level. */
          const teamAt = async (level: number, count: number) => {
            const teamId = await teamOf("ann");
            await fill(teamId, count - 1);
            await grownTo(teamId, level);
            return { teamId, all: ["ann", ...Array.from({ length: count - 1 }, (_, n) => `${teamId}-${n}`)] };
          };
          /** What the crystal of a team has paid, the first first, as "day coins". */
          const paidTo = async (teamId: string) =>
            (await books()).filter(({ team_id, reason }) => team_id === teamId && reason === "income").sort((one, other) => one.created_at - other.created_at).map(({ ref, delta }) => `${ref} ${delta}`);

          it.each([
            [10, 5, 227_500],
            [20, 10, 1_000_000],
            [11, 1, 179_400],
            [30, 10, 1_000_000]
          ])("at level %i with %i who played it is %i, once, however often the day is closed", async (level, active, coins) => {
            const { teamId, all } = await teamAt(level, 10);
            await play(FRIDAY + 9 * HOUR, ...all.slice(0, active));
            await openLines();
            await Promise.all([teams, new TeamStore(storage, presence), teams].map((store) => store.closeDays(teamId, SATURDAY + HOUR)));
            await teams.closeDays(teamId, SATURDAY + 2 * HOUR);
            expect([await bankOf(teamId), await days(teamId)]).toEqual([coins, [`20270115: ${active}, ${level}, ${coins}`]]);
            expect(await books()).toEqual([{ team_id: teamId, delta: coins, balance: coins, reason: "income", ref: "20270115", member_id: null, by_id: null, created_at: SATURDAY + HOUR }]);
          });

          it("who is removed or shares in a team that closes is paid out of the bank as it is with the coins of the last days", async () => {
            const { teamId, all } = await teamAt(10, 5);
            await put(teamId, "bob");
            await deposit("bob", teamId, 1_000_000);
            await play(FRIDAY + 9 * HOUR, ...all);
            // Six of them, and 1,227,500 in the bank.
            expect(await remove(teamId, "bob", SATURDAY)).toMatchObject({ share: 204_583 });
            expect(await bankOf(teamId)).toBe(1_022_917);

            await teams.disband("ann", teamId, SATURDAY);
            await play(SATURDAY + 9 * HOUR, ...all);
            const paid = await teams.closeDisbanded(teamId, SATURDAY + TEAM_CONFIG.disbandDays * DAY);
            // Five of them, and 1,250,417: two coins are left over.
            expect([paid.length, await storage.getBalance("ann"), await bankOf(teamId)]).toEqual([5, 250_083, 0]);
            expect((await books()).filter(({ reason }) => reason === "burned").map(({ delta }) => delta)).toEqual([-2]);
          });

          it("after three days without a server each day is paid once, the oldest first, by who was in the team at its end", async () => {
            const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
            for (const id of ["dan", "eve"]) await join(id);
            for (const id of ["cat", "eve"]) await put(owls, id);
            for (const id of [owls, foxes]) await grownTo(id, 10);
            await play(FRIDAY + 9 * HOUR, "ann", "cat", "eve");
            // Eve changes teams on a day on which she has played, and Dan comes at its end, long after his game.
            await play(SATURDAY + HOUR, "cat", "dan", "eve");
            await teams.leave("eve", owls, SATURDAY + 2 * HOUR);
            await query("DELETE FROM team_departures");
            await joinBy(foxes, "eve", SATURDAY + 3 * HOUR, "bob");
            await joinBy(owls, "dan", MONDAY - 25 * HOUR);
            await play(MONDAY + HOUR, "dan");

            for (let again = 0; again < 2; again += 1) {
              for (const teamId of [owls, foxes]) await teams.closeDays(teamId, MONDAY + 3 * DAY);
              expect(await days(owls)).toEqual(["20270115: 3, 10, 188500", "20270116: 2, 10, 169000", "20270118: 1, 10, 149500"]);
              expect([await paidTo(owls), await bankOf(owls)]).toEqual([["20270115 188500", "20270116 169000", "20270118 149500"], 507_000]);
              expect([await days(foxes), await bankOf(foxes)]).toEqual([["20270116: 1, 10, 149500"], 149_500]);
            }
            await allWithCrystals();
          });

          it("coins that go into the crystal today change nothing of yesterday", async () => {
            const teamId = await teamOf("ann");
            await put(teamId, "bob");
            await grownTo(teamId, 9);
            await earn("bob", 24_000_000);
            for (const day of [FRIDAY, SATURDAY]) await play(day + 9 * HOUR, "ann");
            expect(await invest("bob", teamId, 24_000_000, "press", SATURDAY)).toMatchObject({ isNew: true });
            await teams.closeDays(teamId, SUNDAY);
            expect(await days(teamId)).toEqual(["20270115: 1, 9, 124200", "20270116: 1, 10, 149500"]);
            expect([await bankOf(teamId), (await crystalOf(teamId)).level]).toEqual([273_700, 10]);
          });

          it("days that were closed while the crystal was switched off, or by a release that did not pay, are paid later by what stands in their rows, the oldest first", async () => {
            const [teamId, gone] = [await teamOf("ann"), await teamOf("bob")];
            await put(teamId, "cat");
            // Nothing of it is paid with coins: the team had no crystal then.
            for (const id of [teamId, gone]) await query(`INSERT INTO team_days (team_id, day, active, level) VALUES ('${id}', '20270114', 2, 0)`);
            await leave("bob", gone);
            isCrystalOn = false;
            await grownTo(teamId, 3);
            await play(FRIDAY + 9 * HOUR, "ann");
            expect(await teams.closeDays(teamId, SATURDAY)).toEqual({ isNew: false, income: 0 });
            await grownTo(teamId, 10);
            await play(SATURDAY + 9 * HOUR, "ann", "cat");
            await teams.closeDays(teamId, SUNDAY);
            expect([await days(teamId), await books(), await teams.withOpenDays(SUNDAY)]).toEqual([["20270114: 2, 0, null", "20270115: 1, 3, null", "20270116: 2, 10, null"], [], []]);

            isCrystalOn = true;
            expect(await teams.withOpenDays(SUNDAY)).toEqual([teamId]);
            // Also by who can not tell whether it is on.
            await new TeamStore(storage, { onlineSince: presence.onlineSince, absentSince: presence.absentSince }).closeDays(teamId, SUNDAY);
            expect(await books()).toEqual([]);
            await play(SUNDAY + 9 * HOUR, "cat");
            await openLines();
            const answers = await Promise.all([1, 2, 3].map(() => teams.closeDays(teamId, MONDAY)));
            expect(answers.map(({ income: coins }) => coins).sort()).toEqual([0, 0, 339_200]);
            expect(await days(teamId)).toEqual(["20270114: 2, 0, 0", "20270115: 1, 3, 20700", "20270116: 2, 10, 169000", "20270117: 1, 10, 149500"]);
            expect([await paidTo(teamId), await bankOf(teamId), await teams.withOpenDays(MONDAY)]).toEqual([["20270115 20700", "20270116 169000", "20270117 149500"], 339_200, []]);
            await allWithCrystals();
          });

          it("whoever closes the day first has it paid, and what is refused does not", async () => {
            for (const id of ["dan", "eve"]) await join(id);
            const deeds: Readonly<Record<string, (teamId: string, lead: string, mate: string) => Promise<unknown>>> = {
              leave: (teamId, _, mate) => teams.leave(mate, teamId, SATURDAY),
              letIn: (teamId, lead) => joinBy(teamId, "dan", SATURDAY, lead),
              invest: (teamId, _, mate) => invest(mate, teamId, 5, "press", SATURDAY),
              remove: (teamId, lead, mate) => remove(teamId, mate, SATURDAY, lead),
              keep: (teamId, _, mate) => teams.keep(mate, teamId, SATURDAY),
              deletion: async (_teamId, lead) => [await deleteAccount(lead, SATURDAY)]
            };
            for (const [deed, act] of Object.entries(deeds)) {
              const [lead, mate] = [`lead ${deed}`, `mate ${deed}`];
              for (const id of [lead, mate]) await join(id);
              const teamId = await teamOf(lead);
              await put(teamId, mate);
              await grownTo(teamId, 10);
              if (deed === "keep") await teams.disband(lead, teamId, NOW + 4);
              await play(FRIDAY + 9 * HOUR, lead, mate);
              const refused = [await teams.leave("eve", teamId, SATURDAY), await letIn(teamId, "eve", SATURDAY, lead), await invest(mate, teamId, TEAM_PRICE + 1, "much", SATURDAY), await remove(teamId, "eve", SATURDAY, lead), await teams.keep(lead, teamId, SATURDAY)];
              expect([refused.map((answer) => typeof answer), await paidTo(teamId)], deed).toEqual([Array(5).fill("string"), []]);
              expect(await act(teamId, lead, mate), deed).not.toBeTypeOf("string");
              await teams.closeDays(teamId, SATURDAY);
              expect([await paidTo(teamId), await bankOf(teamId)], deed).toEqual([["20270115 169000"], 169_000]);
            }
            // With the last one it goes as all of the bank does.
            const teamId = await teamOf("eve");
            await grownTo(teamId, 10);
            await play(FRIDAY + 9 * HOUR, "eve");
            expect(await teams.leave("eve", teamId, SATURDAY)).toEqual({ closed: true });
            expect((await books()).filter(({ team_id }) => team_id === teamId).map(({ reason, delta }) => `${reason} ${delta}`).sort()).toEqual(["burned -149500", "income 149500"]);
            await allWithCrystals();
          });

          it("random people who play, invest, come, go and are removed for 60 days, while the crystal is switched off and on: each day is paid by who was there at its end and by the level the team had until then", async () => {
            let seed = 23;
            const random = () => (seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff) / 0x7fffffff;
            const oneOf = <T>(all: readonly T[]): T => all[Math.floor(random() * all.length)]!;
            const people = Array.from({ length: 9 }, (_, n) => `p${n}`);
            for (const id of people) await join(id);
            const groups = [];
            for (const [n, lead] of people.slice(0, 3).entries()) {
              const teamId = await teamOf(lead);
              groups.push({ teamId, lead, members: new Set([lead]), playedDays: 90, invested: await grownTo(teamId, [10, 0, 4][n]!), expected: [] as string[] });
            }
            const all = await allWithCrystals();
            let [earned, removals] = [0, 0];
            for (let day = 1; day <= 60; day += 1) {
              const start = FRIDAY + day * DAY;
              const played = new Set<string>();
              isCrystalOn = random() < 0.7;
              for (let hour = 0; hour < 24; hour += 4) {
                const [at, who, store] = [start + hour * HOUR, oneOf(people), new TeamStore(storage, presence)];
                if (random() < 0.7) {
                  await play(at + Math.floor(random() * 4 * HOUR), who);
                  played.add(who);
                }
                const group = groups.find(({ members: inIt }) => inIt.has(who));
                if (group === undefined) {
                  const next = oneOf(groups);
                  await query("DELETE FROM team_departures");
                  await joinBy(next.teamId, who, at, next.lead);
                  next.members.add(who);
                } else if (random() < 0.4) {
                  const amount = Math.floor(random() ** 2 * 6_000_000) + 1;
                  await earn(who, amount + day * 100 + hour);
                  earned += amount + day * 100 + hour;
                  expect(await store.invest({ userId: who, teamId: group.teamId, pressId: `${at}`, amount }, at)).toMatchObject({ amount });
                  group.invested += amount;
                } else if (who !== group.lead && random() < 0.5) {
                  if (random() < 0.5) await store.leave(who, group.teamId, at);
                  else {
                    const given = (await teams.ownTeam(group.lead, at))!.forLeader!.given.get(who) ?? 0;
                    const { share } = (await store.remove({ leaderId: group.lead, teamId: group.teamId, memberId: who, reason: null }, at)) as { share: number };
                    expect(share).toBe(Math.min(given, Math.floor(((await bankOf(group.teamId)) + share) / group.members.size)));
                    if (share > 0) removals += 1;
                  }
                  group.members.delete(who);
                }
              }
              for (const group of groups) {
                const active = [...group.members].filter((id) => played.has(id)).length;
                if (active === 0) continue;
                const level = crystalLevel(group.invested, group.playedDays);
                group.expected.push(`${utcDayKey(start)}: ${active}, ${level}, ${crystalIncome(level, active)}`);
                group.playedDays += 1;
              }
              if (random() < 0.4) await Promise.all([...groups, ...groups].map(({ teamId }) => teams.closeDays(teamId, start + DAY + 2 * 60_000)));
            }
            isCrystalOn = true;
            for (const { teamId, expected } of groups) {
              await teams.closeDays(teamId, FRIDAY + 61 * DAY);
              expect(await days(teamId)).toEqual(expected);
            }
            expect([await allWithCrystals(), await teams.withOpenDays(FRIDAY + 61 * DAY)]).toEqual([all + earned, []]);
            expect([removals > 5, new Set(groups.flatMap(({ expected }) => expected.map((row) => row.split(", ")[1]))).size > 5]).toEqual([true, true]);
          });
        });
      });

      it("a request that has waited seven days is over, and nothing else is: not a younger one, an answered one or another team's", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        for (const id of ["dan", "eve"]) await join(id);
        for (const id of ["cat", "dan", "eve"]) await put(owls, id);
        const over = NOW + 3 + 7 * DAY;
        const cats = await asked("cat", owls, 1);
        await asked("dan", owls, 2, { at: NOW + 9 });
        await decline(owls, await asked("eve", owls, 3));
        await asked("bob", foxes, 4);
        const waiting = async (at: number) => [...(await teams.withOverdueRequests(at))].sort();
        expect([await waiting(over - 1), await waiting(over), await waiting(over + 6)]).toEqual([[], [owls, foxes].sort(), [owls, foxes].sort()]);

        await teams.expireRequests(owls, over - 1);
        expect(await requests(owls)).toEqual(["cat 1 open", "eve 3 declined  Not now", "dan 2 open"]);
        for (const at of [over, over + 1]) await teams.expireRequests(owls, at);
        expect([await requests(owls), await requests(foxes), await waiting(over)]).toEqual([["cat 1 expired", "eve 3 declined  Not now", "dan 2 open"], ["bob 4 open"], [foxes]]);
        expect(await query(`SELECT id FROM team_requests WHERE decided_at = ${over}`)).toEqual([{ id: cats }]);
        expect(await ask("cat", owls, 5, { at: over })).toMatchObject({ isNew: true });
        // The team reads of it where the request stands: it needs no line of its own.
        expect((await coinLines(owls)).map(({ kind }) => kind)).toEqual(["request", "request", "request", "declined", "request"]);
      });

      it("a request that ends at the moment its leader approves it, by another clock, is paid and approved, or over; also as the member is deleted", async () => {
        for (let round = 0; round < 10; round += 1) {
          const [lead, asks, other] = [`lead-${round}`, `asks-${round}`, `other-${round}`];
          for (const id of [lead, asks, other]) await join(id);
          const teamId = await teamOf(lead);
          for (const id of [asks, other]) await put(teamId, id);
          await income(teamId, 1_000);
          const over = NOW + 3 + 7 * DAY;
          const [wish] = [await asked(asks, teamId, 400), await asked(other, teamId, 5)];
          await openLines();
          const answers = await Promise.allSettled([
            grant(teamId, [[wish, 400]], lead, over - 1), teams.expireRequests(teamId, over), round % 2 === 0 ? ask(asks, teamId, 7, { at: over }) : deleteAccount(other), teams.expireRequests(teamId, over)
          ]);
          expect(rejected(answers)).toEqual([]);
          const isPaid = (await storage.getBalance(asks)) === TEAM_PRICE + 400;
          expect([(await requests(teamId))[0], await bankOf(teamId)]).toEqual(isPaid ? [`${asks} 400 approved 400`, 600] : [`${asks} 400 expired`, 1_000]);
          expect((await requests(teamId)).filter((one) => one.startsWith(other))).toEqual(round % 2 === 0 ? [`${other} 5 expired`] : []);
        }
      });

      it("an application is over after seven days without an answer, which its player is told once like a refusal; what nobody has read goes after ninety, also of a closed team", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        for (const id of ["dan", "eve"]) await join(id);
        await apply("cat", owls, NOW + 1);
        await apply("dan", owls, NOW + 2);
        for (const id of ["cat", "eve"]) await apply(id, foxes, NOW + 1);
        await refuse(foxes, "cat", NOW + 5, "bob");
        await refuse(foxes, "eve", NOW + 6, "bob");
        await leave("bob", foxes);
        const end = async (at: number) => {
          for (const one of await teams.overApplications(at)) await teams.endApplication(one, at);
          return applications();
        };
        const all = [`cat ${foxes}`, `cat ${owls}`, `dan ${owls}`, `eve ${foxes}`].sort();
        const over = NOW + 1 + 7 * DAY;
        expect([await end(over - 1), await refusals("cat", over)]).toEqual([all, ["Of bob"]]);
        expect([await end(over), await refusals("cat", over), await wait("dan", over)]).toEqual([all, ["Of bob", "Of ann"], ["Of ann"]]);
        // Told once: it is not found again, and what was read is gone.
        expect(await teams.overApplications(over)).toEqual([]);
        await teams.sawRefusal("cat", owls);
        expect([await end(over + 1), await refusals("dan", over + 1)]).toEqual([all.filter((one) => one !== `cat ${owls}`), ["Of ann"]]);
        // Whoever asks again waits again.
        expect(await apply("dan", owls, over + 2)).toEqual({ isNew: true });
        expect([await wait("dan", over + 2), await refusals("dan", over + 2)]).toEqual([["Of ann"], []]);

        const again = over + 2 + 7 * DAY;
        expect(await end(again)).toEqual([`cat ${foxes}`, `dan ${owls}`, `eve ${foxes}`].sort());
        expect(await end(NOW + 4 + 90 * DAY)).toHaveLength(3);
        expect([await end(NOW + 5 + 90 * DAY), await end(NOW + 6 + 90 * DAY)]).toEqual([[`dan ${owls}`, `eve ${foxes}`].sort(), [`dan ${owls}`]]);
        expect([await end(again + 90 * DAY - 1), await end(again + 90 * DAY)]).toEqual([[`dan ${owls}`], []]);
      });

      it("an application ends alone, and not if it was made anew since it was found to be over", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        await join("dan");
        for (const [userId, teamId] of [["cat", owls], ["cat", foxes], ["dan", owls]] as const) await apply(userId, teamId, NOW);
        const at = NOW + 7 * DAY;
        expect(await teams.overApplications(at)).toHaveLength(3);
        await teams.endApplication({ teamId: owls, userId: "cat" }, at);
        expect([await refusals("cat", at), await refusals("dan", at)]).toEqual([["Of ann"], []]);
        await apply("dan", owls, at);
        await teams.endApplication({ teamId: owls, userId: "dan" }, at);
        expect([await wait("dan", at), await refusals("dan", at)]).toEqual([["Of ann"], []]);
      });

      it("applications end as their people join, are answered or are deleted: nobody waits in a circle, and nobody waits for a team after", async () => {
        for (let round = 0; round < 10; round += 1) {
          const leaders = [1, 2, 3].map((n) => `lead-${round}-${n}`);
          const people = [1, 2, 3].map((n) => `asks-${round}-${n}`);
          for (const id of [...leaders, ...people]) await join(id);
          const teamIds: string[] = [];
          for (const id of leaders) teamIds.push(await teamOf(id));
          const at = NOW + 1 + 7 * DAY;
          for (const [n, teamId] of teamIds.entries()) for (const id of people) await apply(id, teamId, n === 0 ? at - 1 : NOW + 1);
          await openLines();
          const end = async () => {
            for (const one of await teams.overApplications(at)) await teams.endApplication(one, at);
          };
          const answers = await Promise.allSettled([end(), letIn(teamIds[0]!, people[0]!, at, leaders[0]), deleteAccount(people[1]!), end(), apply(people[2]!, teamIds[1]!, at), teams.leave(leaders[2]!, teamIds[2]!, at)]);
          expect(rejected(answers)).toEqual([]);
          await end();
          expect((await wait(people[2]!, at)).sort()).toEqual([`Of ${leaders[0]}`, `Of ${leaders[1]}`]);
          for (const id of people.slice(0, 2)) expect((await applications()).filter((one) => one.startsWith(`${id} `))).toEqual([]);
          expect(await teams.overApplications(at)).toEqual([]);
        }
      });

      const disband = (teamId: string, leaderId = "ann", at = NOW + 5) => teams.disband(leaderId, teamId, at);
      const callOff = (teamId: string, leaderId = "ann", at = NOW + 6) => teams.callOff(leaderId, teamId, at);
      const keep = (userId: string, teamId: string, at = NOW + 6) => teams.keep(userId, teamId, at);
      /** When a team closes that was disbanded at `NOW + 5`. */
      const CLOSES = NOW + 5 + TEAM_CONFIG.disbandDays * DAY;
      /** What the team itself says of its end. */
      const endOf = async (teamId: string) => {
        const [row] = (await query(`SELECT disbands_at, disbands_by, payouts_from, closed_at FROM teams WHERE id = '${teamId}'`)) as readonly Record<string, unknown>[];
        const [closes, payouts, closed] = ["disbands_at", "payouts_from", "closed_at"].map((column) => integer.nullable().parse(row![column]));
        return { closes, by: row!.disbands_by, payouts, closed };
      };
      /** The lines of the chat about the end of a team, with all they tell. */
      const endLines = async (teamId: string) =>
        ((await query(`SELECT kind, author_id, data FROM team_messages WHERE team_id = '${teamId}' AND kind IN ('disband', 'kept') ORDER BY seq`)) as readonly { readonly kind: string; readonly author_id: string; readonly data: unknown }[]).map(({ data, ...line }) => ({
          ...line,
          data: typeof data === "string" ? JSON.parse(data) : data
        }));
      const byName = <Row extends { readonly userId: string }>(rows: readonly Row[]) => [...rows].sort((one, other) => (one.userId < other.userId ? -1 : 1));

      it("ten coins among three members: on the day each gets three, one is burned, and the team is closed, once", async () => {
        const teamId = await teamOf("ann");
        for (const id of ["bob", "cat"]) await put(teamId, id);
        await join("dan");
        await income(teamId, 10);
        await asked("cat", teamId, 5);
        await apply("dan", teamId, CLOSES - 1);
        const all = await allCoins();
        expect(await disband(teamId)).toEqual({ isNew: true });
        const chat = await lines(teamId);

        // A server whose clock says that it is not yet time does nothing.
        expect([await teams.dueToClose(CLOSES - 1), await teams.closeDisbanded(teamId, CLOSES - 1)]).toEqual([[], []]);
        expect([await members(), await bankOf(teamId), await teams.dueToClose(CLOSES)]).toEqual([["ann", "bob", "cat"], 10, [teamId]]);

        const paid = await teams.closeDisbanded(teamId, CLOSES);

        const balances = [["ann", 3], ["bob", TEAM_PRICE + 3], ["cat", TEAM_PRICE + 3]] as const;
        expect(byName(paid)).toEqual(balances.map(([userId, balance]) => ({ userId, balance })));
        const rows = (await books()).filter(({ reason }) => reason !== "income").sort((one, other) => one.created_at - other.created_at);
        expect(rows.slice(0, 3).map(({ member_id }) => member_id).sort()).toEqual(["ann", "bob", "cat"]);
        for (const row of rows.slice(0, 3)) expect(row).toMatchObject({ team_id: teamId, delta: -3, reason: "share", ref: teamId, by_id: null });
        expect(rows.slice(3)).toEqual([{ team_id: teamId, delta: -1, balance: 0, reason: "burned", ref: teamId, member_id: null, by_id: null, created_at: CLOSES + 3 }]);
        for (const [id, balance] of balances) {
          expect(await storage.getBalance(id)).toBe(balance);
          expect(await purseRows(id)).toMatchObject([{ reason: "team_share", delta: 3, ref: teamId, createdAt: CLOSES }]);
          // Each is told so once, whoever disbanded it.
          expect(await departureOf(id)).toEqual({ team_id: teamId, left_at: CLOSES, how: "closed", share: 3, reason: null, seen: 0 });
        }
        expect([await members(), (await endOf(teamId)).closed, await requests(teamId), await applications(), await allCoins()]).toEqual([[], CLOSES, ["cat 5 cancelled"], [], all - 1]);
        // Nobody is there to read of it.
        expect(await lines(teamId)).toEqual(chat);

        expect([await teams.dueToClose(CLOSES + DAY), await teams.closeDisbanded(teamId, CLOSES + DAY), await teams.closeDisbanded("no team", CLOSES)]).toEqual([[], [], []]);
        expect([await allCoins(), (await books()).length]).toEqual([all - 1, 5]);
        // Its name is free, and nobody waits for another team.
        const next = (await found("dan", { name: called("Of ann"), tag: called("ann") })) as Founded;
        for (const id of ["ann", "bob", "cat"]) await joinBy(next.teamId, id, CLOSES, "dan");
        expect(await departureOf("ann")).toBeUndefined();
      });

      it("two members save the team at once: who disbanded it leaves alone and takes nothing along, there is one new leader and one line", async () => {
        const [teamId, foxes] = [await teamOf("ann"), await teamOf("bob")];
        await join("dan");
        for (const id of ["dan", "cat"]) await put(teamId, id);
        here.set("cat", NOW);
        await income(teamId, 100);
        await disband(teamId);
        await openLines();

        const answers = await Promise.all(["dan", "cat", "dan", "cat"].map((id) => keep(id, teamId)));

        expect(answers.filter((answer) => answer !== "not_disbanding")).toEqual([{ isNew: true }]);
        const saver = answers.findIndex((answer) => answer !== "not_disbanding") % 2 === 0 ? "dan" : "cat";
        // Who leads is not who was faster: it is the freshest, as after any leader who leaves.
        expect([await members(), await leaderOf(teamId), await endOf(teamId)]).toEqual([["bob", "cat", "dan"], "cat", { closes: null, by: null, payouts: CLOSES, closed: null }]);
        expect(await lines(teamId)).toEqual(["1 created, ann, ANN", "2 disband, ann, ANN", `3 kept, ${saver}, ${saver.toUpperCase()}`, "4 left, ann, ANN", "5 leader, cat, CAT"]);
        expect((await endLines(teamId)).at(-1)).toEqual({ kind: "kept", author_id: saver, data: { name: saver.toUpperCase(), saved: true } });
        expect([await bankOf(teamId), await storage.getBalance("ann")]).toEqual([100, 0]);
        // As whoever leaves: seven days before another team, and the way back to this one is open. But she did not press Leave, so she is told.
        expect(await departureOf("ann")).toEqual({ team_id: teamId, left_at: NOW + 6, how: "left", share: null, reason: null, seen: 0 });
        expect([await apply("ann", foxes, NOW + 7), await apply("ann", teamId, NOW + 7)]).toEqual(["waits", { isNew: true }]);
        expect([await teams.dueToClose(CLOSES + DAY), await teams.closeDisbanded(teamId, CLOSES + DAY)]).toEqual([[], []]);
      });

      it("after the seventh day it is too late: nobody saves the team or takes it back, also while it waits for its end", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        await join("dan");
        for (const [teamId, id] of [[owls, "cat"], [foxes, "dan"]] as const) await put(teamId, id);
        for (const [teamId, leader] of [[owls, "ann"], [foxes, "bob"]] as const) await disband(teamId, leader);
        const before = [await members(), await lines(owls)];
        for (const at of [CLOSES, CLOSES + 3 * DAY]) expect([await keep("cat", owls, at), await callOff(owls, "ann", at), await disband(owls, "ann", at)], `${at}`).toEqual(["too_late", "too_late", { isNew: false }]);
        expect([await members(), await lines(owls), await endOf(owls)]).toEqual([...before, { closes: CLOSES, by: "ann", payouts: null, closed: null }]);
        // A moment before it is not.
        expect([await keep("dan", foxes, CLOSES - 1), await callOff(owls, "ann", CLOSES - 1)]).toEqual([{ isNew: true }, { isNew: true }]);

        await disband(owls);
        await teams.closeDisbanded(owls, CLOSES);
        expect([await keep("cat", owls, CLOSES), await callOff(owls, "ann", CLOSES), await disband(owls, "ann", CLOSES)]).toEqual(["not_member", "not_leader", "not_leader"]);
      });

      it("the bank of a saved team gives nothing out until the day on which it would have closed, whoever leads by then; it goes on taking", async () => {
        const teamId = await teamOf("ann");
        for (const id of ["bob", "cat"]) await put(teamId, id, NOW + 1);
        await income(teamId, 1_000);
        await disband(teamId);
        // Until then the leader gives as always.
        expect(await give(teamId, "cat", 1, { pressId: "before", at: NOW + 6 })).toEqual(paidTo("cat"));
        expect(await keep("cat", teamId, NOW + 7)).toEqual({ isNew: true });
        expect(await leaderOf(teamId)).toBe("bob");
        const wish = await asked("cat", teamId, 10, { at: NOW + 8 });
        const refused = async (leaderId: string, at: number) => [
          await give(teamId, leaderId, 1, { leaderId, at }), await give(teamId, null, 1, { leaderId, at }), await give(teamId, leaderId, 5_000, { leaderId, at }), await grant(teamId, [[wish, 10]], leaderId, at)
        ];
        const WAITS = Array(4).fill("payouts_wait");
        const before = await books();
        expect([await refused("bob", NOW + 8), await refused("bob", CLOSES - 1)]).toEqual([WAITS, WAITS]);
        // Neither another leader nor a new end that is called off brings the day nearer.
        await handOver(teamId, "cat", "bob");
        expect([await disband(teamId, "cat", NOW + 9), await refused("cat", NOW + 9), await callOff(teamId, "cat", NOW + 10), await refused("cat", CLOSES - 1)]).toEqual([{ isNew: true }, WAITS, { isNew: true }, WAITS]);
        expect([await books(), await requests(teamId)]).toEqual([before, ["cat 10 open"]]);
        expect(await give(teamId, "bob", 1, { leaderId: "ann", at: NOW + 9 })).toBe("not_leader");

        // Coins come in, and who is removed still gets the share.
        expect(await deposit("bob", teamId, 401)).toMatchObject({ isNew: true });
        expect(await remove(teamId, "bob", NOW + 11, "cat")).toMatchObject({ share: 401 });
        expect(await teams.decline({ leaderId: "cat", teamId, requestId: wish, answer: null }, NOW + 11)).toEqual({ isNew: true });

        expect(await give(teamId, "cat", 999, { leaderId: "cat", at: CLOSES })).toEqual(paidTo("cat"));
        expect(await bankOf(teamId)).toBe(0);
      });

      it("saved twice, the bank waits for the later of the two days", async () => {
        const teamId = await teamOf("ann");
        for (const id of ["bob", "cat"]) await put(teamId, id);
        await income(teamId, 1_000);
        await disband(teamId);
        await keep("cat", teamId, NOW + 6);
        await disband(teamId, "bob", NOW + 5 + DAY);
        await keep("cat", teamId, NOW + 6 + DAY);
        const toSelf = (at: number) => give(teamId, "cat", 1, { leaderId: "cat", at });
        expect([await members(), await toSelf(CLOSES), await toSelf(CLOSES + DAY - 1), await toSelf(CLOSES + DAY)]).toEqual([["cat"], "payouts_wait", "payouts_wait", paidTo("cat")]);
      });

      it("until the day everything goes on, and whoever leads the team by then can take it back", async () => {
        const [teamId, foxes] = [await teamOf("ann"), await teamOf("bob")];
        await join("dan");
        await put(teamId, "cat");
        for (const who of ["cat", "bob", "nobody"]) expect([await disband(teamId, who), await callOff(teamId, who)], who).toEqual(["not_leader", "not_leader"]);
        expect([await disband("no team"), await callOff(teamId)]).toEqual(["not_leader", { isNew: false }]);
        expect(await endLines(teamId)).toEqual([]);

        expect(await disband(teamId)).toEqual({ isNew: true });
        // Sent again, or meant as a push: the day stays the same.
        for (const at of [NOW + 9, NOW - DAY]) expect(await disband(teamId, "ann", at)).toEqual({ isNew: false });
        expect(await endLines(teamId)).toEqual([{ kind: "disband", author_id: "ann", data: { name: "ANN", closesAt: CLOSES } }]);

        await deposit("cat", teamId, 500);
        await joinBy(teamId, "dan", NOW + 6);
        expect(await grant(teamId, [[await asked("dan", teamId, 7, { at: NOW + 7 }), 7]], "ann", NOW + 8)).toEqual(paidTo("dan"));
        await handOver(teamId, "cat");
        expect([await disband(teamId, "cat", NOW + DAY), await callOff(teamId, "ann")]).toEqual([{ isNew: false }, "not_leader"]);
        expect([await endOf(teamId), await endOf(foxes)]).toEqual([{ closes: CLOSES, by: "ann", payouts: null, closed: null }, { closes: null, by: null, payouts: null, closed: null }]);

        expect(await callOff(teamId, "cat", CLOSES - 1)).toEqual({ isNew: true });
        expect(await callOff(teamId, "cat", CLOSES - 1)).toEqual({ isNew: false });
        expect((await endLines(teamId)).slice(1)).toEqual([{ kind: "kept", author_id: "cat", data: { name: "CAT", saved: false } }]);
        expect([await members(), await leaderOf(teamId), await bankOf(teamId), await endOf(teamId)]).toEqual([["ann", "bob", "cat", "dan"], "cat", 493, { closes: null, by: null, payouts: null, closed: null }]);
        // Nobody had to be saved from anything: the bank gives as before.
        expect(await give(teamId, "ann", 1, { leaderId: "cat", at: CLOSES - 1 })).toEqual(paidTo("ann"));

        // Disbanded anew it has seven days anew.
        expect(await disband(teamId, "cat", CLOSES - 1)).toEqual({ isNew: true });
        expect([await teams.dueToClose(CLOSES + 6 * DAY), await teams.dueToClose(CLOSES - 1 + 7 * DAY)]).toEqual([[], [teamId]]);
      });

      it("whoever disbanded the team does not save it, also when another leads by then; every other member can, and nobody from outside", async () => {
        const [teamId, foxes] = [await teamOf("ann"), await teamOf("bob")];
        await put(teamId, "cat");
        await disband(foxes, "bob");
        expect(await keep("cat", teamId)).toBe("not_disbanding");
        await disband(teamId);
        for (const [who, team] of [["bob", teamId], ["nobody", teamId], ["cat", foxes], ["cat", "no team"]] as const) expect(await keep(who, team), who).toBe("not_member");
        expect(await keep("ann", teamId)).toBe("not_yours");
        await handOver(teamId, "cat");
        expect(await keep("ann", teamId)).toBe("not_yours");
        expect(await endLines(teamId)).toHaveLength(1);

        expect(await keep("cat", teamId)).toEqual({ isNew: true });
        // Cat led already.
        expect([await members(), await leaderOf(teamId), (await lines(teamId)).slice(2)]).toEqual([["bob", "cat"], "cat", ["3 leader, cat, CAT", "4 kept, cat, CAT", "5 left, ann, ANN"]]);
        expect((await endOf(foxes)).closes).toBe(CLOSES);
      });

      it("a team is saved with nobody leaving when who disbanded it is no member any more; who came back meanwhile leaves", async () => {
        for (const [n, goes] of [(id: string, teamId: string) => leave(id, teamId), async (id: string, teamId: string, next: string) => [await handOver(teamId, next, id), await remove(teamId, id, NOW + 5, next)], (id: string) => deleteAccount(id)].entries()) {
          const [lead, next, third] = [`lead-${n}`, `next-${n}`, `third-${n}`];
          for (const id of [lead, next, third]) await join(id);
          const teamId = await teamOf(lead);
          for (const [at, id] of [next, third].entries()) await put(teamId, id, NOW + 1 + at);
          await disband(teamId, lead);
          await goes(lead, teamId, next);
          expect((await endOf(teamId)).closes).toBe(CLOSES);
          if (n === 0) await joinBy(teamId, lead, NOW + 6, next);

          expect(await keep(third, teamId, NOW + 7), `${n}`).toEqual({ isNew: true });

          expect(await query(`SELECT user_id FROM team_members WHERE team_id = '${teamId}' ORDER BY user_id`)).toEqual([{ user_id: next }, { user_id: third }]);
          expect(await leaderOf(teamId)).toBe(next);
          expect(await endOf(teamId)).toEqual({ closes: null, by: null, payouts: CLOSES, closed: null });
        }
      });

      it.each([
        [4_000_000_003, 1_000_000_000],
        // More for each than PostgreSQL has room for in a purse.
        [12_000_000_000, WALLET_LIMIT]
      ])("%i coins among four: a full purse takes what fits and holds up nobody, and what does not fit is burned", async (bank, share) => {
        const teamId = await teamOf("ann");
        // Eve has never had a coin.
        await storage.createUser(makeUser({ id: "eve", username: "EVE", usernameNorm: "eve" }));
        for (const id of ["bob", "cat", "eve"]) await put(teamId, id);
        await earn("bob", WALLET_LIMIT - 100 - TEAM_PRICE);
        // Prizes have made it fuller than coins of a bank may.
        await earn("cat", WALLET_LIMIT + 5 - TEAM_PRICE);
        await income(teamId, bank);
        const all = await allCoins();
        await disband(teamId);

        const paid = await teams.closeDisbanded(teamId, CLOSES);

        expect(byName(paid)).toEqual([{ userId: "ann", balance: share }, { userId: "bob", balance: WALLET_LIMIT }, { userId: "eve", balance: share }]);
        expect(await Promise.all(["ann", "bob", "cat", "eve"].map((id) => storage.getBalance(id)))).toEqual([share, WALLET_LIMIT, WALLET_LIMIT + 5, share]);
        const burned = bank - 2 * share - 100;
        expect((await books()).filter(({ reason }) => reason === "burned")).toMatchObject([{ delta: -burned, balance: 0 }]);
        expect([await allCoins(), (await books()).filter(({ reason }) => reason === "share").length]).toEqual([all - burned, 3]);
        // What each reads is what they were paid.
        for (const [id, coins] of [["ann", share], ["bob", 100], ["cat", 0], ["eve", share]] as const) expect(await departureOf(id), id).toMatchObject({ how: "closed", share: coins });
      });

      it("fewer coins than members are burned, and of an empty bank nothing is written; the team closes all the same", async () => {
        for (const [who, coins] of [["ann", 2], ["bob", 0]] as const) {
          const teamId = await teamOf(who);
          await fill(teamId, 2);
          if (coins > 0) await income(teamId, coins);
          await disband(teamId, who);
          expect(await teams.closeDisbanded(teamId, CLOSES)).toEqual([]);
          expect((await books()).filter(({ team_id, reason }) => team_id === teamId && reason !== "income").map(({ reason, delta }) => `${reason} ${delta}`)).toEqual(coins > 0 ? ["burned -2"] : []);
          expect([(await endOf(teamId)).closed, await departureOf(who), await purseRows(who)]).toMatchObject([CLOSES, { how: "closed", share: 0 }, []]);
          await allCoins();
        }
      });

      it("a team that nobody is in any more ends on its day too; one that was left by all before is ended once", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        await income(owls, 50);
        await income(foxes, 7);
        for (const [teamId, leader] of [[owls, "ann"], [foxes, "bob"]] as const) await disband(teamId, leader);
        await deleteWithoutTeam("ann");
        await leave("bob", foxes);
        expect(await teams.dueToClose(CLOSES)).toEqual([owls]);
        for (const teamId of [owls, foxes]) expect(await teams.closeDisbanded(teamId, CLOSES)).toEqual([]);
        expect([(await endOf(owls)).closed, (await endOf(foxes)).closed]).toEqual([CLOSES, NOW + 5]);
        expect((await books()).filter(({ reason }) => reason === "burned").map(({ delta }) => delta).sort()).toEqual([-50, -7]);
        await allCoins();
      });

      it("who left a team, founded one and disbanded it is free at once on the day, for any team", async () => {
        const [owls, bears] = [await teamOf("ann"), await teamOf("bob")];
        await joinBy(owls, "cat");
        await leave("cat", owls);
        const foxes = ((await found("cat", { name: called("Foxes"), tag: called("FOX") })) as Founded).teamId;
        await disband(foxes, "cat");
        await teams.closeDisbanded(foxes, CLOSES);
        expect(await departureOf("cat")).toEqual({ team_id: foxes, left_at: CLOSES, how: "closed", share: 0, reason: null, seen: 0 });
        await joinBy(bears, "cat", CLOSES, "bob");
      });

      it("the books of the days are closed before the team is, and before who disbanded it leaves: each day counts them", async () => {
        const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
        await join("dan");
        for (const [teamId, id] of [[owls, "cat"], [foxes, "dan"]] as const) await put(teamId, id);
        for (const [teamId, leader] of [[owls, "ann"], [foxes, "bob"]] as const) await disband(teamId, leader);
        await play(CLOSES - DAY, "ann", "bob", "cat", "dan");
        await keep("dan", foxes, CLOSES - 1);
        await teams.closeDisbanded(owls, CLOSES);
        await teams.closeDays(owls, CLOSES + 9 * DAY);
        for (const teamId of [owls, foxes]) expect(await days(teamId)).toEqual(["20270121: 2, 0, 0"]);
      });

      it("random people who disband, save, call off, give, come and go for a year: no team closes or gives before its day, and every coin is somewhere", async () => {
        let seed = 5;
        const random = () => (seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff) / 0x7fffffff;
        const oneOf = <T>(all: readonly T[]): T => all[Math.floor(random() * all.length)]!;
        const people = Array.from({ length: 8 }, (_, n) => `p${n}`);
        for (const id of people) await join(id, 40 * TEAM_PRICE);
        /** Who is in the team, who disbanded it and when, and from when on a saved one gives coins, as a second count. */
        interface Known { readonly members: Set<string>; disbanded: { readonly at: number; readonly by: string } | null; savedUntil: number }
        const known = new Map<string, Known>();
        const all = await allCoins();
        let gone = 0;
        const happened = new Map<string, number>();
        for (let step = 0, at = NOW; step < 700; step += 1) {
          at += Math.floor(random() * DAY);
          const who = oneOf(people);
          const [teamId, team] = [...known].find(([, { members: inside }]) => inside.has(who)) ?? [undefined, undefined];
          if (teamId === undefined) {
            await query("DELETE FROM team_departures");
            const [other, into] = oneOf([...known, [undefined, undefined]]);
            if (other === undefined) {
              const answer = await teams.found({ founderId: who, pressId: `${step}`, name: called(`Team ${step}`), tag: called(`T${step}`), crest: "c" }, at);
              known.set((answer as Founded).teamId, { members: new Set([who]), disbanded: null, savedUntil: 0 });
              gone += TEAM_PRICE;
            } else {
              await joinBy(other, who, at, await leaderOf(other));
              into!.members.add(who);
            }
          } else {
            const leads = (await leaderOf(teamId)) === who;
            const { disbanded } = team;
            const isLate = disbanded !== null && at >= disbanded.at + 7 * DAY;
            const what = oneOf(["disband", "disband", "keep", "call off", "give", "give", "deposit", "deposit", "leave", "hand over"]);
            const answer = await {
              disband: () => disband(teamId, who, at),
              keep: () => keep(who, teamId, at),
              "call off": () => callOff(teamId, who, at),
              give: () => give(teamId, who, 1 + Math.floor(random() * 50), { leaderId: who, pressId: `${step}`, at }),
              deposit: () => deposit(who, teamId, 1 + Math.floor(random() * 5_000), `${step}`, at),
              leave: () => teams.leave(who, teamId, at),
              "hand over": () => teams.handOver({ leaderId: who, teamId, memberId: oneOf([...team.members]) }, at)
            }[what]!();
            happened.set(`${what}: ${typeof answer === "object" ? "done" : answer}`, 1);
            const may: { readonly [deed: string]: boolean } = {
              disband: leads, keep: disbanded !== null && !isLate && disbanded.by !== who, "call off": leads && !isLate, deposit: true, leave: true
            };
            if (what in may) expect(typeof answer === "object", `${what} ${step}: ${JSON.stringify(answer)}`).toBe(may[what]);
            if (what === "give" && answer !== "insufficient_bank") expect(answer).toEqual(!leads ? "not_leader" : at < team.savedUntil ? "payouts_wait" : paidTo(who));
            if (typeof answer === "object") {
              if (what === "disband") team.disbanded ??= { at, by: who };
              if (what === "call off") team.disbanded = null;
              if (what === "keep") {
                team.members.delete(disbanded!.by);
                [team.disbanded, team.savedUntil] = [null, disbanded!.at + 7 * DAY];
              }
              if (what === "leave") team.members.delete(who);
              if (team.members.size === 0) known.delete(teamId);
            }
          }
          const over = [...known].filter(([, { disbanded }]) => disbanded !== null && at >= disbanded.at + 7 * DAY);
          expect([...(await teams.dueToClose(at))].sort()).toEqual(over.map(([id]) => id).sort());
          // The loop comes, or it does not.
          for (const [id, { members: inside }] of random() < 0.3 ? over : []) {
            const share = Math.floor((await bankOf(id)) / inside.size);
            expect((await teams.closeDisbanded(id, at)).map(({ userId }) => userId).sort()).toEqual(share > 0 ? [...inside].sort() : []);
            for (const member of inside) expect(await departureOf(member)).toMatchObject({ how: "closed", team_id: id, share });
            known.delete(id);
            happened.set("closed", 1);
          }
          expect(await members()).toEqual([...known.values()].flatMap(({ members: inside }) => [...inside]).sort());
        }
        const burned = (await books()).filter(({ reason }) => reason === "burned").reduce((sum, { delta }) => sum - delta, 0);
        expect(all - (await allCoins())).toBe(gone + burned);
        for (const one of ["closed", "keep: done", "keep: too_late", "keep: not_yours", "call off: done", "call off: too_late", "give: done", "give: payouts_wait"]) expect([...happened.keys()]).toContain(one);
      }, 90_000);

      it("ended many times at once, as others leave, put coins in, save it by another clock or are deleted: it ends once or not at all, nobody waits in a circle, and no coin is lost or made", async () => {
        const seen = new Set<string>();
        for (let round = 0; round < 20; round += 1) {
          const [lead, goes, stays, waits] = ["lead", "goes", "stays", "waits"].map((what) => `${what}-${round}`) as [string, string, string, string];
          for (const id of [lead, goes, stays, waits]) await join(id);
          const teamId = await teamOf(lead);
          for (const id of [goes, stays]) await put(teamId, id);
          await apply(waits, teamId, CLOSES - 1);
          await query(`INSERT INTO team_ledger (id, team_id, delta, balance, reason, ref, created_at) VALUES ('of ${teamId}', '${teamId}', 1000, 1000, 'income', 'day', ${NOW + 2})`);
          await query(`UPDATE teams SET bank = 1000 WHERE id = '${teamId}'`);
          await asked(goes, teamId, 5, { at: CLOSES - 1 });
          await disband(teamId, lead);
          const all = await allCoins();
          const gone = [goes, lead, waits][round % 3]!;
          await openLines();
          const end = () => teams.closeDisbanded(teamId, CLOSES);
          const others = [
            () => keep(stays, teamId, CLOSES - 1), () => callOff(teamId, lead, CLOSES - 1), () => teams.leave(goes, teamId, CLOSES), () => give(teamId, stays, 30, { leaderId: lead, at: CLOSES }), () => letIn(teamId, waits, CLOSES, lead)
          ];
          const other = others[round % others.length]!;
          const [ends, rest] = await Promise.all([Promise.allSettled([end(), end(), end()]), Promise.allSettled([deleteAccount(gone), deposit(stays, teamId, 100, "at once", CLOSES), other()])]);
          expect(rejected([...ends, ...rest])).toEqual([]);

          const { closes, closed } = await endOf(teamId);
          const inside = (await query(`SELECT user_id FROM team_members WHERE team_id = '${teamId}'`)).length;
          seen.add(closed === null ? "goes on" : "closed");
          // Closed with everybody out and nothing in the bank, or as it was before with nobody paid.
          if (closed === null) expect([closes, inside > 0]).toEqual([null, true]);
          else expect([closes, closed, inside, await bankOf(teamId)]).toEqual([CLOSES, CLOSES, 0, 0]);
          const rows = (await books()).filter(({ team_id }) => team_id === teamId);
          const paid = ends.flatMap((answer) => (answer.status === "fulfilled" ? answer.value : []));
          expect(rows.filter(({ reason }) => reason === "share")).toHaveLength(paid.length);
          // Each purse has what the books say it was given and gave; that of the deleted account is gone with it.
          const moved = (id: string | null) => rows.filter(({ member_id, reason }) => member_id === id && reason !== "burned" && reason !== "income").reduce((sum, { delta }) => sum - delta, 0);
          const purse = (id: string) => (id === lead ? 0 : TEAM_PRICE);
          for (const id of [lead, goes, stays, waits]) if (id !== gone) expect(await storage.getBalance(id), id).toBe(purse(id) + moved(id));
          const burned = rows.filter(({ reason }) => reason === "burned").reduce((sum, { delta }) => sum - delta, 0);
          expect(all - (await allCoins())).toBe(purse(gone) + moved(null) + burned);
          expect(burned).toBeLessThan(4);
        }
        expect(seen).toContain("closed");
      });

      describe("the chat", () => {
        let chat: TeamChatStore;

        beforeEach(() => {
          chat = new TeamChatStore(storage);
        });

        const say = (userId: string, teamId: string, text: string, { sentId = text, at = NOW + 5 } = {}) => chat.say({ userId, teamId, sentId, text }, at);
        /** What an account reads of the chat, as "number kind" or "number: words". */
        const read = async (userId: string, at = NOW + 6) => (await chat.read(userId, at))?.lines.map((line) => (line.kind === "text" ? `${line.seq}: ${line.text}` : `${line.seq} ${line.kind}`));
        /** As many lines as if they had been said by these accounts in turn, after those there are. */
        const talk = async (teamId: string, count: number, authors: readonly string[], at = NOW + 1) => {
          const last = lastSeq(await query(`SELECT last_seq FROM teams WHERE id = '${teamId}'`));
          const rows = Array.from({ length: count }, (_, n) => `('${teamId}', ${last + n + 1}, 'text', '${authors[n % authors.length]}', 'said ${last + n + 1}', 'talk ${last + n + 1}', ${at})`);
          await query(`INSERT INTO team_messages (team_id, seq, kind, author_id, text, sent_id, created_at) VALUES ${rows.join(", ")}`);
          await query(`UPDATE teams SET last_seq = ${last + count} WHERE id = '${teamId}'`);
        };
        const lastSeq = (rows: readonly unknown[]) => (rows as readonly { last_seq: number }[])[0]!.last_seq;
        /** How many lines are new to each member. */
        const unread = async (teamId: string, at = NOW + 6) => Object.fromEntries((await teams.hearers(teamId, at)).map((one) => [one.userId, one.unread.team]));
        const forgetOld = async (at: number) => {
          for (const teamId of await chat.withOldLines(at)) await chat.forgetOldLines(teamId, at);
        };
        const named = async (id: string) => ({ u: (await storage.getUserById(id))!.publicKey, name: id.toUpperCase() });
        type Named = Awaited<ReturnType<typeof named>>;
        /** All a line says but its number and its time. */
        const told = ({ seq: _seq, at: _at, ...line }: social.TeamLine) => line;

        it("two who write at once get two numbers, and everybody reads one order", async () => {
          const teamId = await teamOf("ann");
          for (const id of ["bob", "cat"]) await put(teamId, id);
          await openLines();
          const words = Array.from({ length: 12 }, (_, n) => `word ${n}`);
          const answers = await Promise.all([...words.map((text, n) => say(["ann", "bob", "cat"][n % 3]!, teamId, text)), deposit("bob", teamId, 5)]);
          const said = answers.flatMap((answer) => (typeof answer === "object" && "line" in answer ? [answer.line] : []));

          expect(new Set(said.map(({ seq }) => seq)).size).toBe(12);
          const all = (await chat.read("ann", NOW + 6))!.lines;
          expect(all.map(({ seq }) => seq)).toEqual(Array.from({ length: 14 }, (_, n) => n + 1));
          for (const line of said) expect(all).toContainEqual(line);
          for (const id of ["bob", "cat"]) expect((await chat.read(id, NOW + 6))!.lines).toEqual(all);
        });

        it("a message sent again, or many times at once, is one line; another's under the same id is another", async () => {
          const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
          await put(owls, "cat");
          await openLines();
          const answers = await Promise.all([1, 2, 3, 4].map(() => say("ann", owls, "Hello", { sentId: "one" })));
          const line = { seq: 2, at: NOW + 5, kind: "text", author: { ...(await named("ann")), avatar: expect.any(String) }, text: "Hello" };
          expect(answers.map((answer) => (typeof answer === "string" ? answer : answer.line))).toEqual([line, line, line, line]);
          expect(answers.filter((answer) => typeof answer === "object" && answer.isNew)).toHaveLength(1);

          // The answer was lost: what was said first stays.
          expect(await say("ann", owls, "Something else", { sentId: "one", at: NOW + 6 })).toEqual({ line, isNew: false });
          expect(await say("cat", owls, "Hello too", { sentId: "one" })).toMatchObject({ line: { seq: 3 }, isNew: true });
          expect(await say("bob", foxes, "Hello foxes", { sentId: "one" })).toMatchObject({ line: { seq: 2 }, isNew: true });
          expect([await read("ann"), await read("bob")]).toEqual([["1 created", "2: Hello", "3: Hello too"], ["1 created", "2: Hello foxes"]]);
        });

        it("only members read and write: nobody from outside, from another team, or who is out of it by now", async () => {
          const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
          await put(owls, "cat");
          await say("ann", owls, "A secret");
          /** What somebody can do with the chat of the owls. */
          const tries = async (userId: string) => {
            const reader = { userId, teamId: owls };
            return [await say(userId, owls, `Of ${userId}`), await chat.readUpTo(reader, 2), await chat.wordsOf(reader, 2, NOW + 6)];
          };
          const nothing = ["not_member", "not_member", undefined];
          for (const who of ["bob", "nobody"]) expect(await tries(who), who).toEqual(nothing);
          expect([await read("bob"), await read("nobody"), await chat.wordsOf({ userId: "ann", teamId: "no team" }, 2, NOW + 6)]).toEqual([["1 created"], undefined, undefined]);
          expect(await tries("cat")).toEqual([expect.objectContaining({ isNew: true }), { readSeq: 2, isNew: true }, "A secret"]);

          // Who wrote themself, and sends it again: they are told nothing of the chat any more.
          await remove(owls, "cat");
          expect([await tries("cat"), await read("cat")]).toEqual([nothing, undefined]);
          await leave("ann", owls);
          expect([await tries("ann"), await read("ann")]).toEqual([nothing, undefined]);
          expect([await openTeams(), await read("bob")]).toEqual([["Of bob"], ["1 created"]]);
          expect((await query(`SELECT text FROM team_messages WHERE team_id = '${foxes}' AND text IS NOT NULL`)).length).toBe(0);
        });

        it("who is new reads what was said before they came, as far as it is kept, and nothing of it is news to them", async () => {
          const teamId = await teamOf("ann");
          await say("ann", teamId, "Is anybody here?");
          await apply("bob", teamId, NOW + 5);
          await letIn(teamId, "bob", NOW + 6);
          expect(await read("bob")).toEqual(["1 created", "2: Is anybody here?", "3 joined"]);
          expect(await unread(teamId)).toEqual({ ann: 0, bob: 0 });
          expect((await chat.read("bob", NOW + 6))!.readSeq).toBe(3);
          await say("ann", teamId, "Welcome");
          expect(await unread(teamId)).toEqual({ ann: 0, bob: 1 });
          // Nobody else has read anything by that.
          expect((await chat.read("ann", NOW + 6))!.readSeq).toBe(1);
        });

        it("the last 200 lines are kept, and before them only those that are kept for good; another team loses none by it", async () => {
          const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
          await talk(foxes, 3, ["bob"]);
          await talk(owls, 198, ["ann"]);
          await query(`UPDATE team_messages SET keep = 1 WHERE seq = 2 AND team_id = '${owls}'`);
          const seqs = async () => ((await query(`SELECT seq FROM team_messages WHERE team_id = '${owls}' ORDER BY seq`)) as readonly { seq: number }[]).map(({ seq }) => seq);
          const from = (first: number, last: number) => Array.from({ length: last - first + 1 }, (_, n) => first + n);

          await say("ann", owls, "The 200th");
          expect(await seqs()).toEqual(from(1, 200));
          await say("ann", owls, "The 201st");
          expect(await seqs()).toEqual(from(2, 201));
          // An event is a line like any other, and what was refused is none.
          expect(await deposit("ann", owls, 5)).toBe("insufficient_coins");
          await earn("ann", 5);
          await deposit("ann", owls, 5);
          expect(await seqs()).toEqual([2, ...from(3, 202)]);
          await say("ann", owls, "The 203rd");
          expect([await seqs(), (await chat.read("ann", NOW + 6))!.lines.map(({ seq }) => seq)]).toEqual([[2, ...from(4, 203)], [2, ...from(4, 203)]]);
          expect(await read("bob")).toHaveLength(4);

          // Many that should have gone before, go at once.
          await talk(owls, 50, ["ann"]);
          await say("ann", owls, "The 254th");
          expect(await seqs()).toEqual([2, ...from(55, 254)]);
        });

        it("no line is read after 90 days, and then it is taken away, also in a team in which nobody writes and in a closed one; what is kept for good stays", async () => {
          const [owls, foxes, wolves] = [await teamOf("ann"), await teamOf("bob"), await teamOf("cat")];
          const old = NOW + 10 * DAY;
          await say("ann", owls, "Long ago", { at: old - 1 });
          await say("ann", owls, "A moment later", { at: old });
          await talk(owls, 1, ["ann"], old - 5);
          await query(`UPDATE team_messages SET keep = 1 WHERE team_id = '${owls}' AND seq = 4`);
          await say("bob", foxes, "Today", { at: NOW + 99 * DAY });
          await teams.leave("cat", wolves, NOW + 6);
          const kept = async () => ((await query(`SELECT team_id, seq FROM team_messages`)) as readonly { team_id: string; seq: number }[]).map(({ team_id, seq }) => `${[owls, foxes, wolves].indexOf(team_id)} ${seq}`).sort();
          const at = old - 1 + 90 * DAY;

          expect(await read("ann", at - 1)).toEqual(["2: Long ago", "3: A moment later", "4: said 4"]);
          expect(await read("ann", at)).toEqual(["3: A moment later", "4: said 4"]);
          expect(await chat.wordsOf({ userId: "ann", teamId: owls }, 2, at)).toBeUndefined();
          expect(await kept()).toEqual(["0 1", "0 2", "0 3", "0 4", "1 1", "1 2", "2 1", "2 2"]);

          await chat.forgetOldLines(owls, at);
          expect(await kept()).toEqual(["0 3", "0 4", "1 1", "1 2", "2 1", "2 2"]);
          await forgetOld(at);
          expect(await kept()).toEqual(["0 3", "0 4", "1 2"]);
          expect(await chat.withOldLines(at)).toEqual([]);
          await forgetOld(at + 1);
          expect([await kept(), await read("ann", at + 1), await chat.withOldLines(at + 400 * DAY)]).toEqual([["0 4", "1 2"], ["4: said 4"], [foxes]]);
          // The numbers go on where they were.
          expect(await say("ann", owls, "Now", { at: at + 2 })).toMatchObject({ line: { seq: 5 } });
        });

        it("every deed is one line, which says who did what to whom, and names nobody by the id of an account", async () => {
          const teamId = await teamOf("ann");
          for (const id of ["dan", "eve"]) await join(id);
          for (const id of ["bob", "cat", "dan", "eve"]) {
            await apply(id, teamId);
            await letIn(teamId, id);
          }
          await income(teamId, 10_000);
          await deposit("bob", teamId, 70);
          const [first, second] = [await asked("bob", teamId, 400, { reason: "The cup" }), await asked("cat", teamId, 300, { reason: "New tiles" })];
          await grant(teamId, [[first, 150]]);
          await decline(teamId, second);
          await give(teamId, "cat", 8, { pressId: "to cat" });
          await give(teamId, "ann", 9, { pressId: "own" });
          await give(teamId, null, 10, { pressId: "each" });
          await say("bob", teamId, "Thank you");
          await remove(teamId, "dan");
          await handOver(teamId, "bob");
          await disband(teamId, "bob");
          await callOff(teamId, "bob");
          await disband(teamId, "bob", NOW + 7);
          await keep("cat", teamId, NOW + 8);
          await leave("eve", teamId);

          const [ann, bob, cat, dan, eve] = (await Promise.all(["ann", "bob", "cat", "dan", "eve"].map(named))) as [Named, Named, Named, Named, Named];
          const lines = (await chat.read("cat", NOW + 9))!.lines;
          expect(lines.map(told)).toEqual([
            { kind: "created", player: ann },
            { kind: "joined", player: bob }, { kind: "joined", player: cat }, { kind: "joined", player: dan }, { kind: "joined", player: eve },
            { kind: "deposit", player: bob, amount: 70 },
            { kind: "request", player: bob, requestId: first, amount: 400, reason: "The cup" },
            { kind: "request", player: cat, requestId: second, amount: 300, reason: "New tiles" },
            { kind: "granted", player: bob, by: ann, amount: 150 },
            { kind: "declined", player: cat, requestId: second, amount: 300 },
            { kind: "granted", player: cat, by: ann, amount: 8 },
            { kind: "granted", player: ann, by: null, amount: 9 },
            { kind: "gaveEach", by: ann, amount: 10 },
            { kind: "text", author: { ...bob, avatar: expect.any(String) }, text: "Thank you" },
            { kind: "removed", player: dan },
            { kind: "leader", player: bob, by: ann },
            { kind: "disband", player: bob, closesAt: CLOSES },
            { kind: "kept", player: bob, saved: false },
            { kind: "disband", player: bob, closesAt: CLOSES + 2 },
            { kind: "kept", player: cat, saved: true },
            { kind: "left", player: bob },
            { kind: "leader", player: expect.objectContaining({ name: expect.stringMatching(/^(ANN|CAT|EVE)$/u) }), by: null },
            { kind: "left", player: eve }
          ]);
          expect(lines.map(({ seq }) => seq)).toEqual(lines.map((_, n) => n + 1));
          expect(lines.slice(-6).map(({ at }) => at - NOW)).toEqual([6, 7, 8, 8, 8, 5]);
        });

        it("an account that is gone leaves its name in what happened, and what it said has no author; the reason of its request goes with it", async () => {
          const teamId = await teamOf("ann");
          await put(teamId, "bob");
          await income(teamId, 100);
          const wish = await asked("bob", teamId, 40);
          await say("bob", teamId, "Good luck");
          await give(teamId, null, 5);
          await handOver(teamId, "bob");
          await handOver(teamId, "ann", "bob");
          await deleteAccount("bob");

          const [ann, bob] = [await named("ann"), { u: null, name: "BOB" }];
          const { lines, requests } = (await chat.read("ann", NOW + 6))!;
          expect(lines.slice(1).map(told)).toEqual([
            { kind: "request", player: bob, requestId: wish, amount: 40, reason: "" },
            { kind: "text", author: null, text: "Good luck" },
            { kind: "gaveEach", by: ann, amount: 5 },
            { kind: "leader", player: bob, by: ann },
            { kind: "leader", player: ann, by: bob },
            { kind: "left", player: bob }
          ]);
          expect(requests).toEqual([]);
          expect(await chat.wordsOf({ userId: "ann", teamId }, 2, NOW + 6)).toBeUndefined();
        });

        it("the chat says what became of the requests it shows; why one was declined, only to whom it was", async () => {
          const teamId = await teamOf("ann");
          for (const id of ["bob", "cat"]) await put(teamId, id);
          await income(teamId, 1_000);
          const outcomes = async (userId: string) => (await chat.read(userId, NOW + 6))!.requests;
          const granted = await asked("bob", teamId, 400, { at: NOW + 1 });
          expect(await outcomes("cat")).toEqual([{ requestId: granted, state: "open", granted: null, answer: null }]);
          await grant(teamId, [[granted, 150]]);
          const declined = await asked("bob", teamId, 300, { at: NOW + 2 });
          await decline(teamId, declined);
          const taken = await asked("bob", teamId, 200);
          await cancel("bob", teamId, taken);
          const over = await asked("cat", teamId, 100, { at: NOW + 4 });
          await teams.expireRequests(teamId, NOW + 8 * DAY);

          const all = (answer: string | null) => [
            { requestId: granted, state: "approved", granted: 150, answer: null }, { requestId: declined, state: "declined", granted: null, answer },
            { requestId: taken, state: "cancelled", granted: null, answer: null }, { requestId: over, state: "expired", granted: null, answer: null }
          ];
          expect([await outcomes("bob"), await outcomes("cat"), await outcomes("ann")]).toEqual([all("Not now"), all(null), all(null)]);
        });

        it("everybody reads up to a number of their own, never back and not beyond the last; what others said and did after it is new", async () => {
          const [owls, foxes] = [await teamOf("ann"), await teamOf("cat")];
          await put(owls, "bob");
          for (const [who, text] of [["ann", "One"], ["bob", "Two"], ["ann", "Three"]] as const) await say(who, owls, text);
          const upTo = (userId: string, seq: number, teamId = owls) => chat.readUpTo({ userId, teamId }, seq);
          expect([await unread(owls), await unread(foxes)]).toEqual([{ ann: 1, bob: 3 }, { cat: 0 }]);

          expect(await upTo("bob", 2)).toEqual({ readSeq: 2, isNew: true });
          expect([await unread(owls), (await chat.read("bob", NOW + 6))!.readSeq, (await chat.read("ann", NOW + 6))!.readSeq]).toEqual([{ ann: 1, bob: 1 }, 2, 1]);
          // A page that is behind, the same number again, and one that no line has.
          for (const seq of [1, 2, 5]) expect(await upTo("bob", seq), `${seq}`).toEqual({ readSeq: 2, isNew: false });
          expect(await Promise.all([3, 4, 3, 4].map((seq) => upTo("bob", seq)))).toContainEqual({ readSeq: 4, isNew: true });
          expect([await upTo("bob", 4), await unread(owls)]).toEqual([{ readSeq: 4, isNew: false }, { ann: 1, bob: 0 }]);

          await deposit("bob", owls, 5);
          expect(await unread(owls)).toEqual({ ann: 2, bob: 0 });
          // What nobody can read any more is not new.
          expect(await unread(owls, NOW + 91 * DAY)).toEqual({ ann: 0, bob: 0 });
          // That he has left is news too.
          await deleteAccount("bob");
          expect(await unread(owls)).toEqual({ ann: 3 });
        });

        it("what somebody did to others is no news to them, and neither is what was done to themself", async () => {
          const teamId = await teamOf("ann");
          await income(teamId, 1_000);
          for (const id of ["bob", "cat"]) {
            await apply(id, teamId);
            await letIn(teamId, id);
          }
          expect(await unread(teamId)).toEqual({ ann: 0, bob: 1, cat: 0 });
          const wish = await asked("bob", teamId, 40);
          expect(await unread(teamId)).toEqual({ ann: 1, bob: 1, cat: 1 });
          for (const id of ["ann", "bob", "cat"]) await chat.readUpTo({ userId: id, teamId }, 4);
          await decline(teamId, wish);
          await give(teamId, "bob", 5, { pressId: "to bob" });
          await give(teamId, "ann", 5, { pressId: "own" });
          await give(teamId, null, 5, { pressId: "each" });
          expect(await unread(teamId)).toEqual({ ann: 0, bob: 2, cat: 4 });
          await remove(teamId, "bob");
          expect(await unread(teamId)).toEqual({ ann: 0, cat: 5 });
          await handOver(teamId, "cat");
          expect(await unread(teamId)).toEqual({ ann: 0, cat: 5 });
        });

        it("each member is told apart: who leads, how far they have read, and how many wait for the leader", async () => {
          const teamId = await teamOf("ann");
          await put(teamId, "bob");
          for (const id of ["dan", "eve", "fay", "gil"]) await join(id);
          await asked("bob", teamId, 40);
          for (const id of ["cat", "dan", "eve", "fay"]) await apply(id, teamId, NOW + 2);
          await apply("gil", teamId, NOW - 7 * DAY);
          await teams.refuse({ leaderId: "ann", teamId, applicantId: "dan" }, NOW + 3);
          await teamOf("eve");
          const about = { teamId, lastSeq: 2, backLevel: 0 };
          expect([...(await teams.hearers(teamId, NOW + 6))].sort((one, other) => (one.userId < other.userId ? -1 : 1))).toEqual([
            // Cat and Fay ask to be let in, and Bob for coins.
            { ...about, userId: "ann", isLeader: true, readSeq: 1, unread: { team: 1, teamRequests: 3 } },
            { ...about, userId: "bob", isLeader: false, readSeq: 0, unread: { team: 1, teamRequests: 0 } }
          ]);
          expect(await teams.hearer("bob", NOW + 6)).toEqual({ ...about, userId: "bob", isLeader: false, readSeq: 0, unread: { team: 1, teamRequests: 0 } });
          expect(await teams.hearer("ann", NOW + 8 * DAY)).toMatchObject({ unread: { teamRequests: 0 } });
          expect([await teams.hearer("cat", NOW + 6), await teams.hearers("no team", NOW + 6)]).toEqual([undefined, []]);
          expect([await teams.mates("ann"), await teams.mates("bob"), await teams.mates("cat"), await teams.mates("eve")]).toEqual([["bob"], ["ann"], [], []]);
          expect([await teams.askedBy("cat"), await teams.askedBy("dan"), await teams.askedBy("eve")]).toEqual([[teamId], [], []]);
        });

        it("the news of a chat are the lines between two numbers, with whose they are, and how requests ended: also that of who is out of the team", async () => {
          const teamId = await teamOf("ann");
          for (const id of ["bob", "cat"]) await put(teamId, id);
          await say("bob", teamId, "Hello");
          const old = await asked("bob", teamId, 30, { at: NOW + 1 });
          await cancel("bob", teamId, old, NOW + 2);
          const [wish, other] = [await asked("bob", teamId, 40), await asked("cat", teamId, 50)];
          const between = async (after: number, upTo: number, ended: readonly string[] = []) => {
            const news = await chat.news(teamId, { after, upTo }, ended);
            return [news.lines.map(({ line, authorId, byId }) => `${line.seq} ${line.kind} ${authorId} ${byId}`), news.ended];
          };
          expect(await between(1, 3)).toEqual([["2 text bob null", "3 request bob null"], []]);
          await decline(teamId, other);
          expect(await between(5, 6, [other])).toEqual([["6 declined cat ann"], [{ requestId: other, state: "declined", granted: null, answer: "Not now", askerId: "cat" }]]);
          await remove(teamId, "bob");
          expect(await between(6, 7)).toEqual([["7 removed bob ann"], [{ requestId: wish, state: "cancelled", granted: null, answer: null, askerId: "bob" }]]);
          expect(await between(6, 6)).toEqual([[], []]);
          await leave("cat", teamId);
          expect(await between(7, 8)).toEqual([["8 left cat null"], []]);
        });

        it("the words of a line are what was said, or the reason of a request; an event has none", async () => {
          const teamId = await teamOf("ann");
          await put(teamId, "bob");
          await say("bob", teamId, "Good luck");
          const wish = await asked("bob", teamId, 40, { reason: "New tiles" });
          await decline(teamId, wish);
          const words = await Promise.all([1, 2, 3, 4, 5].map((seq) => chat.wordsOf({ userId: "ann", teamId }, seq, NOW + 6)));
          expect(words).toEqual([undefined, "Good luck", "New tiles", undefined, undefined]);
        });

        it("a line of a later release, or one that does not say what its kind should, has its number and hides no other", async () => {
          const teamId = await teamOf("ann");
          await say("ann", teamId, "Hello");
          for (const [seq, kind, data] of [[3, "anniversary", '{"years":2}'], [4, "level", '{"level":21}'], [5, "deposit", '{"name":7,"by":"ann"}'], [6, "renamed", null], [7, "left", null]] as const) {
            await query(`INSERT INTO team_messages (team_id, seq, kind, data, created_at) VALUES ('${teamId}', ${seq}, '${kind}', ${data === null ? "NULL" : `'${data}'`}, ${NOW + 5})`);
          }
          expect((await chat.read("ann", NOW + 6))!.lines.slice(2)).toEqual([
            { seq: 3, at: NOW + 5, kind: "unknown" }, { seq: 4, at: NOW + 5, kind: "level", level: 21 }, { seq: 5, at: NOW + 5, kind: "unknown" }, { seq: 6, at: NOW + 5, kind: "renamed" }, { seq: 7, at: NOW + 5, kind: "unknown" }
          ]);
        });

        it("said, given, read and cleaned up at once with the deletion of who wrote most of it: nobody waits in a circle, and no number is missing or there twice", async () => {
          for (let round = 0; round < 10; round += 1) {
            const [lead, goes, stays] = [`lead-${round}`, `goes-${round}`, `stays-${round}`];
            for (const id of [lead, goes, stays]) await join(id);
            const teamId = await teamOf(lead);
            for (const id of [goes, stays]) await put(teamId, id);
            await query(`INSERT INTO team_ledger (id, team_id, delta, balance, reason, ref, created_at) VALUES ('of ${teamId}', '${teamId}', 1000, 1000, 'income', 'day', ${NOW + 2})`);
            await query(`UPDATE teams SET bank = 1000 WHERE id = '${teamId}'`);
            // Those of the first day are over by now; the others are pushed out one by one.
            await talk(teamId, 40, [goes, goes, stays], NOW);
            await talk(teamId, 170, [goes, stays], NOW + 80 * DAY);
            const at = NOW + 90 * DAY;
            const wishes = [await asked(goes, teamId, 7, { at }), await asked(stays, teamId, 5, { at })];
            await openLines();
            const gone = round % 2 === 0 ? goes : lead;
            const answers = await Promise.allSettled([
              deleteAccount(gone), chat.forgetOldLines(teamId, at), grant(teamId, wishes.map((id) => [id, 5]), lead, at), say(stays, teamId, "One", { at }), say(goes, teamId, "Two", { at }),
              give(teamId, null, 1, { leaderId: lead, at }), chat.readUpTo({ userId: goes, teamId }, 200), chat.read(gone, at), teams.hearers(teamId, at), chat.news(teamId, { after: 0, upTo: 300 }, wishes), say(stays, teamId, "Three", { at }), chat.forgetOldLines(teamId, at)
            ]);
            expect(rejected(answers)).toEqual([]);

            const last = lastSeq(await query(`SELECT last_seq FROM teams WHERE id = '${teamId}'`));
            const lines = (await chat.read(stays, at))!.lines;
            expect(lines.map(({ seq }) => seq)).toEqual(Array.from({ length: Math.min(200, last - 41) }, (_, n) => Math.max(last - 199, 42) + n));
            expect(lines.filter((line) => line.kind === "text" && ["One", "Three"].includes(line.text))).toHaveLength(2);
          }
        });
      });
      describe("an account that is deleted", () => {
        /** How often somebody has come into a team, as its chat tells it, less how often they have gone. Whom `put` has put there came without a word. */
        const stillIn = async (teamId: string, id: string) =>
          (await lines(teamId)).map((line) => line.split(", ")).filter(([, , name]) => name === id.toUpperCase()).reduce((sum, [what]) => sum + (/ (created|joined)$/u.test(what!) ? 1 : / (left|removed)$/u.test(what!) ? -1 : 0), 0);
        /** Nothing in the tables of Teams is of the account any more. */
        const expectNothingOf = async (id: string) => {
          for (const table of ["team_members", "team_applications", "team_requests", "team_departures", "crystal_investments", "crystal_keepers"]) expect(await query(`SELECT user_id FROM ${table} WHERE user_id = '${id}'`), table).toEqual([]);
          expect(await query(`SELECT id FROM team_ledger WHERE member_id = '${id}' OR by_id = '${id}'`)).toEqual([]);
          expect(await query(`SELECT seq FROM team_messages WHERE author_id = '${id}'`)).toEqual([]);
          expect(await query(`SELECT id FROM teams WHERE leader_id = '${id}' AND closed_at IS NULL`)).toEqual([]);
        };
        /** Every open team is led by one of its members, and nobody is in a closed one. */
        const expectLed = async () =>
          expect(await query(`SELECT t.id FROM teams t LEFT JOIN team_members m ON m.user_id = t.leader_id AND m.team_id = t.id WHERE (t.closed_at IS NULL) = (m.user_id IS NULL)`)).toEqual([]);
        const burnedOf = async (teamId: string) => (await books()).filter(({ team_id, reason }) => team_id === teamId && reason === "burned").map(({ delta, by_id }) => [delta, by_id]);
        const purseOf = async (id: string) => ((await storage.getUserById(id)) === undefined ? 0 : storage.getBalance(id));
        /** Coins the books give to accounts that are gone, less what those have given. */
        const ofTheGone = async () => (await books()).filter(({ member_id, reason }) => member_id === null && reason !== "burned" && reason !== "income").reduce((sum, { delta }) => sum - delta, 0);

        it("has left its team in the same moment: the others read it, who is here leads, and what it had asked anybody for is gone", async () => {
          const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
          for (const id of ["dan", "eve", "fay"]) await join(id);
          for (const id of ["cat", "dan", "eve"]) await put(owls, id);
          await seen("dan", NOW + 4);
          here.set("eve", NOW);
          await earn("ann", 100);
          await deposit("ann", owls, 60);
          await give(owls, "cat", 10, { at: NOW + 4 });
          await asked("ann", owls, 40);
          await asked("cat", owls, 7);
          // The two had crossed: Ann founded her team as she asked Bob's.
          await query(`INSERT INTO team_applications (team_id, user_id, created_at) VALUES ('${foxes}', 'ann', ${NOW})`);
          // This one has answered already, and waits for nothing.
          const bears = await teamOf("fay");
          await query(`INSERT INTO team_applications (team_id, user_id, created_at, refused_at) VALUES ('${bears}', 'ann', ${NOW}, ${NOW})`);
          const before = await lines(owls);
          const changed: string[] = [];

          expect(await deleteAccount("ann", NOW + 9, changed)).toBe("deleted");

          expect([await leaderOf(owls), await members()]).toEqual(["eve", ["bob", "cat", "dan", "eve", "fay"]]);
          expect((await lines(owls)).slice(before.length)).toEqual([`${before.length + 1} left, null, ANN`, `${before.length + 2} leader, eve, EVE`]);
          expect([await requests(owls), await applications()]).toEqual([["cat 7 open"], []]);
          expect([...changed].sort()).toEqual([owls, foxes].sort());
          // What she put in is the team's, and the books know no name for it.
          expect([await bankOf(owls), (await books()).map(({ delta, member_id, by_id }) => [delta, member_id, by_id]).sort()]).toEqual([50, [[-10, "cat", null], [60, null, null]]]);
          await expectNothingOf("ann");
          expect(await deleteAccount("ann", NOW + 9, changed)).toBe("not_found");
          expect([changed.length, (await lines(owls)).length]).toEqual([2, before.length + 2]);
        });

        it("and did not lead leaves the leader the team has; one that is in no team changes none", async () => {
          const owls = await teamOf("ann");
          await put(owls, "bob");
          here.set("bob", NOW);
          const changed: string[] = [];
          expect([await deleteAccount("cat", NOW + 9, changed), changed, (await lines(owls)).length]).toEqual(["deleted", [], 1]);
          expect(await deleteAccount("bob", NOW + 9, changed)).toBe("deleted");
          expect([changed, await leaderOf(owls), await lines(owls)]).toEqual([[owls], "ann", ["1 created, ann, ANN", "2 left, null, BOB"]]);
        });

        it("and was the last one closes the team: its bank is burned and written down, nobody waits for it, and its name is free", async () => {
          const owls = ((await found("ann")) as Founded).teamId;
          await income(owls, 5_000);
          await apply("cat", owls);
          const all = await allCoins();

          expect(await deleteAccount("ann")).toBe("deleted");

          expect([await isClosed(owls), await bankOf(owls), await burnedOf(owls), await applications()]).toEqual([true, 0, [[-5_000, null]], []]);
          expect(await allCoins()).toBe(all - 5_000);
          expect(await lines(owls)).toEqual(["1 created, null, ANN", "2 left, null, ANN"]);
          expect(await found("bob")).toMatchObject({ isNew: true });
        });

        it("closes the days that are over first: they count it, and the day it goes does not", async () => {
          const owls = await teamOf("ann");
          await put(owls, "bob");
          for (const day of [FRIDAY, SATURDAY]) await play(day + 9 * HOUR, "ann", "bob");
          await deleteAccount("bob", SATURDAY + 10 * HOUR);
          expect(await days(owls)).toEqual(["20270115: 2, 0, 0"]);
          await teams.closeDays(owls, SUNDAY);
          expect(await days(owls)).toEqual(["20270115: 2, 0, 0", "20270116: 1, 0, 0"]);
        });

        it("but is held by a cup stays in its team as it was, and nobody is told", async () => {
          const owls = await teamOf("ann");
          await put(owls, "bob");
          await asked("ann", owls, 40);
          await play(FRIDAY + 9 * HOUR, "ann");
          await query(`INSERT INTO cups (id, game, local_start, tz, starts_at, state, stage_idx, entry_fee, guarantee, seed, seed_commit) VALUES ('cup', 'poker', '2026-12-19T10:00', 'Europe/Riga', 1, 'running', 0, 20000, 0, 'aa', 'bb')`);
          await query(`INSERT INTO cup_entries (cup_id, user_id, attempt, state) VALUES ('cup', 'ann', 1, 'checked_in')`);
          const state = async () => [await members(), await leaderOf(owls), await lines(owls), await requests(owls), await days(owls), await counted(owls)];
          const [before, changed] = [await state(), [] as string[]];
          expect(await deleteAccount("ann", SUNDAY, changed)).toBe("in_cup");
          expect([await state(), changed]).toEqual([before, []]);
          // Coins it has given to a cup hold it too. That is seen only when its team is held already.
          await query(`UPDATE cups SET state = 'finished', stage_idx = NULL`);
          await query(`UPDATE cup_entries SET user_id = 'cat'`);
          await query(`INSERT INTO cup_donations (user_id, id, cup_id, display_name, amount, state, created_at) VALUES ('ann', 'd', 'cup', 'ANN', 50000, 'confirmed', 1)`);
          expect(await deleteAccount("ann", SUNDAY, changed)).toBe("in_cup");
          expect([await state(), changed]).toEqual([before, []]);
        });

        it("at once with grants, a removal, the leader's last presses and a second deletion of the same or another: each is gone once, somebody who is there leads, and no coin is lost or made", async () => {
          for (let round = 0; round < 10; round += 1) {
            const [lead, goes, stays, other] = ["lead", "goes", "stays", "other"].map((what) => `${what}-${round}`) as [string, string, string, string];
            for (const id of [lead, goes, stays, other]) await join(id);
            const teamId = await teamOf(lead);
            for (const id of [goes, stays, other]) await put(teamId, id);
            await deposit(goes, teamId, 700);
            await deposit(stays, teamId, 300);
            const [wish, second] = [await asked(goes, teamId, 200), await asked(stays, teamId, 50)];
            const gone = [[lead], [goes], [lead, goes], [lead, other]][round % 4]!;
            const [all, forgotten] = [await allCoins(), await ofTheGone()];
            const purses = (await Promise.all(gone.map((id) => storage.getBalance(id)))).reduce((sum, coins) => sum + coins, 0);
            await openLines();
            const both = () => grant(teamId, [[wish, 200], [second, 50]], lead);
            const answers = await Promise.allSettled([
              ...gone.map((id) => deleteAccount(id)), both(), deleteAccount(gone[0]!), remove(teamId, goes, NOW + 5, lead), give(teamId, null, 10, { leaderId: lead }), handOver(teamId, stays, lead),
              deposit(other, teamId, 30, "at once"), disband(teamId, lead), leave(goes, teamId), both()
            ]);
            expect(rejected(answers)).toEqual([]);

            const deletions = answers.filter((answer) => answer.status === "fulfilled" && typeof answer.value === "string" && ["deleted", "not_found"].includes(answer.value));
            expect(deletions.filter((answer) => answer.status === "fulfilled" && answer.value === "deleted")).toHaveLength(gone.length);
            for (const id of gone) await expectNothingOf(id);
            for (const id of [lead, goes, stays, other]) expect(await stillIn(teamId, id), `${round} ${id}`).toBe(((await members()).includes(id) ? 1 : 0) - (id === lead ? 0 : 1));
            await expectLed();
            // The purses of the deleted are gone, with all the books have given them since.
            expect(all - (await allCoins())).toBe(purses + (await ofTheGone()) - forgotten + (gone.includes(goes) ? 700 : 0));
          }
        });

        it("as its disbanded team ends: whoever is left has the whole bank, and nobody is paid who is gone", async () => {
          const CLOSES = NOW + 5 + TEAM_CONFIG.disbandDays * DAY;
          for (let round = 0; round < 10; round += 1) {
            const [lead, goes, stays] = ["lead", "goes", "stays"].map((what) => `${what}-${round}`) as [string, string, string];
            for (const id of [lead, goes, stays]) await join(id);
            const teamId = await teamOf(lead);
            for (const id of [goes, stays]) await put(teamId, id);
            await deposit(goes, teamId, 900);
            await disband(teamId, lead);
            const gone = round % 2 === 0 ? goes : lead;
            const all = await allCoins();
            await openLines();
            const end = () => teams.closeDisbanded(teamId, CLOSES);
            const answers = await Promise.allSettled([end(), deleteAccount(gone, CLOSES), end(), deleteAccount(gone, CLOSES)]);
            expect(rejected(answers)).toEqual([]);
            await end();
            expect([await isClosed(teamId), (await query(`SELECT id FROM teams WHERE id = '${teamId}' AND closed_at IS NULL`)).length, await bankOf(teamId)]).toEqual([false, 0, 0]);
            const share = (await storage.getBalance(stays)) - TEAM_PRICE;
            expect([300, 450]).toContain(share);
            // What the one who is gone was paid first went with their purse.
            expect(all - (await allCoins())).toBe((gone === goes ? TEAM_PRICE - 900 : 0) + (share === 300 ? 300 : 0));
            await expectNothingOf(gone);
          }
        });

        it("with everybody else of its team at once: the last one closes it, and its bank is burned once", async () => {
          for (let round = 0; round < 10; round += 1) {
            const ids = [1, 2, 3, 4].map((n) => `${round}-${n}`);
            for (const id of ids) await join(id);
            const teamId = await teamOf(ids[0]!);
            for (const id of ids.slice(1)) await put(teamId, id);
            await deposit(ids[1]!, teamId, 900);
            const all = await allCoins();
            await openLines();
            // One of them leaves by a press, or is deleted like the others.
            const ends = round % 2 === 0 ? () => deleteAccount(ids[2]!) : () => leave(ids[2]!, teamId);
            const answers = await Promise.allSettled([...[0, 1, 3].map((n) => deleteAccount(ids[n]!)), ends(), deposit(ids[3]!, teamId, 100, "at once")]);
            expect(rejected(answers)).toEqual([]);
            expect([await isClosed(teamId), await bankOf(teamId)]).toEqual([true, 0]);
            const burned = (await burnedOf(teamId)).map(([delta]) => delta);
            expect([[-900], [-1_000]]).toContainEqual(burned);
            expect(await Promise.all(ids.map((id) => stillIn(teamId, id)))).toEqual([0, -1, -1, -1]);
            // Of the founder nothing was left, one had put 900 in, and one may still be there.
            const left = round % 2 === 0 ? 0 : TEAM_PRICE;
            expect([await purseOf(ids[2]!), all - (await allCoins())]).toEqual([left, 3 * TEAM_PRICE - left]);
          }
          await expectLed();
        });

        it("as it goes from team to team: it is in none after, and every team it was in reads that it has gone", async () => {
          const [owls, foxes] = [await teamOf("ann"), await teamOf("bob")];
          for (let round = 0; round < 12; round += 1) {
            const id = `moves-${round}`;
            await join(id, 2 * TEAM_PRICE);
            if (round % 3 > 0) await put(owls, id);
            if (round % 3 < 2) await apply(id, foxes);
            // Asked before it was let in by the other: the two had crossed.
            if (round % 3 === 1) await query(`INSERT INTO team_applications (team_id, user_id, created_at) VALUES ('${foxes}', '${id}', ${NOW}) ON CONFLICT DO NOTHING`);
            await openLines();
            const move = round % 3 === 2 ? () => found(id, { name: called(id), tag: called(`T${round}`) }) : () => letIn(foxes, id, NOW + 2, "bob");
            const answers = await Promise.allSettled([teams.leave(id, owls, NOW - 8 * DAY), move(), deleteAccount(id), move(), deleteAccount(id)]);
            expect(rejected(answers)).toEqual([]);
            expect(answers.filter((answer) => answer.status === "fulfilled" && answer.value === "deleted")).toHaveLength(1);
            await expectNothingOf(id);
            for (const { id: teamId } of (await query("SELECT id FROM teams")) as readonly { id: string }[]) {
              // Into the owls it was put without a word.
              expect(await stillIn(teamId, id), `${round} ${teamId}`).toBe(teamId === owls && round % 3 > 0 ? -1 : 0);
            }
          }
          await expectLed();
          await allCoins();
          expect([await members(), await leaderOf(owls), await leaderOf(foxes)]).toEqual([["ann", "bob"], "ann", "bob"]);
        });

        it("at once with another whose team it had asked, as each closes a team of their own: neither waits for the other in a circle", async () => {
          for (let round = 0; round < 10; round += 1) {
            const [one, other] = [`one-${round}`, `other-${round}`];
            for (const id of [one, other]) await join(id);
            const [owls, foxes] = [await teamOf(one), await teamOf(other)];
            await query(`INSERT INTO team_applications (team_id, user_id, created_at) VALUES ('${owls}', '${other}', ${NOW}), ('${foxes}', '${one}', ${NOW})`);
            await openLines();
            expect(await Promise.all([deleteAccount(one), deleteAccount(other)])).toEqual(["deleted", "deleted"]);
            expect([await isClosed(owls), await isClosed(foxes)]).toEqual([true, true]);
          }
          expect(await applications()).toEqual([]);
        });

        it("at once with everybody it gave coins to and got them from, also when all have left the team: nobody waits in a circle, and the books stay whole", async () => {
          for (let round = 0; round < 10; round += 1) {
            const [ids, lead] = [[1, 2, 3].map((n) => `${round}-${n}`), `lead-${round}`];
            for (const id of [...ids, lead]) await join(id);
            const teamId = await teamOf(lead);
            // In no order at all, and each row names two of them.
            const rows = Array.from({ length: 90 }, (_, n) => `('${(n * 37) % 90}-${round}', '${teamId}', 1, ${n + 1}, 'grant', 'x', '${ids[n % 3]}', '${ids[(n + 1 + (n % 2)) % 3]}', ${NOW - 90 + n})`);
            await query(`INSERT INTO team_ledger (id, team_id, delta, balance, reason, ref, member_id, by_id, created_at) VALUES ${rows.join(", ")}`);
            await query(`UPDATE teams SET bank = 90 WHERE id = '${teamId}'`);
            await openLines();
            expect(await Promise.all(ids.map((id) => deleteAccount(id)))).toEqual(["deleted", "deleted", "deleted"]);
            for (const id of ids) await expectNothingOf(id);
          }
          await allCoins();
        });

        it("by a release that knows no teams leaves its team for the next look: a leader is found, and a team nobody is in closes, once", async () => {
          const [owls, foxes, bears] = [await teamOf("ann"), await teamOf("bob"), await teamOf("cat")];
          for (const id of ["dan", "eve"]) await join(id);
          for (const id of ["dan", "eve"]) await put(owls, id);
          await seen("eve", NOW);
          for (const teamId of [foxes, bears]) await income(teamId, 70);
          expect(await teams.withoutLeader(NOW + 5)).toEqual([]);
          for (const id of ["ann", "bob"]) await deleteWithoutTeam(id);
          const all = await allCoins();

          expect([...(await teams.withoutLeader(NOW + 5))].sort()).toEqual([owls, foxes].sort());
          expect([await check(owls), await check(foxes), await check(bears)]).toEqual([{ isNew: true }, { isNew: false }, { isNew: false }]);

          expect([await leaderOf(owls), (await lines(owls)).slice(1)]).toEqual(["eve", ["2 leader, eve, EVE"]]);
          expect([await isClosed(foxes), await burnedOf(foxes), await isClosed(bears), await bankOf(bears)]).toEqual([true, [[-70, null]], false, 70]);
          expect(await allCoins()).toBe(all - 70);
          expect([await teams.withoutLeader(NOW + 6), await check(foxes), await burnedOf(foxes)]).toEqual([[], "gone", [[-70, null]]]);
        });
      });

      it("a team whose leader can not act is found: banned, or gone; not one in which nobody else could either, nor when the ban is over", async () => {
        const [owls, foxes, bears] = [await teamOf("ann"), await teamOf("bob"), await teamOf("cat")];
        for (const id of ["dan", "eve"]) await join(id);
        await put(owls, "dan");
        await put(foxes, "eve");
        await ban("ann", { kind: "temporary", expiresAt: NOW + 50 });
        for (const id of ["bob", "eve", "cat"]) await ban(id);
        expect([await teams.withoutLeader(NOW + 49), await teams.withoutLeader(NOW + 50)]).toEqual([[owls], []]);
        // A closed one has nobody, and needs nobody.
        await leave("cat", bears);
        // All of the foxes are banned. Who leads them is gone: then one of them has to all the same.
        await deleteWithoutTeam("bob");
        expect(await teams.withoutLeader(NOW + 50)).toEqual([foxes]);
        expect([await check(foxes), await leaderOf(foxes), await teams.withoutLeader(NOW + 50), await isClosed(bears)]).toEqual([{ isNew: true }, "eve", [], true]);
      });

      it("whoever is banned as the team is handed to them, or as its leader leaves, does not lead it: whichever is first", async () => {
        for (let round = 0; round < 10; round += 1) {
          const [lead, next, other] = ["lead", "next", "other"].map((what) => `${what}-${round}`) as [string, string, string];
          for (const id of [lead, next, other]) await join(id);
          const teamId = await teamOf(lead);
          await put(teamId, next, NOW + 1);
          await put(teamId, other, NOW + 2);
          await openLines();
          const answers = await Promise.allSettled([round % 2 === 0 ? handOver(teamId, next, lead) : leave(lead, teamId), ban(next).then(() => check(teamId))]);
          expect(rejected(answers)).toEqual([]);
          expect(round % 2 === 0 ? [lead, other] : [other], `${round}`).toContain(await leaderOf(teamId));
        }
      });
    });

    describe("the tables of the league", () => {
      const NOW = 1_800_000_000_000;
      type Row = Readonly<Record<string, string | number | null>>;

      beforeEach(async () => {
        for (const id of ["ann", "bob"]) await storage.createUser(makeUser({ id, username: id, usernameNorm: id }));
      });

      const literal = (value: string | number | null) => (typeof value === "string" ? `'${value}'` : String(value));
      /** One row that is right for each table, in the order they need each other. Each test changes in it only what it is about. */
      const RIGHT = {
        league_weeks: { week: "20270111", state: "open", bands: "[]" },
        league_groups: { id: "group", week: "20270111", band: 0, nr: 0, seed: "aa" },
        league_players: { user_id: "ann", level: 1, best_level: 1, updated_at: NOW },
        league_entries: { week: "20270111", user_id: "ann", group_id: "group", level: 1, joined_at: NOW },
        league_days: { group_id: "group", day: "20270115", seed: "bb", dealers: "[]" },
        league_runs: { user_id: "ann", day: "20270115", group_id: "group", state: "playing", actions: "[]", hints: "[]", started_at: NOW },
        rating_weeks: { user_id: "ann", week: "20270111", before: 1_000 },
        rating_games: { match_id: "match", user_id: "ann", week: "20270111", delta: -1_500, rating_before: 1_000, rating_after: 998 }
      } as const satisfies Readonly<Record<string, Row>>;
      type Table = keyof typeof RIGHT;
      const TABLES = Object.keys(RIGHT) as readonly Table[];
      const write = (table: Table, change: Row = {}) => {
        const row = { ...RIGHT[table], ...change };
        return query(`INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).map(literal).join(", ")})`);
      };
      /** How both databases say which rule a row broke. */
      const TAKEN = /unique constraint/iu;
      const WRONG = /check constraint/iu;
      const NOBODY = /foreign key constraint/iu;

      it("begin with nothing counted, nobody away and nothing shown", async () => {
        for (const table of TABLES) await write(table);
        expect(await query("SELECT absent_fall, closed_at FROM league_weeks")).toEqual([{ absent_fall: 1, closed_at: null }]);
        expect(await query("SELECT days, points, place, new_level, reward, paid_at FROM league_entries")).toEqual([{ days: null, points: null, place: null, new_level: null, reward: null, paid_at: null }]);
        expect(await query("SELECT bots FROM league_days")).toEqual([{ bots: null }]);
        expect(await query("SELECT lightning, eye, rev, finished_at, points FROM league_runs")).toEqual([{ lightning: 0, eye: 0, rev: 0, finished_at: null, points: null }]);
        expect(await query("SELECT away, shown_week FROM league_players")).toEqual([{ away: 0, shown_week: null }]);
        expect(await query("SELECT before, online, league FROM rating_weeks")).toEqual([{ before: 1_000, online: 0, league: 0 }]);
      });

      it("hold one of each: a place in a week, a game on a day, a row for a match, a group with a number", async () => {
        for (const table of TABLES) await write(table);
        await write("league_groups", { id: "other", nr: 1 });
        await write("league_days", { group_id: "other" });
        for (const [table, change] of [["league_entries", { group_id: "other" }], ["league_runs", { group_id: "other" }], ["rating_games", {}], ["league_groups", { id: "third" }]] as const) {
          await expect(write(table, change), table).rejects.toThrow(TAKEN);
        }
        await write("league_groups", { id: "third", band: 1 });
        await write("league_runs", { user_id: "bob" });
      });

      it("take no row that says two things at once", async () => {
        for (const table of ["league_weeks", "league_groups", "league_days"] as const) await write(table);
        const wrong: readonly (readonly [Table, Row])[] = [
          ["league_weeks", { week: "20270118", state: "closed" }],
          ["league_weeks", { week: "20270118", closed_at: NOW }],
          ["league_weeks", { week: "20270118", state: "over" }],
          ["league_entries", { level: 0 }],
          ["league_entries", { level: 11 }],
          ["league_runs", { state: "finished" }],
          ["league_runs", { state: "finished", points: 5 }],
          ["league_runs", { state: "finished", finished_at: NOW }],
          ["league_runs", { points: 5 }],
          ["league_runs", { state: "expired", points: 0 }],
          ["league_runs", { state: "left" }]
        ];
        for (const [table, change] of wrong) await expect(write(table, change), JSON.stringify(change)).rejects.toThrow(WRONG);
        await write("league_weeks", { week: "20270118", state: "closed", closed_at: NOW });
        await write("league_entries", { level: 10 });
        await write("league_runs", { state: "finished", points: -5, finished_at: NOW });
        await write("league_runs", { user_id: "bob", state: "expired" });
      });

      it("a game needs the day of its group, and a place its week", async () => {
        await write("league_weeks");
        await write("league_groups");
        await expect(write("league_runs")).rejects.toThrow(NOBODY);
        await expect(write("league_entries", { week: "20270118" })).rejects.toThrow(NOBODY);
        await expect(write("league_days", { group_id: "nowhere" })).rejects.toThrow(NOBODY);
      });

      it("let go of an account that is deleted: its rows go with it, those of the others and of the group stay", async () => {
        const own = ["league_players", "league_entries", "league_runs", "rating_weeks", "rating_games"] as const;
        for (const table of TABLES) await write(table);
        for (const table of own) await write(table, { user_id: "bob" });

        expect(await storage.hardDeleteUser("ann")).toBe("deleted");

        for (const table of own) expect(await query(`SELECT user_id FROM ${table}`), table).toEqual([{ user_id: "bob" }]);
        for (const table of ["league_weeks", "league_groups", "league_days"] as const) expect(await query(`SELECT 1 AS one FROM ${table}`), table).toHaveLength(1);
      });
    });

    describe("what the Analyst found in the finished games", () => {
      const MINUTE = 60_000;
      const DAY = 24 * 60 * MINUTE;
      /** A Monday, 00:00 UTC. */
      const MONDAY = Date.UTC(2027, 0, 18);
      const SUNDAY = MONDAY - DAY;
      const WEDNESDAY = MONDAY + 2 * DAY + 5 * MINUTE;
      const NEXT_YEAR = MONDAY + 365 * DAY;
      const ENGINE = 2;
      const FOUND: Verdict = { rounds: 7, lost: 31, findings: { bids: [{ round: 1, loss: 6.4 }], moves: [] } };
      let verdicts: VerdictStore;

      beforeEach(async () => {
        verdicts = new VerdictStore(storage);
        for (const id of ["ann", "bob"]) await storage.createUser(makeUser({ id, username: id, usernameNorm: id }));
      });

      /** A game in a room as the server leaves it at its end. `isWritten`: its last move is in the database too. */
      const room = async (matchId: string, at: number, { userId = "ann", roundCount = 7, isWritten = true, ...more }: Partial<GameResultRecord> & { readonly isWritten?: boolean } = {}) => {
        await storage.saveMatchStarted(makeMatch({ matchId, numberOfRounds: roundCount }));
        if (isWritten) await storage.saveMatchFinished({ matchId, finishedAt: at });
        await storage.recordGameResult({ id: `mp:${matchId}:${userId}`, userId, mode: "mp", placement: 1, roundCount, bidMet: roundCount, bidExceeded: 0, bidMissed: 0, completedAt: at, ...more });
      };
      /** The account's game of the league on the day of `at`, begun at that moment. */
      const leagueGame = async (at: number, state: "playing" | "finished" | "expired" = "finished", endedAt = at + 10 * MINUTE, userId = "ann") => {
        const [day, week] = [league.dayOf(at), league.weekOf(at)];
        await query(`INSERT INTO league_weeks (week, state, bands) VALUES ('${week}', 'open', '[]') ON CONFLICT DO NOTHING`);
        await query(`INSERT INTO league_groups (id, week, band, nr, seed) VALUES ('g-${week}', '${week}', 0, 0, 's') ON CONFLICT DO NOTHING`);
        await query(`INSERT INTO league_days (group_id, day, seed, dealers) VALUES ('g-${week}', '${day}', 's', '[]') ON CONFLICT DO NOTHING`);
        const [finishedAt, points] = state === "finished" ? [endedAt, 40] : ["NULL", "NULL"];
        await query(
          `INSERT INTO league_runs (user_id, day, group_id, state, actions, hints, started_at, finished_at, points)
           VALUES ('${userId}', '${day}', 'g-${week}', '${state}', '[]', '[]', ${at}, ${finishedAt}, ${points})`
        );
      };
      const next = (now: number, engine = ENGINE) => verdicts.nextUnjudged(now, engine);
      /** All that wait, in the order they are given out: each is judged so that the one after it comes. */
      const queue = async (now: number, engine = ENGINE) => {
        const order: string[] = [];
        for (let game = await next(now, engine); game !== undefined; game = await next(now, engine)) {
          expect(order.length, "the queue ends").toBeLessThan(20);
          order.push(game.matchId);
          await verdicts.saveVerdict(game, engine, FOUND, now);
        }
        return order;
      };
      const game = (matchId: string, finishedAt = WEDNESDAY, userId = "ann"): UnjudgedGame => ({ matchId, userId, finishedAt, leagueDay: null });

      it("a finished online game is next, and once its verdict is saved it is not", async () => {
        await room("m", WEDNESDAY);
        const waiting = await next(WEDNESDAY + 1);
        expect(waiting).toEqual(game("m"));
        expect(await verdicts.countUnjudged(WEDNESDAY + 1, ENGINE)).toBe(1);

        await verdicts.saveVerdict(waiting!, ENGINE, FOUND, WEDNESDAY + 2);
        expect([await next(WEDNESDAY + 3), await verdicts.countUnjudged(WEDNESDAY + 3, ENGINE)]).toEqual([undefined, 0]);
        expect(await verdicts.findVerdict("m", "ann")).toEqual({ engine: ENGINE, state: "done", attempts: 1, ...FOUND });
      });

      it("each player of a game waits for a verdict of their own", async () => {
        await room("m", WEDNESDAY);
        await room("m", WEDNESDAY, { userId: "bob" });
        expect(await verdicts.countUnjudged(WEDNESDAY, ENGINE)).toBe(2);
        await verdicts.saveVerdict(game("m"), ENGINE, FOUND, WEDNESDAY);
        expect(await next(WEDNESDAY)).toEqual(game("m", WEDNESDAY, "bob"));
        expect(await verdicts.findVerdict("m", "bob")).toBeUndefined();
      });

      it("only the games of the rooms wait: none against bots, none of Classic Domino, All Fives or the Weekly Challenge", async () => {
        await room("alone", WEDNESDAY, { id: "sp:alone:ann", mode: "sp", difficulty: "hard", durationMs: 400_000 });
        for (const rules of ["classic", "fives"]) {
          await query(`INSERT INTO classic_matches (id, room_id, seed, target, fee, pot, started_at, ended_at, ended_normally, rules) VALUES ('${rules}', 'r', 's', 100, 0, 0, 0, ${WEDNESDAY}, 1, '${rules}')`);
          await query(`INSERT INTO classic_results (match_id, seat, player, user_id, place, points, rounds_won, outcome) VALUES ('${rules}', 0, 'human', 'ann', 1, 0, 0, 'finished')`);
        }
        await query(`INSERT INTO cups (id, game, local_start, tz, starts_at, state, entry_fee, guarantee, seed, seed_commit) VALUES ('c', 'poker', 'x', 'UTC', 1, 'finished', 1, 0, 's', 'c')`);
        await query(`INSERT INTO cup_entries (cup_id, user_id, attempt, state) VALUES ('c', 'ann', 1, 'finalist')`);
        await query(`INSERT INTO cup_stages (cup_id, idx, rule, players, tables, rounds, state) VALUES ('c', 0, 'final', 4, 1, 7, 'running')`);
        await query(`INSERT INTO cup_tables (cup_id, stage_idx, table_no, state, completed_at) VALUES ('c', 0, 1, 'complete', ${WEDNESDAY})`);
        await query(`INSERT INTO cup_seats (cup_id, stage_idx, table_no, seat, user_id, place) VALUES ('c', 0, 1, 0, 'ann', 1)`);
        expect([await storage.countFinishedGames("ann", 0, NEXT_YEAR), await next(WEDNESDAY)]).toEqual([4, undefined]);
      });

      it("a game whose end is not written yet waits until it is: before that nobody can read it", async () => {
        await room("m", WEDNESDAY, { isWritten: false });
        expect([await next(WEDNESDAY), await verdicts.countUnjudged(WEDNESDAY, ENGINE)]).toEqual([undefined, 0]);
        await storage.saveMatchFinished({ matchId: "m", finishedAt: WEDNESDAY });
        expect(await next(WEDNESDAY)).toEqual(game("m"));
      });

      it("a game the seat's bot ended for its person waits too: leaving a game takes no lost points away", async () => {
        await room("m", WEDNESDAY, { away: 1 });
        expect(await next(WEDNESDAY)).toEqual(game("m"));
      });

      it("a game of the league waits only once its day is over: Sunday's is next on Monday 00:01", async () => {
        await leagueGame(SUNDAY + 20 * 60 * MINUTE);
        expect([await next(MONDAY - 1), await verdicts.countUnjudged(MONDAY - 1, ENGINE)]).toEqual([undefined, 0]);
        const sunday = await next(MONDAY + MINUTE);
        expect(sunday).toEqual({ matchId: "league:20270117", userId: "ann", finishedAt: SUNDAY + 20 * 60 * MINUTE + 10 * MINUTE, leagueDay: "20270117" });

        await verdicts.saveVerdict(sunday!, ENGINE, FOUND, MONDAY + 2 * MINUTE);
        expect(await next(MONDAY + 3 * MINUTE)).toBeUndefined();
        expect(await verdicts.weekTotals("20270111")).toEqual([{ userId: "ann", rounds: 7, lost: 31 }]);
      });

      it("a game of the league whose last tile fell after midnight belongs to its own day and week", async () => {
        const evening = MONDAY - 5 * MINUTE;
        await leagueGame(evening, "finished", MONDAY + 2 * MINUTE);
        const late = await next(MONDAY + 3 * MINUTE);
        expect(late).toEqual({ matchId: "league:20270117", userId: "ann", finishedAt: evening, leagueDay: "20270117" });
        await verdicts.saveVerdict(late!, ENGINE, FOUND, MONDAY + 4 * MINUTE);
        expect([await verdicts.weekTotals("20270111"), await verdicts.weekTotals("20270118")]).toEqual([[{ userId: "ann", rounds: 7, lost: 31 }], []]);
      });

      it("a game of the league that ran out or is still played never waits", async () => {
        await leagueGame(MONDAY + MINUTE, "expired");
        await leagueGame(MONDAY + DAY + MINUTE, "playing");
        expect(await next(WEDNESDAY)).toBeUndefined();
      });

      it("the games of last week wait until Tuesday 00:00, and those of the week before last never do", async () => {
        const lastMonday = MONDAY - 7 * DAY;
        await room("older", lastMonday - 1);
        await leagueGame(lastMonday - 60 * MINUTE);
        await room("first", lastMonday);
        await leagueGame(lastMonday);
        const count = (now: number) => verdicts.countUnjudged(now, ENGINE);
        expect([await count(MONDAY - 1), await count(MONDAY), await count(MONDAY + DAY - 1), await count(MONDAY + DAY)]).toEqual([2, 2, 2, 0]);
        expect(await next(MONDAY + DAY)).toBeUndefined();
        expect((await queue(MONDAY + DAY - 1)).sort()).toEqual(["first", "league:20270111"]);
      });

      it("a game of Monday waits all its week and the whole Monday after it", async () => {
        await room("m", MONDAY);
        const count = (now: number) => verdicts.countUnjudged(now, ENGINE);
        expect([await count(MONDAY), await count(MONDAY + DAY), await count(MONDAY + 8 * DAY - 1), await count(MONDAY + 8 * DAY)]).toEqual([1, 1, 1, 0]);
      });

      it("on Monday last week comes first, then the fewest rounds, then the oldest", async () => {
        await room("new-short", MONDAY + 1, { roundCount: 3 });
        await room("long", SUNDAY + 1, { roundCount: 20 });
        await room("late", SUNDAY + 3 * DAY / 4);
        await room("early", SUNDAY + 2);
        await leagueGame(SUNDAY + DAY / 2);
        await room("short", SUNDAY + 5, { roundCount: 3 });
        await room("new-early", MONDAY);
        expect(await queue(MONDAY + MINUTE)).toEqual(["short", "early", "league:20270117", "late", "long", "new-short", "new-early"]);
      });

      it("in the running week the fewest rounds come first, then the oldest", async () => {
        await room("long", MONDAY + 1, { roundCount: 20 });
        await room("late", WEDNESDAY - 1);
        await leagueGame(MONDAY + DAY);
        await room("early", MONDAY + 2);
        expect(await queue(WEDNESDAY)).toEqual(["early", "league:20270119", "late", "long"]);
      });

      it("a verdict of an older engine counts as none, but its numbers stay in the week until the new one is saved", async () => {
        await room("m", WEDNESDAY);
        await verdicts.saveVerdict(game("m"), 1, FOUND, WEDNESDAY);
        const totals = () => verdicts.weekTotals("20270118");
        expect([await next(WEDNESDAY, 1), await next(WEDNESDAY, 2)]).toEqual([undefined, game("m")]);
        expect(await totals()).toEqual([{ userId: "ann", rounds: 7, lost: 31 }]);

        // The new engine fails first: the numbers stay, and what the old one found is not shown as the new one's.
        await verdicts.saveVerdict(game("m"), 2, null, WEDNESDAY + 1);
        expect(await totals()).toEqual([{ userId: "ann", rounds: 7, lost: 31 }]);
        expect(await verdicts.findVerdict("m", "ann")).toEqual({ engine: 2, state: "failed", attempts: 1, rounds: 7, lost: 31, findings: null });

        await verdicts.saveVerdict(game("m"), 2, { rounds: 6, lost: 12, findings: { bids: [], moves: [] } }, WEDNESDAY + 2);
        expect(await totals()).toEqual([{ userId: "ann", rounds: 6, lost: 12 }]);
        expect(await verdicts.findVerdict("m", "ann")).toEqual({ engine: 2, state: "done", attempts: 2, rounds: 6, lost: 12, findings: { bids: [], moves: [] } });
      });

      it("a release taken back to an older engine neither asks for what a newer one has judged nor writes over it", async () => {
        await room("m", WEDNESDAY);
        await verdicts.saveVerdict(game("m"), 2, FOUND, WEDNESDAY);
        expect([await next(WEDNESDAY, 1), await verdicts.countUnjudged(WEDNESDAY, 1)]).toEqual([undefined, 0]);
        for (const verdict of [null, { rounds: 1, lost: 1, findings: {} }]) await verdicts.saveVerdict(game("m"), 1, verdict, WEDNESDAY + 1);
        expect(await verdicts.findVerdict("m", "ann")).toMatchObject({ engine: 2, state: "done", attempts: 1, ...FOUND });

        await verdicts.saveVerdict(game("broken"), 2, null, WEDNESDAY);
        await verdicts.saveVerdict(game("broken"), 1, FOUND, WEDNESDAY + 1);
        expect(await verdicts.findVerdict("broken", "ann")).toMatchObject({ engine: 2, state: "failed" });
      });

      it("a game that cannot be judged is tried three times by each engine, and says nothing of its player", async () => {
        await room("m", WEDNESDAY);
        for (const attempts of [1, 2, 3]) {
          expect(await next(WEDNESDAY), `before attempt ${attempts}`).toEqual(game("m"));
          await verdicts.saveVerdict(game("m"), ENGINE, null, WEDNESDAY + attempts);
          expect(await verdicts.findVerdict("m", "ann")).toEqual({ engine: ENGINE, state: "failed", attempts, rounds: 0, lost: 0, findings: null });
        }
        expect([await next(WEDNESDAY), await verdicts.countUnjudged(WEDNESDAY, ENGINE)]).toEqual([undefined, 0]);
        expect(await verdicts.weekTotals("20270118")).toEqual([]);

        expect(await next(WEDNESDAY, ENGINE + 1)).toEqual(game("m"));
        await verdicts.saveVerdict(game("m"), ENGINE + 1, null, WEDNESDAY + 9);
        expect(await verdicts.findVerdict("m", "ann")).toMatchObject({ engine: ENGINE + 1, attempts: 1 });
      });

      it("a game that has failed waits behind those that were tried less often, but last week's still comes before this one's", async () => {
        await room("broken", SUNDAY + 1, { roundCount: 3 });
        await room("older", SUNDAY + 2, { roundCount: 20 });
        await room("new", MONDAY, { roundCount: 3 });
        // What an engine before this one could not do says nothing of this one.
        for (const at of [1, 2]) await verdicts.saveVerdict(game("older", SUNDAY + 2), ENGINE - 1, null, MONDAY + at);
        const order: string[] = [];
        for (let time = 0; time < 6; time += 1) {
          const waiting = (await next(MONDAY + MINUTE))!;
          order.push(waiting.matchId);
          await verdicts.saveVerdict(waiting, ENGINE, waiting.matchId === "new" ? FOUND : null, MONDAY + MINUTE);
        }
        expect(order).toEqual(["broken", "older", "broken", "older", "broken", "older"]);
        expect(await queue(MONDAY + MINUTE)).toEqual(["new"]);
      });

      it("a verdict that is saved a second time changes nothing, nor does a failure after it", async () => {
        await verdicts.saveVerdict(game("m"), ENGINE, FOUND, WEDNESDAY);
        const saved = await query("SELECT * FROM match_verdicts");
        expect(saved).toHaveLength(1);
        for (const verdict of [FOUND, { ...FOUND, lost: 1 }, null]) await verdicts.saveVerdict(game("m"), ENGINE, verdict, WEDNESDAY + 1);
        expect(await query("SELECT * FROM match_verdicts")).toEqual(saved);
      });

      it("refuses points or rounds below none", async () => {
        for (const wrong of [{ lost: -1 }, { rounds: -1 }]) await expect(verdicts.saveVerdict(game("m"), ENGINE, { ...FOUND, ...wrong }, WEDNESDAY)).rejects.toThrow(/check constraint/iu);
      });

      it("adds up the rounds and lost points of each account in a week, by when the game was finished", async () => {
        const save = (matchId: string, at: number, rounds: number, lost: number, userId = "ann") => verdicts.saveVerdict(game(matchId, at, userId), ENGINE, { rounds, lost, findings: {} }, NEXT_YEAR);
        await save("a", MONDAY, 7, 20);
        await save("b", MONDAY + 7 * DAY - 1, 20, 101);
        await save("b", MONDAY + 7 * DAY - 1, 20, 90, "bob");
        await save("before", MONDAY - 1, 3, 9);
        await save("after", MONDAY + 7 * DAY, 3, 8);
        await verdicts.saveVerdict(game("c"), ENGINE, null, NEXT_YEAR);
        const totals = await verdicts.weekTotals("20270118");
        expect([...totals].sort((one, other) => (one.userId < other.userId ? -1 : 1))).toEqual([
          { userId: "ann", rounds: 27, lost: 121 },
          { userId: "bob", rounds: 20, lost: 90 }
        ]);
        expect([await verdicts.weekTotals("20270111"), await verdicts.weekTotals("20270125"), await verdicts.weekTotals("20270201")]).toEqual([
          [{ userId: "ann", rounds: 3, lost: 9 }],
          [{ userId: "ann", rounds: 3, lost: 8 }],
          []
        ]);
      });

      it("forgets the findings of the games that ended before a day, and keeps their numbers", async () => {
        await room("old", WEDNESDAY - 1);
        await room("new", WEDNESDAY);
        await queue(WEDNESDAY);
        for (let time = 0; time < 2; time += 1) await verdicts.forgetFindings(WEDNESDAY);
        expect(await verdicts.findVerdict("old", "ann")).toEqual({ engine: ENGINE, state: "done", attempts: 1, rounds: 7, lost: 31, findings: null });
        expect(await verdicts.findVerdict("new", "ann")).toMatchObject(FOUND);
        expect(await verdicts.weekTotals("20270118")).toEqual([{ userId: "ann", rounds: 14, lost: 62 }]);
        expect(await next(WEDNESDAY)).toBeUndefined();
      });

      it("go with an account that is deleted, and a verdict that comes after it is dropped", async () => {
        await room("m", WEDNESDAY);
        for (const userId of ["ann", "bob"]) await verdicts.saveVerdict(game("m", WEDNESDAY, userId), ENGINE, FOUND, WEDNESDAY);
        expect(await storage.hardDeleteUser("ann")).toBe("deleted");
        await verdicts.saveVerdict(game("later"), ENGINE, FOUND, WEDNESDAY);
        expect(await query("SELECT match_id, user_id FROM match_verdicts")).toEqual([{ match_id: "m", user_id: "bob" }]);
        expect(await verdicts.findVerdict("m", "ann")).toBeUndefined();
      });

      it("is saved at once with the deletion of the account, and nothing of it stays", async () => {
        for (let round = 0; round < 10; round += 1) {
          const userId = `guest-${round}`;
          await storage.createUser(makeUser({ id: userId, username: userId, usernameNorm: userId }));
          const saves = ["a", "b", "c"].map((matchId) => verdicts.saveVerdict(game(matchId, WEDNESDAY, userId), ENGINE, FOUND, WEDNESDAY));
          const ended = await Promise.allSettled([...saves, storage.hardDeleteUser(userId)]);
          expect(ended.filter(({ status }) => status === "rejected")).toEqual([]);
        }
        expect(await query("SELECT user_id FROM match_verdicts")).toEqual([]);
      });
    });

    describe("the puzzles of the day", () => {
      const DAY_MS = 24 * 60 * 60_000;
      const FIRST = Date.UTC(2027, 0, 30, 12);
      const REWARD = 1_000;
      /** Noon of the day so many days after the first. */
      const at = (days: number) => FIRST + days * DAY_MS;
      const dayOf = (days: number) => utcDayKey(at(days));
      const TODAY = dayOf(0);
      const stock = (from: number, count: number, practice = false) => Array.from({ length: count }, (_, n) => ({ puzzle: somePuzzle(from + n), practice }));
      const idsOf = (puzzles: readonly { readonly id: string }[]) => puzzles.map(({ id }) => Number.parseInt(id, 16));
      const shownOn = async (days: number) => idsOf(await puzzles.day(dayOf(days)));
      const answer = (userId: string, nth: number, { days = 0, choice = BEST, now = at(days) } = {}) => puzzles.answer({ userId, day: dayOf(days), nth, choice }, now);
      /** All three of a day, so many of them right. */
      const solve = async (userId: string, days: number, right = 3) => {
        await puzzles.day(dayOf(days));
        for (const nth of [1, 2, 3]) await answer(userId, nth, { days, choice: nth <= right ? BEST : 0 });
      };
      const ledger = () => query("SELECT user_id, ref, delta FROM coin_ledger WHERE reason = 'puzzle_reward' ORDER BY ref, user_id");
      const rowsIn = async (table: string) => (await query(`SELECT 1 AS row FROM ${table}`)).length;
      /** Opens the database's connections first: calls that wait for one of their own come one after another. */
      const warmUp = () => Promise.all(Array.from({ length: 8 }, () => puzzles.choices("ann", TODAY)));
      let puzzles: PuzzleStore;

      beforeEach(async () => {
        puzzles = new PuzzleStore(storage);
        for (const id of ["ann", "bob"]) await storage.createUser(makeUser({ id, username: id.toUpperCase(), usernameNorm: id }));
      });

      it("the third answer sent many times at the same moment pays 1,000 once", async () => {
        await puzzles.add(stock(1, 3), 1, 1);
        await puzzles.day(TODAY);
        await storage.applyLedger({ id: "start", userId: "ann", delta: 50, reason: "signup", ref: "ann", now: 1 });
        await warmUp();
        expect([await answer("ann", 1), await answer("ann", 2)]).toEqual([{ coins: 0, balance: 50 }, { coins: 0, balance: 50 }]);

        const answers = await Promise.all(Array.from({ length: 8 }, () => answer("ann", 3)));

        expect(answers.filter((one) => typeof one === "object" && one.coins === REWARD)).toHaveLength(1);
        for (const one of answers) expect(one).toMatchObject({ balance: 50 + REWARD });
        expect(await ledger()).toEqual([{ user_id: "ann", ref: `puzzle:${TODAY}`, delta: REWARD }]);
        expect(await storage.getBalance("ann")).toBe(50 + REWARD);
      });

      it("all three answered at the same moment, in any order, pay once too", async () => {
        await puzzles.add(stock(1, 3), 1, 1);
        await puzzles.day(TODAY);
        await warmUp();
        const answers = await Promise.all([3, 1, 2].map((nth) => answer("ann", nth)));
        expect(answers.map((one) => (typeof one === "object" ? one.coins : one)).sort()).toEqual([0, 0, REWARD]);
        expect(await ledger()).toHaveLength(1);
      });

      it("right or wrong, all three pay the same, and each day and account by itself", async () => {
        await puzzles.add(stock(1, 6), 1, 1);
        await solve("ann", 0, 0);
        await solve("bob", 0, 3);
        await solve("ann", 1, 1);
        expect(await ledger()).toEqual([
          { user_id: "ann", ref: `puzzle:${TODAY}`, delta: REWARD },
          { user_id: "bob", ref: `puzzle:${TODAY}`, delta: REWARD },
          { user_id: "ann", ref: `puzzle:${dayOf(1)}`, delta: REWARD }
        ]);
      });

      it("the first answer holds, whatever is sent after it, also when its day is over by then", async () => {
        await puzzles.add(stock(1, 3), 1, 1);
        await puzzles.day(TODAY);
        await answer("ann", 1, { choice: 2 });
        for (const choice of [BEST, 0, 99]) expect(await answer("ann", 1, { choice })).toEqual({ coins: 0, balance: 0 });
        expect(await answer("ann", 1, { now: at(1) })).toEqual({ coins: 0, balance: 0 });
        expect(await puzzles.choices("ann", TODAY)).toEqual(new Map([[1, 2]]));
        expect(await puzzles.totals("ann")).toEqual({ answered: 1, right: 0, bestRun: 0 });
      });

      it("each answer is held against its own puzzle, and the last one pays, whichever it is", async () => {
        await puzzles.add([2, 0, 1].map((best, n) => ({ puzzle: somePuzzle(n + 1, best), practice: false })), 1, 1);
        await puzzles.day(TODAY);
        expect(await answer("ann", 3, { choice: 1 })).toEqual({ coins: 0, balance: 0 });
        expect(await puzzles.totals("ann")).toEqual({ answered: 1, right: 1, bestRun: 0 });
        expect(await answer("ann", 1, { choice: 0 })).toEqual({ coins: 0, balance: 0 });
        expect(await puzzles.totals("ann")).toEqual({ answered: 2, right: 1, bestRun: 0 });
        expect(await answer("ann", 2, { choice: 0 })).toEqual({ coins: REWARD, balance: REWARD });
        expect(await puzzles.totals("ann")).toEqual({ answered: 3, right: 2, bestRun: 0 });
      });

      it("only today's puzzles are answered, and only with a move they have", async () => {
        const midnight = utcDayStart(at(1));
        expect(await answer("ann", 1)).toBe("no_puzzle");
        await puzzles.add(stock(1, 6), 1, 1);
        await puzzles.day(TODAY);
        expect(await answer("ann", 1, { choice: 3 })).toBe("no_move");
        expect(await answer("ann", 1, { now: midnight })).toBe("day_over");
        expect(await answer("ann", 1, { days: 1, now: midnight - 1 })).toBe("day_over");
        expect(await answer("nobody", 1)).toBe("gone");
        expect(await rowsIn("puzzle_answers")).toBe(0);
        expect(await answer("ann", 1, { choice: 2, now: midnight - 1 })).toEqual({ coins: 0, balance: 0 });
      });

      it("a day has three, the same for everybody, in the order they were added", async () => {
        await puzzles.add(stock(9, 2), 1, 1);
        await puzzles.add(stock(1, 5), 1, 1);
        const [first, again] = [await puzzles.day(TODAY), await puzzles.day(TODAY)];
        expect(first).toEqual([somePuzzle(9), somePuzzle(10), somePuzzle(1)]);
        expect(again).toEqual(first);
        expect([await shownOn(1), await shownOn(0)]).toEqual([[2, 3, 4], [9, 10, 1]]);
      });

      it("a day asked for many times at the same moment is drawn once, also while the stock grows", async () => {
        await puzzles.add(stock(100, 3), 1, 1);
        await puzzles.day(TODAY);
        await warmUp();
        for (let days = 1; days <= 10; days += 1) {
          const [, ...drawn] = await Promise.all([puzzles.add(stock(100 + 3 * days, 3), 1, 1), ...Array.from({ length: 6 }, () => shownOn(days))]);
          expect(new Set(drawn.map(String)).size, `day ${days}`).toBe(1);
          expect(await shownOn(days)).toEqual(drawn[0]);
        }
        expect(await rowsIn("puzzle_days")).toBe(33);
      });

      it("a stock that never held three for the days has none to show", async () => {
        expect(await puzzles.day(TODAY)).toEqual([]);
        await puzzles.add([...stock(1, 2), ...stock(50, 9, true)], 1, 1);
        expect(await puzzles.day(TODAY)).toEqual([]);
        expect(await rowsIn("puzzle_days")).toBe(0);
        await puzzles.add(stock(3, 1), 1, 1);
        expect(await shownOn(0)).toEqual([1, 2, 3]);
      });

      it("one that has run out shows the oldest day again, then the one after it, until new ones come", async () => {
        await puzzles.add(stock(1, 8), 1, 1);
        // A day nobody asked for has taken nothing.
        const days = [0, 1, 3, 4, 5, 6];
        const shown = [];
        for (const day of days) shown.push(await shownOn(day));
        expect(shown).toEqual([[1, 2, 3], [4, 5, 6], [1, 2, 3], [4, 5, 6], [1, 2, 3], [4, 5, 6]]);
        await puzzles.add(stock(9, 1), 1, 1);
        expect([await shownOn(7), await shownOn(8)]).toEqual([[7, 8, 9], [1, 2, 3]]);
      });

      it("says until which day there are three new ones, today's among them, whether or not today was drawn", async () => {
        await puzzles.add([...stock(50, 9, true), ...stock(1, 11)], 1, 1);
        expect(await puzzles.lasts(TODAY)).toEqual({ until: dayOf(2), daysLeft: 2 });
        await puzzles.day(TODAY);
        expect(await puzzles.lasts(TODAY)).toEqual({ until: dayOf(2), daysLeft: 2 });
        // Nobody came for two days, and those days have taken nothing.
        expect(await puzzles.lasts(dayOf(3))).toEqual({ until: dayOf(4), daysLeft: 1 });
        await puzzles.day(dayOf(3));
        await puzzles.day(dayOf(4));
        expect(await puzzles.lasts(dayOf(4))).toEqual({ until: dayOf(4), daysLeft: 0 });
      });

      it("one that has run out says which day was the last with new ones, until more are brought", async () => {
        expect(await puzzles.lasts(TODAY)).toEqual({ until: null, daysLeft: 0 });
        await puzzles.add(stock(1, 2), 1, 1);
        expect(await puzzles.lasts(TODAY)).toEqual({ until: null, daysLeft: 0 });
        await puzzles.add(stock(3, 4), 1, 1);
        for (const days of [0, 1, 2, 3]) await puzzles.day(dayOf(days));
        expect(await puzzles.lasts(dayOf(3))).toEqual({ until: dayOf(1), daysLeft: 0 });
        expect(await puzzles.lasts(dayOf(9))).toEqual({ until: dayOf(1), daysLeft: 0 });
        // Today shows old ones already: the new ones begin tomorrow.
        await puzzles.add(stock(7, 3), 1, 1);
        expect(await puzzles.lasts(dayOf(3))).toEqual({ until: dayOf(4), daysLeft: 1 });
      });

      it("a puzzle that comes again is answered and paid anew", async () => {
        await puzzles.add(stock(1, 3), 1, 1);
        await solve("ann", 0, 0);
        await solve("ann", 366, 3);
        expect(await ledger()).toHaveLength(2);
        expect(await puzzles.totals("ann")).toEqual({ answered: 6, right: 3, bestRun: 1 });
        expect(await puzzles.foundBy([somePuzzle(1).id])).toEqual(new Map([[somePuzzle(1).id, { answered: 2, right: 1 }]]));
      });

      it("the same puzzle added again adds nothing and changes nothing, also from two at the same moment", async () => {
        expect(await puzzles.add(stock(1, 3), 1, 1)).toBe(3);
        expect(await puzzles.add([...stock(1, 3, true), ...stock(4, 1)], 2, 2)).toBe(1);
        await warmUp();
        const added = await Promise.all([1, 2, 3].map(() => puzzles.add(stock(10, 20), 1, 3)));
        expect(added.sort((a, b) => a - b)).toEqual([0, 0, 20]);
        expect(await query("SELECT engine, practice FROM puzzles WHERE place <= 3 ORDER BY place")).toEqual(Array(3).fill({ engine: 1, practice: 0 }));
        expect(await rowsIn("puzzles")).toBe(24);
      });

      it("for practice there are those kept for it and those of past days, never one of today, of tomorrow or not shown yet", async () => {
        await puzzles.add([...stock(20, 2, true).reverse(), ...stock(1, 12)], 1, 1);
        const practised = async (days: number) => {
          const ids: number[] = [];
          for (let after: string | null = null; ids.length < 30; after = somePuzzle(ids.at(-1)!).id) {
            const next = await puzzles.nextToPractise(after, dayOf(days));
            if (next === undefined || idsOf([next])[0] === ids[0]) break;
            ids.push(...idsOf([next]));
          }
          return ids;
        };
        // On the first day there is no past yet.
        await puzzles.day(dayOf(0));
        expect(await practised(0)).toEqual([20, 21]);
        await puzzles.day(dayOf(1));
        await puzzles.day(dayOf(2));
        expect(await practised(2)).toEqual([1, 2, 3, 4, 5, 6, 20, 21]);
        // Today and tomorrow have none that are new: they are the two oldest days.
        await puzzles.day(dayOf(3));
        await puzzles.day(dayOf(4));
        expect(await practised(4)).toEqual([7, 8, 9, 10, 11, 12, 20, 21]);
        // After the last one comes the first.
        expect(await puzzles.nextToPractise(somePuzzle(21).id, dayOf(4))).toEqual(somePuzzle(7));

        const find = async (n: number, days: number) => (await puzzles.findToPractise(somePuzzle(n).id, dayOf(days))) !== undefined;
        expect(await puzzles.findToPractise(somePuzzle(7).id, dayOf(4))).toEqual(somePuzzle(7));
        expect([await find(20, 4), await find(1, 4), await find(4, 4), await find(99, 4)]).toEqual([true, false, false, false]);
      });

      it("one of a day that nobody has asked for yet is not given for practice before it", async () => {
        await puzzles.add(stock(1, 6), 1, 1);
        await puzzles.day(dayOf(0));
        await puzzles.day(dayOf(1));
        // The third day begins with somebody who practises.
        expect(await puzzles.nextToPractise(null, dayOf(2))).toBeUndefined();
        expect(await shownOn(2)).toEqual([1, 2, 3]);
      });

      it("counts what an account has answered, and its longest run of days with all three right, over the end of a month", async () => {
        await puzzles.add(stock(1, 30), 1, 1);
        expect(await puzzles.totals("ann")).toEqual({ answered: 0, right: 0, bestRun: 0 });
        // The third day has two right, the seventh is left out; the first is January 30.
        for (const [days, right] of [[0, 3], [1, 3], [2, 2], [3, 3], [4, 3], [5, 3], [7, 3]] as const) await solve("ann", days, right);
        await solve("bob", 0, 1);
        expect(await puzzles.totals("ann")).toEqual({ answered: 21, right: 20, bestRun: 3 });
        expect(await puzzles.totals("bob")).toEqual({ answered: 3, right: 1, bestRun: 0 });
      });

      it("says of each puzzle how many have answered it and how many found the best move", async () => {
        await puzzles.add(stock(1, 6), 1, 1);
        await solve("ann", 0, 2);
        await solve("bob", 0, 1);
        const ids = [1, 2, 3, 4].map((n) => somePuzzle(n).id);
        const found = await puzzles.foundBy(ids);
        expect(ids.map((id) => found.get(id))).toEqual([{ answered: 2, right: 2 }, { answered: 2, right: 1 }, { answered: 2, right: 0 }, { answered: 0, right: 0 }]);
        expect(await puzzles.foundBy([])).toEqual(new Map());
      });

      it("the answers go with an account that is deleted; the days and the others' answers stay", async () => {
        await puzzles.add(stock(1, 3), 1, 1);
        for (const id of ["ann", "bob"]) await solve(id, 0);
        expect(await storage.hardDeleteUser("ann")).toBe("deleted");
        expect(await query("SELECT user_id, nth FROM puzzle_answers ORDER BY nth")).toEqual([1, 2, 3].map((nth) => ({ user_id: "bob", nth })));
        expect(await shownOn(0)).toEqual([1, 2, 3]);
      });

      it("answered at once with the deletion of the account: nobody waits in a circle, and nothing of it stays", async () => {
        await puzzles.add(stock(1, 3), 1, 1);
        await puzzles.day(TODAY);
        await warmUp();
        for (let round = 0; round < 10; round += 1) {
          const dan = `dan-${round}`;
          await storage.createUser(makeUser({ id: dan, username: dan, usernameNorm: dan }));
          await answer(dan, 1);
          const [two, three, deleted] = await Promise.all([answer(dan, 2), answer(dan, 3), storage.hardDeleteUser(dan)]);
          expect(deleted).toBe("deleted");
          for (const one of [two, three]) expect(one === "gone" || typeof one === "object", String(one)).toBe(true);
          expect([await rowsIn("puzzle_answers"), await ledger()]).toEqual([0, []]);
        }
      });
    });

    describe("letters between two accounts", () => {
      const DAY = 24 * 60 * 60_000;
      const NOW = 1_800_000_000_000;
      let letters: LetterStore;

      const join = (id: string) => storage.createUser(makeUser({ id, username: id.toUpperCase(), usernameNorm: id }));

      beforeEach(async () => {
        letters = new LetterStore(storage);
        for (const id of ["ann", "bob", "cat"]) await join(id);
      });

      /** Between friends and team mates; a stranger's is written with `ask`. */
      const write = (from: string, to: string, text: string, { at = NOW, sentId = text, as = "open" }: Partial<Pick<NewLetter, "as" | "sentId">> & { readonly at?: number } = {}) =>
        letters.write({ from, to, as, sentId, text }, at);
      const ask = (from: string, to: string, text: string, at = NOW) => write(from, to, text, { at, as: "request" });
      const written = async (answer: ReturnType<typeof write>): Promise<Written> => {
        const letter = await answer;
        if (typeof letter === "string") throw new Error(`It was not written: ${letter}`);
        return letter;
      };
      /** The talk of two who may write to each other, with these letters in it, by turns. */
      const talk = async (one: string, other: string, texts: readonly string[], at = NOW) => {
        let threadId = "";
        for (const [n, text] of texts.entries()) ({ id: threadId } = (await written(n % 2 === 0 ? write(one, other, text, { at }) : write(other, one, text, { at }))).thread);
        return threadId;
      };
      const read = async (userId: string, threadId: string, { before = null as number | null, limit = 100, at = NOW } = {}) =>
        (await letters.read({ userId, threadId }, { before, limit }, at))?.map(({ seq, mine, text }) => `${seq} ${mine ? "me" : "them"}: ${text}`);
      /** The list of an account, as "with whom, state, unread". */
      const list = async (userId: string, at = NOW) => (await letters.list(userId, at)).map((row) => `${row.with.name} ${row.state} ${row.unread}`);
      const block = (userId: string, blockedId: string) => query(`INSERT INTO user_blocks (user_id, blocked_id, created_at) VALUES ('${userId}', '${blockedId}', 1)`);
      const rowsIn = async (table: string) => (await query(`SELECT 1 AS row FROM ${table}`)).length;
      /** Opens the database's connections: calls that wait for one of their own come one after another. */
      const warmUp = () => Promise.all(Array.from({ length: 8 }, () => letters.list("ann", NOW)));

      it("two strangers who write their first letter at the same moment have one talk with both letters in it, and it is open", async () => {
        await warmUp();
        for (let round = 0; round < 10; round += 1) {
          const [one, other] = [`one-${round}`, `other-${round}`];
          for (const id of [one, other]) await join(id);
          const both = await Promise.all([written(ask(one, other, "From one")), written(ask(other, one, "From the other"))]);

          expect(both.map(({ letter }) => letter.seq).sort()).toEqual([1, 2]);
          expect(both.map(({ isNew }) => isNew)).toEqual([true, true]);
          const [threadId] = new Set(both.map(({ thread }) => thread.id));
          expect((await read(one, threadId!))!.map((line) => line.slice(2)).sort()).toEqual(["me: From one", "them: From the other"]);
          expect([await list(one), await list(other)]).toEqual([[`${other.toUpperCase()} open 1`], [`${one.toUpperCase()} open 1`]]);
        }
        expect([await rowsIn("letter_threads"), await rowsIn("letters")]).toEqual([10, 20]);
      });

      it("a letter is told to each of the two as they see it, and names people as others are told of them", async () => {
        await storage.setUserAvatar({ userId: "bob", contentType: "image/webp", bytes: new Uint8Array([1]), updatedAt: 7000 });
        const [ann, bob] = [(await storage.getUserById("ann"))!, (await storage.getUserById("bob"))!];
        const first = await written(ask("bob", "ann", "Good game", NOW));
        const id = first.thread.id;
        const last = { at: NOW, mine: true, text: "Good game" };
        expect(first).toEqual({
          isNew: true,
          letter: { seq: 1, ...last },
          thread: { id, with: { u: ann.publicKey, name: "ANN", avatar: ann.avatar }, state: "waits", last, unread: 0, readSeq: 0 },
          other: { userId: "ann", thread: { id, with: { u: bob.publicKey, name: "BOB", avatar: `custom:${bob.publicKey}:7000` }, state: "asks", last: { ...last, mine: false }, unread: 1, readSeq: 0 } }
        });
        expect([await letters.list("bob", NOW), await letters.list("ann", NOW), await list("cat")]).toEqual([[first.thread], [first.other.thread], []]);
      });

      it("a stranger's second letter waits for the answer, also one of two at the same moment; the first one sent again is not a second", async () => {
        const answers = await Promise.all(["one", "two", "three"].map((text) => ask("ann", "bob", text)));
        expect(answers.filter((answer) => answer === "waits")).toHaveLength(2);
        const { letter } = answers.find((answer) => typeof answer === "object") as Written;
        expect(await ask("ann", "bob", "Hello?")).toBe("waits");
        expect(await ask("ann", "bob", letter.text, NOW + 1)).toMatchObject({ isNew: false, letter, thread: { state: "waits" } });
        expect([await list("bob"), await rowsIn("letters")]).toEqual([["ANN asks 1"], 1]);
        // Another stranger is another talk.
        expect(await ask("ann", "cat", "Hello")).toMatchObject({ isNew: true, letter: { seq: 1 } });
      });

      it("who may write without asking opens the talk with it, also one that waited or was declined", async () => {
        expect(await write("ann", "bob", "Hello")).toMatchObject({ thread: { state: "open" }, other: { thread: { state: "open" } } });
        for (const declined of [false, true]) {
          const { thread } = await written(ask("cat", declined ? "ann" : "bob", "Hello"));
          const to = declined ? "ann" : "bob";
          if (declined) await letters.answer({ userId: to, threadId: thread.id }, false, NOW);
          // They have become friends meanwhile.
          expect(await write("cat", to, "Hello, friend")).toMatchObject({ letter: { seq: 2 }, thread: { state: "open" }, other: { thread: { state: "open", unread: 2 } } });
        }
      });

      it("yes opens a talk for both, and only the one who was asked can say it", async () => {
        const { thread } = await written(ask("ann", "bob", "Hello"));
        const threadId = thread.id;
        // The one who asks learns nothing by it, and an outsider not even that there is a talk.
        expect(await letters.answer({ userId: "ann", threadId }, true, NOW)).toMatchObject({ isNew: false, thread: { state: "waits" } });
        for (const accept of [true, false]) expect(await letters.answer({ userId: "cat", threadId }, accept, NOW)).toBeUndefined();
        expect(await letters.answer({ userId: "bob", threadId: "no talk" }, true, NOW)).toBeUndefined();

        const twice = await Promise.all([1, 2].map(() => letters.answer({ userId: "bob", threadId }, true, NOW)));
        for (const answer of twice) expect(answer).toMatchObject({ thread: { state: "open", unread: 1 }, other: { userId: "ann", thread: { state: "open", unread: 0 } } });
        expect(twice.map((answer) => answer!.isNew).sort()).toEqual([false, true]);
        // An open talk cannot be declined any more.
        expect(await letters.answer({ userId: "bob", threadId }, false, NOW)).toMatchObject({ isNew: false, thread: { state: "open" } });
        expect(await ask("ann", "bob", "And how are you?")).toMatchObject({ isNew: true, letter: { seq: 2 } });
      });

      it("no takes the talk off the list of who said it; who had asked goes on reading that it waits", async () => {
        const { thread } = await written(ask("ann", "bob", "Hello"));
        const reader = { userId: "bob", threadId: thread.id };
        const before = await letters.list("ann", NOW);
        expect(await letters.answer(reader, false, NOW)).toMatchObject({ isNew: true, thread: { state: "gone", unread: 0 }, other: { userId: "ann", thread } });
        expect([await list("bob"), await letters.list("ann", NOW), await ask("ann", "bob", "Hello?")]).toEqual([[], before, "waits"]);
        // A yes from another device comes too late.
        expect(await letters.answer(reader, true, NOW)).toMatchObject({ isNew: false, thread: { state: "gone" } });
        // But whoever said no may still write themself.
        expect(await ask("bob", "ann", "Sorry, hello")).toMatchObject({ letter: { seq: 2 }, thread: { state: "open" }, other: { thread: { state: "open" } } });
        expect([await list("ann"), await list("bob")]).toEqual([["BOB open 1"], ["ANN open 1"]]);
      });

      it("somebody blocked is on the list no more; they themselves see no difference", async () => {
        const threadId = await talk("ann", "bob", ["Hello", "Hi", "Bye"]);
        await ask("cat", "bob", "Hello");
        const [ann, cat] = [await letters.list("ann", NOW), await letters.list("cat", NOW)];
        for (const id of ["ann", "cat"]) await block("bob", id);
        expect([await list("bob"), await letters.list("ann", NOW), await letters.list("cat", NOW)]).toEqual([[], ann, cat]);
        expect(await letters.readUpTo({ userId: "bob", threadId }, 1, NOW)).toMatchObject({ thread: { state: "gone", unread: 0 } });
        await query("DELETE FROM user_blocks");
        expect((await list("bob")).sort()).toEqual(["ANN open 1", "CAT asks 1"]);
      });

      it("a yes to somebody who was blocked just before opens nothing, and who asked is told of nothing", async () => {
        const { thread } = await written(ask("ann", "bob", "Hello"));
        const reader = { userId: "bob", threadId: thread.id };
        await block("bob", "ann");
        expect(await letters.answer(reader, true, NOW)).toMatchObject({ isNew: false, thread: { state: "gone" }, other: { thread: { state: "waits" } } });
        expect(await ask("ann", "bob", "Hello?")).toBe("waits");
        // The block is taken back: the letter still waits for its answer.
        await query("DELETE FROM user_blocks");
        expect(await list("bob")).toEqual(["ANN asks 1"]);
        expect(await letters.answer(reader, true, NOW)).toMatchObject({ isNew: true, thread: { state: "open" } });
      });

      it("everybody an account has a talk with is named, also where the talk is off its own list", async () => {
        await write("ann", "bob", "Hello");
        const { thread } = await written(ask("cat", "ann", "Hello"));
        await letters.answer({ userId: "ann", threadId: thread.id }, false, NOW);
        expect((await Promise.all(["ann", "bob", "cat", "nobody"].map((id) => letters.talksOf(id)))).map((others) => [...others].sort())).toEqual([["bob", "cat"], ["ann"], ["ann"], []]);
      });

      it("a letter sent again, or many times at once, is one; the other's under the same id is another", async () => {
        const answers = await Promise.all([1, 2, 3, 4].map(() => written(write("ann", "bob", "Hello", { sentId: "one" }))));
        const letter = { seq: 1, at: NOW, mine: true, text: "Hello" };
        expect(answers.map((answer) => answer.letter)).toEqual([letter, letter, letter, letter]);
        expect(answers.filter(({ isNew }) => isNew)).toHaveLength(1);
        // The answer was lost: what was written first stays.
        expect(await write("ann", "bob", "Something else", { sentId: "one", at: NOW + 1 })).toMatchObject({ isNew: false, letter });
        expect(await write("bob", "ann", "Hello too", { sentId: "one" })).toMatchObject({ isNew: true, letter: { seq: 2 } });
        expect(await write("ann", "cat", "Hello, Cat", { sentId: "one" })).toMatchObject({ isNew: true, letter: { seq: 1 } });
        expect(await rowsIn("letters")).toBe(3);
      });

      it("letters are read by pages from the newest back, and only by the two", async () => {
        const threadId = await talk("ann", "bob", ["a", "b", "c", "d", "e"]);
        const other = await talk("ann", "cat", ["not Bob's"]);
        expect(await read("bob", threadId, { limit: 2 })).toEqual(["4 me: d", "5 them: e"]);
        expect(await read("bob", threadId, { limit: 2, before: 4 })).toEqual(["2 me: b", "3 them: c"]);
        expect(await read("ann", threadId, { limit: 2, before: 2 })).toEqual(["1 me: a"]);
        expect(await read("ann", threadId, { before: 1 })).toEqual([]);
        expect([await read("cat", threadId), await read("bob", other), await read("nobody", threadId), await read("ann", "no talk")]).toEqual([undefined, undefined, undefined, undefined]);
      });

      it("reading goes forward only, no further than the last letter, and for one of the two alone", async () => {
        const threadId = await talk("ann", "bob", ["a", "b", "c", "d", "e"]);
        const readUpTo = async (userId: string, seq: number) => {
          const answer = await letters.readUpTo({ userId, threadId }, seq, NOW);
          return answer && [answer.isNew, answer.thread.readSeq, answer.thread.unread];
        };
        expect([await list("ann"), await list("bob")]).toEqual([["BOB open 2"], ["ANN open 3"]]);
        expect([await readUpTo("bob", 3), await readUpTo("bob", 3), await readUpTo("bob", 1), await readUpTo("bob", 6)]).toEqual([[true, 3, 1], [false, 3, 1], [false, 3, 1], [false, 3, 1]]);
        expect([await list("ann"), await readUpTo("ann", 2), await readUpTo("ann", 1), await readUpTo("bob", 3)]).toEqual([["BOB open 2"], [true, 2, 1], [false, 2, 1], [false, 3, 1]]);
        expect(await readUpTo("ann", 4)).toEqual([true, 4, 0]);
        expect([await readUpTo("bob", 5), await readUpTo("cat", 5)]).toEqual([[true, 5, 0], undefined]);
        // What one writes oneself is no news.
        await write("bob", "ann", "f");
        expect([await list("ann"), await list("bob")]).toEqual([["BOB open 1"], ["ANN open 0"]]);
      });

      it("the talk with the latest letter comes first", async () => {
        await write("ann", "bob", "1", { at: NOW });
        await write("cat", "ann", "2", { at: NOW + 1 });
        expect(await list("ann", NOW + 1)).toEqual(["CAT open 1", "BOB open 0"]);
        await write("bob", "ann", "3", { at: NOW + 2 });
        expect((await letters.list("ann", NOW + 2)).map((row) => row.last)).toEqual([{ at: NOW + 2, mine: false, text: "3" }, { at: NOW + 1, mine: false, text: "2" }]);
      });

      it("no letter is read after 90 days, and a talk without one begins anew, with what was answered in it", async () => {
        const [old, end] = [NOW + 10 * DAY, NOW + 100 * DAY];
        const threadId = await talk("ann", "bob", ["Long ago"], old);
        await write("ann", "bob", "A moment later", { at: old + 1 });
        const { thread } = await written(ask("cat", "ann", "Hello", old));
        await letters.answer({ userId: "ann", threadId: thread.id }, false, old);

        expect([await read("bob", threadId, { at: end - 1 }), await list("bob", end - 1), await list("cat", end - 1)]).toEqual([["1 them: Long ago", "2 them: A moment later"], ["ANN open 2"], ["ANN waits 0"]]);
        expect([await read("bob", threadId, { at: end }), await list("bob", end), await list("cat", end)]).toEqual([["2 them: A moment later"], ["ANN open 1"], []]);
        const reader = { userId: "cat", threadId: thread.id };
        expect([await letters.read(reader, { before: null, limit: 9 }, end), await letters.readUpTo(reader, 1, end), await letters.answer(reader, true, end)]).toEqual([undefined, undefined, undefined]);

        expect(await ask("cat", "ann", "Hello again", end - 1)).toBe("waits");
        expect(await ask("cat", "ann", "Hello again", end)).toMatchObject({ isNew: true, letter: { seq: 1 }, thread: { state: "waits" }, other: { thread: { state: "asks" } } });
        expect(await write("bob", "ann", "Still here", { at: end })).toMatchObject({ letter: { seq: 3 }, thread: { id: threadId } });
      });

      it("nobody writes to themself, or to and from an account that is gone", async () => {
        expect([await write("ann", "ann", "Hello"), await write("ann", "nobody", "Hello"), await write("nobody", "ann", "Hello")]).toEqual(["yourself", "gone", "gone"]);
        expect([await rowsIn("letter_threads"), await rowsIn("letters")]).toEqual([0, 0]);
      });

      it("the tables themselves take no talk that means nothing", async () => {
        const thread = (values: string) => query(`INSERT INTO letter_threads (id, low_id, high_id, started_by, state, last_at, created_at) VALUES ('t', ${values}, 1, 1)`);
        await expect(thread("'ann', 'ann', 'ann', 'open'")).rejects.toThrow();
        await expect(thread("'ann', 'bob', 'cat', 'open'")).rejects.toThrow();
        await expect(thread("'ann', 'bob', 'ann', 'blocked'")).rejects.toThrow();
        expect(await rowsIn("letter_threads")).toBe(0);
      });

      /** What somebody told the house of a talk, as it is kept. */
      const reports = async () =>
        ((await query("SELECT reporter_id, reported_id, reason, copy, created_at, closed_at FROM letter_reports ORDER BY created_at, reporter_id")) as { readonly copy: unknown; readonly created_at: unknown }[]).map((row) => ({
          ...row,
          copy: typeof row.copy === "string" ? JSON.parse(row.copy) : row.copy,
          created_at: Number(row.created_at)
        }));
      const report = (userId: string, threadId: string, { reason = "rude", at = NOW } = {}) => letters.report({ userId, threadId }, { reason }, at);

      it("a report holds the last letters of the talk with who wrote them, also after they were cleared", async () => {
        const threadId = await talk("ann", "bob", Array.from({ length: 23 }, (_, n) => `letter ${n + 1}`));
        expect(await report("bob", threadId, { reason: "Every day" })).toBe("reported");
        await letters.clearLetters(NOW + 90 * DAY);

        expect([await rowsIn("letters"), await rowsIn("letter_threads")]).toEqual([0, 0]);
        const copied = Array.from({ length: 20 }, (_, n) => ({ by: n % 2 === 0 ? "reporter" : "reported", at: NOW, text: `letter ${n + 4}` }));
        expect(await reports()).toEqual([
          { reporter_id: "bob", reported_id: "ann", reason: "Every day", copy: { names: { reporter: "BOB", reported: "ANN" }, letters: copied }, created_at: NOW, closed_at: null }
        ]);
      });

      it("only the two of a talk report it, each once until that report is closed, and only letters that can still be read are copied", async () => {
        const threadId = await talk("ann", "bob", ["Long ago"]);
        const later = NOW + 90 * DAY;
        await write("bob", "ann", "Hello again", { at: later - 1 });
        const at = later;
        expect([await report("cat", threadId, { at }), await report("ann", "no talk", { at })]).toEqual([undefined, undefined]);
        await warmUp();
        expect((await Promise.all([1, 2, 3].map(() => report("ann", threadId, { at })))).sort()).toEqual(["already", "already", "reported"]);
        // A block does not take the talk out of the reach of a report, and the other one reports for themself.
        await block("bob", "ann");
        expect(await report("bob", threadId, { at: at + 1 })).toBe("reported");
        expect((await reports()).map(({ copy }) => copy.letters)).toEqual([[{ by: "reported", at: later - 1, text: "Hello again" }], [{ by: "reporter", at: later - 1, text: "Hello again" }]]);

        const [annsReport] = await query("SELECT id FROM letter_reports WHERE reporter_id = 'ann'") as { readonly id: string }[];
        expect(await letters.closeReport({ reportId: annsReport!.id, reason: "seen" }, at + 2)).toEqual({ isNew: true });
        expect([await report("ann", threadId, { at: at + 3 }), await report("ann", threadId, { at: at + 3 }), await report("bob", threadId, { at: at + 3 })]).toEqual(["reported", "already", "already"]);
        expect(await report("ann", threadId, { at: later - 1 + 90 * DAY })).toBeUndefined();
        expect(await rowsIn("letter_reports")).toBe(3);
      });

      const met = async (userId: string, at = NOW) => (await letters.metToday(userId, at)).map(({ name }) => name);

      it("everybody at a table has met everybody else there for 24 hours after they last sat together", async () => {
        const bob = (await storage.getUserById("bob"))!;
        await letters.meet(["ann", "bob"], NOW);
        expect(await letters.metToday("ann", NOW)).toEqual([{ userId: "bob", publicKey: bob.publicKey, name: "BOB", avatar: bob.avatar }]);
        // Somebody whose account is gone by now does not stand in the way of the others.
        await letters.meet(["cat", "ann", "nobody", "bob"], NOW + 1000);
        await letters.meet(["cat", "ann"], NOW + 2000);
        // The end of a match that is told late takes nothing back.
        await letters.meet(["ann", "cat"], NOW);
        expect([await met("ann", NOW + 2000), await met("bob", NOW + 2000), await met("cat", NOW + 2000)]).toEqual([["CAT", "BOB"], ["ANN", "CAT"], ["ANN", "BOB"]]);
        expect([await met("ann", NOW + 1000 + DAY - 1), await met("ann", NOW + 1000 + DAY), await met("ann", NOW + 2000 + DAY)]).toEqual([["CAT", "BOB"], ["CAT"], []]);
        for (const alone of [[], ["ann"], ["ann", "ann"]]) await letters.meet(alone, NOW + 3000);
        expect(await rowsIn("table_meetings")).toBe(6);
      });

      it("whom one has blocked is not among those one met; they themselves see no difference", async () => {
        await letters.meet(["ann", "bob", "cat"], NOW);
        await block("ann", "bob");
        expect([await met("ann"), await met("bob")]).toEqual([["CAT"], ["ANN", "CAT"]]);
      });

      it("everybody may write to an account until it chooses otherwise, and the choice changes nothing else of its profile", async () => {
        expect([await letters.lettersFrom("ann"), await letters.lettersFrom("nobody")]).toEqual(["all", undefined]);
        const before = await storage.getProfileOf("ann");
        expect(await letters.setLettersFrom("ann", "friends")).toBe(true);
        expect([await letters.lettersFrom("ann"), await letters.lettersFrom("bob"), await storage.getProfileOf("ann")]).toEqual(["friends", "all", before]);

        await storage.putProfileChoice("ann", { publicStats: false, showcase: [] });
        expect(await letters.lettersFrom("ann")).toBe("friends");
        const chosen = await storage.getProfileOf("ann");
        expect(await letters.setLettersFrom("ann", "none")).toBe(true);
        expect([await letters.lettersFrom("ann"), await storage.getProfileOf("ann")]).toEqual(["none", chosen]);
        expect(await letters.setLettersFrom("nobody", "none")).toBe(false);
      });

      describe("what stands between two accounts", () => {
        const strangers = { blocked: false, lettersFrom: "all", friends: false, sameTeam: false, metToday: false, talk: null };
        const between = (from = "ann", to = "bob", at = NOW) => letters.between(from, to, at);
        /** As it is asked by each of the two. */
        const both = async () => [await between("ann", "bob"), await between("bob", "ann")];

        it("strangers have nothing, and of an account that is gone there is nothing to say", async () => {
          expect(await both()).toEqual([strangers, strangers]);
          expect([await between("ann", "nobody"), await between("nobody", "ann")]).toEqual([undefined, undefined]);
        });

        it("a block of either is one, and nobody else's is", async () => {
          await block("bob", "cat");
          await block("cat", "ann");
          expect(await both()).toEqual([strangers, strangers]);
          await block("bob", "ann");
          expect(await both()).toEqual(Array(2).fill({ ...strangers, blocked: true }));
        });

        it("the choice is that of the one who is written to", async () => {
          await letters.setLettersFrom("bob", "none");
          await letters.setLettersFrom("cat", "friends");
          expect(await both()).toEqual([{ ...strangers, lettersFrom: "none" }, strangers]);
        });

        it("who has only asked is no friend yet", async () => {
          const friends = new FriendStore(storage);
          await friends.ask("bob", "ann", NOW);
          await friends.ask("ann", "cat", NOW);
          await friends.answer("cat", "ann", true, NOW);
          expect(await both()).toEqual([strangers, strangers]);
          await friends.answer("ann", "bob", true, NOW);
          expect(await both()).toEqual(Array(2).fill({ ...strangers, friends: true }));
        });

        it("two in one team are team mates, two in different ones are not", async () => {
          const team = (id: string) =>
            query(`INSERT INTO teams (id, name, name_key, tag, tag_key, crest, leader_id, invite_code, created_at, closed_through) VALUES ('${id}', '${id}', '${id}', '${id}', '${id}', '{}', 'ann', '${id}', 1, '20270101')`);
          for (const id of ["one", "two"]) await team(id);
          await query(`INSERT INTO team_members (user_id, team_id, joined_at) VALUES ('ann', 'one', 1), ('bob', 'two', 1), ('cat', 'one', 1)`);
          expect(await both()).toEqual([strangers, strangers]);
          await query(`UPDATE team_members SET team_id = 'one' WHERE user_id = 'bob'`);
          expect(await both()).toEqual(Array(2).fill({ ...strangers, sameTeam: true }));
        });

        it("a table counts for 24 hours", async () => {
          await letters.meet(["ann", "cat"], NOW);
          expect(await between()).toEqual(strangers);
          await letters.meet(["ann", "bob"], NOW);
          expect(await both()).toEqual(Array(2).fill({ ...strangers, metToday: true }));
          expect([await between("ann", "bob", NOW + DAY - 1), await between("ann", "bob", NOW + DAY)]).toEqual([{ ...strangers, metToday: true }, strangers]);
        });

        it("their talk is told as it is, also when it is off the list of one of them, until its letters are too old", async () => {
          await ask("ann", "cat", "Not Bob's");
          const { thread } = await written(ask("bob", "ann", "Hello"));
          const asTold = (state: string) => [false, true].map((startedByMe) => ({ ...strangers, talk: { id: thread.id, state, startedByMe } }));
          expect(await both()).toEqual(asTold("request"));
          await letters.answer({ userId: "ann", threadId: thread.id }, false, NOW);
          expect([await list("ann"), await both()]).toEqual([["CAT waits 0"], asTold("declined")]);
          await write("ann", "bob", "Hello after all");
          expect(await both()).toEqual(asTold("open"));
          expect([await between("ann", "bob", NOW + 90 * DAY - 1), await between("ann", "bob", NOW + 90 * DAY)]).toEqual([asTold("open")[0], strangers]);
        });
      });

      const ID = expect.any(String) as string;
      const page = (isClosed = false, limit = 9, offset = 0) => letters.listReports({ isClosed, limit, offset });

      it("the house lists the open reports and the closed ones, the newest first and in pages, and only one that is looked at has letters", async () => {
        const [withBob, withCat] = [await talk("ann", "bob", ["Hello", "Go away"]), await talk("cat", "ann", ["Hi"])];
        await report("ann", withBob, { reason: "He is rude" });
        await report("ann", withCat, { at: NOW + 1 });
        const bobs = { id: ID, reporter: { id: "ann", name: "ANN" }, reported: { id: "bob", name: "BOB" }, reason: "He is rude", at: NOW, closedAt: null };
        const all = await page();
        expect(all).toEqual([{ ...bobs, reported: { id: "cat", name: "CAT" }, reason: "rude", at: NOW + 1 }, bobs]);
        expect([await page(false, 1), await page(false, 1, 1), await page(true), await letters.openReports()]).toEqual([all.slice(0, 1), all.slice(1), [], 2]);
        const { id } = all[1]!;
        expect(await letters.findReport(id)).toEqual({ ...bobs, letters: [{ by: "reporter", at: NOW, text: "Hello" }, { by: "reported", at: NOW, text: "Go away" }] });

        expect(await letters.closeReport({ reportId: id, reason: "seen" }, NOW + 2)).toEqual({ isNew: true });
        expect([await page(), await page(true), await letters.openReports()]).toEqual([all.slice(0, 1), [{ ...bobs, closedAt: NOW + 2 }], 1]);
        expect(await letters.findReport("nothing")).toBeUndefined();
      });

      it("a report names people as they are called now, and one whose account is gone as they were called then", async () => {
        await report("ann", await talk("ann", "bob", ["Hello"]));
        await query("UPDATE users SET username = 'Annie' WHERE id = 'ann'");
        await storage.hardDeleteUser("bob");
        const { id } = (await page())[0]!;
        for (const one of [(await page())[0], await letters.findReport(id)]) expect(one).toMatchObject({ reporter: { id: "ann", name: "Annie" }, reported: { id: null, name: "BOB" } });
      });

      it("a report is closed once, also by two at the same moment, with one entry in the audit log and no word of the letters or of the player in it", async () => {
        await report("ann", await talk("ann", "bob", ["My secret"]), { reason: "His secret" });
        const { id } = (await page())[0]!;
        const close = (reason: string, at: number) => letters.closeReport({ reportId: id, reason, ip: "10.0.0.9" }, at);
        await warmUp();
        expect((await Promise.all([close("Warned", NOW + 1), close("Warned", NOW + 1)])).map((one) => one?.isNew).sort()).toEqual([false, true]);
        expect(await close("Banned", NOW + 2)).toEqual({ isNew: false });
        expect([(await page(true))[0]!.closedAt, await letters.closeReport({ reportId: "nothing", reason: "Warned" }, NOW)]).toEqual([NOW + 1, undefined]);
        const log = await query("SELECT action, target_type, target_id, summary, ip FROM admin_audit_log");
        expect(log).toEqual([{ action: "letter_report.close", target_type: "letter_report", target_id: id, summary: "Closed ANN's report of BOB: Warned", ip: "10.0.0.9" }]);
        expect(JSON.stringify(await query("SELECT * FROM admin_audit_log"))).not.toContain("secret");
      });

      it("the sums of an account are numbers of its talks, its own letters, and reports by it and of it", async () => {
        const none = { talks: 0, written: 0, reportsMade: 0, reportsOfIt: 0 };
        expect(await letterSums(storage, "ann")).toEqual(none);
        const threadId = await talk("ann", "bob", ["1", "2", "3"]);
        await talk("cat", "ann", ["Hi"]);
        for (const [n, who] of ["ann", "bob", "ann"].entries()) {
          await report(who, threadId, { at: NOW + n });
          if (n === 0) await letters.closeReport({ reportId: (await page())[0]!.id, reason: "seen" }, NOW);
        }
        expect([await letterSums(storage, "ann"), await letterSums(storage, "bob"), await letterSums(storage, "cat")]).toEqual([
          { talks: 2, written: 2, reportsMade: 2, reportsOfIt: 1 },
          { talks: 1, written: 1, reportsMade: 1, reportsOfIt: 2 },
          { ...none, talks: 1, written: 1 }
        ]);
      });

      it("what is too old is cleared away: letters with the talks they leave empty, meetings, and reports by the day they were closed", async () => {
        const end = NOW + 90 * DAY;
        const goesOn = await talk("ann", "bob", ["Old", "Old too"]);
        await write("ann", "bob", "Younger", { at: NOW + 1 });
        await ask("cat", "ann", "Over");
        await write("bob", "cat", "Young", { at: NOW + 1 });
        for (const at of [NOW, NOW + 1]) await letters.meet(at === NOW ? ["ann", "bob"] : ["bob", "cat"], at);
        const closed = (id: string, closedAt: number | null) =>
          query(`INSERT INTO letter_reports (id, reporter_id, reported_id, reason, copy, created_at, closed_at) VALUES ('${id}', 'ann', 'bob', 'rude', '{}', 1, ${closedAt})`);
        await closed("closed long ago", NOW);
        await closed("closed later", NOW + 1);
        await closed("open", null);
        const kept = async () => [await query("SELECT text FROM letters ORDER BY text"), await rowsIn("letter_threads"), await rowsIn("table_meetings"), await query("SELECT id FROM letter_reports ORDER BY id")];
        const all = await kept();

        const clear = async (day: number) => {
          await letters.clearLetters(NOW + 90 * DAY + day);
          await letters.clearMeetings(NOW + DAY + day);
          await letters.clearReports(NOW + 90 * DAY + day);
        };
        await clear(-1);
        expect(await kept()).toEqual(all);
        // A second time, as after a crash or from another server, there is nothing left to do.
        for (let time = 0; time < 2; time += 1) {
          await clear(0);
          expect(await kept()).toEqual([[{ text: "Young" }, { text: "Younger" }], 2, 2, [{ id: "closed later" }, { id: "open" }]]);
        }
        expect([(await list("bob", end)).sort(), await read("bob", goesOn, { at: end })]).toEqual([["ANN open 1", "CAT open 0"], ["3 them: Younger"]]);
        expect(await write("bob", "ann", "Still here", { at: end })).toMatchObject({ letter: { seq: 4 }, thread: { id: goesOn } });
      });

      it("nobody's letter waits for the end of a clean-up", async () => {
        const numbers = (last: number) => `WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${last})`;
        await query(`${numbers(200)} INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) SELECT 'old-' || i, 'old-' || i, 'old-' || i, 'h', 'avatar-01', 1, 1 FROM n`);
        await query(`${numbers(200)} INSERT INTO letter_threads (id, low_id, high_id, started_by, state, last_seq, last_at, created_at) SELECT 'old-' || i, 'ann', 'old-' || i, 'ann', 'open', 50, ${NOW}, ${NOW} FROM n`);
        await query(`${numbers(10_000)} INSERT INTO letters (thread_id, seq, author_id, text, sent_id, created_at) SELECT 'old-' || (i % 200 + 1), i / 200 + 1, 'ann', 'Old', 's' || i, ${NOW} FROM n`);
        await query(`${numbers(200)} INSERT INTO table_meetings (user_id, other_id, met_at) SELECT 'old-' || a.i, 'old-' || b.i, ${NOW} FROM n a, n b WHERE a.i <> b.i AND b.i <= 50`);
        const end = NOW + 90 * DAY;

        for (const [clear, table] of [[letters.clearLetters, "letters"], [letters.clearMeetings, "table_meetings"]] as const) {
          let isOver = false;
          const clearing = clear.call(letters, end).then(() => void (isOver = true));
          let meanwhile = 0;
          while (!isOver) {
            await written(write("ann", "bob", `${table} ${meanwhile}`, { at: end }));
            meanwhile += 1;
            // As a request comes to the server: not before it has nothing else to do.
            await new Promise((resolve) => setImmediate(resolve));
          }
          await clearing;
          expect(meanwhile, table).toBeGreaterThan(5);
          expect(await rowsIn(`${table} ${table === "letters" ? `WHERE created_at < ${end}` : ""}`)).toBe(0);
        }
      });

      const meet = (one: string, other: string) => letters.meet([one, other], NOW);
      const reportEachOther = (one: string, other: string) =>
        query(`INSERT INTO letter_reports (id, reporter_id, reported_id, reason, copy, created_at) VALUES ('${one}-${other}', '${one}', '${other}', 'rude', '[]', ${NOW}), ('${other}-${one}', '${other}', '${one}', 'rude', '[]', ${NOW})`);

      it("an account that is deleted takes its talks with it, for both, and its meetings; a report stays without its name", async () => {
        await talk("ann", "bob", ["Hello", "Hi"]);
        await talk("cat", "ann", ["Hello"]);
        await talk("bob", "cat", ["Ours stays"]);
        for (const share of [meet, reportEachOther]) {
          await share("ann", "bob");
          await share("bob", "cat");
        }
        expect(await storage.hardDeleteUser("ann")).toBe("deleted");
        expect([await list("bob"), await list("cat")]).toEqual([["CAT open 0"], ["BOB open 1"]]);
        expect(await query("SELECT text FROM letters")).toEqual([{ text: "Ours stays" }]);
        expect(await query("SELECT user_id, other_id FROM table_meetings ORDER BY user_id")).toEqual([{ user_id: "bob", other_id: "cat" }, { user_id: "cat", other_id: "bob" }]);
        expect(await query("SELECT id, reporter_id, reported_id FROM letter_reports ORDER BY id")).toEqual([
          { id: "ann-bob", reporter_id: null, reported_id: "bob" },
          { id: "bob-ann", reporter_id: "bob", reported_id: null },
          { id: "bob-cat", reporter_id: "bob", reported_id: "cat" },
          { id: "cat-bob", reporter_id: "cat", reported_id: "bob" }
        ]);
      });

      it("letters and the deletion of an account at once end with neither the account nor a word of its talks, and each is answered", async () => {
        for (let round = 0; round < 10; round += 1) {
          const dan = `dan-${round}`;
          await join(dan);
          const { thread } = await written(ask("ann", dan, "Hello"));
          const reader = { userId: dan, threadId: thread.id };
          const deeds = [
            write(dan, "ann", "Hi"),
            write("bob", dan, "Hello"),
            write(dan, "bob", "Hello, Bob"),
            letters.answer(reader, true, NOW),
            letters.readUpTo(reader, 1, NOW),
            letters.read(reader, { before: null, limit: 9 }, NOW),
            report("ann", thread.id),
            letters.report(reader, { reason: "rude" }, NOW),
            letters.meet(["cat", dan, "ann"], NOW),
            letters.setLettersFrom(dan, "none"),
            letters.between("ann", dan, NOW)
          ];
          const [deleted, ...ended] = await Promise.allSettled([storage.hardDeleteUser(dan), ...deeds]);
          expect(deleted).toEqual({ status: "fulfilled", value: "deleted" });
          expect(ended.filter(({ status }) => status === "rejected")).toEqual([]);
          expect([await rowsIn("letter_threads"), await rowsIn("letters")]).toEqual([0, 0]);
          expect(await query(`SELECT 1 FROM table_meetings WHERE user_id = '${dan}' OR other_id = '${dan}'`)).toEqual([]);
          await query("DELETE FROM letter_reports");
        }
      });

      it("clean-ups, tables that sit down and the deletion of accounts at once are all done, and take nothing that is young", async () => {
        const old = Array.from({ length: 80 }, (_, n) => `old-${n}`);
        for (const id of old) await join(id);
        await warmUp();
        const end = NOW + 90 * DAY;
        for (let round = 0; round < 12; round += 1) {
          const leaving = [0, 1, 2, 3].map((n) => `dan-${round}-${n}`);
          for (const id of leaving) await join(id);
          // Neither as they lie in the table nor by their age do they stand in the order of their ids.
          const pairs = leaving.flatMap((dan, d) => old.map((id, n) => ({ dan, id, key: `${(n * 37 + d * 11) % 80}-${d}`, age: (n * 23 + d * 7) % 80 }))).sort((one, other) => one.age - other.age);
          const values = (row: (one: (typeof pairs)[number]) => string) => pairs.map(row).join(", ");
          await query(`INSERT INTO letter_threads (id, low_id, high_id, started_by, state, last_seq, last_at, created_at) VALUES ${values(({ dan, id, key }) => `('${key}', '${dan}', '${id}', '${dan}', 'open', 2, ${NOW}, 1)`)}`);
          for (const seq of [1, 2]) await query(`INSERT INTO letters (thread_id, seq, author_id, text, sent_id, created_at) VALUES ${values(({ dan, key, age }) => `('${key}', ${seq}, '${dan}', 'Old', '${seq}', ${NOW - age})`)}`);
          await query(`INSERT INTO table_meetings (user_id, other_id, met_at) VALUES ${values(({ dan, id, age }) => `('${id}', '${dan}', ${NOW - age}), ('${dan}', '${id}', ${NOW - age})`)}`);
          await query(`INSERT INTO letter_reports (id, reporter_id, reported_id, reason, copy, created_at, closed_at) VALUES ${values(({ dan, id, key }) => `('${key}', '${dan}', '${id}', 'rude', '{}', 1, ${NOW})`)}`);

          // The twenty sat at a table long ago as well, the round before.
          await query(`UPDATE table_meetings SET met_at = ${NOW - 1000} WHERE met_at > ${NOW}`);

          // The deletion of an account comes to these rows after some others: a clean-up that begins at once is over by then.
          const later = () => new Promise((resolve) => setTimeout(resolve, 2 * round));
          const ended = await Promise.allSettled([
            ...leaving.map((id) => storage.hardDeleteUser(id)),
            later().then(() => letters.clearLetters(end)),
            later().then(() => letters.clearMeetings(NOW + DAY)),
            later().then(() => letters.clearReports(end)),
            later().then(() => letters.meet(old.slice(0, 20), NOW + 1)),
            letters.meet([...leaving, ...old.slice(0, 20)], NOW + 1),
            letters.meet([...old.slice(0, 20), ...leaving].reverse(), NOW + 1)
          ]);
          expect(ended.filter(({ status }) => status === "rejected")).toEqual([]);
          expect([await rowsIn("letter_threads"), await rowsIn("letters")]).toEqual([0, 0]);
          // The twenty have met each other a moment ago; whom they had met before is gone with the account.
          expect([await rowsIn("table_meetings"), await rowsIn(`table_meetings WHERE met_at <= ${NOW}`)]).toEqual([380, 0]);
          expect(await rowsIn("letter_reports")).toBe(0);
        }
      }, 60_000);

      // SQLite has one writer: nobody waits for a row there.
      if (!label.startsWith("Sqlite")) it("two who sit down again while a clean-up waits for their old meeting have met", async () => {
        await letters.meet(["ann", "bob", "cat"], NOW);
        await query("BEGIN");
        await query(`UPDATE table_meetings SET met_at = ${NOW + DAY} WHERE user_id IN ('ann', 'bob') AND other_id IN ('ann', 'bob')`);
        const clearing = letters.clearMeetings(NOW + DAY);
        await vi.waitFor(async () => {
          // Within a transaction the list would stay as it was first read.
          await query("SELECT pg_stat_clear_snapshot()");
          expect(await query("SELECT 1 FROM pg_stat_activity WHERE pg_backend_pid() = ANY (pg_blocking_pids(pid))")).toHaveLength(1);
        }, 20_000);
        await query("COMMIT");
        await clearing;
        expect([await met("ann", NOW + DAY), await met("bob", NOW + DAY), await rowsIn("table_meetings")]).toEqual([["BOB"], ["ANN"], 2]);
      });

      it("a report of somebody who is just being deleted is made or finds no talk", async () => {
        for (let round = 0; round < 12; round += 1) {
          const dan = `dan-${round}`;
          await join(dan);
          const threadId = await talk(dan, "ann", ["Hello"]);
          const made = Array.from({ length: 6 }, (_, n) => new Promise((resolve) => setTimeout(resolve, round + n)).then(() => report("ann", threadId)));
          const [deleted, ...answers] = await Promise.all([storage.hardDeleteUser(dan), ...made]);
          expect(deleted).toBe("deleted");
          for (const answer of answers) expect(["reported", "already", undefined]).toContain(answer);
        }
      });

      it("two who met, or reported each other, can be deleted at once", async () => {
        // Each by itself: what comes first makes the two wait for each other, and hides what the second does.
        for (const [kind, share] of [["met", meet], ["reported", reportEachOther]] as const) {
          for (let round = 0; round < 20; round += 1) {
            const pair = [`dan-${kind}-${round}`, `eve-${kind}-${round}`] as const;
            for (const id of pair) await join(id);
            await share(...pair);
            expect(await Promise.all(pair.map((id) => storage.hardDeleteUser(id))), kind).toEqual(["deleted", "deleted"]);
          }
        }
        expect(await rowsIn("table_meetings")).toBe(0);
        expect(await query("SELECT id FROM letter_reports WHERE reporter_id IS NOT NULL OR reported_id IS NOT NULL")).toEqual([]);
      });
    });

    describe("the public key of an account", () => {
      const picture = { contentType: "image/webp", bytes: new Uint8Array([1, 2, 3]), updatedAt: 4242 };
      /** The account as the release before this one makes it: it does not know the column. */
      const madeByTheReleaseBefore = (id: string) =>
        query(
          `INSERT INTO users (id, username, username_norm, email, email_norm, password_hash, avatar, created_at, updated_at)
           VALUES ('${id}', '${id}', '${id}', '${id}@x.co', '${id}@x.co', 'h', 'avatar-01', 1, 1)`
        );

      it("is there from the start, the same however the account is found, and each has its own", async () => {
        await storage.createUser(makeUser({ email: "R@x.co", emailNorm: "r@x.co" }));
        await storage.createUser(makeUser({ id: "user-2", username: "Two", usernameNorm: "two" }));

        const key = (await storage.getUserById("user-1"))!.publicKey;
        expect(parsePublicKey(key)).toBe(key);
        expect((await storage.getUserByUsernameNorm("rihards"))!.publicKey).toBe(key);
        expect((await storage.getUserByEmailNorm("r@x.co"))!.publicKey).toBe(key);
        expect((await storage.getUserById("user-2"))!.publicKey).not.toBe(key);
      });

      it("is given at the first read where the release before left none: many readers at once are told one key, which stays", async () => {
        await madeByTheReleaseBefore("old");
        expect(await query("SELECT public_key FROM users")).toEqual([{ public_key: null }]);

        const read = await Promise.all([
          ...Array.from({ length: 8 }, () => storage.getUserById("old")),
          storage.getUserByUsernameNorm("old"),
          storage.getUserByEmailNorm("old@x.co")
        ]);
        const told = new Set(read.map((user) => user!.publicKey));
        expect(told.size).toBe(1);
        const [key] = told;
        expect(parsePublicKey(key)).toBe(key);
        expect((await storage.getUserById("old"))!.publicKey).toBe(key);
      });

      it("names an uploaded picture on the leaderboard, for an account without a key too", async () => {
        await madeByTheReleaseBefore("old");
        await storage.recordUserMatchOutcome("m1", "old", "win", 1);
        await storage.setUserAvatar({ userId: "old", ...picture });

        const [first] = await storage.getLeaderboard(10, 1);
        const mine = await storage.getUserRank("old", 1);
        const { publicKey } = (await storage.getUserById("old"))!;
        expect(first!.avatar).toBe(`custom:${publicKey}:4242`);
        expect(mine!.avatar).toBe(first!.avatar);
      });

      it("finds the picture as the account's id does, until the account is deleted", async () => {
        await storage.createUser(makeUser());
        await storage.createUser(makeUser({ id: "user-2", username: "Two", usernameNorm: "two" }));
        const { publicKey } = (await storage.getUserById("user-1"))!;
        expect(await storage.findAvatarPicture(publicKey)).toBeUndefined();

        await storage.setUserAvatar({ userId: "user-1", ...picture });
        const byKey = await storage.findAvatarPicture(publicKey);
        expect(byKey).toEqual({ contentType: picture.contentType, bytes: picture.bytes });
        expect(await storage.findAvatarPicture("user-1")).toEqual(byKey);
        expect(await storage.findAvatarPicture("user-2")).toBeUndefined();
        expect(await storage.findAvatarPicture("nobody")).toBeUndefined();

        await storage.hardDeleteUser("user-1");
        expect(await storage.findAvatarPicture(publicKey)).toBeUndefined();
        expect(await storage.findAvatarPicture("user-1")).toBeUndefined();
        expect(await query(`SELECT id FROM users WHERE public_key = '${publicKey}'`)).toEqual([]);
      });

      it("keeps small copies of the picture there is, not of one since replaced", async () => {
        await storage.createUser(makeUser());
        const copies = { 48: new Uint8Array([48]), 96: new Uint8Array([96]) };
        const first = { userId: "user-1", ...picture };
        const second = { ...first, bytes: new Uint8Array([2]), updatedAt: picture.updatedAt + 1 };
        expect(await storage.findSmallAvatar("user-1", 48)).toBeUndefined();
        await storage.setUserAvatar(first);
        expect(await storage.findSmallAvatar("user-1", 48)).toEqual({ kind: "missing", source: first });

        await storage.keepSmallAvatars(first, copies);
        expect(await storage.findSmallAvatar("user-1", 48)).toEqual({ kind: "kept", bytes: copies[48] });
        expect(await storage.findSmallAvatar("user-1", 96)).toEqual({ kind: "kept", bytes: copies[96] });

        await storage.setUserAvatar(second);
        expect(await storage.findSmallAvatar("user-1", 96)).toEqual({ kind: "missing", source: second });
        // Made of the first by a request that was still at it when the second came.
        await storage.keepSmallAvatars(first, copies);
        expect(await storage.findSmallAvatar("user-1", 96)).toEqual({ kind: "missing", source: second });
      });
    });

    describe("chat blocked words (Phase 3.2)", () => {
      it("adds (idempotently), lists sorted, and removes blocked words", async () => {
        await storage.addBlockedWord("zeta", 100);
        await storage.addBlockedWord("alpha", 200);
        await storage.addBlockedWord("alpha", 300); // idempotents (PK)
        expect(await storage.listBlockedWords()).toEqual(["alpha", "zeta"]);
        await storage.removeBlockedWord("alpha");
        expect(await storage.listBlockedWords()).toEqual(["zeta"]);
      });
    });

    describe("admin store (sessions, OTP, audit, login attempts)", () => {
      it("creates, resolves, touches and revokes admin sessions", async () => {
        const tokenHash = hex("a");
        await storage.createAdminSession({
          tokenHash, createdAt: 100, lastUsedAt: 100, expiresAt: 1000, ip: "1.2.3.4", userAgent: "UA"
        });
        const got = await storage.getAdminSession(tokenHash);
        expect(got).toMatchObject({ tokenHash, expiresAt: 1000, ip: "1.2.3.4", userAgent: "UA", revokedAt: undefined });

        expect(await storage.touchAdminSession(tokenHash, 500, 2000)).toBe(true);
        expect((await storage.getAdminSession(tokenHash))?.expiresAt).toBe(2000);

        // One that has ended is not prolonged: run out, signed out, or not there at all.
        expect(await storage.touchAdminSession(tokenHash, 2000, 9000)).toBe(false);
        await storage.revokeAdminSession(tokenHash, 600);
        expect(await storage.touchAdminSession(tokenHash, 700, 9000)).toBe(false);
        expect(await storage.touchAdminSession(hex("z"), 700, 9000)).toBe(false);
        expect(await storage.getAdminSession(tokenHash)).toMatchObject({ lastUsedAt: 500, expiresAt: 2000, revokedAt: 600 });

        expect(await storage.getAdminSession(hex("z"))).toBeUndefined();
      });

      it("deletes expired admin sessions only", async () => {
        await storage.createAdminSession({ tokenHash: hex("a"), createdAt: 1, lastUsedAt: 1, expiresAt: 100 });
        await storage.createAdminSession({ tokenHash: hex("b"), createdAt: 1, lastUsedAt: 1, expiresAt: 9999 });
        await storage.deleteExpiredAdminSessions(500);
        expect(await storage.getAdminSession(hex("a"))).toBeUndefined();
        expect(await storage.getAdminSession(hex("b"))).toBeDefined();
      });

      it("consumes a valid OTP exactly once and rejects a wrong/expired/missing code", async () => {
        // Nav aktīva izaicinājuma.
        expect(await storage.consumeAdminLoginCode(hex("a"), 100, 5)).toEqual({ status: "no_code" });

        await storage.createAdminLoginCode({ codeHash: hex("a"), createdAt: 1, expiresAt: 1000, attempts: 0 });
        // Nepareizs kods (tāds pats garums) → invalid (attempts inkrementēts).
        expect(await storage.consumeAdminLoginCode(hex("b"), 100, 5)).toEqual({ status: "invalid" });
        // Pareizs kods → ok (patērēts).
        expect(await storage.consumeAdminLoginCode(hex("a"), 100, 5)).toEqual({ status: "ok" });
        // Atkārtots → jau patērēts → no_code.
        expect(await storage.consumeAdminLoginCode(hex("a"), 100, 5)).toEqual({ status: "no_code" });
      });

      it("locks the challenge after exceeding max attempts", async () => {
        await storage.createAdminLoginCode({ codeHash: hex("a"), createdAt: 1, expiresAt: 1000, attempts: 0 });
        expect(await storage.consumeAdminLoginCode(hex("b"), 10, 2)).toEqual({ status: "invalid" });
        expect(await storage.consumeAdminLoginCode(hex("b"), 10, 2)).toEqual({ status: "invalid" });
        // 3. mēģinājums pārsniedz griestus → locked (un izaicinājums invalidēts).
        expect(await storage.consumeAdminLoginCode(hex("b"), 10, 2)).toEqual({ status: "locked" });
        // Pat pareizs kods vairs nestrādā (izaicinājums patērēts).
        expect(await storage.consumeAdminLoginCode(hex("a"), 10, 2)).toEqual({ status: "no_code" });
      });

      it("treats an expired OTP as expired", async () => {
        await storage.createAdminLoginCode({ codeHash: hex("a"), createdAt: 1, expiresAt: 100, attempts: 0 });
        expect(await storage.consumeAdminLoginCode(hex("a"), 200, 5)).toEqual({ status: "expired" });
      });

      it("replaces the active OTP challenge when a new code is created", async () => {
        await storage.createAdminLoginCode({ codeHash: hex("a"), createdAt: 1, expiresAt: 1000, attempts: 0 });
        await storage.createAdminLoginCode({ codeHash: hex("b"), createdAt: 2, expiresAt: 1000, attempts: 0 });
        // Vecais kods vairs nav aktīvs; tikai jaunais der.
        expect(await storage.consumeAdminLoginCode(hex("a"), 100, 5)).toEqual({ status: "invalid" });
        expect(await storage.consumeAdminLoginCode(hex("b"), 100, 5)).toEqual({ status: "ok" });
      });

      it("appends audit entries and lists them newest first with diff round-trip", async () => {
        await storage.appendAdminAudit({
          id: "ev-1", action: "admin.login", summary: "signed in", createdAt: 100, ip: "1.1.1.1"
        });
        await storage.appendAdminAudit({
          id: "ev-2", action: "player.coins.adjust", targetType: "player", targetId: "user-1",
          summary: "+100 coins", diff: { before: 0, after: 100 }, createdAt: 200
        });
        const entries = await storage.listAdminAudit(10, 0);
        expect(entries.map((e) => e.id)).toEqual(["ev-2", "ev-1"]);
        expect(entries[0]).toMatchObject({
          action: "player.coins.adjust", targetType: "player", targetId: "user-1", diff: { before: 0, after: 100 }
        });
        expect(entries[1]).toMatchObject({ action: "admin.login", diff: undefined });
        // Lapošana: offset izlaiž jaunāko.
        expect((await storage.listAdminAudit(10, 1)).map((e) => e.id)).toEqual(["ev-1"]);
      });

      it("names the player an audit entry is about, while the account exists", async () => {
        expect(await storage.createUser(makeUser())).toBe("created");
        const about = { action: "x", summary: "x", targetId: "user-1" } as const;
        await storage.appendAdminAudit({ ...about, id: "ev-1", targetType: "player", createdAt: 100 });
        await storage.appendAdminAudit({ ...about, id: "ev-2", targetType: "cup", createdAt: 200 });
        await storage.appendAdminAudit({ ...about, id: "ev-3", targetType: "player", targetId: "gone", createdAt: 300 });
        const player = await storage.getUserById("user-1");
        expect((await storage.listAdminAudit(10, 0)).map((e) => [e.id, e.targetName])).toEqual([["ev-3", undefined], ["ev-2", undefined], ["ev-1", player!.username]]);
      });

      it("records player login attempts (success + failure, with and without a userId)", async () => {
        expect(await storage.createUser(makeUser())).toBe("created");
        await storage.appendLoginAttempt({
          id: "la-1", userId: "user-1", usernameTried: "Rihards", ip: "1.2.3.4",
          userAgent: "Mozilla/5.0", source: "password", success: true, createdAt: 100
        });
        // Neveiksme bez userId (nezināms lietotājs) — nedrīkst mest (FK SET NULL atļauj NULL).
        await storage.appendLoginAttempt({
          id: "la-2", usernameTried: "ghost", ip: "5.6.7.8", source: "password", success: false, createdAt: 200
        });
        // Idempotents pēc id (atkārtots netiek dublēts un nemet).
        await storage.appendLoginAttempt({
          id: "la-2", usernameTried: "ghost", source: "password", success: false, createdAt: 999
        });
      });

      it("searches players by id / display name / email and sorts by last successful login", async () => {
        expect(await storage.createUser(makeUser({ id: "u-alice", username: "Alice", usernameNorm: "alice", email: "alice@example.com", emailNorm: "alice@example.com", createdAt: 10 }))).toBe("created");
        expect(await storage.createUser(makeUser({ id: "u-bob", username: "Bob", usernameNorm: "bob", email: "bob@test.lv", emailNorm: "bob@test.lv", createdAt: 20 }))).toBe("created");
        expect(await storage.createUser(makeUser({ id: "u-carol", username: "Carol", usernameNorm: "carol", createdAt: 30 }))).toBe("created");
        // Last successful logins: bob @300 (newest), alice @100; carol never.
        await storage.appendLoginAttempt({ id: "a1", userId: "u-alice", usernameTried: "Alice", source: "password", success: true, createdAt: 100 });
        await storage.appendLoginAttempt({ id: "a2", userId: "u-bob", usernameTried: "Bob", source: "password", success: true, createdAt: 300 });
        await storage.appendLoginAttempt({ id: "a3", userId: "u-bob", usernameTried: "Bob", source: "password", success: false, createdAt: 400 });

        // No query → all, sorted by last-login desc (bob, alice), never-logged last (carol).
        const all = await storage.searchPlayers(undefined, 10, 0);
        expect(all.map((p) => p.id)).toEqual(["u-bob", "u-alice", "u-carol"]);
        expect(all.find((p) => p.id === "u-bob")?.lastLoginAt).toBe(300);
        expect(all.find((p) => p.id === "u-carol")?.lastLoginAt).toBeUndefined();

        // Of one player the same time as in the list.
        for (const { id, lastLoginAt } of all) expect(await storage.getPlayerLastLogin(id)).toBe(lastLoginAt);

        // Search by exact id.
        expect((await storage.searchPlayers("u-carol", 10, 0)).map((p) => p.id)).toEqual(["u-carol"]);
        // Search by display name (case-insensitive substring).
        expect((await storage.searchPlayers("ali", 10, 0)).map((p) => p.id)).toEqual(["u-alice"]);
        // Search by email substring.
        expect((await storage.searchPlayers("test.lv", 10, 0)).map((p) => p.id)).toEqual(["u-bob"]);
        // No match → empty.
        expect(await storage.searchPlayers("zzz-nope", 10, 0)).toEqual([]);
      });

      it("returns paginated login history (newest first) and total/failed counts", async () => {
        expect(await storage.createUser(makeUser())).toBe("created");
        await storage.appendLoginAttempt({ id: "h1", userId: "user-1", usernameTried: "Rihards", ip: "1.1.1.1", userAgent: "UA1", source: "password", success: true, createdAt: 100 });
        await storage.appendLoginAttempt({ id: "h2", userId: "user-1", usernameTried: "Rihards", ip: "2.2.2.2", source: "password", success: false, createdAt: 200 });
        await storage.appendLoginAttempt({ id: "h3", userId: "user-1", usernameTried: "Rihards", source: "password", success: false, createdAt: 300 });

        const counts = await storage.countPlayerLoginAttempts("user-1");
        expect(counts).toEqual({ total: 3, failed: 2 });

        const page1 = await storage.getPlayerLoginHistory("user-1", 2, 0);
        expect(page1.map((e) => e.id)).toEqual(["h3", "h2"]); // newest first
        expect(page1[1]).toMatchObject({ id: "h2", ip: "2.2.2.2", success: false });
        const page2 = await storage.getPlayerLoginHistory("user-1", 2, 2);
        expect(page2.map((e) => e.id)).toEqual(["h1"]);
        expect(page2[0]).toMatchObject({ ip: "1.1.1.1", userAgent: "UA1", success: true });

        // No attempts → zeroes / empty.
        expect(await storage.countPlayerLoginAttempts("nobody")).toEqual({ total: 0, failed: 0 });
        expect(await storage.getPlayerLoginHistory("nobody", 10, 0)).toEqual([]);
      });
    });
  });
}
