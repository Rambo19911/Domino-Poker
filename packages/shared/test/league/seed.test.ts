/// <reference types="node" />
import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { league } from "../../src/index.js";

const { dayDealers, daySeed } = league;

/** The 32 bytes of a group. Fixed, so that every run is the same; two neighbours differ in as little as one bit. */
const groupOf = (nr: number): Uint8Array => {
  const bytes = Uint8Array.from({ length: 32 }, (_, i) => (i * 31 + 7) & 0xff);
  new DataView(bytes.buffer).setUint32(28, nr);
  return bytes;
};
const WEEK = ["20270104", "20270105", "20270106", "20270107", "20270108", "20270109", "20270110"];
const nodeHmac = (group: Uint8Array, message: string): Buffer => createHmac("sha256", group).update(message).digest();
const GROUPS = Array.from({ length: 500 }, (_, nr) => groupOf(nr));

describe("the seed of a group's day", () => {
  it("is the HMAC-SHA256 of the day under the group's 32 bytes, as any standard tool gives it", () => {
    for (const day of WEEK) expect(daySeed(groupOf(1), day)).toBe(nodeHmac(groupOf(1), `day|${day}`).toString("hex"));
  });

  it("is never the same for two groups, nor for two days of one", () => {
    const seeds = GROUPS.flatMap((group) => WEEK.map((day) => daySeed(group, day)));
    expect(new Set(seeds).size).toBe(GROUPS.length * WEEK.length);
  });

  it("needs all 32 bytes of the group, which no page gets: with one of them wrong it is another", () => {
    const group = groupOf(1);
    const guesses = Array.from(group, (_, wrong) => daySeed(group.map((byte, i) => (i === wrong ? byte ^ 1 : byte)), "20270104"));
    expect(new Set([daySeed(group, "20270104"), ...guesses]).size).toBe(33);
  });
});

describe("the dealers of a group's day", () => {
  it("are one for each of the seven rounds, each the next seat after the one before", () => {
    for (const group of GROUPS) {
      const dealers = dayDealers(group, "20270104");
      expect(dealers).toHaveLength(7);
      for (const [round, dealer] of dealers.entries()) expect(dealer).toBe((dealers[0]! + round) % 4);
    }
  });

  it("begin with the first byte of an HMAC of their own, so that who deals tells nothing of the day's seed", () => {
    for (const group of GROUPS) expect(dayDealers(group, "20270104")[0]).toBe(nodeHmac(group, "dealer|20270104")[0]! % 4);
  });
});

describe("a group's own seed", () => {
  // An empty or a cut one would give deals that anybody can work out.
  it.each([0, 16, 31, 33, 64])("of %i bytes is refused", (length) => {
    const group = new Uint8Array(length).fill(7);
    expect(() => daySeed(group, "20270104")).toThrow(RangeError);
    expect(() => dayDealers(group, "20270104")).toThrow(RangeError);
  });
});
