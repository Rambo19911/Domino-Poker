import { TEAM_CONFIG, TEAM_REFUSALS } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { locales, type Locale } from "../../lib/i18n";
import { refusalText } from "../../lib/teams/refusals";
import type { Deed, Refused } from "../../lib/teams/teamsApi";
import { teamTexts } from "../../lib/teams/texts";
import { formatInstant } from "../../lib/text/format";
import { NOW } from "./answers";

/** What a player reads when the server has refused what they pressed. */

const t = teamTexts("en");
const said = (deed: Deed, error: Exclude<Refused["error"], "not_ready" | "wallet_full">, about = {}) => refusalText("en", deed, { error } as Refused, about);
const DEEDS: readonly Deed[] = ["create", "apply", "apply/cancel", "apply/read", "seen", "seen/income", "applications/answer", "leave", "keep", "disband", "leader", "remove", "deposit", "invest", "request", "request/cancel", "decline", "grant", "give"];

describe("why nothing was done", () => {
  it("is said of the player themself, or of the one the press was about", () => {
    const luna = { name: "Luna" };
    expect([said("apply", "in_team"), said("create", "in_team"), said("applications/answer", "in_team", luna)]).toEqual([t("refusedInTeam"), t("refusedInTeam"), t("refusedTheyInTeam", luna)]);
    expect([said("apply", "waits"), said("applications/answer", "waits", luna)]).toEqual([t("refusedYouWait"), t("refusedTheyWait", luna)]);
    expect([said("apply", "full"), said("applications/answer", "full", luna)]).toEqual([t("linkTeamFull"), t("refusedFull")]);
    for (const deed of ["leave", "keep", "deposit", "request"] as const) expect(said(deed, "not_member"), deed).toBe(t("refusedNotMember"));
    for (const deed of ["leader", "remove", "give"] as const) expect(said(deed, "not_member", luna), deed).toBe(t("refusedLeft", luna));
    expect(said("leader", "away", luna)).toBe(t("refusedAway", luna));
  });

  it("names what is gone: the team, an application, a request, or the account", () => {
    expect(said("apply", "gone")).toBe(t("linkTeamGone"));
    for (const deed of ["apply/cancel", "applications/answer"] as const) expect(said(deed, "gone"), deed).toBe(t("refusedApplication"));
    for (const deed of ["request/cancel", "decline", "grant"] as const) expect(said(deed, "gone"), deed).toBe(t("refusedGone"));
    for (const deed of ["create", "deposit"] as const) expect(said(deed, "gone"), deed).toBe(t("logInAgain"));
  });

  it("tells Teams that is off from payouts that are, and from the crystal", () => {
    expect(said("invest", "switched_off")).toBe(t("investPaused"));
    for (const deed of ["grant", "give"] as const) expect(said(deed, "switched_off"), deed).toBe(t("payoutsPaused"));
    for (const deed of ["apply", "deposit", "leave"] as const) expect(said(deed, "switched_off"), deed).toBe(t("teamsOff"));
  });

  it("names the day from which a saved team's bank pays again, once the page knows it", () => {
    expect(said("grant", "payouts_wait", { payoutsFrom: NOW })).toBe(t("payoutsWait", { when: formatInstant("en", NOW, "full") }));
    expect(said("give", "payouts_wait", { payoutsFrom: null })).toBe(t("payoutsPaused"));
  });

  it("takes from the answer what stands in it", () => {
    expect(refusalText("en", "give", { error: "wallet_full", walletFull: { name: "Luna", room: 1_500 } })).toBe(t("refusedWalletFull", { name: "Luna", coins: 1_500 }));
    expect(refusalText("en", "deposit", { error: "not_ready", notReady: { days: { done: 1, needed: 5 }, games: { done: 2, needed: 20 } } })).toBe(t("notYet"));
  });

  it("says how long a name and a tag may be", () => {
    expect([said("create", "name_too_short"), said("create", "name_too_long")]).toEqual(Array(2).fill(t("lettersFromTo", TEAM_CONFIG.nameLength)));
    expect([said("create", "tag_too_short"), said("create", "tag_too_long")]).toEqual(Array(2).fill(t("lettersFromTo", TEAM_CONFIG.tagLength)));
    expect([said("create", "name_taken"), said("create", "tag_taken")]).toEqual([t("refusedNameTaken"), t("refusedTagTaken")]);
  });

  it.each(locales.map(({ code }) => code as Locale))("is a whole sentence for every deed and every word of the server, whatever it is about (%s)", (locale) => {
    const sentences = DEEDS.flatMap((deed) => [...TEAM_REFUSALS, "tooFast", "noConnection", "failed", "signedOut"].map((error) => refusalText(locale, deed, { error } as Refused, { name: "Luna", payoutsFrom: NOW })));
    for (const sentence of sentences) expect(sentence).toMatch(/^[^{}]{4,}$/u);
  });
});
