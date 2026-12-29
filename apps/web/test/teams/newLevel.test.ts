import { existsSync } from "node:fs";
import { join } from "node:path";
import { CRYSTAL_BACK, CRYSTAL_LEVELS, type Parcel } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { effectFiles } from "../../lib/audio/effectFiles";
import { crystalNow } from "../../lib/teams/crystal";
import { giftsOf, givesOwn, levelWords, SCENES, sizeOf, soundOf } from "../../lib/teams/newLevel";
import { teamState, type Member } from "../../lib/teams/model";
import { teamTexts } from "../../lib/teams/texts";
import { keyOf } from "../publicKey";
import { NOW } from "./answers";
import { grown } from "./crystals";

/** What is told of a crystal that has grown to another level: how large, with which sound and words, and what stands on the marble until then. */

const LEVELS = CRYSTAL_LEVELS.map((_, nth) => nth + 1);
const t = teamTexts("en");
const teamAt = (level: number, ahead: number): Member => teamState(keyOf("Ben"), { mine: { said: grown(level, ahead), hasFailed: false }, list: { said: null, hasFailed: false }, link: null }, NOW) as Member;

it("is greater every fifth level, and greatest where another age begins or ends", () => {
  const of = (size: string) => LEVELS.filter((level) => sizeOf(level) === size);
  expect([of("great"), of("middle"), of("small").length]).toEqual([[10, 11, 20, 21], [5, 15], 24]);
  expect(Object.values(SCENES).map(({ film }) => film)).toEqual([2_500, 3_500, 5_000]);
  for (const { film, words } of Object.values(SCENES)) expect(film - words, "they come before the film is over").toBeGreaterThan(900);
});

it("sounds as the whole of its age does, but for the levels that have a sound of their own", () => {
  expect(LEVELS.map((level) => Number(soundOf(level).slice("crystal".length)))).toEqual([1, 1, 1, 1, 5, 1, 1, 1, 1, 10, 11, 12, 12, 12, 15, 12, 12, 12, 12, 20, 21, 22, 22, 22, 22, 22, 22, 22, 22, 22]);
  for (const level of LEVELS) expect(existsSync(join(import.meta.dirname, "../../public", effectFiles(undefined)[soundOf(level)][0]!)), String(level)).toBe(true);
});

describe("its words", () => {
  it("say what it pays, and what it did before", () => {
    expect(levelWords(t, 8)).toBe(t("levelPays", { level: 8, now: 220_000, before: 175_000 }));
    expect(levelWords(t, 20)).toBe(t("levelPays", { level: 20, now: 1_000_000, before: 935_000 }));
  });

  it("compare with the level the player has known, however many there were since", () => {
    expect(levelWords(t, 8, 5)).toBe(t("levelPays", { level: 8, now: 220_000, before: 100_000 }));
    expect(levelWords(t, 22, 19)).toBe(t("levelPays", { level: 22, now: 1_000_000, before: 935_000 }));
  });

  it("have nothing to compare with after no level at all, nor where it pays no more than before", () => {
    expect([levelWords(t, 1), levelWords(t, 8, 0)]).toEqual([t("nextPays", { next: 1, coins: 10_000 }), t("nextPays", { next: 8, coins: 220_000 })]);
    expect([levelWords(t, 21), levelWords(t, 30, 24)]).toEqual([t("eventLevel", { level: 21 }), t("eventLevel", { level: 30 })]);
  });
});

describe("what is the player's own", () => {
  const back = (level: number, coins: number, team = "Owls"): Parcel => ({ ref: `${team}${level}`, kind: "club", coins, item: null, why: { of: "crystalBack", team, level } });
  const trophy = (item: string): Parcel => ({ ref: item, kind: "egg", coins: 0, item, why: { of: "newThing" } });
  const WAITING: readonly Parcel[] = [trophy("trophy.sapphire-keeper"), back(15, 3), trophy("trophy.emerald-keeper"), back(10, 2), back(5, 1), back(5, 9, "Foxes"), trophy("trophy.fox"), { ...back(5, 7), why: { of: "fiveGames" } }];
  const coins = (from: number, level: number) => giftsOf(WAITING, "Owls", from, level).map((gift) => gift.name ?? gift.coins);

  it("comes with every fifth level up to the twentieth, however many there were since", () => {
    expect(CRYSTAL_BACK.levels).toEqual([5, 10, 15, 20]);
    expect([givesOwn(4, 5), givesOwn(3, 8), givesOwn(5, 9), givesOwn(0, 4), givesOwn(20, 21)]).toEqual([true, true, false, false, false]);
  });

  it("is told apart from all else that waits: this team's, of the levels that are new, the coins first", () => {
    expect([coins(4, 5), coins(9, 10), coins(4, 10), coins(0, 20)]).toEqual([[1], [2, "Emerald Keeper"], [1, 2, "Emerald Keeper"], [1, 2, 3, "Emerald Keeper", "Sapphire Keeper"]]);
    expect([coins(5, 9), coins(10, 14), giftsOf([], "Owls", 0, 20)]).toEqual([[], [], []]);
  });
});

describe("until the growth is seen, the marble tells", () => {
  it("of the level that stands there, with all its coins in", () => {
    const team = teamAt(8, 4_000_000);
    const { level, ahead, next, days } = crystalNow(team, 7)!;
    expect([level, ahead, next, days]).toEqual([7, 15_000_000, { level: 8, price: 15_000_000, isPaid: false, pays: 220_000 }, null]);
    expect(crystalNow(team, 5)).toMatchObject({ level: 5, ahead: 9_000_000, next: { level: 6, price: 9_000_000 } });
  });

  it("the rest as it is", () => {
    const team = teamAt(8, 4_000_000);
    const [now, until] = [crystalNow(team)!, crystalNow(team, 7)!];
    expect([until.takes, until.door, until.lamps]).toEqual([now.takes, now.door, now.lamps]);
    expect(crystalNow(team, 8)).toEqual(now);
  });
});
