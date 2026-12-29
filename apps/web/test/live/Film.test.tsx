// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Film } from "../../components/live/Film";
import { after, endWorld, later, missing, pictures, picturesCome, startWorld, world } from "../teams/filmKit";

/** A film on clear ground: shown once from its first picture, or as its last picture alone. */

const [onBegin, onEnd] = [vi.fn(), vi.fn()];
const SECONDS_4 = 4_000;
const film = (stands = false, lasts = SECONDS_4) => <Film className="here" src="/film.avif" poster="/last.webp" lasts={lasts} stands={stands} onBegin={onBegin} onEnd={onEnd} />;

beforeEach(() => {
  startWorld();
  for (const told of [onBegin, onEnd]) told.mockReset();
});
afterEach(() => {
  cleanup();
  endWorld();
});

it("is shown from an address of its own, tells when it begins and when it is over, and gives the address back", async () => {
  const { unmount } = render(film());
  await later();
  expect(pictures()).toEqual(["blob:1"]);
  expect(document.querySelector("img")!.className).toBe("here");
  expect(onBegin, "its first picture is not there yet").not.toHaveBeenCalled();
  await picturesCome();
  expect(onBegin.mock.calls).toEqual([[true]]);
  await later(SECONDS_4 - 1);
  expect(onEnd).not.toHaveBeenCalled();
  await later(1);
  expect(onEnd).toHaveBeenCalledOnce();
  expect(pictures(), "it lies still on its last picture").toEqual(["blob:1"]);
  unmount();
  expect([...world.held]).toEqual([]);
});

it("shown a second time has another address, for one address has one clock, and its file is asked for once", async () => {
  const { unmount } = render(film());
  await picturesCome();
  unmount();
  render(film());
  await picturesCome();
  expect(world.made).toEqual(["blob:1", "blob:2"]);
  expect([...world.held]).toEqual(["blob:2"]);
  expect(world.asked).toEqual(["/film.avif"]);
});

it("tells nothing any more once it is gone", async () => {
  const { unmount } = render(film());
  await picturesCome();
  unmount();
  await later(2 * SECONDS_4);
  expect(onEnd).not.toHaveBeenCalled();
});

it("is not over before it has begun, however long its file is on the way", async () => {
  world.answers.set("/film.avif", after(800));
  render(film(false, 500));
  await later(800);
  expect(onEnd).not.toHaveBeenCalled();
  await picturesCome();
  await later(500);
  expect(onEnd).toHaveBeenCalledOnce();
});

it("holds nothing when its file comes after it is gone", async () => {
  world.answers.set("/film.avif", after(500));
  const { unmount } = render(film());
  await later(100);
  unmount();
  await later(1_000);
  expect(world.made).toEqual([]);
});

describe("its last picture alone", () => {
  it.each([
    ["where less motion is wanted", () => void (world.lessMotion = true)],
    ["on a computer that is spared", () => void (document.documentElement.dataset.themeMotion = "static")],
    ["on a phone", () => void (world.isPhone = true)],
    ["where each byte is paid for", () => vi.stubGlobal("navigator", { connection: { saveData: true } })],
    ["on a slow line", () => vi.stubGlobal("navigator", { connection: { effectiveType: "3g" } })]
  ])("stands there %s, for as long, and no film is asked for", async (_, given) => {
    given();
    render(film());
    await picturesCome();
    delete document.documentElement.dataset.themeMotion;
    expect(pictures()).toEqual(["/last.webp"]);
    expect(onBegin.mock.calls).toEqual([[false]]);
    expect([world.asked, world.made]).toEqual([[], []]);
    await later(SECONDS_4);
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it("stands there in place of a film whose file does not come, which is asked for again the next time", async () => {
    world.answers.set("/film.avif", missing);
    const { unmount } = render(film());
    await picturesCome();
    expect(pictures()).toEqual(["/last.webp"]);
    expect(onBegin.mock.calls).toEqual([[false]]);
    unmount();
    world.answers.clear();
    render(film());
    await picturesCome();
    expect(pictures()).toEqual(["blob:1"]);
  });

  it("stands there in a browser that can not show the film", async () => {
    render(film());
    await picturesCome("error");
    expect(pictures()).toEqual(["/last.webp"]);
    expect(onBegin).not.toHaveBeenCalled();
    await picturesCome();
    expect(onBegin.mock.calls).toEqual([[false]]);
  });

  it("does not wait long for the film, nor for itself, and stays when the film comes after all", async () => {
    world.answers.set("/film.avif", after(3_000));
    render(film());
    await later(1_000);
    expect([pictures(), onBegin.mock.calls]).toEqual([[], []]);
    await later(500);
    await later();
    expect([pictures(), onBegin.mock.calls]).toEqual([["/last.webp"], [[false]]]);
    await later(2_000);
    await picturesCome();
    expect(pictures()).toEqual(["/last.webp"]);
    expect(world.made).toEqual([]);
    expect(onBegin).toHaveBeenCalledOnce();
  });

  it("is all there is of one that is to stand, and that is never over", async () => {
    render(film(true));
    await picturesCome();
    expect(onBegin.mock.calls).toEqual([[false]]);
    await later(10 * SECONDS_4);
    expect(onEnd).not.toHaveBeenCalled();
    expect([pictures(), world.asked]).toEqual([["/last.webp"], []]);
  });
});
