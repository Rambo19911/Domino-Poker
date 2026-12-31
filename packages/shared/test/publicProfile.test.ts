import { describe, expect, it } from "vitest";

import { FRIENDS_CONFIG, profileAnswerSchema, profileChoiceSchema, publicProfileSchema, SHOWCASE_SIZE, TROPHIES, TROPHY_IDS, type PublicProfile } from "../src/index.js";

const PROFILE: PublicProfile = {
  username: "Marta",
  avatar: "avatar-07",
  loadout: { frame: "frame.gold-casino" },
  trophies: ["trophy.win-streak", "trophy.vault-master"],
  stats: { wins: 12, winRate: 0.6, games: 20, classicWins: 3 }
};

describe("a player's public profile", () => {
  it("may keep its stats to itself", () => {
    const { stats: _stats, ...hidden } = PROFILE;
    expect(publicProfileSchema.parse(PROFILE)).toEqual(PROFILE);
    expect(publicProfileSchema.parse(hidden)).toEqual(hidden);
  });

  it("refuses whatever it does not name, in the stats too", () => {
    expect(publicProfileSchema.safeParse({ ...PROFILE, id: "u1" }).success).toBe(false);
    expect(publicProfileSchema.safeParse({ ...PROFILE, stats: { ...PROFILE.stats, updatedAt: 1 } }).success).toBe(false);
  });

  it("takes from a look only what others may see", () => {
    const worn = { frame: "frame.gold-casino", theme: "theme.bubbles", owner: "u1" };
    expect(publicProfileSchema.parse({ ...PROFILE, loadout: worn }).loadout).toEqual({ frame: "frame.gold-casino" });
  });

  it("a choice of trophies may be none at all, or not made yet, but it is always told which", () => {
    for (const showcase of [null, [], ["trophy.win-streak"]]) {
      expect(profileChoiceSchema.parse({ publicStats: true, showcase })).toEqual({ publicStats: true, showcase });
    }
    expect(profileChoiceSchema.safeParse({ publicStats: true }).success).toBe(false);
  });

  it("has a place for every trophy there is to earn, no more, and shows none that nobody can earn yet", () => {
    const earnable = TROPHIES.filter((trophy) => !("hidden" in trophy)).map(({ id }) => id);
    expect(earnable).toHaveLength(SHOWCASE_SIZE);
    expect(publicProfileSchema.safeParse({ ...PROFILE, trophies: earnable }).success).toBe(true);
    expect(publicProfileSchema.safeParse({ ...PROFILE, trophies: [...earnable, earnable[0]] }).success).toBe(false);
    for (const id of ["trophy.winter-crown", "trophy.unheard-of"]) {
      expect(publicProfileSchema.safeParse({ ...PROFILE, trophies: [id] }).success, id).toBe(false);
    }
  });
});

describe("the trophies", () => {
  it("are twelve with that of the 25th invited friend, and say how many friends that takes", () => {
    expect(TROPHIES.filter((trophy) => !("hidden" in trophy))).toHaveLength(12);
    expect(FRIENDS_CONFIG.hostSteps.trophy).toBe(25);
    expect(TROPHIES.find(({ id }) => id === "trophy.club-host")).toEqual({ id: "trophy.club-host", name: "Club Host", condition: "Invite 25 friends who play" });
  });

  it("have those of a team and that of the league after all the others that can be earned, and say what they take", () => {
    expect(TROPHY_IDS.slice(-4)).toEqual(["trophy.team-founder", "trophy.emerald-keeper", "trophy.sapphire-keeper", "trophy.league-champion"]);
    expect(TROPHIES.find(({ id }) => id === "trophy.league-champion")).toEqual({ id: "trophy.league-champion", name: "League Champion", condition: "Reach the highest level of the league" });
    expect(TROPHIES.find(({ id }) => id === "trophy.team-founder")).toEqual({ id: "trophy.team-founder", name: "Team Founder", condition: "Create a team" });
    for (const [id, name, level, coins] of [["trophy.emerald-keeper", "Emerald Keeper", 10, "960,000"], ["trophy.sapphire-keeper", "Sapphire Keeper", 20, "3,970,000"]] as const) {
      expect(TROPHIES.find((one) => one.id === id)).toEqual({ id, name, condition: `Invest ${coins} coins in the crystal of your team before it reaches level ${level}` });
    }
  });
});

describe("the badge of a patron", () => {
  it("is there or it is not: the server says nothing else of it", () => {
    expect(publicProfileSchema.parse({ ...PROFILE, patron: true }).patron).toBe(true);
    for (const patron of [false, "yes", 1]) expect(publicProfileSchema.safeParse({ ...PROFILE, patron }).success, String(patron)).toBe(false);
  });

  it("is read by a client, and one it cannot read costs nobody the card", () => {
    expect(profileAnswerSchema.parse({ ...PROFILE, patron: true })).toEqual({ ...PROFILE, patron: true });
    expect(profileAnswerSchema.parse({ ...PROFILE, patron: { since: 1 } })).toEqual(PROFILE);
  });
});

describe("the step of the Domino Tree", () => {
  it("is one of the five there are, or it is not told", () => {
    for (const tree of [1, 5]) expect(publicProfileSchema.parse({ ...PROFILE, tree })).toEqual({ ...PROFILE, tree });
    for (const tree of [0, 6, 1.5, "3", null]) expect(publicProfileSchema.safeParse({ ...PROFILE, tree }).success, String(tree)).toBe(false);
  });

  it("is read by a client, and one it does not know costs nobody the card", () => {
    expect(profileAnswerSchema.parse({ ...PROFILE, tree: 3 })).toEqual({ ...PROFILE, tree: 3 });
    expect(profileAnswerSchema.parse({ ...PROFILE, tree: 9 })).toEqual(PROFILE);
  });
});

describe("the team of a player", () => {
  const team = { name: "Night Owls", tag: "OWL", crest: "1-11-1-1-2-1-v1" };

  it("is told by its name, its tag and its crest, and by nothing that leads to it", () => {
    expect(publicProfileSchema.parse({ ...PROFILE, team })).toEqual({ ...PROFILE, team });
    for (const more of [{ teamId: "t1" }, { level: 3 }, { leaderId: "u1" }]) expect(publicProfileSchema.safeParse({ ...PROFILE, team: { ...team, ...more } }).success, JSON.stringify(more)).toBe(false);
    expect(publicProfileSchema.safeParse({ ...PROFILE, team: null }).success, "who has none has no such field").toBe(false);
  });

  it("is read by a client, with what a newer server tells of it left out, and one it cannot read costs nobody the card", () => {
    expect(profileAnswerSchema.parse({ ...PROFILE, team: { ...team, level: 12 } })).toEqual({ ...PROFILE, team });
    for (const unread of [null, "Night Owls", { name: "Night Owls" }, { ...team, crest: 7 }]) expect(profileAnswerSchema.parse({ ...PROFILE, team: unread }), JSON.stringify(unread)).toEqual(PROFILE);
  });
});

describe("a public profile as a client reads it", () => {
  it("leaves out what a newer server added, and shows the rest", () => {
    const newer = {
      ...PROFILE,
      level: 12,
      trophies: ["trophy.moon-walker", ...PROFILE.trophies],
      loadout: { frame: "frame.gold-casino", banner: "banner.of-tomorrow", aura: "aura.gold" },
      stats: { ...PROFILE.stats, cupsWon: 2 }
    };
    expect(profileAnswerSchema.parse(newer)).toEqual(PROFILE);
  });

  it("shows a card of a later version with more trophies than there are here, and reads its owner's choice of all of them", () => {
    const later = [...TROPHIES.flatMap((trophy) => ("hidden" in trophy ? [] : [trophy.id])), "trophy.of-tomorrow", "trophy.of-the-day-after"];
    expect(profileAnswerSchema.parse({ ...PROFILE, trophies: later }).trophies).toEqual(later.slice(0, SHOWCASE_SIZE));
    expect(profileChoiceSchema.parse({ publicStats: true, showcase: later }).showcase).toEqual(later);
    expect(profileChoiceSchema.safeParse({ publicStats: true, showcase: [...later, later[0]] }).success, "none twice").toBe(false);
  });

  it("is still a card when a part of it cannot be read, but not without a name", () => {
    expect(profileAnswerSchema.parse({ ...PROFILE, trophies: "none", loadout: 3, stats: { wins: "many" } })).toEqual({ username: "Marta", avatar: "avatar-07", loadout: {}, trophies: [], stats: undefined });
    expect(profileAnswerSchema.safeParse({ avatar: "avatar-07" }).success).toBe(false);
  });
});
