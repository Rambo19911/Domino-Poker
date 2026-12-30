import { CRYSTAL_BONUSES, type social } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { bonusAt } from "../../lib/teams/bonuses";
import { eventWords, isOwnLine, openedBy, openedWords } from "../../lib/teams/lines";
import { teamTexts } from "../../lib/teams/texts";
import { keyOf } from "../publicKey";
import { inDays, NOW, person } from "./answers";

/** What each kind of line in the chat of a team says to whoever reads it. */

type Kind = social.TeamLineKind;
type LineOf<Of extends Kind> = Extract<social.TeamLine, { readonly kind: Of }>;

const named = (name: string) => ({ u: keyOf(name), name });
const [ann, ben] = [named("Ann"), named("Ben")];
const line = <Of extends Kind>(kind: Of, more: Omit<LineOf<Of>, "seq" | "at" | "kind">): social.TeamLine => ({ seq: 1, at: NOW, kind, ...more }) as unknown as LineOf<Of>;

/** Every kind, in each way it can be told. null: it is no event, or one this page does not know. */
const SAID: { readonly [Of in Kind]: readonly (readonly [social.TeamLine, en: string | null, lv: string | null])[] } = {
  text: [[line("text", { author: person("Ben"), text: "hello" }), null, null]],
  request: [[line("request", { player: ben, requestId: "r", amount: 300, reason: "The cup" }), null, null]],
  unknown: [[line("unknown", {}), null, null]],
  created: [[line("created", { player: ann }), "Ann created the team", "Ann izveidoja komandu"]],
  joined: [[line("joined", { player: ben }), "Ben joined the team", "Ben pievienojās komandai"]],
  left: [[line("left", { player: { u: null, name: "Ben" } }), "Ben left the team", "Ben pameta komandu"]],
  removed: [[line("removed", { player: ben }), "Ben was removed from the team", "Spēlētāju Ben izslēdza no komandas"]],
  leader: [
    [line("leader", { player: ben, by: ann }), "Ann made Ben the leader", "Ann iecēla spēlētāju Ben par līderi"],
    [line("leader", { player: ben, by: null }), "Ben is the leader now", "Tagad komandu vada Ben"]
  ],
  granted: [
    [line("granted", { player: ben, by: ann, amount: 1_000_000 }), "Ann gave 1,000,000 to Ben", "Ann iedeva 1 000 000 spēlētājam Ben"],
    [line("granted", { player: ann, by: null, amount: 1_000_000 }), "Ann took 1,000,000 from the bank", "Ann paņēma 1 000 000 no bankas"]
  ],
  gaveEach: [[line("gaveEach", { by: ann, amount: 500 }), "Ann gave 500 to each member", "Ann iedeva 500 katram dalībniekam"]],
  declined: [[line("declined", { player: ben, requestId: "r", amount: 300 }), "The request of Ben for 300 was declined", "Spēlētāja Ben lūgums (300) tika noraidīts"]],
  deposit: [[line("deposit", { player: ben, amount: 20_000 }), "Ben put 20,000 into the bank", "Ben iemaksāja bankā 20 000"]],
  invested: [[line("invested", { player: ben, amount: 20_000 }), "Ben invested 20,000 in the crystal", "Ben ieguldīja kristālā 20 000"]],
  level: [
    [line("level", { level: 1 }), "Level 1 pays the bank up to 10,000 a day", "1. līmenis dod bankai līdz 10 000 dienā"],
    [line("level", { level: 7 }), "Level 7: up to 175,000 a day, before 135,000", "7. līmenis: līdz 175 000 dienā, bija 135 000"],
    // From there on it pays no more than before.
    [line("level", { level: 21 }), "The crystal reached level 21!", "Kristāls sasniedza 21. līmeni!"]
  ],
  disband: [[line("disband", { player: ann, closesAt: inDays(3) }), "Ann is disbanding the team. It closes: Thursday 31 December at 15:00", "Ann izformē komandu. Tā tiks slēgta: ceturtdiena, 31. decembris 15:00"]],
  kept: [
    [line("kept", { player: ben, saved: true }), "Ben saved the team", "Ben izglāba komandu"],
    [line("kept", { player: ann, saved: false }), "Ann took it back. The team stays.", "Ann atsauca lēmumu. Komanda paliek."]
  ],
  renamed: [[line("renamed", {}), "The administrator corrected the team's details.", "Administrators veica labojumus komandas datos."]]
};

describe.each(Object.values(SAID).flat().map(([told, en, lv]) => ({ told, en, lv, kind: told.kind })))("the line $kind", ({ told, en, lv }) => {
  it(`says: ${en}`, () => {
    expect(eventWords(teamTexts("en"), "en", told)).toBe(en);
    // The Latvian way to part the thousands is a space that does not break.
    expect(eventWords(teamTexts("lv"), "lv", told)?.replaceAll("\u00a0", " ") ?? null).toBe(lv);
  });
});

describe("a level of the crystal that opens something", () => {
  const opened = (told: social.TeamLine): string | undefined => openedBy(told)?.bonus.name;

  it("is known by its line, from level 21 on, and nothing else is", () => {
    expect(CRYSTAL_BONUSES.map(({ level }) => opened(line("level", { level })))).toEqual(CRYSTAL_BONUSES.map(({ name }) => name));
    expect([line("level", { level: 1 }), line("level", { level: 20 }), line("level", { level: 31 }), line("deposit", { player: ben, amount: 24 }), line("unknown", {})].map(opened)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it("is told with its name, and with that of the team", () => {
    const words = (locale: "en" | "lv" | "de"): readonly string[] => openedWords(teamTexts(locale), bonusAt(24)!, "Night Owls");
    expect([words("en"), words("lv"), words("de")]).toEqual([
      ["Level 24 reached!", "All of you now have Crest Hologram.", "Congratulations, Night Owls!"],
      ["Sasniegts 24. līmenis!", "Jums visiem tagad ir Crest Hologram.", "Apsveicam, Night Owls!"],
      ["Stufe 24 erreicht!", "Ihr alle habt jetzt Crest Hologram.", "Glückwunsch, Night Owls!"]
    ]);
  });
});

describe("a line is the reader's own", () => {
  const own = (told: social.TeamLine): boolean => isOwnLine(told, ben.u);
  it("when they wrote it, did it, or it is about them", () => {
    expect([line("text", { author: person("Ben"), text: "a" }), line("joined", { player: ben }), line("granted", { player: ben, by: ann, amount: 1 }), line("gaveEach", { by: ben, amount: 1 }), line("leader", { player: ann, by: ben })].map(own)).toEqual([true, true, true, true, true]);
  });

  it("and not when it is somebody else's, of the house, or not known here", () => {
    expect([line("text", { author: null, text: "a" }), line("text", { author: person("Ann"), text: "a" }), line("left", { player: { u: null, name: "Ben" } }), line("granted", { player: ann, by: null, amount: 1 }), line("level", { level: 2 }), line("renamed", {}), line("unknown", {})].map(own)).toEqual([false, false, false, false, false, false, false]);
    expect([line("level", { level: 2 }), line("joined", { player: ben })].map((told) => isOwnLine(told, undefined))).toEqual([false, false]);
  });
});
