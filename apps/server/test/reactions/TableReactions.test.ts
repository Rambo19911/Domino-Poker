import { describe, expect, it } from "vitest";

import { TableReactions, type TableSender } from "../../src/reactions/TableReactions.js";

const SLEEPY = "sticker.sleepy";
const BRAVO = "sticker.bravo";

/** A table whose accounts own what `owned` says at the moment they are asked about. */
function table(owned: Record<string, readonly string[]> = {}) {
  const reads: string[] = [];
  const reactions = new TableReactions(async (userId) => {
    reads.push(userId);
    return owned[userId] ?? [];
  });
  return { reactions, reads, owned };
}

const guest = (seat: number): TableSender => ({ userId: undefined, seatNow: () => seat });
const account = (userId: string, seat: number): TableSender => ({ userId, seatNow: () => seat });
const refused = (error: string) => ({ ok: false, error });

describe("reactions at one table", () => {
  it("takes a free one at once, from a guest too, and says whose seat it came from", () => {
    const { reactions, reads } = table();
    expect(reactions.send(guest(2), "🙂", 0)).toEqual({ ok: true, seat: 2, reactionId: "🙂" });
    expect(reactions.send(account("ann", 0), "😎", 0)).toEqual({ ok: true, seat: 0, reactionId: "😎" });
    expect(reads).toEqual([]);
  });

  it("takes one from each player every five seconds, and what it refuses does not make them wait longer", () => {
    const { reactions } = table();
    expect(reactions.send(guest(2), "🙂", 1_000)).toMatchObject({ ok: true });
    expect(reactions.send(guest(2), "😎", 5_999)).toEqual(refused("reaction_rate_limited"));
    expect(reactions.send(guest(3), "😎", 5_999)).toMatchObject({ ok: true });
    expect(reactions.send(guest(2), "😎", 6_000)).toMatchObject({ ok: true });
    expect(reactions.send(guest(2), "😎", 6_001)).toEqual(refused("reaction_rate_limited"));
  });

  it("counts by the account: one in two seats has one turn, and another table is another turn", () => {
    const { reactions } = table();
    expect(reactions.send(account("ann", 0), "🙂", 0)).toMatchObject({ ok: true });
    expect(reactions.send(account("ann", 1), "🙂", 0)).toEqual(refused("reaction_rate_limited"));
    expect(table().reactions.send(account("ann", 0), "🙂", 0)).toMatchObject({ ok: true });
  });

  it("takes a sticker from who owns its pack and from nobody else", async () => {
    const { reactions } = table({ ann: ["stickers.moods"], ben: ["stickers.moods"] });
    expect(await reactions.send(account("ann", 0), SLEEPY, 0)).toEqual({ ok: true, seat: 0, reactionId: SLEEPY });
    expect(await reactions.send(account("ben", 1), BRAVO, 0)).toEqual(refused("reaction_not_owned"));
    expect(await reactions.send(account("eve", 2), SLEEPY, 0)).toEqual(refused("reaction_not_owned"));
    expect(await reactions.send(guest(3), SLEEPY, 0)).toEqual(refused("reaction_not_owned"));
  });

  it("reads what an account owns once, not with every sticker", async () => {
    const { reactions, reads } = table({ ann: ["stickers.moods", "stickers.respect"] });
    await reactions.send(account("ann", 0), SLEEPY, 0);
    expect(reactions.send(account("ann", 0), SLEEPY, 5_000)).toMatchObject({ ok: true });
    expect(reactions.send(account("ann", 0), BRAVO, 10_000)).toMatchObject({ ok: true });
    expect(reads).toEqual(["ann"]);
  });

  it("knows a pack bought during the game, and asks for a missing one no more often than one may react", async () => {
    const { reactions, reads, owned } = table();
    expect(await reactions.send(account("ann", 0), SLEEPY, 0)).toEqual(refused("reaction_not_owned"));
    for (let now = 1; now < 5_000; now += 500) {
      expect(reactions.send(account("ann", 0), SLEEPY, now)).toEqual(refused("reaction_rate_limited"));
    }
    expect(reads).toEqual(["ann"]);
    owned["ann"] = ["stickers.moods"];
    expect(await reactions.send(account("ann", 0), SLEEPY, 5_000)).toMatchObject({ ok: true });
  });

  it("refuses who plays no seat, and it costs them nothing", () => {
    const { reactions, reads } = table();
    let seat: number | undefined = undefined;
    const sender: TableSender = { userId: "ann", seatNow: () => seat };
    expect(reactions.send(sender, SLEEPY, 0)).toEqual(refused("not_playing"));
    expect(reads).toEqual([]);
    seat = 1;
    expect(reactions.send(sender, "🙂", 0)).toMatchObject({ ok: true, seat: 1 });
  });

  it("refuses a sticker whose sender left while their packs were read", async () => {
    const { reactions } = table({ ann: ["stickers.moods"] });
    let seat: number | undefined = 1;
    const sent = reactions.send({ userId: "ann", seatNow: () => seat }, SLEEPY, 0);
    seat = undefined;
    expect(await sent).toEqual(refused("not_playing"));
  });

  it("passes on that what the account owns could not be read, and asks again the next time", async () => {
    let broken = true;
    const reactions = new TableReactions(async () => {
      if (broken) throw new Error("no database");
      return ["stickers.moods"];
    });
    await expect(reactions.send(account("ann", 0), SLEEPY, 0)).rejects.toThrow("no database");
    broken = false;
    expect(await reactions.send(account("ann", 0), SLEEPY, 5_000)).toMatchObject({ ok: true });
  });
});
