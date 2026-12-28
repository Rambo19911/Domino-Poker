// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { StrictMode, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SocialLineProvider } from "../../lib/social/SocialLineProvider";
import { SwitchBoard } from "../../lib/switches/SwitchBoard";
import { SwitchesProvider } from "../../lib/switches/SwitchesProvider";
import { useSwitches } from "../../lib/switches/useSwitches";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { SwitchesServer } from "./switchesServer";

const MINUTE = 60_000;
let server: SwitchesServer;
/** How often the button of `social` was drawn. */
let drawn = 0;

/** A button as a part of the game would draw it: its place is there while the part counts as on, itself once that is known. */
function Part({ of }: { readonly of: "social" | "inviteBonus" }) {
  if (of === "social") drawn += 1;
  const { isSettled, isOn } = useSwitches();
  if (!isOn(of)) return null;
  return <p data-testid={of}>{isSettled ? "button" : "its place"}</p>;
}
const shows = (of: "social" | "inviteBonus" = "social"): string => screen.queryByTestId(of)?.textContent ?? "nothing";

function App({ token = null, only }: { readonly token?: string | null; readonly only?: "social" | "line" }) {
  return (
    <SocialLineProvider token={token}>
      {only !== "line" && (
        <SwitchesProvider>
          <Part of="social" />
          {only === undefined && <Part of="inviteBonus" />}
        </SwitchesProvider>
      )}
    </SocialLineProvider>
  );
}
/** As a development build does it: whatever begins with a component begins twice. */
const open = (page: ReactElement) => render(page, { wrapper: StrictMode });

const settle = (): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(0)));
async function happens(what: () => void): Promise<void> {
  act(what);
  await settle();
}
const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

const STATE = { type: "SOCIAL_STATE", now: 1, online: [], unread: {} };
const switched = (...off: readonly string[]) => ({ type: "SOCIAL_SWITCHES", off });
/** The line opens, and its server says `frames`. */
const lineSays = (...frames: readonly object[]): Promise<void> => happens(() => frames.forEach((frame) => StubSocket.last.emit(frame)));
const lineOpens = (...frames: readonly object[]): Promise<void> => happens(() => [...frames].forEach((frame, nth) => (nth === 0 ? StubSocket.last.up() : StubSocket.last).emit(frame)));

/** Another tab is in front of the page, or the page is in front again. */
function look(state: "hidden" | "visible"): Promise<void> {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  return happens(() => void document.dispatchEvent(new Event("visibilitychange")));
}

beforeEach(() => {
  vi.useFakeTimers();
  stubSockets();
  server = SwitchesServer.stub();
  drawn = 0;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a part that is off", () => {
  it("is not there once the server says so, and the others stay", async () => {
    open(<App />);
    await happens(() => server.off(1, "social"));
    expect([shows("social"), shows("inviteBonus")]).toEqual(["nothing", "button"]);
  });

  it("goes and comes while the page is open, as the line tells it", async () => {
    open(<App token="token-1" />);
    await happens(() => server.off(1));
    await lineOpens(STATE);
    await happens(() => server.off(2));
    expect(shows()).toBe("button");

    await lineSays(switched("social", "inviteBonus"));
    expect([shows("social"), shows("inviteBonus")]).toEqual(["nothing", "nothing"]);
    await lineSays(switched("inviteBonus"));
    expect([shows("social"), shows("inviteBonus")]).toEqual(["button", "nothing"]);
    expect(server.asked, "what the line tells is not asked for").toBe(2);
  });
});

describe("one answer for the whole page", () => {
  it("is asked for once, however many parts read it and whenever they come", async () => {
    const { rerender } = open(<App only="social" />);
    await happens(() => server.off(1, "inviteBonus"));
    rerender(<App />);
    await settle();
    expect([shows("social"), shows("inviteBonus")]).toEqual(["button", "nothing"]);
    expect(server.asked).toBe(1);
    expect(server.cacheOf(1), "the server itself").toBe("no-store");
  });

  it("tells nothing more to a part that is gone", () => {
    const board = new SwitchBoard(async () => null);
    const [here, gone] = [vi.fn(), vi.fn()];
    board.subscribe(here);
    board.subscribe(gone)();
    board.told(["social"]);
    expect([here.mock.calls.length, gone.mock.calls.length]).toEqual([1, 0]);
  });

  it("draws nothing again when it says the same once more, in whatever order", async () => {
    open(<App token="token-1" />);
    await happens(() => server.off(1, "social", "inviteBonus"));
    const before = drawn;
    await lineOpens(STATE);
    await happens(() => server.off(2, "inviteBonus", "social"));
    await lineSays(switched("social", "inviteBonus"));
    expect(drawn).toBe(before);
  });

  it("is that every part is on, outside the game", () => {
    open(<Part of="social" />);
    expect(shows()).toBe("button");
    expect(server.asked).toBe(0);
  });
});

describe("while nothing is known", () => {
  it("keeps the place of every part, and draws none", async () => {
    open(<App />);
    await settle();
    expect([shows("social"), shows("inviteBonus")]).toEqual(["its place", "its place"]);
  });

  it.each<[string, () => void]>([
    ["there is no server", () => server.fail(1)],
    ["it has an error", () => server.answer(1, { error: "internal_error" }, 500)],
    ["it is from before the switches", () => server.answer(1, { error: "not_found" }, 404)],
    ["another page answers in its place", () => server.answer(1, "<!doctype html>")],
    ["it names no parts", () => server.answer(1, {})],
    ["it says nothing", () => server.answer(1, null)],
    ["what it says is no list", () => server.answer(1, { off: "social" })]
  ])("ends with every part on when %s", async (_why, answer) => {
    open(<App />);
    await happens(answer);
    expect([shows("social"), shows("inviteBonus")]).toEqual(["button", "button"]);
    expect(server.asked, "not at once again").toBe(1);
  });

  it("ends with every part on when the answer never comes", async () => {
    // The browser's own clock is not the test's: it is wound by hand.
    const limit = new AbortController();
    const given = vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
    open(<App />);
    await pass(MINUTE);
    expect(shows()).toBe("its place");
    expect(given.mock.calls).toEqual([[10_000]]);
    await happens(() => limit.abort());
    expect([shows("social"), shows("inviteBonus")]).toEqual(["button", "button"]);
  });
});

describe("a server of another release", () => {
  it("may name a part this page does not know", async () => {
    open(<App token="token-1" />);
    await happens(() => server.answer(1, { off: ["teams", 7, null, "social"], type: "switches", since: 1 }));
    expect([shows("social"), shows("inviteBonus")]).toEqual(["nothing", "button"]);
    await lineOpens(STATE, switched("teams"));
    expect([shows("social"), shows("inviteBonus")]).toEqual(["button", "button"]);
  });

  it("has a part on that it does not name", async () => {
    open(<App />);
    await happens(() => server.off(1, "teams"));
    expect([shows("social"), shows("inviteBonus")]).toEqual(["button", "button"]);
  });
});

describe("a switch turned while the page connects", () => {
  it("is told before the line's first word, and an answer still on its way does not undo it", async () => {
    open(<App token="token-1" />);
    await lineOpens(switched("social"));
    expect(shows()).toBe("nothing");
    await happens(() => server.off(1));
    expect(shows(), "the answer may be older").toBe("nothing");
    await lineSays(STATE);
    await happens(() => server.off(2, "social"));
    expect(shows()).toBe("nothing");
  });

  it("is asked for as the line opens: nobody told of it between the page's first answer and that", async () => {
    open(<App token="token-1" />);
    await happens(() => server.off(1));
    await lineOpens(STATE);
    expect(server.asked).toBe(2);
    expect(shows(), "nothing goes away while it is asked").toBe("button");
    await happens(() => server.off(2, "social"));
    expect(shows()).toBe("nothing");
  });

  it("is what the last question brings, in whatever order the answers come", async () => {
    open(<App token="token-1" />);
    await lineOpens(STATE);
    await happens(() => server.off(2, "social"));
    await happens(() => server.off(1));
    expect(shows()).toBe("nothing");
  });

  it("does not end the waiting while a later question is open, and an earlier answer is better than none", async () => {
    open(<App token="token-1" />);
    await lineOpens(STATE);
    await happens(() => server.fail(1));
    expect(shows()).toBe("its place");
    await happens(() => server.off(2, "social"));
    expect(shows()).toBe("nothing");

    cleanup();
    server = SwitchesServer.stub();
    open(<App token="token-1" />);
    await lineOpens(STATE);
    await happens(() => server.fail(2));
    await happens(() => server.off(1, "social"));
    expect(shows()).toBe("nothing");
  });
});

/** A page that knows everything, on an open line. */
async function known(...off: readonly string[]) {
  const page = open(<App token="token-1" />);
  await happens(() => server.off(1, ...off));
  await lineOpens(STATE);
  await happens(() => server.off(2, ...off));
  expect(server.asked).toBe(2);
  return page;
}

describe("a line that was gone", () => {
  it("is asked after what was switched meanwhile, once it is back, and what is known stays until then", async () => {
    await known("social");
    await happens(() => StubSocket.last.end(1006));
    await pass(1_000);
    expect([server.asked, shows()]).toEqual([2, "nothing"]);
    await lineOpens(STATE);
    expect([server.asked, shows()]).toEqual([3, "nothing"]);
    await happens(() => server.off(3));
    expect(shows()).toBe("button");
  });

  it.each<[string, () => void]>([
    ["there is no answer", () => server.fail(3)],
    ["the answer makes no sense", () => server.answer(3, {})]
  ])("keeps what is known when it is back and %s", async (_why, answer) => {
    await known("social");
    await happens(() => StubSocket.last.end(1006));
    await pass(1_000);
    await lineOpens(STATE);
    await happens(answer);
    expect([server.asked, shows()]).toEqual([3, "nothing"]);
  });

  it("has ended for good without a word why: that is asked", async () => {
    await known();
    await happens(() => StubSocket.last.end(1006));
    await pass(1_000);
    expect(server.asked, "it is coming back").toBe(2);
    await happens(() => StubSocket.last.end(4008));
    expect(server.asked).toBe(3);
    await happens(() => server.off(3, "social"));
    expect(shows()).toBe("nothing");
  });

  it("has ended because its part is off, and said so: every page of the game would ask at once", async () => {
    await known();
    await lineSays(switched("social"));
    await happens(() => StubSocket.last.end(4008));
    expect([server.asked, shows()]).toEqual([2, "nothing"]);
  });
});

describe("a line whose part is switched off", () => {
  /** The shortest waits there are: chance cuts each to between a half and the whole. */
  const [FIRST, LATER] = [30_000, 150_000];
  let first: number;
  /** How often the page has knocked since it was open and knew everything. */
  const knocks = (): number => StubSocket.all.length - first;
  async function start() {
    const page = await known();
    first = StubSocket.all.length;
    return page;
  }
  /** Social goes off in the panel: the page is told, and its line closed. */
  const goesOff = async (): Promise<void> => {
    await lineSays(switched("social"));
    await happens(() => StubSocket.last.end(4008));
  };

  beforeEach(() => void vi.spyOn(Math, "random").mockReturnValue(0));

  it("comes back by itself once that is on again; until then the page asks now and then, and never at the door", async () => {
    await start();
    await goesOff();
    await pass(FIRST - 1);
    expect(server.asked).toBe(2);
    await pass(1);
    expect(server.asked).toBe(3);
    await happens(() => server.off(3, "social"));
    for (const nth of [4, 5]) {
      await pass(LATER - 1);
      expect(server.asked).toBe(nth - 1);
      await pass(1);
      expect(server.asked).toBe(nth);
      if (nth === 4) await happens(() => server.off(4, "social"));
    }
    expect([knocks(), shows()]).toEqual([0, "nothing"]);

    await happens(() => server.off(5));
    expect([knocks(), shows()]).toEqual([1, "button"]);
    await lineOpens(STATE);
    await pass(MINUTE * 60);
    expect([knocks(), server.asked], "asked once more as the line opened, as ever").toEqual([1, 6]);
  });

  it("asks also after an answer that did not come", async () => {
    await start();
    await goesOff();
    await pass(FIRST);
    await happens(() => server.fail(3));
    expect([knocks(), shows()]).toEqual([0, "nothing"]);
    await pass(LATER);
    await happens(() => server.off(4));
    expect(knocks()).toBe(1);
  });

  it("comes back also to a page that never heard why it went", async () => {
    await start();
    await happens(() => StubSocket.last.end(1006));
    await pass(1_000);
    await happens(() => StubSocket.last.end(4008));
    await happens(() => server.fail(3));
    expect(knocks(), "to come back after the break").toBe(1);
    await pass(FIRST);
    await happens(() => server.off(4));
    expect(knocks()).toBe(2);
  });

  it("is not asked for behind another tab, and at once when somebody comes back to the page after its time", async () => {
    await start();
    await goesOff();
    await look("hidden");
    await pass(9 * MINUTE);
    expect(server.asked).toBe(2);
    await look("visible");
    expect(server.asked).toBe(3);
    await happens(() => server.off(3, "social"));
    await look("hidden");
    await look("visible");
    expect(server.asked, "but not for each look").toBe(3);
    await pass(LATER);
    await happens(() => server.off(4));
    expect(knocks()).toBe(1);
  });

  it("knocks once for each answer when it is off again at the door, and begins with the short wait once it was open", async () => {
    await start();
    await goesOff();
    await pass(FIRST);
    await happens(() => server.off(3));
    await happens(() => StubSocket.last.end(4008));
    expect([knocks(), server.asked]).toEqual([1, 4]);
    await happens(() => server.off(4));
    await pass(LATER - 1);
    expect([knocks(), server.asked]).toEqual([1, 4]);
    await pass(1);
    await happens(() => server.off(5));
    expect(knocks()).toBe(2);
    await lineOpens(STATE);
    await goesOff();
    await pass(FIRST);
    expect(server.asked).toBe(7);
  });

  it("stays closed to an account the server refuses, whatever is switched", async () => {
    await start();
    await happens(() => StubSocket.last.end(4004));
    await happens(() => server.off(3));
    await pass(60 * MINUTE);
    expect([knocks(), server.asked]).toEqual([0, 3]);
  });

  it("is nobody's once the account has signed out or the game is gone, also when the answer is still on its way", async () => {
    const page = await start();
    await goesOff();
    await pass(FIRST);
    page.rerender(<App token={null} />);
    await happens(() => server.off(3, "social"));
    await pass(60 * MINUTE);
    expect([knocks(), server.asked]).toEqual([0, 3]);

    page.rerender(<App token="token-1" />);
    await happens(() => StubSocket.last.end(4008));
    page.rerender(<App token="token-1" only="line" />);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is nobody's either when its time came behind another tab, and the account signed out there", async () => {
    const page = await start();
    await goesOff();
    await look("hidden");
    await pass(FIRST);
    page.rerender(<App token={null} />);
    await look("visible");
    expect([knocks(), server.asked]).toEqual([0, 2]);
  });

  it("brings a crowd of pages back one by one", async () => {
    const pages = 60;
    let nth = 0;
    vi.mocked(Math.random).mockImplementation(() => (nth++ % pages) / pages);
    for (let page = 0; page < pages; page += 1) render(<App token="token-1" />);
    const lines = [...StubSocket.all];
    expect(lines).toHaveLength(pages);
    await happens(() => lines.forEach((line) => line.up().emit(STATE)));
    await happens(() => lines.forEach((line) => (line.emit(switched("social")), line.end(4008))));

    let answered = server.asked;
    const cameBack: number[] = [];
    for (let second = 0; second <= 60; second += 1) {
      const before = StubSocket.all.length;
      await pass(1_000);
      while (answered < server.asked) server.off(++answered);
      await settle();
      const back = StubSocket.all.slice(before);
      await happens(() => back.forEach((line) => line.up()));
      cameBack.push(back.length);
    }
    expect(cameBack.reduce((sum, count) => sum + count)).toBe(pages);
    expect(Math.max(...cameBack)).toBeLessThanOrEqual(4);
  });
});

describe("a page that is open for days", () => {
  it("asks again when somebody comes back to it, but not for each look", async () => {
    open(<App />);
    await happens(() => server.off(1));
    await look("hidden");
    await pass(10 * MINUTE - 1);
    await look("visible");
    expect(server.asked).toBe(1);

    await look("hidden");
    await pass(1);
    expect(server.asked, "nobody looks").toBe(1);
    await look("visible");
    expect(server.asked).toBe(2);
    expect(shows(), "nothing goes away while it is asked").toBe("button");
    await happens(() => server.off(2, "social"));
    expect(shows()).toBe("nothing");

    await look("hidden");
    await look("visible");
    expect(server.asked).toBe(2);
  });

  it("asks again as soon as there is a network, after a question that failed, and only then", async () => {
    open(<App />);
    await look("visible");
    expect(server.asked, "the first is still on its way").toBe(1);
    await happens(() => server.fail(1));
    await pass(MINUTE);
    expect(server.asked).toBe(1);
    await happens(() => void window.dispatchEvent(new Event("online")));
    expect(server.asked).toBe(2);
    await happens(() => server.off(2, "social"));
    expect(shows()).toBe("nothing");
    await happens(() => void window.dispatchEvent(new Event("online")));
    expect(server.asked).toBe(2);
  });

  it("asks nothing more once the game is gone", async () => {
    const { unmount } = open(<App token="token-1" />);
    unmount();
    await happens(() => server.fail(1));
    await look("visible");
    await happens(() => void window.dispatchEvent(new Event("online")));
    expect(server.asked).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
