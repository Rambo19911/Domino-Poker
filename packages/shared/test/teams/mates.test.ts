import { describe, expect, it } from "vitest";

import { myTeamSchema } from "../../src/index.js";

describe("what a member wears", () => {
  const ann = { player: { u: "0123456789abcdef0123456789abcdef", name: "Ann", avatar: "avatar-01" }, isLeader: true, presence: { online: true } };
  /** How a page reads Ann, one of her team, when the server says this of her look. */
  const read = (loadout: unknown) => {
    const mine = myTeamSchema.parse({
      role: "member",
      teamId: "owls",
      name: "Owls",
      tag: "OWL",
      crest: "3-7-12-4-11-2-v1",
      level: 0,
      bank: 0,
      requests: [],
      closes: null,
      payoutsFrom: null,
      depositNeeds: null,
      members: [{ ...ann, loadout }],
      may: { save: false, request: false }
    });
    return mine.role === "none" ? undefined : mine.members[0];
  };

  it("is what a list of players shows, and no more", () => {
    expect(read({ frame: "frame.brushed-steel", slam: "slam.gold-sparks" })).toEqual({ ...ann, loadout: { frame: "frame.brushed-steel" } });
  });

  it.each([
    ["nothing was ever chosen", undefined, undefined],
    ["the frame is one this page does not know", { frame: "frame.of-next-year" }, {}],
    ["it is no look at all", "gold", undefined]
  ])("costs nobody their place in the team when %s", (_why, said, loadout) => {
    expect(read(said)).toEqual({ ...ann, loadout });
  });
});
