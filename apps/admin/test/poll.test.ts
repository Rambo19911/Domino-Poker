import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { pollWhileVisible } from "../lib/poll";

/** A page that is looked at or not, and a server whose answers the test gives by hand. */
class World {
  visibilityState: DocumentVisibilityState = "visible";
  listeners = new Set<() => void>();
  asked = 0;
  answer: () => void = () => undefined;
  addEventListener(_type: "visibilitychange", listener: () => void): void {
    this.listeners.add(listener);
  }
  removeEventListener(_type: "visibilitychange", listener: () => void): void {
    this.listeners.delete(listener);
  }
  readonly ask = (): Promise<void> => {
    this.asked += 1;
    return new Promise((resolve) => (this.answer = resolve));
  };
  look(state: DocumentVisibilityState): void {
    this.visibilityState = state;
    for (const listener of this.listeners) listener();
  }
  start(): () => void {
    return pollWhileVisible(this.ask, 3_000, this as unknown as Document);
  }
  async answered(): Promise<void> {
    this.answer();
    await vi.advanceTimersByTimeAsync(0);
  }
}

let world: World;
beforeEach(() => {
  vi.useFakeTimers();
  world = new World();
});
afterEach(() => vi.useRealTimers());

describe("pollWhileVisible", () => {
  it("asks at once, and again some seconds after each answer", async () => {
    world.start();
    expect(world.asked).toBe(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(world.asked).toBe(1); // a slow answer is waited for, not asked for again

    await world.answered();
    await vi.advanceTimersByTimeAsync(2_999);
    expect(world.asked).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(world.asked).toBe(2);
  });

  it("does not ask while nobody looks, and asks at once when somebody does again", async () => {
    world.start();
    await world.answered();
    world.look("hidden");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(world.asked).toBe(1);

    world.look("visible");
    expect(world.asked).toBe(2);
    await world.answered();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(world.asked).toBe(3);
  });

  it("opened in a tab nobody looks at, it waits for somebody", () => {
    world.visibilityState = "hidden";
    world.start();
    expect(world.asked).toBe(0);
    world.look("visible");
    expect(world.asked).toBe(1);
  });

  it("looked at in the middle of a question, it does not ask twice, and goes on after the answer", async () => {
    world.start();
    world.look("hidden");
    world.look("visible");
    expect(world.asked).toBe(1);
    await world.answered();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(world.asked).toBe(2);
    await world.answered();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(world.asked).toBe(3);
  });

  it("looked away and back between two questions, there is still one chain of them", async () => {
    world.start();
    await world.answered();
    world.look("visible");
    await world.answered();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(world.asked).toBe(3);
    await world.answered();
    await vi.advanceTimersByTimeAsync(2_999);
    expect(world.asked).toBe(3);
  });

  it("stopped, it never asks again: not after an answer, not when looked at", async () => {
    const stop = world.start();
    stop();
    await world.answered();
    world.look("visible");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(world.asked).toBe(1);
    expect(world.listeners.size).toBe(0);

    const second = world.start();
    await world.answered();
    second();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(world.asked).toBe(2);
  });
});
