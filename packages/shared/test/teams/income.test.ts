import { describe, expect, it } from "vitest";

import { myTeamSchema, sawSchema } from "../../src/index.js";

describe("what a page reads of the crystal's days", () => {
  const ann = { player: { u: "0123456789abcdef0123456789abcdef", name: "Ann", avatar: "avatar-01" }, isLeader: true, presence: { online: true } };
  const crystal = { invested: 96_000_000, playedDays: 90, isOpen: true };
  const team = {
    role: "member", teamId: "owls", name: "Owls", tag: "OWL", crest: "3-7-12-4-11-2-v1", level: 10, bank: 0,
    requests: [], closes: null, payoutsFrom: null, depositNeeds: null, may: { save: false, request: false }
  };
  const paid = { day: "20270115", income: 227_500, own: 19_500, isSeen: false };

  it.each([
    ["this one", { ...crystal, paid }, { ...ann, playedToday: true }],
    ["one before any day was paid", { ...crystal, paid: null }, { ...ann, playedToday: false }],
    ["one that says which level the reader knows", { ...crystal, paid, knownLevel: 9 }, { ...ann, playedToday: true }],
    ["one that does not say", crystal, ann]
  ])("from %s it reads all there is", (_server, said, member) => {
    const mine = { ...team, crystal: said, members: [member] };
    expect(myTeamSchema.parse(mine)).toEqual(mine);
  });
});

describe("what a player says they have seen", () => {
  it("is how it ended with a team, what was paid for a day, or how far the crystal has grown, and one of them alone", () => {
    const [ending, income, growth] = [{ ended: 5 }, { teamId: "owls", day: "20270115" }, { teamId: "owls", level: 30 }];
    expect([ending, income, growth].map((body) => sawSchema.parse(body))).toEqual([ending, income, growth]);
    const wrong = [{ ...ending, ...income }, { ...income, ...growth }, {}, { teamId: "owls" }, { level: 5 }, { ...income, day: "15.01.2027" }, ...[0, 31, 2.5, "5"].map((level) => ({ ...growth, level }))];
    for (const body of wrong) expect(sawSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
  });
});
