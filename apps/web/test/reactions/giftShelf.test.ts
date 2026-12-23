import type { SeatGift } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Player } from "../../lib/profile/player";
import { FLIGHT_MS, giftsShown, GiftShelf } from "../../lib/reactions/giftShelf";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const person = (name: string): Player => ({ kind: "guest", name, avatarSrc: null, loadout: undefined });
const [ANNA, BEN] = [person("Anna"), person("Ben")];

/** The table of one seat, as the server tells of it: `gift` before `table`. */
function shelf() {
  const one = new GiftShelf();
  const gift = (giver: Player, giftId: SeatGift["giftId"]) => one.hear({ fromSeat: giver === ANNA ? 0 : 2, toSeat: 1, giftId }, giver);
  const table = (giftId?: SeatGift["giftId"], count = 1) => one.table({ 1: giftId === undefined ? undefined : { giftId, count } });
  const seen = (...muted: Player[]) => {
    const { resting, flying } = giftsShown(one.get()[1], (player) => muted.includes(player));
    return { resting: resting && `${resting.giftId.slice(5)} ${resting.count}`, flying: flying && `${flying.giftId.slice(5)} from ${flying.fromSeat}` };
  };
  const landed = () => void vi.advanceTimersByTime(FLIGHT_MS);
  return { gift, table, seen, landed };
}

describe("the gifts by a player", () => {
  it("fly there from who gave them, and stay until the round ends: the last one, and how many they are", () => {
    const { gift, table, seen, landed } = shelf();
    gift(ANNA, "gift.rose");
    table("gift.rose");
    expect(seen()).toEqual({ resting: null, flying: "rose from 0" });
    landed();
    expect(seen()).toEqual({ resting: "rose 1", flying: null });
    gift(BEN, "gift.crown");
    table("gift.crown", 2);
    expect(seen(), "the first one stays until the second has come").toEqual({ resting: "rose 1", flying: "crown from 2" });
    landed();
    expect(seen()).toEqual({ resting: "crown 2", flying: null });
    table();
    expect(seen()).toEqual({ resting: null, flying: null });
  });

  it("each fly their own way when two are given at almost the same time", () => {
    const { gift, table, seen, landed } = shelf();
    gift(ANNA, "gift.rose");
    table("gift.rose");
    vi.advanceTimersByTime(FLIGHT_MS / 2);
    gift(BEN, "gift.crown");
    table("gift.crown", 2);
    vi.advanceTimersByTime(FLIGHT_MS / 2);
    expect(seen()).toEqual({ resting: "rose 1", flying: "crown from 2" });
    landed();
    expect(seen()).toEqual({ resting: "crown 2", flying: null });
  });

  it("are there at once for who comes in the middle of the round", () => {
    const { table, seen } = shelf();
    table("gift.bell", 3);
    expect(seen()).toEqual({ resting: "bell 3", flying: null });
  });

  it("of a muted player are not shown or counted, and come back with the voice", () => {
    const { gift, table, seen, landed } = shelf();
    gift(ANNA, "gift.rose");
    table("gift.rose");
    landed();
    gift(BEN, "gift.crown");
    table("gift.crown", 2);
    expect(seen(BEN)).toEqual({ resting: "rose 1", flying: null });
    landed();
    expect(seen(BEN).resting).toBe("rose 1");
    expect(seen(ANNA).resting).toBe("crown 1");
    expect(seen(ANNA, BEN).resting).toBeNull();
    expect(seen().resting).toBe("crown 2");
  });

  it("are as many as the table says, whatever was heard twice or not at all", () => {
    const { gift, table, seen, landed } = shelf();
    table("gift.rose");
    // Paid before the socket was lost: only the giver is told again.
    gift(ANNA, "gift.rose");
    expect(seen().resting).toBe("rose 1");
    // Two more, of which one was missed.
    gift(BEN, "gift.crown");
    table("gift.crown", 3);
    landed();
    expect(seen().resting).toBe("crown 3");
    expect(seen(BEN).resting).toBe("rose 2");
  });

  it("of the next round are new ones, also when nothing was drawn between the two", () => {
    const { gift, table, seen, landed } = shelf();
    gift(BEN, "gift.crown");
    table("gift.crown");
    landed();
    gift(ANNA, "gift.rose");
    table("gift.rose");
    landed();
    expect(seen(BEN).resting).toBe("rose 1");
    expect(seen(ANNA).resting).toBeNull();
  });

  it("only appear for who asked for less motion", () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
    const { gift, table, seen } = shelf();
    gift(ANNA, "gift.rose");
    table("gift.rose");
    vi.unstubAllGlobals();
    expect(seen()).toEqual({ resting: "rose 1", flying: null });
  });
});
