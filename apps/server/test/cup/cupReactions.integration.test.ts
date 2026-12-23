import { cup } from "@domino-poker/shared";
import { expect, it, vi } from "vitest";

import { GIFT_INTERVAL_MS } from "../../src/reactions/GiftTill.js";
import type { Client } from "./netWorld.js";
import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, PlayWorld, START } from "./playWorld.js";
import { SEED } from "./tableWorld.js";

// Plays two whole cups against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 180_000, hookTimeout: 60_000 });

const SLEEPY = "sticker.sleepy";

type Sends = "nothing" | "reactions" | "gifts";
const GIFT_COINS = 1_000_000;

/**
 * A whole cup of nine, four of them and a watcher connected, and all that its database holds of it at the end.
 * `shown`: the reactions, or the gifts, its players were told of. `spent`: what gifts took.
 */
async function played(sends: Sends): Promise<{ readonly held: Record<string, unknown>; readonly shown: number; readonly balances: readonly number[]; readonly spent: number }> {
  const reacting = sends === "reactions";
  const world = await PlayWorld.open({ seed: SEED });
  try {
    const players = await world.addAccounts(9);
    const [watcher] = await world.addAccounts(1, "w");
    await world.wallet.adminAdjust(players[0]!, "for-the-pack", 1);
    expect((await world.wallet.purchaseItem(players[0]!, "stickers.moods", 1, "store_purchase")).ok).toBe(true);
    await world.toTheStart(players);
    const [giver] = players as [string];
    await world.wallet.adminAdjust(giver, "for-gifts", GIFT_COINS);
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
    let [given, nextAt] = [0, 0];
    const give = async (client: Client): Promise<void> => {
      if (world.clock.now() < nextAt) return;
      nextAt = world.clock.now() + GIFT_INTERVAL_MS;
      const { stage, tableNo, you } = client.table()!.view;
      const requestId = `gift-${(given += 1)}`;
      client.give({ cupId: CUP_ID, stage, tableNo }, given, (you.seat + 1) % 4, "gift.crown", requestId);
      await vi.waitFor(() => expect(client.replies().some((reply) => reply.requestId === requestId)).toBe(true));
    };
    await world.run(
      () => world.decisions.some((decision) => decision.kind === "finish"),
      async () => {
        if (sends === "gifts") await give(clients[0]!);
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
    return {
      held,
      shown: clients.flatMap((client) => (sends === "gifts" ? client.gifts() : client.reactions())).length,
      balances: await Promise.all(players.map((userId) => world.wallet.getBalance(userId))),
      spent: Math.abs(await world.storage.sumLedgerSince(giver, "store_spend", 0))
    };
  } finally {
    await world.close();
  }
}

describeIfPostgres("Weekly Cup: reactions and gifts (real PostgreSQL)", () => {
  it("a cup with reactions in it is the same cup, to the millisecond: its stages, checkpoints, places, ties and prizes", async () => {
    const quiet = await played("nothing");
    const loud = await played("reactions");

    expect([quiet.shown, loud.shown > 20]).toEqual([0, true]);
    expect((quiet.held.checkpoints as unknown[]).length).toBeGreaterThan(0);
    expect(loud.held).toEqual(quiet.held);
    expect(JSON.stringify(loud.held)).not.toContain("reaction");
  });

  it("a cup with gifts in it is the same cup, its fund and prizes too, and nobody has more coins for them", async () => {
    const quiet = await played("nothing");
    const loud = await played("gifts");

    expect([quiet.spent, loud.shown > 20, loud.spent >= 5 * 15_000]).toEqual([0, true, true]);
    expect(loud.held).toEqual(quiet.held);
    expect(JSON.stringify(loud.held)).not.toContain("gift");
    const [giver, ...others] = quiet.balances;
    expect(loud.balances).toEqual([giver! - loud.spent, ...others]);
  });
});
