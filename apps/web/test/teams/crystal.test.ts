import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { CRYSTAL_LEVELS, CRYSTAL_PRICE, TEAM_CONFIG, type MyTeam } from "@domino-poker/shared";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { locales } from "../../lib/i18n";
import { shortAmount } from "../../lib/teams/amount";
import { crystalNow, type CrystalNow } from "../../lib/teams/crystal";
import { crystalGrowth, crystalPictures, heartOf, LAMPS, LAMP_LIGHT } from "../../lib/teams/crystalPictures";
import { teamState, type Leader, type Member } from "../../lib/teams/model";
import { keyOf } from "../publicKey";
import { asMember, NOW, person } from "./answers";
import { costOf, grown } from "./crystals";

/** What a team is told of its crystal, whatever has been put into it and however long they have played. */

const HIGHEST = CRYSTAL_LEVELS.length;
type Mates = Extract<MyTeam, { readonly role: "member" }>["members"];

/** The page's crystal of a team at `level`, with `ahead` coins more than that has cost, and so many days with a game. */
function crystal(level: number, ahead = 0, playedDays = 90, more: Partial<Extract<MyTeam, { readonly role: "member" }>> = {}, isOpen = true): CrystalNow {
  const state = teamState(keyOf("Ben"), { mine: { said: grown(level, ahead, { playedDays, isOpen, ...more }), hasFailed: false }, list: { said: null, hasFailed: false }, link: null }, NOW) as Member | Leader;
  return crystalNow(state)!;
}
const mates = (...played: readonly boolean[]): Mates => played.map((playedToday, n) => ({ player: person(`M${n}`), isLeader: n === 0, presence: { online: true }, playedToday }));

describe("the crystal of a team", () => {
  it("is not there while the server is one that knows of none", () => {
    const state = teamState(keyOf("Ben"), { mine: { said: asMember({ level: 0 }), hasFailed: false }, list: { said: null, hasFailed: false }, link: null }, NOW) as Member;
    expect(crystalNow(state)).toBeNull();
  });

  it("counts for the next level only what came after this one", () => {
    expect(crystal(7, 6_200_000)).toMatchObject({ level: 7, ahead: 6_200_000, next: { level: 8, price: 15_000_000, isPaid: false } });
    expect(crystal(0, 999_999)).toMatchObject({ level: 0, ahead: 999_999, next: { level: 1, price: 1_000_000, isPaid: false } });
  });

  it("says at every level what the next one costs, and at the highest that there is none", () => {
    for (let level = 0; level < HIGHEST; level += 1) expect(crystal(level).next, `after ${level}`).toMatchObject({ level: level + 1, price: CRYSTAL_LEVELS[level]!.price });
    expect(crystal(HIGHEST, 0, 90, {}, false)).toMatchObject({ level: HIGHEST, ahead: 0, next: null, takes: 0, days: null, door: "full" });
  });

  it("tells what the next level pays only where that is more than now", () => {
    expect([0, 7, 19].map((level) => crystal(level).next!.pays)).toEqual([10_000, 220_000, 1_000_000]);
    for (let level = 20; level < HIGHEST; level += 1) expect(crystal(level).next!.pays, `after ${level}`).toBeNull();
  });
});

describe("its days", () => {
  it("are told before the coins suffice, and also when nothing else is missing", () => {
    expect(crystal(7, 6_200_000, 46)).toMatchObject({ days: { done: 46, needed: 60 }, next: { isPaid: false } });
    expect(crystal(7, 15_000_000, 46)).toMatchObject({ days: { done: 46, needed: 60 }, next: { isPaid: true } });
    expect(crystal(7, 14_999_999, 46).next!.isPaid).toBe(false);
  });

  it("are no matter once there are enough", () => {
    expect([crystal(7, 0, 59).days, crystal(7, 0, 60).days]).toEqual([{ done: 59, needed: 60 }, null]);
    expect(crystal(12, 0, 90).days).toBeNull();
  });

  it("have been gathered since the team was founded: without a level it hears of all it will ever need", () => {
    expect(crystal(0, 0, 34).days).toEqual({ done: 34, needed: 90 });
    expect(crystal(0, 0, 90).days).toBeNull();
    // Of none there is nothing to say: the first level needs none.
    expect(crystal(0, 0, 0).days).toBeNull();
    expect(crystal(1, 0, 0).days).toEqual({ done: 0, needed: 3 });
  });
});

describe("whether it takes coins", () => {
  it("is the server's word; why not is told by what is in it", () => {
    expect(crystal(7).door).toBe("open");
    expect(crystal(7, 0, 90, {}, false).door).toBe("paused");
    // It has them all, and its last levels wait for their days.
    expect(crystal(9, CRYSTAL_PRICE - costOf(9), 80, {}, false)).toMatchObject({ door: "full", takes: 0, next: { isPaid: true }, days: { done: 80, needed: 90 } });
  });

  it("ends with what all its levels cost", () => {
    expect(crystal(0).takes).toBe(1_000_000_000);
    expect(crystal(29, 85_999_000).takes).toBe(1_000);
  });
});

describe("who has played today", () => {
  it("is told first, each at a place that does not depend on who is here", () => {
    const names = (now: CrystalNow) => now.lamps.map(({ name, isLit }) => `${name} ${isLit}`);
    const [a, b, c, d] = mates(false, true, false, true);
    const lit = names(crystal(7, 0, 90, { members: [a!, b!, c!, d!] }));
    expect(lit.map((lamp) => lamp.endsWith("true"))).toEqual([true, true, false, false]);
    expect([...lit].sort()).toEqual(["M0 false", "M1 true", "M2 false", "M3 true"]);
    const gone = { online: false, seenAt: NOW } as const;
    expect(names(crystal(7, 0, 90, { members: [{ ...b!, presence: gone }, d!, { ...a!, presence: gone }, c!] }))).toEqual(lit);
  });

  it("makes what the crystal pays for the day, and without a level it pays nothing", () => {
    const seven = { members: mates(true, true, true, true, true, true, true, false, false, false) };
    expect(crystal(7, 0, 90, seven)).toMatchObject({ played: 7, income: 143_500 });
    expect(crystal(0, 0, 90, seven)).toMatchObject({ played: 7, income: 0 });
    expect(crystal(7, 0, 90, { members: mates(false, false) })).toMatchObject({ played: 0, income: 0 });
  });

  it("is nobody where the server does not say", () => {
    expect(crystal(7)).toMatchObject({ played: 0, lamps: [{ isLit: false }, { isLit: false }, { isLit: false }] });
  });
});

describe("a large sum in short", () => {
  it("is never more than there is", () => {
    expect([999, 1_000, 6_200_000, 6_290_000, 14_999_999, 15_000_000, 1_000_000_000].map((coins) => shortAmount("en", coins))).toEqual(["999", "1K", "6.2M", "6.2M", "14.9M", "15M", "1B"]);
  });

  it("is written as each language does it, and shorter than the whole number", () => {
    expect([shortAmount("de", 6_200_000), shortAmount("lv", 6_200_000)]).toEqual(["6,2\u00a0Mio.", "6,2\u00a0milj."]);
    // Chrome does not know how this language writes numbers: it does it as its neighbour.
    expect(shortAmount("be", 6_200_000)).toBe(shortAmount("uk", 6_200_000));
    for (const { code } of locales) expect(shortAmount(code, 6_200_000), code).toMatch(/^6[.,]2\s?\p{L}+\.?(?: \p{L}+)?$/u);
  });
});

describe("the pictures of the crystal", () => {
  const PUBLIC = fileURLToPath(new URL("../../public", import.meta.url));
  const LEVELS = Array.from({ length: HIGHEST + 1 }, (_, level) => level);
  const all = [...LEVELS.flatMap((level) => Object.values(crystalPictures(level))), ...LEVELS.slice(1).map(crystalGrowth), LAMP_LIGHT];

  it("are all there, and no others", () => {
    const FOLDER = "/assets/teams/crystal/";
    expect(readdirSync(`${PUBLIC}${FOLDER}`).map((name) => `${FOLDER}${name}`).sort()).toEqual([...all].sort());
    expect(new Set(all).size).toBe(all.length);
  });

  it("move where they are to move, and stand still where not", () => {
    const kind = (address: string): string => (existsSync(`${PUBLIC}${address}`) ? readFileSync(`${PUBLIC}${address}`).toString("latin1", 8, 12) : "missing");
    for (const level of LEVELS) expect([kind(crystalPictures(level).still), kind(crystalPictures(level).loop)], `level ${level}`).toEqual(["avif", "avis"]);
    for (const level of LEVELS.slice(1)) expect(kind(crystalGrowth(level)), `growth to ${level}`).toBe("avis");
  });

  it("have a heart into which coins go, and it is on the crystal at every level, not over the tip of a small one nor in its pedestal", async () => {
    for (const level of LEVELS) {
      const { data, info } = await sharp(`${PUBLIC}${crystalPictures(level).still}`).extractChannel("alpha").raw().toBuffer({ resolveWithObject: true });
      const isSolid = (y: number): boolean => data[Math.round(y * info.height) * info.width + Math.round(info.width / 2)]! > 200;
      const heart = heartOf(level);
      expect([-0.03, 0, 0.03].map((away) => isSolid(heart + away)), `level ${level}`).toEqual([true, true, true]);
      expect(heart + 0.03, `level ${level}`).toBeLessThan(0.78);
    }
  });

  it("have a lamp for every member a team can have", () => {
    expect(LAMPS).toHaveLength(TEAM_CONFIG.maxMembers);
    expect(LAMPS.map(({ x }) => x)).toEqual([...LAMPS.map(({ x }) => x)].sort());
  });
});
