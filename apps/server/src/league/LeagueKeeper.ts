import { autoChooser, playToEnd } from "@domino-poker/core/multiplayer";
import { league } from "@domino-poker/shared";

import type { JobQueue, Jobs } from "../compute/jobs.js";
import { gameOf, measuredBy, type BotDay, type DayBots, type LeagueDay, type LeagueStore } from "./LeagueStore.js";
import type { LeagueTablesDeps } from "./LeagueTables.js";

export interface LeagueKeeperDeps extends Pick<LeagueTablesDeps, "tell"> {
  readonly store: Pick<LeagueStore, "daysWithoutBots" | "saveBots" | "finishedOn" | "openDay">;
}

type MarkedBot = (typeof league.MARKED_BOTS)[number];

/** What a bot had on a day. */
interface Result {
  readonly groupId: string;
  readonly day: string;
  readonly bot: keyof DayBots;
}

/** The game that a strong bot has yet to play. */
interface BotGame extends Result {
  readonly bot: MarkedBot;
}

/**
 * The bots of each group's day. A day that was opened waits for its three marked bots until the process that computes has
 * played them; the ones that people are measured by come first.
 *
 * Whoever finished before their club bot was ready was told their own points, and what the day brings was not known yet.
 * They are told the same end of the game once more when it is: then the page reads the day again. When the process can not
 * give a bot, the server's own bot plays the day in its place, here and at once.
 */
export class LeagueKeeper implements JobQueue<"strongBot"> {
  readonly kind = "strongBot";
  /** Saved, but those who wait for them are not told yet. */
  private readonly untold = new Set<Result>();

  constructor(private readonly deps: LeagueKeeperDeps) {}

  async next(setAside: ReadonlySet<string>): Promise<{ readonly id: string; readonly given: Jobs["strongBot"]["given"] } | undefined> {
    await this.tellResults();
    const days = await this.deps.store.daysWithoutBots();
    const [first] = days
      .flatMap((day) => missingIn(day).map((bot) => ({ id: idOf({ ...day, bot }), day, bot })))
      .filter(({ id }) => !setAside.has(id))
      // Of the same urgency the first stays the first: the latest day, which people are playing.
      .sort((one, other) => urgency(one.day, one.bot) - urgency(other.day, other.bot));
    return first && { id: first.id, given: { level: first.bot, game: gameOf(first.day) } };
  }

  async save(id: string, points: number): Promise<void> {
    await this.keep(gameWith(id), points);
  }

  async giveUp(id: string): Promise<void> {
    await this.standIn(gameWith(id));
  }

  /** The server's own bot plays the day. It is complete with this, also when the bot that is missing was one that nobody is measured by. */
  async standIn({ groupId, day }: Pick<LeagueDay, "groupId" | "day">): Promise<void> {
    const points = await playedByServer(await this.deps.store.openDay(groupId, day));
    await this.keep({ groupId, day, bot: "server" }, points);
  }

  private async keep(result: Result, points: number): Promise<void> {
    await this.deps.store.saveBots(result.groupId, result.day, { [result.bot]: points });
    this.untold.add(result);
    await this.tellResults();
  }

  /** Read after the result was saved: whoever finishes later finds it by themselves. What can not be read now is told before the next job. */
  private async tellResults(): Promise<void> {
    for (const result of this.untold) {
      const { groupId, day, bot } = result;
      const finished = await this.deps.store.finishedOn(groupId, day);
      // The end of a week and the games of the bots go on side by side: the other one may have told it meanwhile.
      if (!this.untold.delete(result)) continue;
      for (const { userId, level, points, bots } of finished) {
        if (measuredBy(bots, level) === bot) this.deps.tell(userId, { status: "over", day, points });
      }
    }
  }
}

const missingIn = ({ bots }: BotDay): readonly MarkedBot[] => league.MARKED_BOTS.filter((bot) => bots[bot] === undefined);

/** The lowest first: somebody has finished and waits for this bot; somebody will be measured by it; it only stands among the people. */
function urgency({ levels, finishedLevels }: BotDay, bot: MarkedBot): number {
  const measures = (level: number): boolean => league.clubBotOf(level) === bot;
  if (finishedLevels.some(measures)) return 0;
  return levels.some(measures) ? 1 : 2;
}

/** The server's own bot in the person's seat: some milliseconds. */
async function playedByServer(day: LeagueDay): Promise<number> {
  const { coreState } = await playToEnd(gameOf(day), [autoChooser, autoChooser, autoChooser, autoChooser]);
  return coreState.players[0]!.totalScore;
}

/** It stands in the server's log: it holds no seed and no account. */
const idOf = ({ groupId, day, bot }: BotGame): string => `${day}/${bot}/${groupId}`;

function gameWith(id: string): BotGame {
  const [day, bot, groupId] = id.split("/") as [string, MarkedBot, string];
  return { groupId, day, bot };
}
