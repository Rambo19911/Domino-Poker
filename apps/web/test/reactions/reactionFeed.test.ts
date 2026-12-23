import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ReactionNews } from "../../lib/reactions/news";
import { ReactionFeed } from "../../lib/reactions/reactionFeed";

// What a table shows of the reactions to it, by its server's word and the player's own.

const ME = 2;
const shown = (seat: number, reactionId: Extract<ReactionNews, { kind: "shown" }>["reactionId"]): ReactionNews => ({ kind: "shown", seat, reactionId });

beforeEach(() => void vi.useFakeTimers({ now: 10_000 }));
afterEach(() => void vi.useRealTimers());

function table(self: number | null = ME, online = true) {
  const sent: string[] = [];
  const feed = new ReactionFeed(self);
  const react = (id: Parameters<ReactionFeed["react"]>[0]) => feed.react(id, (each) => online && sent.push(each) > 0);
  const over = (seat: number) => feed.get().bubbles[seat]?.reactionId;
  return { feed, sent, react, over };
}

describe("a reaction at a table", () => {
  it("is shown over its seat for two and a half seconds", () => {
    const { feed, over } = table();
    feed.hear(shown(1, "🙂"));
    expect(over(1)).toBe("🙂");
    vi.advanceTimersByTime(2_499);
    expect(over(1)).toBe("🙂");
    vi.advanceTimersByTime(1);
    expect(over(1)).toBeUndefined();
  });

  it("gives way to the player's next one, which has its own full time", () => {
    const { feed, over } = table();
    feed.hear(shown(1, "🙂"));
    const first = feed.get().bubbles[1]!;
    vi.advanceTimersByTime(2_000);
    feed.hear(shown(1, "sticker.bravo"));
    feed.hear(shown(3, "😂"));
    expect(over(1)).toBe("sticker.bravo");
    expect(feed.get().bubbles[1]!.nth, "drawn anew").not.toBe(first.nth);
    vi.advanceTimersByTime(2_000);
    expect([over(1), over(3)]).toEqual(["sticker.bravo", "😂"]);
    vi.advanceTimersByTime(500);
    expect([over(1), over(3)]).toEqual([undefined, undefined]);
  });

  it("tells whoever draws it of each change, and nobody who has stopped listening", () => {
    const { feed } = table();
    const listener = vi.fn();
    const stop = feed.subscribe(listener);
    feed.hear(shown(1, "🙂"));
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    feed.hear(shown(1, "😂"));
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("the player's own", () => {
  it("is over their seat at once, and the server's word for it does not start it again", () => {
    const { feed, sent, react, over } = table();
    react("sticker.bravo");
    expect(sent).toEqual(["sticker.bravo"]);
    expect(over(ME)).toBe("sticker.bravo");
    const { nth } = feed.get().bubbles[ME]!;
    vi.advanceTimersByTime(300);
    feed.hear(shown(ME, "sticker.bravo"));
    expect(feed.get().bubbles[ME]!.nth).toBe(nth);
    vi.advanceTimersByTime(2_200);
    expect(over(ME)).toBeUndefined();
  });

  it("does not come back when the server's word is later than the bubble", () => {
    const { feed, react, over } = table();
    react("🙂");
    vi.advanceTimersByTime(3_000);
    feed.hear(shown(ME, "🙂"));
    expect(over(ME)).toBeUndefined();
  });

  it("is followed by a wait of five seconds from the server's word, in which nothing is sent", () => {
    const { feed, sent, react } = table();
    react("🙂");
    expect(feed.get().waitUntil).toBe(15_000);
    vi.advanceTimersByTime(400);
    feed.hear(shown(ME, "🙂"));
    expect(feed.get().waitUntil).toBe(15_400);
    react("😂");
    vi.advanceTimersByTime(4_999);
    react("😂");
    expect(sent).toEqual(["🙂"]);
    vi.advanceTimersByTime(1);
    expect(feed.get().waitUntil).toBeNull();
    react("😂");
    expect(sent).toEqual(["🙂", "😂"]);
  });

  it("is neither shown nor waited for when it could not go", () => {
    const { feed, react, over } = table(ME, false);
    react("🙂");
    expect(over(ME)).toBeUndefined();
    expect(feed.get().waitUntil).toBeNull();
  });

  it("cannot be sent by one who only watches", () => {
    const { sent, react } = table(null);
    react("🙂");
    expect(sent).toEqual([]);
  });
});

describe("a refusal", () => {
  it.each(["reaction_not_owned", "not_playing"] as const)("takes the bubble back and is told for a few seconds: %s", (reason) => {
    const { feed, react, over } = table();
    react("sticker.bravo");
    feed.hear({ kind: "refused", reason });
    expect(over(ME)).toBeUndefined();
    expect(feed.get().refusal).toBe(reason);
    vi.advanceTimersByTime(4_000);
    expect(feed.get().refusal).toBeNull();
  });

  it("of one that came too soon starts the wait anew, and the wait says it all", () => {
    const { feed, react, over } = table();
    react("🙂");
    vi.advanceTimersByTime(1_000);
    feed.hear({ kind: "refused", reason: "reaction_rate_limited" });
    expect(over(ME)).toBeUndefined();
    expect(feed.get()).toMatchObject({ waitUntil: 16_000, refusal: null });
  });

  it("is forgotten with the player's next reaction, and leaves the others' bubbles", () => {
    const { feed, react, over } = table();
    feed.hear(shown(1, "😂"));
    react("sticker.bravo");
    feed.hear({ kind: "refused", reason: "reaction_not_owned" });
    expect(over(1)).toBe("😂");
    vi.advanceTimersByTime(5_000);
    react("🙂");
    expect(feed.get().refusal).toBeNull();
  });

  it("that nothing was sent for says nothing", () => {
    const { feed } = table();
    feed.hear({ kind: "refused", reason: "reaction_not_owned" });
    expect(feed.get().refusal).toBeNull();
  });
});

it("left behind, a table's timers stop", () => {
  const { feed, react } = table();
  react("🙂");
  feed.stop();
  expect(vi.getTimerCount()).toBe(0);
});
