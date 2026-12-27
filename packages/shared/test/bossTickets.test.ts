import { describe, expect, it } from "vitest";

import {
  BOSS_TICKETS,
  BOSS_TITLES,
  bossPoints,
  buyBossTicketSchema,
  finishBossTicketSchema,
  getStoreItem,
  getWearable,
  NO_FACTS,
  ownedWithRewards,
  startBossTicketSchema,
  titleName
} from "../src/index.js";

const UUID = "11111111-1111-4111-8111-11111111111A";
const titlesAt = (points: number): readonly string[] => ownedWithRewards([], { ...NO_FACTS, bossPoints: points });

describe("boss tickets", () => {
  it("cost and give what was decided, and none is an item of the store", () => {
    expect(BOSS_TICKETS).toEqual({ silver: { price: 25_000, points: 1 }, obsidian: { price: 100_000, points: 5 } });
    for (const tier of Object.keys(BOSS_TICKETS)) expect(getStoreItem(tier)).toBeUndefined();
  });

  it("points are those of the tickets won", () => {
    expect(bossPoints({ silver: 0, obsidian: 0 })).toBe(0);
    expect(bossPoints({ silver: 3, obsidian: 2 })).toBe(13);
  });
});

describe("the titles of boss points", () => {
  it.each([
    [0, []],
    [1, ["reward.title.boss-challenger"]],
    [9, ["reward.title.boss-challenger"]],
    [10, ["reward.title.boss-challenger", "reward.title.boss-hunter"]],
    [49, ["reward.title.boss-challenger", "reward.title.boss-hunter"]],
    [50, ["reward.title.boss-challenger", "reward.title.boss-hunter", "reward.title.boss-slayer"]]
  ])("at %i points", (points, titles) => {
    expect(titlesAt(points)).toEqual(titles);
  });

  it("are worn like any other title, by their names", () => {
    expect(BOSS_TITLES.map(({ id }) => titleName(id))).toEqual(["Boss Challenger", "Boss Hunter", "Boss Slayer"]);
    for (const { id } of BOSS_TITLES) expect(getWearable(id)?.kind).toBe("title");
  });

  it("stay with who has them where the points are not known: a client asks with what the server said is owned", () => {
    const owned = titlesAt(50);
    expect(ownedWithRewards([...owned, "theme.rain"])).toEqual([...owned, "theme.rain"]);
    expect(ownedWithRewards(["theme.rain"])).toEqual(["theme.rain"]);
  });
});

describe("what a request about a ticket may say", () => {
  it("reads one uuid the same however it is written", () => {
    expect(buyBossTicketSchema.parse({ tier: "silver", uuid: UUID })).toEqual({ tier: "silver", uuid: UUID.toLowerCase() });
    expect(startBossTicketSchema.parse({ ticketId: UUID })).toEqual({ ticketId: UUID.toLowerCase() });
    expect(finishBossTicketSchema.parse({ ticketId: UUID, placement: 4 })).toEqual({ ticketId: UUID.toLowerCase(), placement: 4 });
  });

  it("takes no other tier, id or place", () => {
    expect(buyBossTicketSchema.safeParse({ tier: "gold", uuid: UUID }).success).toBe(false);
    expect(buyBossTicketSchema.safeParse({ tier: "silver", uuid: "x" }).success).toBe(false);
    for (const placement of [0, 5, 1.5, "1", undefined]) expect(finishBossTicketSchema.safeParse({ ticketId: UUID, placement }).success, String(placement)).toBe(false);
  });
});
