// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LivePicture, type Cue } from "../../components/live/LivePicture";
import { after, endWorld, later, missing, startWorld, world } from "../teams/filmKit";

/** A picture on clear ground that a clip changes into another one: nothing may be seen through the clip, and at the end the new one stands there. */

/** The pictures that do not come, or not at once: by their address. */
const never = new Set<string>();
const waits = new Map<string, number>();
/** What the page has loaded by itself. */
let loaded: string[] = [];

beforeEach(() => {
  startWorld();
  loaded = [];
  told = [];
  vi.stubGlobal(
    "Image",
    class {
      onload: (() => void) | null = null;
      #src = "";
      get src() {
        return this.#src;
      }
      set src(src: string) {
        this.#src = src;
        loaded.push(src);
        void this.decode().then(() => this.onload?.(), () => undefined);
      }
      async decode() {
        const ms = waits.get(this.#src);
        if (ms !== undefined) await new Promise((resolve) => void setTimeout(resolve, ms));
        if (never.has(this.#src)) throw new DOMException("The source image cannot be decoded.", "EncodingError");
      }
    }
  );
});
afterEach(() => {
  cleanup();
  endWorld();
  never.clear();
  waits.clear();
  document.documentElement.removeAttribute("data-theme-motion");
});

const GROWS_MS = 2_500;
const growsTo = (level: number): Cue => ({ key: `level-${level}`, clip: `/grow-${level}.avif`, ms: GROWS_MS });
/** What the picture has told, in its order. */
let told: string[] = [];
const crystal = (level: number, cue: Cue | null = null) => (
  <LivePicture className="crystal" clear still={`/still-${level}.avif`} loop={`/loop-${level}.avif`} cue={cue} onBegin={(moves) => told.push(moves ? "begins" : "stands")} onEnd={() => told.push("ends")} />
);

/** What lies on the page from the lowest to the highest, each with the part it plays while a clip does. */
const layers = () => [...document.querySelectorAll("img")].map((image) => [image.className.replace(/^crystal ?/, ""), image.getAttribute("src")].filter(Boolean).join(" "));

const AT_REST_8 = ["/loop-8.avif"];
const seen = (isHidden: boolean): void => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(isHidden ? "hidden" : "visible");
  document.dispatchEvent(new Event("visibilitychange"));
};

/** Level 7 stands there, then the team comes to level 8. */
async function grow() {
  const page = render(crystal(7));
  await later();
  page.rerender(crystal(8, growsTo(8)));
  await later();
  return page;
}

it("a clip of 2,500 ms is gone after 2,500 ms, and the new picture is under it", async () => {
  await grow();
  expect(layers()).toEqual(["liveUnder /still-8.avif", "liveFilm blob:1", "liveBefore /loop-7.avif"]);
  await later(GROWS_MS - 1);
  expect(layers()).toContain("liveFilm blob:1");
  await later(1);
  expect(layers()).toEqual(AT_REST_8);
  expect([...world.held], "its address is given back").toEqual([]);
});

const lengths = () => [...document.querySelectorAll("img")].map((image) => image.style.getPropertyValue("--cue-ms"));

it("tells the style sheet how long the clip is; without a length it is four seconds", async () => {
  const { rerender } = await grow();
  expect(lengths()).toEqual(["2500ms", "2500ms", "2500ms"]);
  await later(GROWS_MS);
  expect(lengths()).toEqual([""]);
  rerender(crystal(9, { key: "level-9", clip: "/grow-9.avif" }));
  await later();
  await later(3_999);
  expect(layers()).toContain("liveFilm blob:2");
  await later(1);
  expect(layers()).toEqual(["/loop-9.avif"]);
});

it("a clip over a picture that stays the same has a length of its own as well", async () => {
  const boss = (cue: Cue | null) => <LivePicture still="/boss.webp" loop="/boss.avif" cue={cue} />;
  const { rerender } = render(boss({ key: "1", clip: "/laugh.avif", ms: 1_500 }));
  await later();
  expect([layers(), lengths()]).toEqual([["/boss.avif", "liveCue blob:1"], ["", "1500ms"]]);
  rerender(boss({ key: "2", clip: "/rage.avif" }));
  await later();
  expect(lengths()).toEqual(["", "1500ms", "4000ms"]);
});

it("a picture that changes only while the clip runs is under it, and stands there at the end", async () => {
  const { rerender } = render(crystal(7));
  await later();
  rerender(crystal(7, growsTo(8)));
  await later();
  expect(layers()).toEqual(["liveUnder /still-7.avif", "liveFilm blob:1", "liveBefore /loop-7.avif"]);
  await later(1_000);
  rerender(crystal(8, growsTo(8)));
  await later();
  expect(layers()).toEqual(["liveUnder /still-8.avif", "liveFilm blob:1", "liveBefore /loop-7.avif"]);
  await later(GROWS_MS);
  expect(layers()).toEqual(AT_REST_8);
});

it("the picture that stands there is the same element until the clip lies on it, and the new one is not taken for it", async () => {
  const { rerender } = render(crystal(7));
  await later();
  const seven = document.querySelector("img");
  rerender(crystal(8, growsTo(8)));
  await later();
  expect(document.querySelector(".liveBefore")).toBe(seven);
  const eight = document.querySelector(".liveUnder");
  await later(GROWS_MS);
  expect([...document.querySelectorAll("img")]).toEqual([eight]);
});

it("the new loop does not run under the clip: it is to begin at its first picture", async () => {
  await grow();
  expect(loaded).toContain("/loop-8.avif");
  expect(layers()).not.toContain("liveUnder /loop-8.avif");
});

it("a loop that comes after the clip has ended finds the new still there", async () => {
  waits.set("/loop-8.avif", 2 * GROWS_MS);
  await grow();
  await later(GROWS_MS);
  expect(layers()).toEqual(["/still-8.avif"]);
  await later(GROWS_MS);
  expect(layers()).toEqual(AT_REST_8);
});

describe("until it is known whether the clip comes, what stood there stays", () => {
  it("and the clip begins when it and the picture it ends in are here", async () => {
    waits.set("/still-8.avif", 300);
    await grow();
    await later(299);
    expect(layers()).toEqual(["/loop-7.avif"]);
    await later(1);
    expect(layers()).toContain("liveFilm blob:1");
  });

  it.each([
    ["the clip is not there", () => void world.answers.set("/grow-8.avif", missing)],
    ["the clip cannot be played here", () => void never.add("blob:1")],
    ["the new still does not come", () => void never.add("/still-8.avif")]
  ])("and then the new one stands there: %s", async (_, given) => {
    given();
    await grow();
    expect(layers()).toEqual(AT_REST_8);
    expect([...world.held]).toEqual([]);
  });

  it("but not for long: a clip that comes later is not shown any more", async () => {
    world.answers.set("/grow-8.avif", after(2_000));
    await grow();
    await later(699);
    expect(layers()).toEqual(["/loop-7.avif"]);
    await later(1);
    expect(layers()).toEqual(AT_REST_8);
    await later(3_000);
    expect(layers()).toEqual(AT_REST_8);
    expect([...world.held]).toEqual([]);
  });

  it("unless the cue is taken back: then the new one is there, and no clip begins", async () => {
    world.answers.set("/grow-8.avif", after(300));
    const { rerender } = await grow();
    rerender(crystal(8));
    await later(1_000);
    expect(layers()).toEqual(AT_REST_8);
  });
});

it.each([
  ["less motion is wanted", () => void (world.lessMotion = true)],
  ["the effects are off on this computer", () => void (document.documentElement.dataset.themeMotion = "static")],
  ["each byte is paid for", () => vi.stubGlobal("navigator", { connection: { saveData: true } })]
])("where %s the new still is there, and nothing that moves is asked for", async (_, given) => {
  given();
  await grow();
  expect(layers()).toEqual(["/still-8.avif"]);
  expect([world.asked, loaded]).toEqual([[], []]);
});

describe("two clips one after the other", () => {
  it("the second begins over the first one, and at the end the second picture stands there", async () => {
    const { rerender } = await grow();
    await later(1_000);
    rerender(crystal(9, growsTo(9)));
    await later();
    expect(layers()).toEqual(["liveUnder /still-9.avif", "liveFilm blob:2", "liveBefore blob:1"]);
    await later(GROWS_MS - 1);
    expect(layers(), "the end of the first is not the end of the second").toContain("liveFilm blob:2");
    await later(1);
    expect(layers()).toEqual(["/loop-9.avif"]);
    expect([...world.held]).toEqual([]);
  });

  it("the first fades by an animation of another name than it played by: one of the same name would go on where it is, and be over", () => {
    const sheet = readFileSync(join(import.meta.dirname, "../../styles/live.css"), "utf8");
    const animationOf = (part: string) => new RegExp(`\\.${part} \\{\\s*animation: (\\w+)`).exec(sheet)?.[1];
    expect([animationOf("liveFilm"), animationOf("liveBefore")]).toEqual([expect.any(String), expect.any(String)]);
    expect(animationOf("liveBefore")).not.toBe(animationOf("liveFilm"));
  });

  it("the first plays on where the second does not come, and ends in the second picture", async () => {
    const { rerender } = await grow();
    world.answers.set("/grow-9.avif", missing);
    rerender(crystal(9, growsTo(9)));
    await later();
    expect(layers()).toEqual(["liveUnder /still-9.avif", "liveFilm blob:1", "liveBefore /loop-7.avif"]);
    await later(GROWS_MS);
    expect(layers()).toEqual(["/loop-9.avif"]);
  });

  it("the first is left out when the second comes before it has begun", async () => {
    world.answers.set("/grow-8.avif", after(300));
    const { rerender } = await grow();
    rerender(crystal(9, growsTo(9)));
    await later();
    expect(layers()).toEqual(["liveUnder /still-9.avif", "liveFilm blob:1", "liveBefore /loop-7.avif"]);
    await later(1_000);
    expect(layers()).toContain("liveFilm blob:1");
    expect([...world.held]).toEqual(["blob:1"]);
  });
});

it("is not played again by the same cue, whatever the page draws meanwhile", async () => {
  const { rerender } = await grow();
  rerender(crystal(8, { ...growsTo(8) }));
  await later(GROWS_MS);
  rerender(crystal(8));
  rerender(crystal(8, growsTo(8)));
  await later();
  expect(layers()).toEqual(AT_REST_8);
  expect(world.made).toEqual(["blob:1"]);
});

it("a page that is hidden in the middle has the new picture at once, and nothing goes on in it", async () => {
  await grow();
  await later(100);
  seen(true);
  await later();
  expect(layers()).toEqual(AT_REST_8);
  expect([...world.held]).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
  seen(false);
  await later(GROWS_MS);
  expect(layers()).toEqual(AT_REST_8);
});

it.each([
  ["while the clip plays", 0],
  ["while it is on the way", 300]
])("taken off the page %s it leaves nothing behind", async (_, comesAfter) => {
  world.answers.set("/grow-8.avif", after(comesAfter));
  const { unmount } = await grow();
  await later(comesAfter === 0 ? 100 : 0);
  unmount();
  await later(1_000);
  expect([...world.held]).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
});

it("plays once also where React mounts everything twice", async () => {
  const page = render(<StrictMode>{crystal(7)}</StrictMode>);
  await later();
  page.rerender(<StrictMode>{crystal(8, growsTo(8))}</StrictMode>);
  await later();
  expect(layers()).toHaveLength(3);
  await later(GROWS_MS);
  expect(layers()).toEqual(AT_REST_8);
  expect([...world.held]).toEqual([]);
});

it("a new picture without a cue takes the old one's place in the same element, so that the browser holds the old one until it is here", async () => {
  const { rerender } = render(crystal(7));
  await later();
  const element = document.querySelector("img");
  rerender(crystal(8));
  await later();
  expect(layers()).toEqual(AT_REST_8);
  expect(document.querySelector("img")).toBe(element);
});

describe("tells whoever plays a sound to it", () => {
  it("when the film begins, with the film on the page, and when it is over; each once", async () => {
    const { rerender } = await grow();
    expect([told, layers().includes("liveFilm blob:1")]).toEqual([["begins"], true]);
    rerender(crystal(8, { ...growsTo(8) }));
    await later(GROWS_MS - 1);
    expect(told).toEqual(["begins"]);
    await later(1);
    expect(told).toEqual(["begins", "ends"]);
    await later(5_000);
    expect(told).toEqual(["begins", "ends"]);
  });

  it("not before the film has come", async () => {
    world.answers.set("/grow-8.avif", after(300));
    await grow();
    await later(299);
    expect(told).toEqual([]);
    await later(1);
    expect(told).toEqual(["begins"]);
  });

  it.each([
    ["the film does not come", () => void world.answers.set("/grow-8.avif", missing)],
    ["it comes too late", () => void world.answers.set("/grow-8.avif", after(2_000))],
    ["less motion is wanted", () => void (world.lessMotion = true)]
  ])("that the new picture simply stands there when %s: then nothing ends either", async (_, given) => {
    given();
    await grow();
    await later(4_000);
    expect(told).toEqual(["stands"]);
  });

  it("that it is over when the page is hidden in the middle, once", async () => {
    await grow();
    await later(100);
    seen(true);
    await later(GROWS_MS);
    expect(told).toEqual(["begins", "ends"]);
  });

  it("nothing more once it is taken off the page, nor of a cue that was taken back", async () => {
    const { unmount } = await grow();
    unmount();
    await later(GROWS_MS);
    expect(told).toEqual(["begins"]);
    told = [];
    world.answers.set("/grow-9.avif", after(300));
    const { rerender } = render(crystal(8));
    await later();
    rerender(crystal(9, growsTo(9)));
    await later();
    rerender(crystal(9));
    await later(4_000);
    expect(told).toEqual([]);
  });

  it("of a second film that begins over the first one: that one ends, and not twice", async () => {
    const { rerender } = await grow();
    await later(1_000);
    rerender(crystal(9, growsTo(9)));
    await later(GROWS_MS);
    expect(told).toEqual(["begins", "begins", "ends"]);
  });
});
