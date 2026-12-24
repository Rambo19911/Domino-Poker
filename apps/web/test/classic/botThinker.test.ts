import { afterEach, describe, expect, it, vi } from "vitest";

import { botMove, type BotAsk } from "../../lib/classic/botMove";
import { createBotThinker, WORKER_TIMEOUT_MS, type BotAnswer, type BotWorkerPort } from "../../lib/classic/botThinker";
import { botTurn, spStep, startSpMatch } from "../../lib/classic/spMatch";
import { humanToPlay, tile } from "./fixtures";

/**
 * The bots think in a Web Worker: the page sends only what the bot's seat sees, its
 * level and its seed, and gets back the move. Without a Worker, or when it breaks,
 * the same move is worked out on the page.
 */

/** AI 1 to play after the player's 5-6: it sees its own two tiles and the line. */
function ask(level: BotAsk["level"] = "hard", seed = "s"): BotAsk {
  const request = botTurn(spStep(humanToPlay(), { type: "tap", tile: tile(5, 6) }))!;
  return { view: request.view, level, seed };
}

/** A stand-in Worker: records what it is sent, and answers when told to. */
class FakeWorker implements BotWorkerPort {
  readonly sent: ({ id: number } & BotAsk)[] = [];
  terminated = false;
  onmessage: ((event: MessageEvent<BotAnswer>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  postMessage(message: unknown): void {
    this.sent.push(message as { id: number } & BotAsk);
  }
  terminate(): void {
    this.terminated = true;
  }
  reply(data: BotAnswer): void {
    this.onmessage?.({ data } as MessageEvent<BotAnswer>);
  }
  /** Answers the last question as the real Worker does. */
  answer(): void {
    const { id, ...asked } = this.sent[this.sent.length - 1]!;
    this.reply({ id, play: botMove(asked) });
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe("botMove", () => {
  it("gives the same move for the same seed, at every level", () => {
    for (const level of ["easy", "normal", "hard"] as const) {
      for (const seed of ["a", "b", "c"]) {
        expect(botMove(ask(level, seed))).toEqual(botMove(ask(level, seed)));
      }
    }
  });

  it("plays only what the engine allows: AI 1's 2-6 at the right", () => {
    expect(botMove(ask("easy"))).toEqual({ tile: tile(2, 6), end: "right" });
  });
});

describe("the bots of All Fives", () => {
  it("think in the same Worker: it is sent the tiles as they were laid, and answers with one of the arms", async () => {
    const worker = new FakeWorker();
    const thinker = createBotThinker(() => worker);
    let match = startSpMatch({ rules: "fives", level: "hard", target: 150, seed: "fives-bots-5" });
    for (let turns = 0; turns < 3; turns++) {
      const request = botTurn(match)!;
      const move = thinker.think({ view: request.view, level: request.level, seed: request.seed });
      expect(Object.keys(worker.sent.at(-1)!.view).sort()).toEqual(["hand", "handCounts", "laid", "passedOn", "plays", "seat"]);
      worker.answer();
      const played = await move;
      expect(request.view.plays).toContainEqual(played);
      match = spStep(match, { type: "bot", turnId: request.turnId, play: played });
    }
    expect(match.game.phase).toMatchObject({ laid: [{ seat: 1 }, { seat: 2 }, { seat: 3 }] });
  });
});

describe("createBotThinker", () => {
  it("asks the Worker with only the bot's view, level and seed, and plays what it answers", async () => {
    const worker = new FakeWorker();
    const thinker = createBotThinker(() => worker);
    expect(thinker.where()).toBe("worker");
    const move = thinker.think(ask());
    expect(worker.sent).toHaveLength(1);
    expect(Object.keys(worker.sent[0]!).sort()).toEqual(["id", "level", "seed", "view"]);
    expect(Object.keys(worker.sent[0]!.view).sort()).toEqual(["hand", "handCounts", "line", "passedOn", "plays", "seat"]);
    worker.answer();
    await expect(move).resolves.toEqual(botMove(ask()));
  });

  it("starts one Worker and keeps it for every move", async () => {
    const workers: FakeWorker[] = [];
    const thinker = createBotThinker(() => {
      workers.push(new FakeWorker());
      return workers[workers.length - 1]!;
    });
    const first = thinker.think(ask("easy", "1"));
    workers[0]!.answer();
    await first;
    const second = thinker.think(ask("easy", "2"));
    workers[0]!.answer();
    await second;
    expect(workers).toHaveLength(1);
    expect(workers[0]!.sent.map((m) => m.id)).toEqual([1, 2]);
  });

  it("works the move out on the page where there is no Worker, as in this test's environment", async () => {
    const thinker = createBotThinker();
    expect(thinker.where()).toBe("page");
    await expect(thinker.think(ask())).resolves.toEqual(botMove(ask()));
  });

  it("works the move out on the page when the Worker cannot start", async () => {
    const thinker = createBotThinker(() => {
      throw new Error("no workers here");
    });
    await expect(thinker.think(ask())).resolves.toEqual(botMove(ask()));
    expect(thinker.where()).toBe("page");
  });

  it("answers what a broken Worker owed on the page, and stays on the page", async () => {
    const worker = new FakeWorker();
    const thinker = createBotThinker(() => worker);
    const move = thinker.think(ask());
    worker.onerror?.({} as ErrorEvent);
    await expect(move).resolves.toEqual(botMove(ask()));
    expect(worker.terminated).toBe(true);
    expect(thinker.where()).toBe("page");
    await expect(thinker.think(ask("easy"))).resolves.toEqual(botMove(ask("easy")));
    expect(worker.sent).toHaveLength(1);
  });

  it("works a move out on the page when the Worker reports an error for it", async () => {
    const worker = new FakeWorker();
    const thinker = createBotThinker(() => worker);
    const move = thinker.think(ask());
    worker.reply({ id: 1, error: "boom" });
    await expect(move).resolves.toEqual(botMove(ask()));
    expect(thinker.where()).toBe("worker");
  });

  it("takes a Worker that does not answer in time as hung", async () => {
    vi.useFakeTimers();
    const worker = new FakeWorker();
    const thinker = createBotThinker(() => worker);
    const move = thinker.think(ask());
    vi.advanceTimersByTime(WORKER_TIMEOUT_MS - 1);
    expect(worker.terminated).toBe(false);
    vi.advanceTimersByTime(1);
    await expect(move).resolves.toEqual(botMove(ask()));
    expect(worker.terminated).toBe(true);
  });

  it("ignores an answer it did not ask for, and one that came after the timeout", async () => {
    vi.useFakeTimers();
    const worker = new FakeWorker();
    const thinker = createBotThinker(() => worker);
    const move = thinker.think(ask());
    worker.reply({ id: 99, play: { tile: tile(2, 2), end: "left" } });
    worker.answer();
    await expect(move).resolves.toEqual(botMove(ask()));
    vi.advanceTimersByTime(WORKER_TIMEOUT_MS);
    expect(worker.terminated).toBe(false);
  });

  it("stops the Worker when the table goes away, and starts a new one if the table is used again", async () => {
    vi.useFakeTimers();
    const workers: FakeWorker[] = [];
    const thinker = createBotThinker(() => {
      workers.push(new FakeWorker());
      return workers[workers.length - 1]!;
    });
    void thinker.think(ask());
    thinker.dispose();
    expect(workers[0]!.terminated).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    // React runs a clean-up and then the same table again (Strict Mode does, on purpose).
    expect(thinker.where()).toBe("worker");
    const move = thinker.think(ask("easy"));
    expect(workers).toHaveLength(2);
    workers[1]!.answer();
    await expect(move).resolves.toEqual(botMove(ask("easy")));
  });
});
