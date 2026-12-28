// @vitest-environment happy-dom
import type { SwitchKey } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TeamsLayer } from "../../components/teams/TeamsLayer";
import { getAppStrings, type Locale } from "../../lib/i18n";
import { SwitchBoard } from "../../lib/switches/SwitchBoard";
import { SwitchesContext } from "../../lib/switches/useSwitches";
import { teamTexts } from "../../lib/teams/texts";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { keyOf } from "../publicKey";
import { asLeader, asMember } from "./answers";
import { server, startServer } from "./server";

/** The layer of Teams by itself: what it shows to whom, on a computer and on a phone, and what it says when it can not. */

const t = teamTexts("en");
const labels = getAppStrings("en");
const [play, onClose] = [vi.fn(), vi.fn()];
let tests = 0;
let isPhone = false;
/** The page was asked to be loaded again. */
const reload = vi.fn();

const settle = (): Promise<void> => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

interface Setup {
  /** `null` is a guest; `undefined`: nobody knows yet. */
  readonly who?: string | null | undefined;
  readonly locale?: Locale;
  readonly switches?: SwitchBoard;
}

const everyPartIsOn = (): SwitchBoard => new SwitchBoard(async () => []);

function layerOf({ who, locale = "en", switches = everyPartIsOn() }: Setup, run: number) {
  const getToken = () => (who ? `token of ${who} ${run}` : undefined);
  const auth = {
    status: who === undefined ? ("loading" as const) : who === null ? ("anonymous" as const) : ("authenticated" as const),
    user: who ? { id: who, publicKey: keyOf(who), username: who, avatar: "avatar-01" } : null,
    getToken,
    applyBalance: vi.fn(),
    refresh: vi.fn()
  };
  return (
    <SwitchesContext.Provider value={switches}>
      <TeamsLayer auth={auth} audio={{ play } as unknown as AudioSettings} labels={getAppStrings(locale)} locale={locale} origin={{ branch: null, wheel: null }} onClose={onClose} />
    </SwitchesContext.Provider>
  );
}

async function open(setup: Setup = { who: "Ben" }) {
  const run = (tests += 1);
  render(layerOf(setup, run));
  await settle();
}

const layer = (): HTMLElement => document.querySelector<HTMLElement>(".teamsLayer")!;
const title = (): string => screen.getByRole("heading", { level: 2 }).textContent!;
/** The parts that are on the page, by their names, in the order they are read in. */
const parts = (): readonly string[] => screen.queryAllByRole("region").filter((part) => part !== layer()).map((part) => part.getAttribute("aria-label") ?? document.getElementById(part.getAttribute("aria-labelledby")!)!.textContent!);
const crests = (): readonly (string | null)[] => [...layer().querySelectorAll("img")].map((picture) => picture.getAttribute("src"));
const press = (name: string): void => act(() => void fireEvent.click(screen.getByRole("button", { name })));

beforeEach(() => {
  startServer();
  isPhone = false;
  for (const spy of [play, onClose, reload]) spy.mockReset();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(max-width: 820px)" ? isPhone : query.includes("reduced-motion"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.spyOn(window.location, "reload").mockImplementation(reload);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the layer of Teams for who is in a team", () => {
  it.each([["a member", asMember()], ["the leader", asLeader()]])("shows %s the team's crest, name, tag and how many are here, and all parts side by side", async (_who, mine) => {
    server.mine = mine;
    await open();
    expect(title()).toBe("Owls");
    expect(screen.getByText("[OWL]")).not.toBeNull();
    expect(layer().textContent).toContain("2 of 3 online");
    // Small in the head, and large in the hall.
    expect(crests()).toEqual([expect.stringMatching(/\/teams\/crest\/3-7-12-4-11-2-v1\?s=256$/u), expect.stringMatching(/\/teams\/crest\/3-7-12-4-11-2-v1\?s=1024$/u)]);
    expect(parts()).toEqual(["Bank", "Requests", "Members", "Team chat"]);
    expect(screen.queryByRole("tablist")).toBeNull();
  });

  it("puts the sign of Teams where a crest does not come", async () => {
    server.mine = asMember();
    await open();
    for (const picture of layer().querySelectorAll("img")) act(() => void fireEvent.error(picture));
    expect(crests()).toEqual([]);
    expect(layer().querySelectorAll('.reliefIcon[data-icon="teams"]')).toHaveLength(2);
  });

  it("has three tabs on a phone, the chat first, and no picture in the middle", async () => {
    isPhone = true;
    server.mine = asMember();
    await open();
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map(({ textContent }) => textContent)).toEqual(["Chat", "Bank", "Members"]);
    expect(parts(), "before any tab is pressed").toEqual(["Team chat"]);
    const shown = tabs.map((tab) => {
      act(() => void fireEvent.click(tab));
      const page = screen.getByRole("tabpanel");
      expect(page.getAttribute("aria-labelledby")).toBe(tab.id);
      expect(tab.getAttribute("aria-controls")).toBe(page.id);
      return parts();
    });
    expect(shown).toEqual([["Team chat"], ["Bank", "Requests"], ["Members"]]);
    expect(crests()).toHaveLength(1);
    act(() => void fireEvent.click(tabs[0]!));
    expect(parts()).toEqual(["Team chat"]);
    // One sound for each tab.
    expect(play.mock.calls).toEqual(Array(4).fill(["uiClick"]));
  });
});

describe("the layer of Teams for who has no team", () => {
  it.each([["an account", "Ben"], ["a guest", null]])("shows %s how to come to one, and no team's parts", async (_who, who) => {
    await open({ who });
    expect(title()).toBe("Teams");
    expect(parts()).toEqual([t("noTeamTitle"), t("join")]);
    expect(crests()).toEqual([]);
  });
});

describe("the layer of Teams that can not show a team", () => {
  it("is busy, and says nothing, until the server has answered", async () => {
    server.waits = [30];
    server.mine = asMember();
    await open();
    expect(title()).toBe("Teams");
    expect(layer().querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(parts()).toEqual([]);
    await vi.waitFor(() => expect(title()).toBe("Owls"));
    expect(layer().querySelector('[aria-busy="true"]')).toBeNull();
  });

  it("knows nobody while the account is still asked for", async () => {
    await open({ who: undefined });
    expect(layer().querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(server.asked).toEqual([]);
  });

  it("says so when no answer comes, or none this page can read, and loads the page again", async () => {
    server.mine = null;
    await open();
    expect(screen.getByRole("alert").textContent).toBe(t("loadFailed"));
    expect(parts()).toEqual([]);
    press(labels.leaderboardRetry);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("says that Teams is switched off, asks for nothing, and stays open: also when that happens while somebody looks", async () => {
    let off: readonly SwitchKey[] = ["teams"];
    const switches = new SwitchBoard(async () => off);
    await switches.ask();
    await open({ who: "Ben", switches });
    expect(screen.getByRole("status").textContent).toBe(t("teamsOff"));
    expect(server.asked).toEqual([]);
    // There is nothing to read the rules of.
    expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([labels.close]);

    server.mine = asMember();
    off = [];
    await act(() => switches.ask());
    await settle();
    expect(title()).toBe("Owls");
    const cross = screen.getByRole("button", { name: labels.close });
    act(() => switches.told(["teams"]));
    expect(screen.getByRole("status").textContent).toBe(t("teamsOff"));
    expect(title()).toBe("Teams");
    expect(screen.getByRole("button", { name: labels.close }), "the layer itself is the same").toBe(cross);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("the way out of the layer of Teams, and its rules", () => {
  it("has no rules any more when Teams is switched off over them", async () => {
    const switches = everyPartIsOn();
    await open({ who: "Ben", switches });
    press(t("rules"));
    expect(screen.queryByRole("dialog")).not.toBeNull();
    act(() => switches.told(["teams"]));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe(t("teamsOff"));
  });

  it("begins with the focus on the cross, which closes it; so does Escape", async () => {
    await open();
    const cross = screen.getByRole("button", { name: labels.close });
    expect(document.activeElement).toBe(cross);
    fireEvent.click(cross);
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(play.mock.calls).toEqual([["uiClick"], ["uiClick"]]);
  });

  it("opens the rules over it, in the language of the page; Escape closes them first", async () => {
    await open({ who: "Ben", locale: "lv" });
    const rules = teamTexts("lv")("rules");
    act(() => void fireEvent.click(screen.getByRole("button", { name: rules })));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { level: 2 }).textContent).toContain(rules);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });
});
