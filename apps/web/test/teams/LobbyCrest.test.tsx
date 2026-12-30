// @vitest-environment happy-dom
import type { MyTeam, PublicLoadout, social } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppShell } from "../../components/AppShell";
import { CrestButton, LobbyCrest } from "../../components/teams/LobbyCrest";
import { friendTexts } from "../../lib/friends/texts";
import type { Locale } from "../../lib/i18n";
import { en } from "../../lib/locales/en";
import { endFlights } from "../../lib/effects/coinFlight";
import { LoadoutContext } from "../../lib/store/LoadoutContext";
import { OwnedContext } from "../../lib/store/OwnedContext";
import { forgetMoves, inAir, moves, movesInAir, stubMoves, wantMotion, wayOf } from "../effects/flights";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { keyOf, PUBLIC_KEY } from "../publicKey";
import { asMember, outside } from "./answers";

/** What a picture waits for that is loaded before it is shown. */
const picture = vi.hoisted(() => ({ comes: Promise.resolve() }));
vi.mock("../../lib/slam/picture", async (original) => ({ ...(await original<object>()), loadPicture: () => picture.comes.then(() => new Image()) }));

/** The way to one's team in the lobby: what is seen and said on it, and then in the whole game, where the numbers are the server's. */

const OWLS = { name: "Night Owls", tag: "OWL", crest: "3-7-12-4-11-2-v1" };
/** The address of its picture on the game's server, sharp at 96 px on a screen with two points to each. */
const PICTURE = expect.stringMatching(/^https?:\/\/[^/]+\/teams\/crest\/3-7-12-4-11-2-v1\?s=256$/u) as unknown as string;
/** The whole Teams screen is loaded on the way, which takes a busy computer a while. */
const until = (see: () => void | Promise<void>): Promise<void> => vi.waitFor(see, { timeout: 15_000 });
const settle = (ms = 20): Promise<void> => act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))));

afterEach(cleanup);

describe.each(["rim", "plate"] as const)("the crest on the %s", (place) => {
  type Values = Partial<Parameters<typeof CrestButton>[0]>;
  const onOpen = vi.fn();
  const crest = (values: Values = {}) => <CrestButton place={place} team={OWLS} setting={0} isNew={false} requests={0} isKnown locale="en" onOpen={onOpen} {...values} />;
  const button = (): HTMLButtonElement => document.querySelector("button")!;
  /** What is seen: the picture or the sign, the number, the dot; and what is read aloud. */
  const shown = () => ({
    picture: button().querySelector("img")?.getAttribute("src") ?? button().querySelector<HTMLElement>(".reliefIcon")?.dataset.icon,
    number: button().querySelector("b")?.textContent ?? null,
    dot: button().hasAttribute("data-dot"),
    said: button().getAttribute("aria-label")
  });
  const word = (): string | undefined => button().querySelector(":scope > span:last-child:not(:first-child)")?.textContent;

  beforeEach(() => onOpen.mockReset());

  it("is the sign of Teams and its word without a team", () => {
    render(crest({ team: null }));
    expect(shown()).toEqual({ picture: "teams", number: null, dot: false, said: "Teams" });
    expect(word()).toBe("Teams");
    expect(button().title).toBe("");
  });

  it("is the team's own crest, under its name", () => {
    render(crest());
    expect(shown()).toEqual({ picture: PICTURE, number: null, dot: false, said: "Night Owls" });
    expect(button().title).toBe("Night Owls [OWL]");
    // Beside the player's own name there is no room for another.
    expect(word()).toBe(place === "plate" ? "Night Owls" : undefined);
  });

  it("is the sign of Teams under the team's name where the picture does not come, and tries that of another crest", () => {
    const { rerender } = render(crest());
    act(() => void fireEvent.error(button().querySelector("img")!));
    expect(shown()).toMatchObject({ picture: "teams", said: "Night Owls" });
    rerender(crest({ team: { ...OWLS, crest: "1-1-1-1-2-1-v1" } }));
    expect(shown().picture).toContain("/teams/crest/1-1-1-1-2-1-v1?s=256");
  });

  it("has a dot for what is new, and says so", async () => {
    render(crest({ isNew: true }));
    expect(shown()).toEqual({ picture: PICTURE, number: null, dot: true, said: "Night Owls" });
    await until(() => expect(shown().said).toBe("Night Owls: something new"));
  });

  it("has the number of what waits for the leader, and no dot beside it", async () => {
    const { rerender } = render(crest({ isNew: true, requests: 3 }));
    await until(() => expect(shown()).toEqual({ picture: PICTURE, number: "3", dot: false, said: "Night Owls: 3 requests" }));
    rerender(crest({ isNew: true, requests: 1 }));
    expect(shown()).toMatchObject({ number: "1", said: "Night Owls: 1 request" });
    rerender(crest({ isNew: true }));
    expect(shown()).toMatchObject({ number: null, dot: true, said: "Night Owls: something new" });
    rerender(crest());
    expect(shown()).toMatchObject({ number: null, dot: false, said: "Night Owls" });
  });

  it("says it in the language of the page, also after that has changed", async () => {
    const { rerender } = render(crest({ requests: 3 }));
    await until(() => expect(shown().said).toBe("Night Owls: 3 requests"));
    rerender(crest({ requests: 3, locale: "lv" satisfies Locale }));
    await until(() => expect(shown().said).toBe("Night Owls: 3 lūgumi"));
  });

  it.each([[5, "T55-setting-5"], [20, "T58-setting-20"]] as const)("lies on the setting of level %i", (setting, file) => {
    const { rerender } = render(crest({ setting }));
    const pictures = (): readonly string[] => [...button().querySelectorAll("img")].map((img) => img.getAttribute("src")!);
    expect(pictures()).toEqual([`/assets/teams/crest/${file}.avif`, PICTURE]);
    // The sign of Teams is no crest.
    rerender(crest({ setting, team: null }));
    expect(pictures()).toEqual([]);
  });

  it("is a place alone until it is known who looks", () => {
    const { rerender } = render(crest({ team: null, isKnown: false }));
    expect(button().disabled).toBe(true);
    rerender(crest({ team: null }));
    expect(button().disabled).toBe(false);
    fireEvent.click(button());
    expect(onOpen).toHaveBeenCalledOnce();
  });
});

it("the setting is asked for each time the lobby comes, and is only that of the crest the team has now", () => {
  const load = vi.fn(() => Promise.resolve());
  const settings = (code: string): readonly string[] => {
    render(
      <OwnedContext.Provider value={{ owned: [], load }}>
        <LoadoutContext.Provider value={{ crest: { code, setting: 15 } }}>
          <LobbyCrest place="rim" own={{ team: OWLS, isKnown: true, hasEnded: false }} locale="en" onOpen={() => undefined} />
        </LoadoutContext.Provider>
      </OwnedContext.Provider>
    );
    const found = [...document.querySelectorAll(".crestSetting")].map((img) => img.getAttribute("src")!);
    cleanup();
    return found;
  };
  expect(settings(OWLS.crest)).toEqual(["/assets/teams/crest/T57-setting-15.avif"]);
  expect(load).toHaveBeenCalledTimes(1);
  // What the player wears was read before the house gave the team another crest.
  expect(settings("1-1-1-1-2-1-v1")).toEqual([]);
  expect(load).toHaveBeenCalledTimes(2);
});

describe("the way to one's team in the lobby", () => {
  const crests = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>(".lobbyCrestRim, .lobbyCrestPlate")];
  const windows = (): string[] => screen.queryAllByRole("dialog").map(({ className }) => className);
  /** Who the page's token belongs to: an account, or nobody; or the server has not said yet. */
  let who: "account" | "nobody" | "not said";
  /** What the server says of the account's team; `null`: it does not answer; "never": it has not yet. */
  let mine: MyTeam | null | "never";
  let off: readonly string[];
  /** What the others see on the account; `null`: the server does not say. */
  let look: PublicLoadout | null;
  let asked: string[];

  async function load(): Promise<void> {
    render(<AppShell />);
    await settle();
  }
  const account = { user: { id: "u1", publicKey: PUBLIC_KEY, username: "Marta", avatar: "avatar-01" }, stats: null, balance: 5_000 };

  let tests = 0;
  beforeEach(() => {
    who = "account";
    account.balance = 5_000;
    mine = outside();
    off = [];
    look = null;
    asked = [];
    window.history.replaceState(null, "", "/");
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("domino-poker-locale", "en");
    picture.comes = Promise.resolve();
    // What is known of one account stays on the page: each test has one of its own.
    localStorage.setItem("domino-poker-auth-token", `token-${(tests += 1)}`);
    stubSockets();
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      const { pathname } = new URL(url);
      asked.push(pathname);
      if (pathname === "/friends/invite/K7QM2X") return Promise.resolve(Response.json({ player: { u: keyOf("joao"), name: "JoaoR", avatar: "avatar-03" } }));
      if (pathname === "/switches") return Promise.resolve(Response.json({ off }));
      if (pathname === "/store/owned" && look !== null) return Promise.resolve(Response.json({ owned: [] }));
      if (pathname === "/store/loadout" && look !== null) return Promise.resolve(Response.json({ loadout: {}, public: look, saved: true }));
      if (pathname === "/teams/mine" && mine !== "never") return mine === null ? Promise.reject(new TypeError("no network")) : Promise.resolve(Response.json(mine));
      if (pathname === "/auth/register" || pathname === "/auth/login") return Promise.resolve(Response.json({ token: `new-${tests}`, user: account.user }));
      if (pathname !== "/auth/me" || who === "not said") return new Promise(() => undefined);
      if (who === "nobody") return Promise.resolve(Response.json({ error: "unauthorized" }, { status: 401 }));
      return Promise.resolve(Response.json(account));
    }));
  });
  afterEach(() => {
    endFlights();
    forgetMoves();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** What is seen of both: the picture or the sign, the number, the dot; and whether one can go there. */
  const seen = () => crests().map((crest) => ({ picture: crest.querySelector("img")?.getAttribute("src") ?? crest.querySelector<HTMLElement>(".reliefIcon")!.dataset.icon, number: crest.querySelector("b")?.textContent ?? null, dot: crest.hasAttribute("data-dot"), isThere: !crest.disabled }));
  const both = <One,>(one: One): readonly One[] => [one, one];
  const SIGN = { picture: "teams", number: null, dot: false, isThere: true };
  const OWN = { ...SIGN, picture: PICTURE };
  const line = (): StubSocket => StubSocket.all.find(({ url }) => url.endsWith("/social"))!;
  const tell = (message: social.ServerMessage): void => act(() => line().emit(message));
  const lineOpens = (unread: { readonly team: number; readonly teamRequests: number }): social.ServerMessage => ({ type: "SOCIAL_STATE", now: 1, online: [{ u: keyOf("anna"), friend: false, online: true, place: null }], unread: { letters: 0, requests: 0, friends: 0, ...unread } });

  it("stands by the profile, and first of a phone's small plates", async () => {
    await load();
    expect(crests().map(({ disabled }) => disabled)).toEqual([false, false]);
    expect(document.querySelector(".lobbyProfile")?.nextElementSibling).toBe(crests()[0]);
    expect(document.querySelector(".lobbyPlates button")).toBe(crests()[1]);
  });

  it.each([0, 1])("asks a guest to register, and says why (button %i)", async (nth) => {
    localStorage.removeItem("domino-poker-auth-token");
    await load();
    expect(document.querySelector(".lobbyProfile")).toBeNull();
    await until(() => {
      fireEvent.click(crests()[nth]!);
      expect(screen.queryByText(friendTexts("en")("reasonTeam"))).not.toBeNull();
    });
    expect(windows()).toEqual([expect.stringContaining("authDialog")]);
    expect(screen.getByRole("tab", { name: en.register }).getAttribute("aria-selected")).toBe("true");
  });

  it("tells a guest who came by a friend's link of that friend instead, as every way to register does", async () => {
    localStorage.removeItem("domino-poker-auth-token");
    window.history.replaceState(null, "", "/#friend=K7QM2X");
    await load();
    await until(() => {
      fireEvent.click(crests()[0]!);
      expect(screen.queryByText(friendTexts("en")("reasonFriendLink", { name: "JoaoR" }))).not.toBeNull();
    });
    expect(screen.queryByText(friendTexts("en")("reasonTeam"))).toBeNull();
  });

  it("goes on to Teams with a guest who has registered on the way there", async () => {
    localStorage.removeItem("domino-poker-auth-token");
    await load();
    fireEvent.click(crests()[0]!);
    const field = (label: string): HTMLElement => screen.getByLabelText(label, { selector: "input" });
    act(() => {
      fireEvent.change(field(en.username), { target: { value: "Marta" } });
      fireEvent.change(field(en.password), { target: { value: "correct horse" } });
    });
    const form = document.querySelector<HTMLFormElement>(".authDialog form")!;
    act(() => void fireEvent.submit(form));
    await until(async () => {
      await settle(0);
      expect(document.querySelector(".teamsLayer")).not.toBeNull();
    });
    expect(windows()).toEqual([]);
    expect(window.location.hash).toBe("#teams");
  });

  it("goes nowhere with a guest who went away from signing in, and signs in later by themselves", async () => {
    localStorage.removeItem("domino-poker-auth-token");
    await load();
    fireEvent.click(crests()[0]!);
    act(() => void fireEvent.keyDown(document.activeElement!, { key: "Escape" }));
    expect(windows()).toEqual([]);
    fireEvent.click(document.querySelector(".lobbyLoginButton")!);
    act(() => {
      fireEvent.change(screen.getByLabelText(en.username, { selector: "input" }), { target: { value: "Marta" } });
      fireEvent.change(screen.getByLabelText(en.password, { selector: "input" }), { target: { value: "correct horse" } });
    });
    act(() => void fireEvent.submit(document.querySelector<HTMLFormElement>(".authDialog form")!));
    await until(async () => {
      await settle(0);
      expect(windows()).toEqual([]);
    });
    expect(window.location.hash).toBe("");
  });

  it("asks nobody who has an account to register, nor one who is not known yet", async () => {
    await load();
    fireEvent.click(crests()[0]!);
    expect(windows()).toEqual([]);
    expect(window.location.hash).toBe("#teams");
    cleanup();
    who = "not said";
    await load();
    expect(crests().map(({ disabled }) => disabled)).toEqual([true, true]);
  });

  it("is an empty place until the server has said which team it is, so it never changes under the eye", async () => {
    mine = "never";
    await load();
    expect(crests().map(({ disabled }) => disabled)).toEqual([true, true]);
    cleanup();
    localStorage.setItem("domino-poker-auth-token", `token-${(tests += 1)}`);
    mine = asMember({ name: "Night Owls" });
    await load();
    expect(seen()).toEqual(both(OWN));
    expect(crests()[0]!.title).toBe("Night Owls [OWL]");
  });

  it("is the sign of Teams when the server does not answer: the way there stays open", async () => {
    mine = null;
    await load();
    expect(seen()).toEqual(both(SIGN));
  });

  it("has a dot without a team while they have not read how the last one ended", async () => {
    mine = outside({ ended: { how: "removed", team: "Night Owls", at: 1, share: 0, reason: null } });
    await load();
    expect(seen()).toEqual(both({ ...SIGN, dot: true }));
    await until(() => expect(crests()[0]!.getAttribute("aria-label")).toBe("Teams: something new"));
  });

  it("changes with the team: let in, and put out again; what is told of the coins asks nobody", async () => {
    look = {};
    await load();
    act(() => void line().up());
    tell(lineOpens({ team: 0, teamRequests: 0 }));
    await settle();
    expect(seen()).toEqual(both(SIGN));
    const news = (what: "self" | "members" | "bank" | "applications" | "crystal"): social.ServerMessage => ({ type: "SOCIAL_TEAM_CHANGED", what, applicant: null });
    mine = asMember();
    look = { crest: { code: OWLS.crest, setting: 10 } };
    asked.length = 0;
    for (const what of ["bank", "applications", "crystal"] as const) tell(news(what));
    await settle();
    expect(asked).toEqual([]);
    tell(news("self"));
    await settle();
    // The team, and what the player wears of it at a table: that once, though both places show it.
    expect([...asked].sort()).toEqual(["/store/loadout", "/store/owned", "/teams/mine"]);
    // On the rim there is room for the setting; the small plates stand close together.
    expect(crests().map((crest) => [...crest.querySelectorAll("img")].map((img) => img.getAttribute("src")))).toEqual([["/assets/teams/crest/T56-setting-10.avif", PICTURE], [PICTURE]]);
    mine = outside();
    look = {};
    tell(news("self"));
    await settle();
    expect(seen()).toEqual(both(SIGN));
  });

  it("keeps the crest that is there until the picture of another one has come, or cannot: no empty place is seen between the two", async () => {
    mine = asMember();
    // The first one waits for nothing: its place would be empty.
    picture.comes = new Promise(() => undefined);
    await load();
    act(() => void line().up());
    tell(lineOpens({ team: 0, teamRequests: 0 }));
    expect(seen()).toEqual(both(OWN));
    const PLAIN = { ...OWN, picture: expect.stringContaining("/teams/crest/1-1-1-1-2-1-v1?s=256") as unknown as string };
    const turnTo = async (crest: string): Promise<{ readonly come: () => void; readonly fail: () => void }> => {
      let [come, fail]: (() => void)[] = [];
      picture.comes = new Promise((resolve, reject) => ([come, fail] = [resolve, () => reject(new Error("no picture"))]));
      mine = asMember({ crest });
      tell({ type: "SOCIAL_TEAM_CHANGED", what: "self", applicant: null });
      await settle();
      return { come: come!, fail: fail! };
    };
    const { come } = await turnTo("1-1-1-1-2-1-v1");
    expect(seen()).toEqual(both(OWN));
    come();
    await settle();
    expect(seen()).toEqual(both(PLAIN));
    const { fail } = await turnTo(OWLS.crest);
    expect(seen()).toEqual(both(PLAIN));
    fail();
    await settle();
    expect(seen()).toEqual(both(OWN));
  });

  it("leaves the questions to the screen of Teams while that lies over it, and shows what came of them", async () => {
    window.history.replaceState(null, "", "/#teams");
    await load();
    act(() => void line().up());
    tell(lineOpens({ team: 0, teamRequests: 0 }));
    await until(async () => {
      await settle();
      expect(document.querySelector(".teamsLayer")).not.toBeNull();
    });
    await settle();
    asked.length = 0;
    mine = asMember();
    tell({ type: "SOCIAL_TEAM_CHANGED", what: "self", applicant: null });
    // The screen waits a moment for what else is told.
    await settle(150);
    expect(asked.filter((path) => path === "/teams/mine")).toHaveLength(1);
    expect(seen()).toEqual(both(OWN));
  });

  /** What the lobby shows that the player has. It counts there, so a test waits for it. */
  const purse = (): string => document.querySelector(".lobbyProfileBalance")!.textContent!;

  it("has the coins the leader gives in the player's purse at once, wherever in the lobby they are, and nothing is asked for that", async () => {
    mine = asMember();
    await load();
    act(() => void line().up());
    tell(lineOpens({ team: 0, teamRequests: 0 }));
    await settle();
    expect(purse()).toBe("5,000");
    asked.length = 0;
    tell({ type: "SOCIAL_COINS", balance: 1_005_000 });
    await until(() => expect(purse()).toBe("1,005,000"));
    expect(asked).toEqual([]);
  });

  it("lets the coins the leader gives fall out of the team's crest into the purse, where both are seen", async () => {
    const [crestAt, purseAt] = [[900, 300], [980, 560]] as const;
    stubMoves((part) => (part.matches(".lobbyCrestRim > .crestPicture") ? crestAt : part.matches(".lobbyProfileBalance") ? purseAt : undefined));
    wantMotion(true);
    mine = asMember();
    await load();
    act(() => void line().up());
    tell(lineOpens({ team: 0, teamRequests: 0 }));
    await settle();
    tell({ type: "SOCIAL_COINS", balance: 1_005_000 });
    const way = wayOf(movesInAir()[0]!);
    expect(Math.hypot(way[0]!.x - crestAt[0], way[0]!.y - crestAt[1])).toBeLessThan(40);
    expect(Math.hypot(way.at(-1)!.x - purseAt[0], way.at(-1)!.y - purseAt[1])).toBeLessThan(40);
    const lands = Math.max(...movesInAir().map(({ delay, duration }) => delay + duration));
    const beats = moves.filter(({ element }) => element.matches(".lobbyProfileBalance"));
    expect([beats.length, Math.round(beats[0]!.delay / 20)]).toEqual([1, Math.round(lands / 20)]);
    endFlights();
    // What the cup pays is none of the team's.
    moves.length = 0;
    tell({ type: "SOCIAL_COINS", balance: 1_025_000, by: "cup" });
    expect(moves).toEqual([]);
    await until(() => expect(purse()).toBe("1,025,000"));
    // Fewer than before is no gift: the server has only put the number right.
    tell({ type: "SOCIAL_COINS", balance: 5_000 });
    expect(moves).toEqual([]);
    act(() => void fireEvent.click(crests()[0]!));
    await until(async () => {
      await settle();
      expect(document.querySelector(".teamsLayer")).not.toBeNull();
    });
    tell({ type: "SOCIAL_COINS", balance: 1_005_000 });
    expect(inAir()).toHaveLength(0);
  });

  it("asks what is in the purse when a lost line is back, for nobody tells again of the coins that came meanwhile", async () => {
    await load();
    act(() => void line().up());
    asked.length = 0;
    tell(lineOpens({ team: 0, teamRequests: 0 }));
    await settle();
    // The page has asked as it came.
    expect(asked).not.toContain("/auth/me");
    account.balance = 1_005_000;
    tell(lineOpens({ team: 0, teamRequests: 0 }));
    await until(() => expect(purse()).toBe("1,005,000"));
    expect(asked.filter((path) => path === "/auth/me")).toHaveLength(1);
  });

  it("is gone with its place while Teams is switched off, and asks for nothing", async () => {
    off = ["teams"];
    await load();
    expect(crests()).toEqual([]);
    expect(document.querySelectorAll(".lobbyPlates > *")).toHaveLength(document.querySelectorAll(".lobbyPlates > .lobbyPlate").length);
    expect(asked).not.toContain("/teams/mine");
    act(() => void line().up());
    off = [];
    tell({ type: "SOCIAL_SWITCHES", off: [] });
    await settle();
    expect(seen()).toEqual(both(SIGN));
    tell({ type: "SOCIAL_SWITCHES", off: ["teams"] });
    expect(crests()).toEqual([]);
  });

  it("shows what the server has counted for this account, and nothing once its line is gone", async () => {
    mine = asMember();
    await load();
    expect(seen()).toEqual(both(OWN));
    act(() => void line().up());
    tell(lineOpens({ team: 5, teamRequests: 0 }));
    expect(seen()).toEqual(both({ ...OWN, dot: true }));
    tell(lineOpens({ team: 5, teamRequests: 12 }));
    expect(seen()).toEqual(both({ ...OWN, number: "12" }));
    act(() => line().end(4004));
    expect(seen()).toEqual(both(OWN));
  });
});

/** Last in the file: it loads the modules anew, and what is loaded later in the page would be another copy of them. */
describe.each(["rim", "plate"] as const)("the crest on the %s without a connection", (place) => {
  it("keeps to the name when the words cannot come", async () => {
    vi.resetModules();
    vi.doMock("../../lib/teams/newsTexts", () => Promise.reject(new Error("offline")));
    const { CrestButton: Fresh } = await import("../../components/teams/LobbyCrest");
    render(<Fresh place={place} team={OWLS} setting={0} isNew requests={0} isKnown locale="en" onOpen={() => undefined} />);
    await settle();
    const button = document.querySelector("button")!;
    expect(button.hasAttribute("data-dot")).toBe(true);
    expect(button.getAttribute("aria-label")).toBe("Night Owls");
    vi.doUnmock("../../lib/teams/newsTexts");
  });
});
