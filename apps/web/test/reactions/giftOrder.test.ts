import type { GiftRequest } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AGAIN_MS, ANSWER_MS, GiftOrder, PROBLEM_MS, TRIES } from "../../lib/reactions/giftOrder";
import type { GiftRefusal } from "../../lib/reactions/news";

beforeEach(() => void vi.useFakeTimers({ now: 10_000 }));
afterEach(() => void vi.useRealTimers());

const ROSE = { toSeat: 1, giftId: "gift.rose" } as const;

function order() {
  const requests: GiftRequest[] = [];
  const world = { online: true };
  const onPaid = vi.fn();
  const onRefused = vi.fn();
  const give = (request: GiftRequest): boolean => world.online && requests.push(request) > 0;
  const one = new GiftOrder(0, { give, onPaid, onRefused });
  const refuse = (reason: GiftRefusal): void => one.hear({ kind: "giftRefused", reason });
  const taken = (gift: { readonly toSeat: 1 | 2; readonly giftId: "gift.rose" | "gift.crown" } = ROSE): void => one.hear({ kind: "given", gift: { fromSeat: 0, ...gift } });
  return { one, requests, world, onPaid, onRefused, refuse, taken };
}
const names = (requests: readonly GiftRequest[]) => new Set(requests.map(({ uuid }) => uuid)).size;

describe("one press of the button is one payment", () => {
  it("goes once, however often it is pressed, and is paid when the table is told", () => {
    const { one, requests, onPaid, taken } = order();
    one.give(ROSE);
    one.give(ROSE);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject(ROSE);
    expect(requests[0]!.uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
    expect(one.get().sending).toEqual(ROSE);
    taken();
    // A cup's table answers the sender as well.
    one.hear({ kind: "giftTaken" });
    expect(onPaid.mock.calls).toEqual([[1_500]]);
    expect(one.get()).toEqual({ sending: null, waitUntil: 20_000, problem: null });
  });

  it("waits ten seconds before the next one, which is another gift", () => {
    const { one, requests, taken } = order();
    one.give(ROSE);
    taken();
    one.give(ROSE);
    expect(requests).toHaveLength(1);
    vi.advanceTimersByTime(10_000);
    expect(one.get().waitUntil).toBeNull();
    one.give(ROSE);
    expect(names(requests)).toBe(2);
  });

  it("is asked for again under the same name when nobody knows whether it was paid, and when the network was lost", () => {
    const { one, requests, world, onPaid, refuse, taken } = order();
    one.give(ROSE);
    refuse("again");
    expect(one.get().sending).toEqual(ROSE);
    vi.advanceTimersByTime(AGAIN_MS);
    expect(requests).toHaveLength(2);
    // The answer to this one is lost with the socket.
    world.online = false;
    vi.advanceTimersByTime(ANSWER_MS);
    world.online = true;
    vi.advanceTimersByTime(AGAIN_MS);
    expect(requests).toHaveLength(3);
    taken();
    expect(names(requests)).toBe(1);
    expect(onPaid).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    expect(requests).toHaveLength(3);
  });

  it("stops after a while and says so; pressed again it is still the same one", () => {
    const { one, requests, world, taken, onPaid } = order();
    world.online = false;
    one.give(ROSE);
    vi.advanceTimersByTime(TRIES * AGAIN_MS);
    expect(one.get()).toMatchObject({ sending: null, problem: "noAnswer" });
    vi.advanceTimersByTime(PROBLEM_MS);
    expect(one.get().problem).toBeNull();
    world.online = true;
    one.give(ROSE);
    vi.advanceTimersByTime(TRIES * ANSWER_MS);
    expect(names(requests)).toBe(1);
    one.give(ROSE);
    taken();
    expect(names(requests)).toBe(1);
    expect(onPaid).toHaveBeenCalledTimes(1);
  });

  it("after a plain refusal is over: the next press is a new gift, at once", () => {
    const { one, requests, refuse, onRefused, onPaid } = order();
    for (const [reason, problem] of [["short", "short"], ["notPlaying", "notPlaying"], ["guest", "guest"], ["other", "notSent"]] as const) {
      one.give(ROSE);
      refuse(reason);
      expect(one.get()).toEqual({ sending: null, waitUntil: null, problem });
    }
    expect(names(requests)).toBe(4);
    expect(onRefused).toHaveBeenCalledTimes(4);
    expect(onPaid).not.toHaveBeenCalled();
  });

  it("is not taken for another player's gift, nor for another gift of one's own", () => {
    const { one, taken } = order();
    one.give(ROSE);
    one.hear({ kind: "given", gift: { fromSeat: 2, ...ROSE } });
    taken({ toSeat: 2, giftId: "gift.crown" });
    expect(one.get().sending).toEqual(ROSE);
  });

  it("asks nothing more once the table is gone", () => {
    const { one, requests } = order();
    one.give(ROSE);
    one.stop();
    vi.advanceTimersByTime(60_000);
    expect(requests).toHaveLength(1);
  });
});
