import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SoundQueue, type QueuedSound } from "../../lib/audio/soundQueue";

/** What was played, each with the milliseconds since the test began. */
let heard: string[] = [];
let queue: SoundQueue;
const play = (sound: QueuedSound): void => void heard.push(`${sound} ${performance.now()}`);

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  heard = [];
  queue = new SoundQueue();
});
afterEach(() => void vi.useRealTimers());

const after = (ms: number): void => void vi.advanceTimersByTime(ms);

describe("the sounds of one step", () => {
  it.each(["roundWin", "matchWin"] as const)("are heard one after another: the tile at once, then the trick, then %s", (end) => {
    queue.add(["tilePlaced", "trickComplete", end], play);
    expect(heard).toEqual(["tilePlaced 0"]);
    after(5_000);
    expect(heard).toEqual(["tilePlaced 0", "trickComplete 350", `${end} 1050`]);
  });

  it("are the tile and then, 0.12 seconds after it, its points; a round's end comes behind both", () => {
    queue.add(["tilePlaced", "fivesScore3"], play);
    queue.add(["roundWin"], play);
    after(5_000);
    expect(heard).toEqual(["tilePlaced 0", "fivesScore3 120", "roundWin 820"]);
  });

  it("are heard at once when each is a step of its own, as against the computer", () => {
    for (const sound of ["tilePlaced", "trickComplete", "roundWin", "deal"] as const) {
      queue.add([sound], play);
      after(1_500);
    }
    expect(heard).toEqual(["tilePlaced 0", "trickComplete 1500", "roundWin 3000", "deal 4500"]);
  });
});

describe("the next step while a sound still waits", () => {
  it("is a tile: it is heard at once, and what waits keeps its time", () => {
    queue.add(["tilePlaced", "trickComplete"], play);
    after(200);
    queue.add(["tilePlaced"], play);
    after(5_000);
    expect(heard).toEqual(["tilePlaced 0", "tilePlaced 200", "trickComplete 350"]);
  });

  it("is a deal: it is heard at once, and what waits is dropped", () => {
    queue.add(["tilePlaced", "trickComplete", "roundWin"], play);
    after(700);
    queue.add(["deal"], play);
    after(5_000);
    expect(heard).toEqual(["tilePlaced 0", "trickComplete 350", "deal 700"]);
  });

  it("is the match's end: it does not go before the trick that waits", () => {
    queue.add(["tilePlaced", "trickComplete"], play);
    after(100);
    queue.add(["matchWin"], play);
    after(5_000);
    expect(heard).toEqual(["tilePlaced 0", "trickComplete 350", "matchWin 1050"]);
  });
});

describe("what waits", () => {
  it("is gone once dropped, and does not hold up what comes next", () => {
    queue.add(["tilePlaced", "trickComplete", "roundWin"], play);
    after(100);
    queue.drop();
    after(1_900);
    queue.add(["trickComplete"], play);
    expect(heard).toEqual(["tilePlaced 0", "trickComplete 2000"]);
  });

  it("is not heard when the page slept through its moment", () => {
    queue.add(["tilePlaced", "trickComplete"], play);
    // The clock ran on while the page's timers stood still.
    vi.spyOn(performance, "now").mockReturnValue(60_000);
    after(350);
    expect(heard).toEqual(["tilePlaced 0"]);
  });
});
