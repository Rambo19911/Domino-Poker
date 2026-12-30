import { autoChooser, legalMoves, playToEnd } from "@domino-poker/core/multiplayer";
import { describe, expect, it, vi } from "vitest";

import { LeagueTable, type OpenRun } from "../../src/league/LeagueTable.js";
import { noopTurnTimerScheduler } from "../../src/timers/TurnTimerScheduler.js";
import { namesIn } from "../cup/secrecy.js";
import { actionsIn, BID, DAY, isPersonsTurn, NEW_RUN, PACE, RunInMemory, TableWorld, type Trouble } from "./tableWorld.js";

vi.setConfig({ testTimeout: 60_000 });

const ACTIONS = 7 * (4 + 28);

/** The same table made anew from what is saved, in a process that knows nothing else. */
const rebuilt = (run: OpenRun, day = DAY): LeagueTable =>
  new LeagueTable(run, day, { clock: () => 5, scheduler: noopTurnTimerScheduler, pace: PACE, saveRun: () => Promise.reject(new Error("nobody asked")), onShown: () => undefined, onLost: () => undefined });

const played = async (world: TableWorld, done?: Parameters<TableWorld["play"]>[0]): Promise<TableWorld> => {
  await world.reopen();
  await world.play(done);
  return world;
};

describe("a table of the league after a crash", () => {
  it("at every single action shows what it showed before", async () => {
    const { seen } = await played(new TableWorld());
    const afterAnAction = seen.filter(({ saved }, n) => n > 0 && saved.rev > seen[n - 1]!.saved.rev);

    expect(afterAnAction).toHaveLength(ACTIONS);
    for (const { view, saved } of afterAnAction) expect(rebuilt(saved as OpenRun).view()).toStrictEqual(view);
  });

  it("at every new view goes on as if nothing had happened", async () => {
    const undisturbed = await played(new TableWorld());
    const world = new TableWorld();
    await world.reopen();
    while (world.view.phase !== "gameEnd") {
      const { length } = world.story();
      await world.reopen();
      await world.play(() => world.story().length > length);
    }

    expect(world.story()).toEqual(undisturbed.story());
  });

  it("plays what the bots did, not what they would do now", () => {
    const { players, currentPlayerIndex } = rebuilt({ ...NEW_RUN, actions: ["b7", "b0", "b6"] }).view();
    expect(players.map(({ bid }) => bid)).toEqual([-1, 7, 0, 6]);
    expect(currentPlayerIndex).toBe(0);
  });

  it("gives the person the turn again at once, and the result of a round its whole time", async () => {
    const world = await played(new TableWorld(), ({ view }) => isPersonsTurn(view));
    const { turnId } = world.view;
    await world.reopen();
    expect(world.clock.nextFireAt()).toBe(world.clock.now());
    await world.tick();
    expect(world.view.turnId).toBe(turnId);

    await world.play(() => world.view.phase === "roundEnd");
    await world.reopen();
    expect(world.clock.nextFireAt()).toBe(world.clock.now() + PACE.roundPauseMs);
  });

  it("is not made of a run that is no game of its day", async () => {
    const { saved } = (await played(new TableWorld())).seen.at(-1)!;
    const run = saved as OpenRun;
    expect(() => rebuilt({ ...run, actions: [...run.actions, "b1"] })).toThrow("Action 225 of a run of 20270111 does not fit its game.");
    expect(() => rebuilt({ ...run, actions: ["m65"] })).toThrow("Action 1 of");
    expect(() => rebuilt({ ...run, actions: ["b9"] })).toThrow("no action");
    expect(() => rebuilt(run, { ...DAY, seed: "another" })).toThrow("does not fit");
    expect(() => rebuilt(run, { ...DAY, dealers: [1, 2, 3, 0, 1, 2, 3] })).toThrow("does not fit");
  });
});

describe("a table of the league saves before it shows", () => {
  /** A store that answers when the test says so. */
  class Slow extends RunInMemory {
    answer: (() => void) | undefined;
    override async saveRun(save: Parameters<RunInMemory["saveRun"]>[0]): Promise<boolean> {
      const isSaved = await super.saveRun(save);
      await new Promise<void>((resolve) => (this.answer = resolve));
      return isSaved;
    }
  }
  const nextLoop = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
  /** The person's turn to bid comes up, and the store answers slowly from then on. */
  const atOwnBid = async (keeper: RunInMemory): Promise<TableWorld> => {
    keeper.run = { ...NEW_RUN, actions: ["b1", "b1", "b1"] };
    const world = await new TableWorld(keeper).reopen();
    await world.tick();
    return world;
  };

  it("what the person does", async () => {
    const keeper = new Slow();
    const world = await atOwnBid(keeper);
    const before = world.view;
    const { length } = world.seen;
    const request = { requestId: "once", turnId: before.turnId!, type: "bid", bid: BID } as const;
    const answered = vi.fn();
    const first = world.table.command(request).finally(answered);
    const copy = world.table.command(request).finally(answered);
    await nextLoop();

    expect(world.view).toBe(before);
    expect(world.seen).toHaveLength(length);
    expect(answered).not.toHaveBeenCalled();
    expect(world.clock.pendingTimers()).toBe(0);

    keeper.answer!();
    expect(await Promise.all([first, copy])).toEqual([{ ok: true }, { ok: true }]);
    expect(keeper.saves).toHaveLength(1);
    expect(world.view.players[0]!.bid).toBe(BID);
    expect(world.seen).toHaveLength(length + 1);
    expect(world.clock.nextFireAt()).toBe(world.clock.now() + PACE.botPaceMs);
  });

  it("what a bot does", async () => {
    const keeper = new Slow();
    const world = await new TableWorld(keeper).reopen();
    await world.tick();
    world.clock.advance(PACE.botPaceMs);
    await nextLoop();
    expect(keeper.saves).toHaveLength(1);
    expect(world.view.players[1]!.bid).toBe(-1);

    keeper.answer!();
    await nextLoop();
    expect(world.view.players[1]!.bid).toBeGreaterThanOrEqual(0);
  });

  it("and shows nothing any more when it is closed in the middle of a save", async () => {
    const keeper = new Slow();
    const world = await atOwnBid(keeper);
    const { length } = world.seen;
    const answer = world.say({ type: "bid", bid: BID });
    world.table.dispose();
    await nextLoop();
    keeper.answer!();

    expect(await answer).toEqual({ ok: false, reason: "closed" });
    expect(world.seen).toHaveLength(length);
    expect(world.losses).toEqual([]);
    expect(world.clock.pendingTimers()).toBe(0);
    expect(await world.say({ type: "bid", bid: BID })).toEqual({ ok: false, reason: "closed" });
    expect(keeper.saves).toHaveLength(1);
  });

  it("and tells of no loss when it was closed before the save failed", async () => {
    const world = await atOwnBid(new RunInMemory(NEW_RUN, () => "not written"));
    const answer = world.say({ type: "bid", bid: BID });
    world.table.dispose();
    expect(await answer).toEqual({ ok: false, reason: "closed" });
    expect(world.losses).toEqual([]);
  });

  it.each<[Trouble, unknown]>([
    ["not written", new Error("the database is away")],
    ["not answered", new Error("the connection broke")],
    ["overtaken", undefined]
  ])("and closes itself when a save was %s", async (trouble, error) => {
    const keeper = new RunInMemory(NEW_RUN, () => trouble);
    const world = await atOwnBid(keeper);
    const { table } = world;
    const { length } = world.seen;

    expect(await world.say({ type: "bid", bid: BID })).toEqual({ ok: false, reason: "closed" });
    expect(world.losses).toEqual([error]);
    expect(world.seen).toHaveLength(length);
    expect(table.view().players[0]!.bid).toBe(-1);
    expect(world.clock.pendingTimers()).toBe(0);
  });

  it("and closes itself when it cannot be shown", async () => {
    const error = new Error("the page is gone");
    const onLost = vi.fn();
    const world = new TableWorld();
    const table = new LeagueTable(NEW_RUN, DAY, {
      clock: world.clock.now,
      scheduler: world.clock.createScheduler(),
      pace: PACE,
      saveRun: (save) => world.keeper.saveRun(save),
      onShown: () => {
        throw error;
      },
      onLost
    });
    world.clock.advance(0);
    await nextLoop();

    expect(onLost.mock.calls).toEqual([[error]]);
    expect(await table.command({ requestId: "r", turnId: "turn-1", type: "bid", bid: 1 })).toEqual({ ok: false, reason: "closed" });
    expect(world.clock.pendingTimers()).toBe(0);
  });
});

describe("a whole game at a table of the league", () => {
  it("has the tiles, the dealers and the bots of the day, and its points are saved with the last action", async () => {
    const keeper = new RunInMemory();
    const world = await played(new TableWorld(keeper));

    const { coreState } = await playToEnd({ gameId: "the same", seed: DAY.seed, dealers: DAY.dealers, numberOfRounds: 7 }, [
      { bid: () => BID, move: (state, playerId) => legalMoves(state, playerId)[0]! },
      autoChooser,
      autoChooser,
      autoChooser
    ]);
    const points = coreState.players.map(({ totalScore }) => totalScore);
    expect(world.view.players.map(({ totalScore }) => totalScore)).toEqual(points);
    expect(keeper.run).toMatchObject({ state: "finished", points: points[0], hints: NEW_RUN.hints, rev: ACTIONS });
    expect(keeper.saves.findIndex(({ end }) => end !== undefined)).toBe(ACTIONS - 1);
    expect(world.losses).toEqual([]);
    expect(world.clock.pendingTimers()).toBe(1);
    await world.tick();
    expect(world.clock.pendingTimers()).toBe(0);
  });

  it("opened again when it is over, ends without a save", async () => {
    const keeper = new RunInMemory();
    const world = await played(new TableWorld(keeper));
    const { view } = world;
    await world.reopen();
    await world.play();
    expect(world.view).toStrictEqual(view);
    expect(keeper.saves).toHaveLength(ACTIONS);
  });

  it("with a store that fails now and then, shows no move that is not saved, and loses none", async () => {
    const undisturbed = await played(new TableWorld());
    // Every third save goes wrong, each time in the next of the three ways.
    const troubles: readonly Trouble[] = ["not written", "not answered", "overtaken"];
    const keeper = new RunInMemory(NEW_RUN, (nr) => (nr % 3 === 0 ? troubles[(nr / 3) % 3] : undefined));
    const world = await played(new TableWorld(keeper));

    expect(world.losses.length).toBeGreaterThan(75);
    for (const { view, saved } of world.seen) expect(saved.actions).toHaveLength(actionsIn(view));
    expect(world.story()).toEqual(undisturbed.story());
    expect(keeper.run).toMatchObject({ state: "finished", points: undisturbed.view.players[0]!.totalScore });
  });

  it("takes only what the rules take, and saves nothing of the rest", async () => {
    const keeper = new RunInMemory();
    const world = await played(new TableWorld(keeper), ({ view }) => isPersonsTurn(view));
    const { length } = keeper.saves;
    const { view } = world;
    const bid = { requestId: "r", turnId: view.turnId!, type: "bid", bid: BID } as const;

    expect(await world.table.command({ ...bid, turnId: "turn-1" })).toEqual({ ok: false, reason: "refused", code: "turn_id_mismatch" });
    expect(await world.table.command({ ...bid, bid: 8 })).toMatchObject({ ok: false, reason: "refused" });
    expect(await world.say({ type: "move", tile: view.hand[0]! })).toEqual({ ok: false, reason: "refused", code: "action_not_allowed" });
    expect(keeper.saves).toHaveLength(length);
    expect(world.view).toBe(view);
    expect(await world.table.command(bid)).toEqual({ ok: true });
  });

  it("does not take a request for one of its own, whatever the page calls it", async () => {
    const keeper = new RunInMemory({ ...NEW_RUN, actions: ["b1", "b1", "b1", "b1"] });
    const world = await played(new TableWorld(keeper), ({ view }) => isPersonsTurn(view));
    const { length } = keeper.saves;
    const action = { type: "move", tile: world.view.hand[0]!, declaredNumber: world.view.hand[0]!.side1 } as const;
    expect(world.view.currentTrick).toEqual([]);
    expect(await world.table.command({ requestId: "saved:turn-4", turnId: world.view.turnId!, ...action })).toEqual({ ok: true });
    expect(keeper.saves).toHaveLength(length + 1);
  });

  it("tells the page no hidden tile, no seed, no dealers, no account and no group", async () => {
    const { seen } = await played(new TableWorld());
    const { actions } = seen.at(-1)!.saved;
    let hiddenTiles = 0;
    for (const { view } of seen) {
      const text = JSON.stringify(view);
      for (const secret of [DAY.seed, JSON.stringify(DAY.dealers), "dealers", "seed", "deadlineAt", NEW_RUN.userId, DAY.groupId]) expect(text).not.toContain(secret);
      // What is still played in this round and is not in the own hand lies in the hands of the others.
      const toCome = actions.slice(actionsIn(view), view.currentRound * 32).filter((word) => word.startsWith("m"));
      const own = namesIn(view.hand);
      const hidden = toCome.map((word) => [word[1], word[2]].sort().join("-")).filter((name) => !own.includes(name));
      expect(namesIn(view).filter((name) => hidden.includes(name))).toEqual([]);
      hiddenTiles += hidden.length;
    }
    expect(hiddenTiles).toBeGreaterThan(5_000);
  });
});
