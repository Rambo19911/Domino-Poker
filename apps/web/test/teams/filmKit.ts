import { act, fireEvent } from "@testing-library/react";
import { vi } from "vitest";

import { forgetClips } from "../../lib/live/clips";

/** What the tests of films share: a clock that is held, a server with the files, and a browser that says when a picture has come. */

/** What the page asks for, and what the player's computer is. */
export const world = {
  /** Of all files asked for by the page itself: films. Pictures are asked for by the browser. */
  asked: [] as string[],
  /** The addresses made for films, and those still held. */
  made: [] as string[],
  held: new Set<string>(),
  /** Takes the place of the file at this address. */
  answers: new Map<string, () => Promise<unknown>>(),
  isPhone: false,
  lessMotion: false
};

const file = { ok: true, blob: async () => new Blob(["film"]) };
export const missing = async (): Promise<unknown> => ({ ok: false });
export const after = (ms: number) => (): Promise<unknown> => new Promise((resolve) => void setTimeout(() => resolve(file), ms));

export function startWorld(): void {
  Object.assign(world, { asked: [], made: [], held: new Set(), answers: new Map(), isPhone: false, lessMotion: false });
  vi.useFakeTimers();
  vi.stubGlobal("fetch", (path: string) => {
    world.asked.push(path);
    return (world.answers.get(path) ?? (async () => file))();
  });
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("reduced-motion") ? world.lessMotion : world.isPhone,
    addEventListener: () => undefined,
    removeEventListener: () => undefined
  }));
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
    const address = `blob:${world.made.length + 1}`;
    world.made.push(address);
    world.held.add(address);
    return address;
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((address) => void world.held.delete(address));
}

export function endWorld(): void {
  forgetClips();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
}

/** So long later. */
export const later = (ms = 0): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

/** Every picture on the page is there now; `event`: or can not be shown. */
export async function picturesCome(event: "load" | "error" = "load"): Promise<void> {
  await later();
  for (const picture of document.querySelectorAll("img")) fireEvent[event](picture);
  await later();
}

export const pictures = (): readonly (string | null)[] => [...document.querySelectorAll("img")].map((picture) => picture.getAttribute("src"));
