import { autoChooser, legalMoves, playToEnd } from "@domino-poker/core/multiplayer";
import { LIGHTNING_SHOWN_MS } from "@domino-poker/shared";
import { describe, expect, it, vi } from "vitest";

import { LeagueTable, type OpenRun } from "../../src/league/LeagueTable.js";
import { RoomEngine } from "../../src/rooms/RoomEngine.js";
import { noopTurnTimerScheduler } from "../../src/timers/TurnTimerScheduler.js";
import { namesIn } from "../cup/secrecy.js";
import { actionsIn, BID, DAY, HELPED_RUN, helpIn, HINTS, isPersonsTurn, movesOf, NEW_RUN, PACE, RunInMemory, TableWorld, type Trouble } from "./tableWorld.js";

vi.setConfig({ testTimeout: 60_000 });

const ACTIONS = 7 * (4 + 28);
/** What `helpIn` takes in a whole game. */
const PRESSES = 7;
const ALL_HINTS = 7 * HINTS;

/** A page of somebody without help, and of one with all of it. */
const alone = (run: OpenRun = NEW_RUN): TableWorld => new TableWorld(new RunInMemory(run));
const helped = (keeper = new RunInMemory(HELPED_RUN)): TableWorld => new TableWorld(keeper, DAY, helpIn);
const PEOPLE = [
  ["without help", alone, ACTIONS],
  ["with all the help there is", helped, ACTIONS + PRESSES + ALL_HINTS]
] as const;

/** The same table made anew from what is saved, in a process that knows nothing else. */
const rebuilt = (run: OpenRun, day = DAY): LeagueTable =>
  new LeagueTable(run, day, { clock: () => 5, scheduler: noopTurnTimerScheduler, pace: PACE, saveRun: () => Promise.reject(new Error("nobody asked")), onShown: () => undefined, onLost: () => undefined });

const played = async (world: TableWorld, done?: Parameters<TableWorld["play"]>[0]): Promise<TableWorld> => {
  await world.reopen();
  await world.play(done);
  return world;
};

describe("a table of the league after a crash", () => {
  it.each(PEOPLE)("at every single action shows what it showed before: %s", async (_who, sitDown, actions) => {
    const { seen } = await played(sitDown());
    const afterAnAction = seen.filter(({ saved }, n) => n > 0 && saved.rev > seen[n - 1]!.saved.rev);

    expect(afterAnAction).toHaveLength(actions);
    for (const { view, saved } of afterAnAction) expect(rebuilt(saved as OpenRun).view()).toStrictEqual(view);
  });

  it.each(PEOPLE)("at every new view goes on as if nothing had happened: %s", async (_who, sitDown) => {
    const undisturbed = await played(sitDown());
    const world = sitDown();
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

describe("the help the person has bought", () => {
  /** The person's turn to lead or follow in the first trick. */
  const atOwnMove = async (keeper = new RunInMemory(HELPED_RUN)): Promise<TableWorld> => played(new TableWorld(keeper), ({ view }) => isPersonsTurn(view) && view.phase === "playing");

  it("a hint used is still used after the table was made anew", async () => {
    const world = await atOwnMove();
    expect(await world.say({ type: "hint" })).toEqual({ ok: true });
    expect(world.view).toMatchObject({ hintsUsed: 1, isHinted: true });

    const { view } = world;
    await world.reopen();
    expect(world.view).toStrictEqual(view);
    // And with no hint more in the round, whichever table is asked.
    await world.act();
    await world.play(({ view: next }) => isPersonsTurn(next));
    const turn = { requestId: "one more", turnId: world.view.turnId! };
    expect(await world.table.command({ ...turn, type: "hint", perRound: 1 })).toEqual({ ok: false, reason: "refused", code: "no_hint_left" });
    expect(world.view).toMatchObject({ hintsUsed: 1 });
    expect(world.view.isHinted).toBeUndefined();
  });

  it("a turn has one hint, however often it is asked for", async () => {
    const keeper = new RunInMemory(HELPED_RUN);
    const world = await atOwnMove(keeper);
    const { length } = keeper.saves;
    await Promise.all([world.say({ type: "hint" }), world.say({ type: "hint" })]);
    await world.reopen();
    expect(await world.say({ type: "hint" })).toEqual({ ok: true });
    expect(world.view.hintsUsed).toBe(1);
    expect(keeper.saves).toHaveLength(length + 1);
  });

  it("there is no hint for a bid, nor in a turn that is not open or not the person's", async () => {
    const keeper = new RunInMemory(HELPED_RUN);
    const world = await played(new TableWorld(keeper), ({ view }) => isPersonsTurn(view));
    expect(world.view.phase).toBe("bidding");
    expect(await world.say({ type: "hint" })).toEqual({ ok: false, reason: "refused", code: "action_not_allowed" });
    const stale = { ok: false, reason: "refused", code: "turn_id_mismatch" };
    expect(await world.table.command({ type: "hint", requestId: "r", turnId: "turn-1", perRound: HINTS })).toEqual(stale);
    await world.play(({ view }) => view.phase === "playing" && view.turnId !== undefined && !isPersonsTurn(view));
    expect(await world.say({ type: "hint" })).toEqual(stale);
    expect(keeper.run.hints).toEqual([]);
  });

  it("a press shows the tile in the same turn, and one is all there is in a round", async () => {
    const keeper = new RunInMemory(HELPED_RUN);
    const world = await atOwnMove(keeper);
    const { turnId } = world.view;
    const press = { type: "eye", requestId: "press", turnId: turnId!, seat: 2, back: 0 } as const;
    expect(await Promise.all([world.table.command(press), world.table.command(press)])).toEqual([{ ok: true }, { ok: true }]);

    const { view } = world;
    expect(view).toMatchObject({ turnId, ownEye: "spent", eyed: [0, 0, 1, 0], eyeTiles: [{ seat: 2 }] });
    expect(keeper.run.actions.filter((word) => word.startsWith("e"))).toEqual(["e20"]);
    expect(world.clock.pendingTimers()).toBe(0);
    await world.reopen();
    expect(world.view).toStrictEqual(view);
    expect(world.clock.pendingTimers()).toBe(0);
    expect(await world.say({ type: "eye", seat: 1, back: 0 })).toEqual({ ok: false, reason: "refused", code: "used" });
    expect(await world.act()).toEqual({ ok: true });
  });

  it("who began without the Eye or Lightning has none", async () => {
    const world = await played(alone());
    const words = world.seen.flatMap(({ view }) => Object.keys(view));
    for (const field of ["ownEye", "eyeTiles", "eyed", "chargedTile", "revealed", "hintsUsed", "isHinted"]) expect(words).not.toContain(field);
    const turn = await played(alone(), ({ view }) => isPersonsTurn(view));
    expect(await turn.say({ type: "eye", seat: 1, back: 0 })).toEqual({ ok: false, reason: "refused", code: "no_eye" });
  });

  it("the same back tells everybody of the group the same tile, and on another day another", async () => {
    const opened = async (run: OpenRun, day = DAY): Promise<readonly string[]> => {
      const names: string[] = [];
      for (const back of [0, 1, 2, 3, 4, 5, 6]) {
        const world = await new TableWorld(new RunInMemory({ ...run, actions: ["b1", "b1", "b1"] }), day).reopen();
        await world.tick();
        await world.say({ type: "eye", seat: 3, back });
        names.push(...namesIn(world.view.eyeTiles));
      }
      expect(new Set(names).size).toBe(7);
      return names;
    };
    const mine = await opened({ ...HELPED_RUN, lightning: false });
    // Games that have begun lie in the database: another order in a new release would change what was seen in them.
    expect(mine).toEqual(["1-2", "0-2", "0-0", "5-5", "6-6", "0-1", "0-3"]);
    expect(await opened({ ...HELPED_RUN, userId: "a mate of the group" })).toEqual(mine);
    expect(await opened(HELPED_RUN, { ...DAY, seed: "0dd5".repeat(16) })).not.toEqual(mine);
  });

  it("which tile is charged follows from the day, so a new release changes no game that has begun", async () => {
    const { seen } = await played(helped());
    const { view } = seen.find((one) => one.view.chargedTile !== undefined)!;
    expect([view.currentRound, ...namesIn(view.chargedTile)]).toEqual([1, "2-6"]);
  });

  it("a tile that Lightning turned up is shown before a bot moves", async () => {
    const world = helped();
    await world.reopen();
    const waits: number[] = [];
    let struckAt: number | undefined;
    await world.play(({ view, clock, seen }) => {
      const before = seen.at(-2)?.view;
      if (view.revealed !== undefined && before?.revealed === undefined && before !== view) struckAt ??= clock.now();
      else if (struckAt !== undefined && waits.length === 0 && view.currentTrick.length + view.completedTricks.length > before!.currentTrick.length + before!.completedTricks.length) waits.push(clock.now() - struckAt);
      return waits.length > 0;
    });
    expect(waits).toEqual([LIGHTNING_SHOWN_MS]);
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

  it("what is asked while a hint or a press is being saved", async () => {
    const keeper = new Slow({ ...HELPED_RUN, actions: ["b1", "b1", "b1", "b1"] });
    const world = await new TableWorld(keeper).reopen();
    await world.tick();
    const view = world.view;
    expect(view.phase).toBe("playing");
    const done = [world.say({ type: "hint" }), world.say({ type: "eye", seat: 1, back: 0 }), world.say({ type: "move", tile: view.hand[0]!, declaredNumber: view.hand[0]!.side1 })];
    const shown: unknown[] = [];
    for (let n = 0; n < done.length; n += 1) {
      await nextLoop();
      expect(keeper.saves).toHaveLength(n + 1);
      const { hintsUsed = 0, eyeTiles = [], hand } = world.view;
      shown.push([hintsUsed, eyeTiles.length, hand.length]);
      keeper.answer!();
    }
    expect(await Promise.all(done)).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(shown).toEqual([
      [0, 0, 7],
      [1, 0, 7],
      [1, 1, 7]
    ]);
    expect(world.view.hand).toHaveLength(6);
    expect(world.losses).toEqual([]);
  });

  it("and shows nothing any more when it is closed in the middle of a save", async () => {
    const keeper = new Slow();
    const world = await atOwnBid(keeper);
    const { length } = world.seen;
    const answer = world.say({ type: "bid", bid: BID });
    await nextLoop();
    expect(keeper.saves).toHaveLength(1);
    world.table.dispose();
    keeper.answer!();

    expect(await answer).toEqual({ ok: false, reason: "closed" });
    expect(world.seen).toHaveLength(length);
    expect(world.losses).toEqual([]);
    expect(world.clock.pendingTimers()).toBe(0);
    expect(await world.say({ type: "bid", bid: BID })).toEqual({ ok: false, reason: "closed" });
    expect(keeper.saves).toHaveLength(1);
  });

  it("nor a hint", async () => {
    const keeper = new Slow({ ...HELPED_RUN, actions: ["b1", "b1", "b1", "b1"] });
    const world = await new TableWorld(keeper).reopen();
    await world.tick();
    const { length } = world.seen;
    const answer = world.say({ type: "hint" });
    await nextLoop();
    expect(keeper.saves).toHaveLength(1);
    world.table.dispose();
    keeper.answer!();
    expect(await answer).toEqual({ ok: false, reason: "closed" });
    expect(world.seen).toHaveLength(length);
  });

  it("and goes on after a request the game broke off at", async () => {
    const world = await atOwnBid(new RunInMemory());
    const dispatch = vi.spyOn(RoomEngine.prototype, "dispatch").mockImplementationOnce(() => {
      throw new Error("broken off");
    });
    const broken = world.say({ type: "bid", bid: BID });
    const next = world.say({ type: "bid", bid: BID });
    await expect(broken).rejects.toThrow("broken off");
    expect(await next).toEqual({ ok: true });
    dispatch.mockRestore();
  });

  it("and tells of no loss when it was closed before the save failed", async () => {
    const keeper = new RunInMemory(NEW_RUN, () => "not written");
    const world = await atOwnBid(keeper);
    const answer = world.say({ type: "bid", bid: BID });
    // The save has begun and nobody has heard yet how it went.
    await Promise.resolve();
    expect(keeper.saves).toHaveLength(1);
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

  it.each<[string, typeof helped, OpenRun]>([
    ["", (keeper) => new TableWorld(keeper), NEW_RUN],
    [", nor a press or a hint", helped, HELPED_RUN]
  ])("with a store that fails now and then, shows no move that is not saved, and loses none%s", async (_what, sitDown, run) => {
    const undisturbed = await played(sitDown(new RunInMemory(run)));
    // Every third save goes wrong, each time in the next of the three ways.
    const troubles: readonly Trouble[] = ["not written", "not answered", "overtaken"];
    const keeper = new RunInMemory(run, (nr) => (nr % 3 === 0 ? troubles[(nr / 3) % 3] : undefined));
    const world = await played(sitDown(keeper));

    expect(world.losses.length).toBeGreaterThan(75);
    for (const { view, saved } of world.seen) {
      expect(movesOf(saved.actions)).toHaveLength(actionsIn(view));
      expect(saved.hints.filter((word) => word.startsWith(`r${view.currentRound}t`))).toHaveLength(view.hintsUsed ?? 0);
    }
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
