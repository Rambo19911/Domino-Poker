import { FRIENDS_CONFIG, parcelThing, REWARDS, THING_KINDS, TROPHY_IDS, type Parcel, type ParcelWhy } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { locales } from "../../lib/i18n";
import { sayingOf } from "../../lib/parcels/saying";

const parcel = (why: ParcelWhy, item: string | null = null): Parcel => ({ ref: "r", kind: item === null ? "club" : "egg", coins: item === null ? 10_000 : 0, item, why });
const LONGEST = "Wwwwwwwwwwwwwwwwwwww";
/** One of each reason there is. */
const REASONS: { readonly [Of in Exclude<ParcelWhy["of"], "newThing">]: Extract<ParcelWhy, { readonly of: Of }> } = {
  invitedBy: { of: "invitedBy", name: LONGEST },
  friendInvited: { of: "friendInvited" },
  fiveGames: { of: "fiveGames" },
  bonusCame: { of: "bonusCame", name: LONGEST },
  friendsPlay: { of: "friendsPlay", count: 11 },
  crystalBack: { of: "crystalBack", team: LONGEST, level: 11 }
};
const THINGS = [...REWARDS.map(({ id }) => id), ...TROPHY_IDS].filter((id) => parcelThing(id) !== undefined);

describe("what a parcel of the server says", () => {
  it("is what its coins are for, with the name in it", () => {
    expect(Object.values(REASONS).map((why) => sayingOf(parcel(why))!("en"))).toEqual([
      { coins: 10_000, why: `${LONGEST} invited you` },
      { coins: 10_000, why: "A friend invites you to play dominoes" },
      { coins: 10_000, why: "You have played your first five games" },
      { coins: 10_000, why: `${LONGEST} plays thanks to you` },
      { coins: 10_000, why: "11 friends play thanks to you" },
      { coins: 10_000, why: "Your crystal reached level 11", note: LONGEST }
    ]);
  });

  it("is of a thing its name, its picture and how it was earned", () => {
    expect(sayingOf(parcel({ of: "friendsPlay", count: FRIENDS_CONFIG.hostSteps.frame }, "reward.frame.open-house"))!("en")).toEqual({
      item: { name: "Open House", picture: "/assets/shop/frame/open-house.webp" },
      why: "10 friends play thanks to you",
      note: "New frame"
    });
    const noteOf = (id: string): string => {
      const { why, note } = sayingOf(parcel({ of: "newThing" }, id))!("en");
      return `${why}. ${note}`;
    };
    const notes = Object.fromEntries(THINGS.map((id) => [id, noteOf(id)]));
    expect(notes).toMatchObject({
      "reward.title.lord-of-doubles": "New title. Doubles in Gold",
      "reward.emblem.club-patron": "New table emblem. Support a Weekly Challenge as a patron",
      "trophy.win-streak": "New trophy. Win 5 multiplayer games in a row",
      "trophy.emerald-keeper": "New trophy. Invest 960,000 coins in the crystal of your team before it reaches level 10",
      "trophy.sapphire-keeper": "New trophy. Invest 3,970,000 coins in the crystal of your team before it reaches level 20"
    });
    for (const { id, kind } of REWARDS.filter(({ id }) => id.startsWith("reward.title.") && !/lord|host/u.test(id))) expect(notes[id], `${id} ${kind}`).toBe("New title. Won in the Boss Arena");
  });

  it("is whole in every language, for every reason and every thing there is", () => {
    for (const { code: locale } of locales) {
      for (const why of Object.values(REASONS)) {
        const { why: words, note } = sayingOf(parcel(why))!(locale);
        expect(words, `${locale} ${why.of}`).toMatch(/\S/u);
        expect(words, `${locale} ${why.of}`).not.toMatch(/[{}]|undefined/u);
        if ("name" in why) expect(words, locale).toContain(LONGEST);
        if ("count" in why || "level" in why) expect(words, locale).toContain("11");
        // They may have left that team since, and be in another.
        expect(note, `${locale} ${why.of}`).toBe("team" in why ? why.team : undefined);
      }
      for (const id of THINGS) {
        const { item, why, note } = sayingOf(parcel({ of: "newThing" }, id))!(locale);
        for (const words of [item!.name, why, note!]) expect(words, `${locale} ${id}`).toMatch(/\S/u);
        expect(`${why} ${note}`, `${locale} ${id}`).not.toMatch(/[{}]|undefined/u);
      }
    }
  });

  it("is nothing for a thing this page does not know", () => {
    expect(sayingOf(parcel({ of: "newThing" }, "reward.title.of-next-year"))).toBeUndefined();
    expect(sayingOf(parcel({ of: "newThing" }))).toBeUndefined();
  });

  it("all kinds of things that come in a box are among those there are to earn", () => {
    expect(new Set(THINGS.map((id) => parcelThing(id)!.kind))).toEqual(new Set(THING_KINDS));
  });
});
