import { cup } from "@domino-poker/shared";
import { describe, expect, it, vi } from "vitest";

import { isOver, NetWorld, type Client } from "./netWorld.js";
import { DEAL_PAUSE, FOUR, MOVE_CLOCK, type TableOptions } from "./tableWorld.js";

/** Reactions at a cup table, over sockets: who may send one, who is told, and that the cup does not notice. */

const SLEEPY = "sticker.sleepy";
const INTERVAL = 5_000;

/** Who owns the pack `SLEEPY` is in. */
const owners = (...ids: string[]) => async (userId: string): Promise<readonly string[]> => (ids.includes(userId) ? ["stickers.moods"] : []);

type World = Awaited<ReturnType<typeof seated>>;

/** A table with its four people connected and one more account that watches it. */
async function seated(options: ConstructorParameters<typeof NetWorld>[0] = {}, table: TableOptions = {}) {
  const world = new NetWorld(options);
  const people = (await world.connectAll(FOUR)) as [Client, Client, Client, Client];
  const [eve] = (await world.connectAll(["eve"])) as [Client];
  const key = world.open(table);
  expect(eve.watch(key).ok).toBe(true);
  const [ann, ben] = people;
  return { world, people, ann, ben, eve, key };
}

/** All that is pending and the version everyone is at. */
const stateOf = ({ world, ann, eve }: World): unknown => ({ v: ann.table()!.v, publicV: eve.watched()!.v, timers: world.clock.pendingTimers(), next: world.clock.nextFireAt() });

describe("reactions at a cup table", () => {
  it("every seat and everyone who watches is told, on every connection, with the seat and nothing more; then the sender is answered", async () => {
    const { world, people, ann, eve, key } = await seated();
    const tablet = await world.connect("ben");
    const zed = await world.connect("zed");

    ann.react(key, "🙂", "r1");

    for (const client of [...people, tablet, eve]) {
      expect(client.cupFrames().filter((frame) => frame.type === "CUP_TABLE_REACTION")).toEqual([{ type: "CUP_TABLE_REACTION", ...key, seat: 0, reactionId: "🙂" }]);
    }
    expect(ann.cupFrames().slice(-2).map((frame) => frame.type)).toEqual(["CUP_TABLE_REACTION", "CUP_TABLE_REPLY"]);
    expect(ann.replies()).toEqual([{ type: "CUP_TABLE_REPLY", requestId: "r1", ok: true }]);
    expect(zed.reactions()).toEqual([]);
  });

  it("not from who watches, nor from another table's seat, nor before the match or after it", async () => {
    const { world, people, ann, eve, key } = await seated({}, { startsIn: 60_000, rounds: 1 });
    ann.react(key, "🙂");
    world.clock.advance(60_000);
    eve.react(key, "🙂");
    ann.react({ ...key, tableNo: key.tableNo + 1 }, "🙂");
    world.play(people, () => isOver(ann));
    const answered = ann.answers().length;
    ann.react(key, "🙂");

    expect(eve.answers()).toEqual(["ok", "CUP_TABLE_NOT_SEATED"]);
    expect(ann.answers().slice(0, 2)).toEqual(["CUP_TABLE_NOT_SEATED", "CUP_TABLE_NOT_SEATED"]);
    expect(ann.answers().slice(answered)).toEqual(["CUP_TABLE_NOT_SEATED"]);
    for (const client of [...people, eve]) expect(client.reactions()).toEqual([]);
  });

  it("not from a guest", async () => {
    const { world, key } = await seated();
    const guest = await world.connect(undefined);
    guest.react(key, "🙂");
    expect(guest.answers()).toEqual(["CUP_TABLE_SIGN_IN_REQUIRED"]);
  });

  it("a sticker goes out for who owns its pack; who does not is told so, and nobody else hears of it", async () => {
    const { ann, ben, eve, key } = await seated({ listOwned: owners("ann") });
    ann.react(key, SLEEPY);
    ben.react(key, SLEEPY);
    await vi.waitFor(() => expect([ann.answers(), ben.answers()]).toEqual([["ok"], ["reaction_not_owned"]]));
    for (const client of [ann, ben, eve]) expect(client.reactions()).toEqual([`0 ${SLEEPY}`]);
  });

  it("one every five seconds from an account, whichever of its connections sends it", async () => {
    const { world, ann, ben, eve, key } = await seated();
    const phone = await world.connect("ann");
    ann.react(key, "🙂");
    world.clock.advance(INTERVAL - 1);
    phone.react(key, "😎");
    ben.react(key, "🤔");
    world.clock.advance(1);
    phone.react(key, "😏");
    expect(phone.answers()).toEqual(["reaction_rate_limited", "ok"]);
    expect(eve.reactions()).toEqual(["0 🙂", "1 🤔", "0 😏"]);
  });

  it("a copy of a request is answered as the request was and shown once, also while the first is being looked up", async () => {
    const { world, ann, eve, key } = await seated({ listOwned: owners("ann") });
    ann.react(key, SLEEPY, "r1");
    ann.react(key, SLEEPY, "r1");
    await vi.waitFor(() => expect(ann.answers()).toEqual(["ok", "ok"]));
    world.clock.advance(INTERVAL);
    ann.react(key, SLEEPY, "r1");
    await vi.waitFor(() => expect(ann.answers()).toEqual(["ok", "ok", "ok"]));
    expect(eve.reactions()).toEqual([`0 ${SLEEPY}`]);
  });

  it("a person whose seat is on autopilot may react, and it stays on autopilot", async () => {
    const { world, ann, eve, key } = await seated();
    const control = (): unknown => {
      const [seat] = ann.table()!.view.seats;
      return seat.kind === "user" && seat.control;
    };
    world.clock.runUntil(() => control() === "autopilot");
    ann.react(key, "🙂");
    expect(ann.answers()).toEqual(["ok"]);
    expect([eve.reactions(), control()]).toEqual([["0 🙂"], "autopilot"]);
  });

  it("one that cannot be read is refused, the connection stays, and the next is taken", async () => {
    const { ann, key } = await seated();
    ann.react(key, "sticker.newer-than-this-server");
    ann.say({ type: "CUP_TABLE_REACTION_SEND", requestId: "r2", table: key });
    ann.react(key, "🙂");
    expect(ann.answers()).toEqual(["CUP_TABLE_BAD_REQUEST", "CUP_TABLE_BAD_REQUEST", "ok"]);
    expect(ann.closedWith).toBeUndefined();
  });

  it("if what an account owns cannot be read, it is told to wait; the server's log says so, and the cup's own lines do not", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { world, ann, eve, key } = await seated({ listOwned: () => Promise.reject(new Error("SECRET-IN-MESSAGE")) });
    ann.react(key, SLEEPY);
    await vi.waitFor(() => expect(ann.answers()).toEqual(["reaction_rate_limited"]));
    expect(said.mock.calls).toEqual([[`[cup] table ${key.cupId}/${key.stage}/${key.tableNo}: a reaction failed (Error)`]]);
    expect(world.logged).toEqual([]);
    said.mockRestore();
    expect(eve.reactions()).toEqual([]);
  });

  it("nothing of it outlives the table: whoever joins is not told, and a table opened again starts anew", async () => {
    const { world, ann, key } = await seated();
    ann.react(key, "🙂");
    const [late] = (await world.connectAll(["fay"])) as [Client];
    late.watch(key);
    expect(late.reactions()).toEqual([]);
    world.tables.dispose(key);
    world.open({ dealAttempt: 1 });
    ann.react(key, "😎");
    expect(ann.answers()).toEqual(["ok", "ok"]);
  });
});

describe("the cup does not notice a reaction", () => {
  it("the table says nothing, its version and its timers stay, and the turn's clock runs on", async () => {
    const table = await seated();
    const { world, people, ann, eve, key } = table;
    world.clock.advance(DEAL_PAUSE);
    world.clock.runUntil(() => ann.table()!.view.game.deadlineAt !== undefined);
    const before = { state: stateOf(table), tables: people.map((client) => client.tables().length), publics: eve.publics().length };
    const { deadlineAt, turnId } = ann.table()!.view.game;

    people.forEach((client) => client.react(key, "🙂"));

    expect({ state: stateOf(table), tables: people.map((client) => client.tables().length), publics: eve.publics().length }).toEqual(before);
    expect(deadlineAt! - world.clock.now()).toBeLessThanOrEqual(MOVE_CLOCK);
    world.clock.advance(deadlineAt! + 1 - world.clock.now());
    expect(ann.table()!.view.game.turnId).not.toBe(turnId);
  });

  it("a move is not held up by the read of what an account owns, and the late answer is not for a table that is gone", async () => {
    let answer = (): void => undefined;
    const read = new Promise<readonly string[]>((resolve) => (answer = () => resolve(["stickers.moods"])));
    const { world, people, ann, eve, key } = await seated({ listOwned: () => read });
    ann.react(key, SLEEPY, "late");
    world.play(people, () => ann.table()!.view.game.completedTricks.length > 0);
    world.tables.dispose(key);
    answer();
    await vi.waitFor(() => expect(ann.replies().at(-1)).toEqual({ type: "CUP_TABLE_REPLY", requestId: "late", ok: false, code: "CUP_TABLE_NOT_SEATED" }));
    expect(eve.reactions()).toEqual([]);
  });

  it("a match with reactions in it is the same match: every table message, the checkpoints, the result and its tie keys", async () => {
    const played = async (reacting: boolean): Promise<unknown> => {
      const { world, people, ann, eve, key } = await seated();
      world.play(people, () => {
        if (reacting) people.forEach((client) => client.react(key, "🙂"));
        return isOver(ann);
      });
      expect(ann.reactions().length > 4).toBe(reacting);
      const told = (client: Client): cup.TableServerMessage[] => client.cupFrames().filter((frame) => frame.type === "CUP_TABLE" || frame.type === "CUP_TABLE_PUBLIC");
      expect(world.sink.checkpoints).toHaveLength(2);
      return { told: [...people, eve].map(told), checkpoints: world.sink.checkpoints, results: world.sink.results, now: world.clock.now(), logged: world.logged };
    };
    expect(await played(true)).toEqual(await played(false));
  });
});
