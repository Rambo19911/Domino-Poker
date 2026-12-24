// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LivePicture, type Cue } from "../../components/live/LivePicture";
import { forgetClips } from "../../lib/live/clips";

/** A picture that moves: at rest it goes round and round, and now and then it shows something once. */

const motion = vi.hoisted(() => ({ allowed: true }));
vi.mock("../../lib/effects/motion", async (original) => ({ ...(await original<object>()), effectsAllowed: () => motion.allowed }));

/** The pictures the page has begun to load by itself; each is told when it has come. */
let loading: { src: string; onload: (() => void) | null }[] = [];
const answers = new Map<string, () => Promise<unknown>>();
let made = 0;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("Image", class {
    src = "";
    onload: (() => void) | null = null;
    constructor() {
      loading.push(this);
    }
  });
  vi.stubGlobal("fetch", (path: string) => (answers.get(path) ?? (async () => ({ ok: true, blob: async () => new Blob(["x"]) })))());
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:${(made += 1)}`);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  forgetClips();
  loading = [];
  answers.clear();
  made = 0;
  motion.allowed = true;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** The picture at rest has come: the browser knows the format. */
const comes = () => act(() => loading.at(-1)!.onload!());
const picture = (cue: Cue | null = null) => <LivePicture className="face" still="/still.webp" loop="/rest.avif" cue={cue} />;
const shown = () => [...document.querySelectorAll("img")].map((image) => image.getAttribute("src"));
const settle = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
/** The style sheet's animation of the newest picture has come to its end. */
const ends = (animationName: string) => {
  const event = new Event("animationend", { bubbles: true });
  Object.assign(event, { animationName });
  fireEvent([...document.querySelectorAll("img")].at(-1)!, event);
};

it("is the still picture until the moving one has come, so that nothing is ever empty", () => {
  render(picture());
  expect(shown()).toEqual(["/still.webp"]);
  expect(loading.map(({ src }) => src)).toEqual(["/rest.avif"]);
  act(() => loading[0]!.onload!());
  expect(shown()).toEqual(["/rest.avif"]);
});

describe("a cue", () => {
  it("is played once over the picture at rest, from its first frame each time, and then taken away", async () => {
    const { rerender } = render(picture());
    comes();
    rerender(picture({ key: "1.2", clip: "/rage.avif" }));
    await settle();
    expect(shown()).toEqual(["/rest.avif", "blob:1"]);
    // The game goes on and nothing new is felt: what plays plays to its end.
    rerender(picture(null));
    rerender(picture({ key: "1.2", clip: "/rage.avif" }));
    await settle();
    expect(shown()).toEqual(["/rest.avif", "blob:1"]);
    ends("liveCueOut");
    expect(shown()).toEqual(["/rest.avif"]);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:1");
    rerender(picture({ key: "1.5", clip: "/rage.avif" }));
    await settle();
    expect(shown()).toEqual(["/rest.avif", "blob:2"]);
  });

  it("gives way to a newer one, which comes in over it", async () => {
    const { rerender } = render(picture({ key: "1", clip: "/rage.avif" }));
    comes();
    await settle();
    rerender(picture({ key: "2", clip: "/laugh.avif" }));
    await settle();
    expect(shown()).toEqual(["/rest.avif", "blob:1", "blob:2"]);
    ends("liveCueIn");
    expect(shown()).toEqual(["/rest.avif", "blob:2"]);
  });

  it("that comes too late is not shown: the moment has passed", async () => {
    answers.set("/rage.avif", () => new Promise((resolve) => void setTimeout(() => resolve({ ok: true, blob: async () => new Blob(["x"]) }), 2_000)));
    render(picture({ key: "1", clip: "/rage.avif" }));
    comes();
    await settle(2_500);
    expect(shown()).toEqual(["/rest.avif"]);
  });

  it("whose file does not come leaves the picture as it is, and is asked for again the next time", async () => {
    answers.set("/rage.avif", async () => Promise.reject(new Error("offline")));
    const { rerender } = render(picture({ key: "1", clip: "/rage.avif" }));
    comes();
    await settle();
    expect(shown()).toEqual(["/rest.avif"]);
    answers.clear();
    rerender(picture({ key: "2", clip: "/rage.avif" }));
    await settle();
    expect(shown()).toEqual(["/rest.avif", "blob:1"]);
  });
});

it("shows no cue where the picture at rest cannot be shown: the browser does not know the format", async () => {
  render(picture({ key: "1", clip: "/rage.avif" }));
  await settle();
  expect(shown()).toEqual(["/still.webp"]);
});

it.each([
  ["for who wants less motion, and on a computer that is spared", () => void (motion.allowed = false)],
  ["where each byte is paid for", () => vi.stubGlobal("navigator", { connection: { saveData: true } })]
])("stands still and loads nothing %s", async (_, given) => {
  given();
  render(picture({ key: "1", clip: "/rage.avif" }));
  await settle();
  expect(shown()).toEqual(["/still.webp"]);
  expect(loading).toEqual([]);
});

it("leaves nothing behind when it goes", async () => {
  const { unmount } = render(picture({ key: "1", clip: "/rage.avif" }));
  comes();
  await settle();
  unmount();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:1");
});
