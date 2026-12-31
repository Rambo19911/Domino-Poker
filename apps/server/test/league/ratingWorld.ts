import { RatingRecorder } from "../../src/league/RatingRecorder.js";
import type { LeagueStore } from "../../src/league/LeagueStore.js";
import { RoomManager } from "../../src/rooms/RoomManager.js";
import { MpStatsRecorder } from "../../src/stats/MpStatsRecorder.js";
import { MatchPersistence } from "../../src/storage/MatchPersistence.js";
import { OutcomeRecorder, type RatedGame } from "../../src/storage/OutcomeRecorder.js";
import { FakeClock } from "../cup/fakeClock.js";
import type { LeagueWorld, Row } from "./leagueWorld.js";

const MINUTE_MS = 60_000;

/** Who sits at a table, from seat 0. `null`: a bot. A name that begins with `guest` has no account. */
export type Table = readonly (string | null)[];

export interface Played {
  readonly matchId: string;
  /** What the server was told of the game; `undefined` when it does not count. */
  readonly told: RatedGame | undefined;
}

/** Somebody's second device is called `device of <account>` too. */
const accountOf = (clientId: string): string => clientId.replaceAll("device of ", "");

/** The rooms of one server, their recorders wired as in `index.ts`. Nobody does anything at a table, so its clock plays every turn. */
export class RoomsServer {
  readonly clock: FakeClock;
  readonly ratings: RatingRecorder;
  private readonly told: RatedGame[] = [];

  constructor(
    private readonly world: LeagueWorld,
    startAt: number,
    store: Pick<LeagueStore, "countGame" | "uncountedGames" | "ratingInGame"> = world.stores[0]
  ) {
    this.clock = new FakeClock(startAt);
    this.ratings = new RatingRecorder({ store, clock: this.clock.now });
  }

  /**
   * A game of one round, played to its end at the moment `endsAt`. `leaves` go before the first turn. With `isCounted: false` the
   * server dies as the game ends: its results are in the database, and nobody has counted it.
   */
  async play(table: Table, { leaves = [], isCounted = true }: { readonly leaves?: readonly string[]; readonly isCounted?: boolean } = {}): Promise<Played> {
    const { storage } = this.world;
    const { now: clock, createScheduler } = this.clock;
    const failed = (context: string, error: unknown): never => {
      throw new Error(context, { cause: error });
    };
    const persistence = new MatchPersistence({ storage, clock, onError: failed });
    const outcomes = new OutcomeRecorder({
      storage,
      clock,
      onError: failed,
      onRatedGame: (game) => {
        this.told.push(game);
        if (isCounted) this.ratings.record(game);
      }
    });
    const stats = new MpStatsRecorder({ store: storage, clock, onError: failed });
    let isOver = false;
    const rooms = new RoomManager({
      clock,
      createTurnScheduler: createScheduler,
      onMatchStarted: (record) => [persistence, outcomes, stats].forEach((recorder) => recorder.matchStarted(record)),
      onMatchEvents: (events) => {
        persistence.events(events);
        stats.recordEvents(events);
      },
      onMatchFinished: (matchId, standings, away) => {
        isOver = true;
        outcomes.gameOver(matchId, standings);
        stats.gameOver(matchId, standings, away);
      },
      onPlayerForfeited: (matchId, corePlayerId) => outcomes.playerForfeited(matchId, corePlayerId),
      onRoomAbandoned: (matchId) => {
        isOver = true;
        outcomes.matchAbandoned(matchId);
        stats.forget(matchId);
      }
    });
    rooms.setUserIdResolver((clientId) => (clientId.startsWith("guest") ? undefined : accountOf(clientId)));
    const device = (who: string): string => (who.startsWith("guest") ? who : `device of ${who}`);
    const { id: matchId } = rooms.createRoom(device(table[0]!), { numberOfRounds: 1 });
    table.forEach((who, seatIndex) => {
      if (seatIndex > 0 && who !== null) rooms.joinRoom(device(who), { roomId: matchId, seatIndex });
    });
    if (table.includes(null)) rooms.fillSeatsWithBots(device(table[0]!));
    rooms.startGame(device(table[0]!));
    for (const who of leaves) rooms.forfeitInGame(device(who));
    if (!isOver) rooms.advanceGame(matchId);
    if (!isOver) this.clock.runUntil(() => isOver);
    await persistence.settled();
    await this.isWritten(matchId, table, leaves);
    return { matchId, told: this.told.find((game) => game.matchId === matchId) };
  }

  /** Until all that the recorders write by themselves is there. */
  private async isWritten(matchId: string, table: Table, leaves: readonly string[]): Promise<void> {
    const people = table.filter((who) => who !== null);
    const accounts = new Set(people.filter((who) => !who.startsWith("guest")).map(accountOf)).size;
    const outcomes = accounts === 4 ? 4 : 0;
    const results = leaves.length === people.length ? 0 : accounts;
    for (;;) {
      const [there] = await this.world.rows(
        `SELECT (SELECT COUNT(*) FROM match_user_outcomes WHERE match_id = $1)::int AS outcomes, (SELECT COUNT(*) FROM player_game_results WHERE id LIKE 'mp:' || $1 || ':%')::int AS results`,
        [matchId]
      );
      if (there!.outcomes === outcomes && there!.results === results) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  /** The round of the recorder that comes `minutes` later. */
  async round(minutes = 1): Promise<void> {
    this.clock.advance(minutes * MINUTE_MS);
    await this.ratings.round();
  }
}

/** What the database keeps of the ratings, by account. */
export async function ratingBooks(world: LeagueWorld): Promise<{ readonly weeks: readonly Row[]; readonly games: readonly Row[] }> {
  return {
    weeks: await world.rows("SELECT user_id, week, before, online, league FROM rating_weeks ORDER BY week, user_id"),
    games: await world.rows("SELECT match_id, user_id, week, delta, rating_before, rating_after FROM rating_games ORDER BY match_id, user_id")
  };
}
