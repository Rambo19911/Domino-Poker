import { cup } from "@domino-poker/shared";
import { expect, it, vi } from "vitest";

import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, PlayWorld, START } from "./playWorld.js";
import { SEED } from "./tableWorld.js";

// Plays two whole cups against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 180_000, hookTimeout: 60_000 });

const SLEEPY = "sticker.sleepy";

/** A whole cup of nine, four of them and a watcher connected, and all that its database holds of it at the end. */
async function played(reacting: boolean): Promise<{ readonly held: Record<string, unknown>; readonly shown: number }> {
  const world = await PlayWorld.open({ seed: SEED });
  try {
    const players = await world.addAccounts(9);
    const [watcher] = await world.addAccounts(1, "w");
    await world.wallet.adminAdjust(players[0]!, "for-the-pack", 1);
    expect((await world.wallet.purchaseItem(players[0]!, "stickers.moods", 1, "store_purchase")).ok).toBe(true);
    await world.toTheStart(players);
    const clients = await world.net.connectAll(players.slice(0, 4));
    const spectator = await world.net.connect(watcher);
    await world.advanceTo(START);
    const owner = clients[0]!.table()!.view;
    const key: cup.TableKey = { cupId: CUP_ID, stage: owner.stage, tableNo: owner.tableNo };
    expect(spectator.watch(key).ok).toBe(true);
    await world.run(() => clients.every((client) => client.table()!.view.moment.kind !== "countdown"));
    if (reacting) {
      clients[0]!.react(key, SLEEPY);
      await vi.waitFor(() => expect(spectator.reactions()).toEqual([`${owner.you.seat} ${SLEEPY}`]));
      clients[1]!.react({ ...key, tableNo: clients[1]!.table()!.view.tableNo }, SLEEPY);
      await vi.waitFor(() => expect(clients[1]!.answers()).toEqual(["reaction_not_owned"]));
    }
    await world.run(
      () => world.decisions.some((decision) => decision.kind === "finish"),
      () => {
        for (const client of reacting ? clients : []) {
          const { stage, tableNo } = client.table()!.view;
          client.react({ cupId: CUP_ID, stage, tableNo }, "🙂");
        }
      }
    );
    await world.settle();
    expect((await world.cup()).state).toBe("paid");
    expect(world.wakeFailures).toEqual([]);
    const held = {
      cup: await world.cup(),
      stages: await world.stages(),
      tables: await world.tables(),
      seats: await world.seats(),
      entries: await world.entries(),
      ledger: await world.ledger(),
      checkpoints: await world.rows("SELECT * FROM cup_checkpoints ORDER BY 1, 2, 3, 4"),
      // What each step took of the real clock is in its line, and is no part of the cup.
      lines: world.lines.map((line) => line.replace(/\(\d+ ms\)$/u, "")),
      endedAt: world.clock.now()
    };
    return { held, shown: clients.flatMap((client) => client.reactions()).length };
  } finally {
    await world.close();
  }
}

describeIfPostgres("Weekly Cup: reactions (real PostgreSQL)", () => {
  it("a cup with reactions in it is the same cup, to the millisecond: its stages, checkpoints, places, ties and prizes", async () => {
    const quiet = await played(false);
    const loud = await played(true);

    expect([quiet.shown, loud.shown > 20]).toEqual([0, true]);
    expect((quiet.held.checkpoints as unknown[]).length).toBeGreaterThan(0);
    expect(loud.held).toEqual(quiet.held);
    expect(JSON.stringify(loud.held)).not.toContain("reaction");
  });
});
