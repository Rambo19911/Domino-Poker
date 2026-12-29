// @vitest-environment happy-dom
import { TEAM_CONFIG, type MyTeam } from "@domino-poker/shared";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAppStrings } from "../../lib/i18n";
import { teamTexts } from "../../lib/teams/texts";
import { formatInstant } from "../../lib/text/format";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { asLeader, asMember, inDays, NOW, person } from "./answers";
import { openLayer as open, play, settle, type Setup } from "./openLayer";
import { server, startServer } from "./server";

/** The end of a team: how the leader announces it, what everybody sees of it until its day, and the two ways to stop it. */

const t = teamTexts("en");
const labels = getAppStrings("en");
const TEAM = asLeader().teamId;
const CLOSES = { at: inDays(3), by: person("Ann") };
const WHEN = formatInstant("en", CLOSES.at, "full");
/** What the server says to each while the team is being closed. */
const TO_ANN = asLeader({ closes: CLOSES, may: { save: false, pay: true, disband: false, takeBack: true } });
const TO_BEN = asMember({ closes: CLOSES, may: { save: true, request: true } });

const openAs = (mine: MyTeam, setup: Partial<Setup> = {}) => {
  server.mine = mine;
  return open({ who: mine.role === "leader" ? "Ann" : "Ben", ...setup });
};
const press = (button: HTMLElement): void => act(() => void fireEvent.click(button));
const window = (): HTMLElement => screen.getByRole("dialog");
const isOpen = (): boolean => screen.queryByRole("dialog") !== null;
const button = (name: string | RegExp): HTMLElement => within(window()).getByRole("button", { name });
const title = (): string => within(window()).getByRole("heading").textContent!;
const says = (): readonly string[] => [...window().querySelectorAll("p, li")].map((line) => line.textContent!);
const sent = () => server.came.map(({ path, body: { teamId, pressId: _press, ...rest } }) => [path, teamId === TEAM, rest]);
/** What stands in the head of the team about its end; null: nothing. */
const end = (): HTMLElement | null => document.querySelector<HTMLElement>(".tmEnds");
const ways = (): readonly string[] => within(end()!).queryAllByRole("button").map(({ textContent }) => textContent!);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  startServer();
  stubSockets();
  play.mockReset();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("a leader who disbands the team", () => {
  const ask = async (mine: MyTeam): Promise<void> => {
    await openAs(mine);
    press(screen.getByRole("button", { name: t("memberMore", { name: "Ann" }) }));
    press(screen.getByRole("menuitem", { name: t("leaveTeam") }));
    press(button(new RegExp(`^${t("disbandWay")}`, "u")));
  };

  it("reads on which day it closes, what is in the bank and what each gets of it, and who can still stop it", async () => {
    await ask(asLeader({ bank: 1_000 }));
    expect(title()).toBe("Disband Owls?");
    const lines = [...window().querySelectorAll("dl > div")].map((line) => [...line.children].map(({ textContent }) => textContent));
    expect(lines).toEqual([
      [t("closes"), formatInstant("en", NOW + TEAM_CONFIG.disbandDays * 86_400_000, "full")],
      [t("bankNow"), "1,000"],
      [t("forEach"), "333"]
    ]);
    expect(says()).toEqual([t("disbandUntil"), t("disbandKeep")]);
    expect(document.activeElement).toBe(button(t("keepTeam")));
    press(button(t("disband")));
    await settle();
    expect(sent()).toEqual([["disband", true, { on: true }]]);
    expect(isOpen()).toBe(false);
  });

  it("reads that the crystal goes with the team, if anybody has ever put coins into it, also who is in the team no more", async () => {
    const withCrystal = (invested: number) => asLeader({ crystal: { invested, playedDays: 9, isOpen: true }, members: asLeader().members.map((mate) => ({ ...mate, invested: 0 })) });
    await ask(withCrystal(700));
    expect(says()).toEqual([t("disbandUntil"), t("disbandKeep"), t("disbandCrystal")]);
    cleanup();
    await ask(withCrystal(0));
    expect(says()).toEqual([t("disbandUntil"), t("disbandKeep")]);
  });

  it("is not told of coins where there are none", async () => {
    await ask(asLeader({ bank: 2 }));
    expect([...window().querySelectorAll("dt")].map(({ textContent }) => textContent)).toEqual([t("closes"), t("bankNow")]);
  });
});

describe("a team that is being closed", () => {
  it("says so in its head, with the day; who announced it can take it back, and anybody else can save it", async () => {
    await openAs(asLeader());
    expect(end()).toBeNull();
    for (const [mine, way] of [[TO_ANN, t("takeBack")], [TO_BEN, t("saveTeam")]] as const) {
      cleanup();
      await openAs(mine);
      expect(within(end()!).getByRole("status").textContent).toBe(`${t("closesIn", { count: 3 })}${WHEN}`);
      expect(ways()).toEqual([way]);
    }
  });

  it("offers nothing to who announced it and does not lead any more, nor once its day has come", async () => {
    await openAs(asMember({ closes: { ...CLOSES, by: person("Ben") } }));
    expect(ways()).toEqual([]);
    cleanup();
    await openAs(asMember({ closes: { ...CLOSES, at: NOW - 60_000 } }));
    expect(end()!.textContent).toContain(t("closesToday"));
    expect(ways()).toEqual([]);
  });

  it("stays when the leader takes that back, and the keyboard is on its name", async () => {
    await openAs(TO_ANN);
    press(within(end()!).getByRole("button"));
    expect(title()).toBe("Keep Owls?");
    expect(says()).toEqual([t("takeBackMeans"), t("bankStays", { coins: 1_000 })]);
    expect(document.activeElement).toBe(button(labels.cancel));
    server.mine = asLeader();
    press(button(t("takeBack")));
    await settle();
    expect(sent()).toEqual([["disband", true, { on: false }]]);
    expect([isOpen(), end()]).toEqual([false, null]);
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "Owls" }));
  });

  it("goes on without who wanted its end when a member saves it, which the window says before", async () => {
    await openAs(TO_BEN);
    press(within(end()!).getByRole("button"));
    expect(title()).toBe("Save Owls?");
    expect(says()).toEqual([t("saveMeans", { name: "Ann" }), t("saveLeader"), t("bankStays", { coins: 1_000 }), t("payoutsWait", { when: WHEN })]);
    press(button(t("saveTeam")));
    await settle();
    expect(sent()).toEqual([["keep", true, {}]]);
  });

  it("names nobody who would leave where nobody would, and no new leader where the old one stays", async () => {
    await openAs({ ...TO_BEN, bank: 0, closes: { ...CLOSES, by: null } });
    press(within(end()!).getByRole("button"));
    expect(says()).toEqual([t("takeBackMeans"), t("payoutsWait", { when: WHEN })]);
    cleanup();
    await openAs({ ...TO_BEN, closes: { ...CLOSES, by: person("Cid") } });
    press(within(end()!).getByRole("button"));
    expect(says()).toEqual([t("saveMeans", { name: "Cid" }), t("bankStays", { coins: 1_000 }), t("payoutsWait", { when: WHEN })]);
  });

  it("closes the window that asks when somebody else was faster", async () => {
    const become = async (mine: MyTeam): Promise<void> => {
      server.mine = mine;
      act(() => StubSocket.last.emit({ type: "SOCIAL_TEAM_CHANGED", what: "self", applicant: null }));
      await settle(200);
    };
    await openAs(TO_BEN, { isOnLine: true });
    act(() => void StubSocket.last.up());
    press(within(end()!).getByRole("button"));
    await become(asMember());
    expect([isOpen(), end()]).toEqual([false, null]);
    // The leader ends it once more: nobody has pressed anything yet.
    await become(TO_BEN);
    expect([isOpen(), ways()]).toEqual([false, [t("saveTeam")]]);
  });
});
