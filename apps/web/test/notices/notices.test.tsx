// @vitest-environment happy-dom
import type { MyTeam, social } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Notices } from "../../components/notices/Notices";
import { getAppStrings, locales, type Locale } from "../../lib/i18n";
import { useTalkOnScreen } from "../../lib/notices/talkOnScreen";
import { noticesShown } from "../../lib/notices/shown";
import { SocialLineProvider } from "../../lib/social/SocialLineProvider";
import { SwitchesProvider } from "../../lib/switches/SwitchesProvider";
// The words come with the first notice, and the first test would not wait for the file to be read.
import "../../lib/teams/newsTexts";
import { levelWords } from "../../lib/teams/newLevel";
import { teamTexts } from "../../lib/teams/texts";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { keyOf } from "../publicKey";
import { asMember, NOW, outside, person } from "../teams/answers";

/** The short notices over every screen, as the social line brings the news; the server is played by the test. */

/** What `GET /teams/mine` says next; null: there is no connection. */
let mine: MyTeam | null;
let asked: string[];
let pages = 0;
let token: string;

const ME = "Ben";
const settle = (ms = 0): Promise<void> => act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))));
const notice = (): HTMLElement | null => document.querySelector(".notice");
const said = (): string | null | undefined => notice()?.querySelector("p")?.textContent;
/** What a screen reader is told. */
const spoken = (): string | null => screen.getByRole("status").textContent;
/** It has been there for its time, and has faded. */
const itsTimeIsOver = (): void => act(() => void fireEvent.animationEnd(notice()!));
const tell = (...frames: object[]): Promise<void> => {
  act(() => frames.forEach((frame) => StubSocket.last.emit(frame)));
  return settle();
};

type Line = { readonly kind: social.TeamLineKind; readonly [more: string]: unknown };
let seq = 0;
const line = (what: Line, isShown = true) => ({ type: "SOCIAL_TEAM_LINE", line: { seq: (seq += 1), at: NOW, ...what }, notice: isShown, unread: { team: 1, teamRequests: 0 } });
const named = (name: string) => ({ u: keyOf(name), name });
const wrote = (name: string, text = "The room opens at eight") => line({ kind: "text", author: person(name), text });
const joined = (name: string) => line({ kind: "joined", player: named(name) });
const firstWord = (team = 0, letters = 0) => ({ type: "SOCIAL_STATE", now: 1, online: [], unread: { letters, requests: letters, team, teamRequests: 0, friends: 0 } });
/** Somebody has written to the player; `state`: `asks` for a stranger's first letter. */
const letter = (name: string, { text = "Shall we play at eight?", state = "open", isShown = true, mine = false }: { readonly text?: string; readonly state?: social.ThreadRow["state"]; readonly isShown?: boolean; readonly mine?: boolean } = {}) => {
  const last = { at: NOW, mine, text };
  return { type: "SOCIAL_LETTER", letter: { seq: (seq += 1), ...last }, thread: { id: `talk-${name}`, with: person(name), state, last, unread: 1, readSeq: 0 }, notice: isShown, unread: { letters: 1, requests: 0 } };
};
const switchedOff = (...off: string[]) => ({ type: "SOCIAL_SWITCHES", off });

/** The letters of the player and one other, as they stand on a page. */
function Talk({ name }: { readonly name: string }) {
  useTalkOnScreen(keyOf(name));
  return null;
}

interface PageProps {
  readonly who?: string | null;
  readonly locale?: Locale;
  readonly isAtTeams?: boolean;
  /** Whose letters are open. */
  readonly talks?: readonly string[];
}
function Page({ who = ME, locale = "en", isAtTeams = false, talks = [] }: PageProps) {
  const mineNow = who === null ? null : `${token} ${who}`;
  return (
    <SocialLineProvider token={mineNow}>
      <SwitchesProvider>
        <button type="button">Play</button>
        <Notices auth={{ token: mineNow, user: who === null ? null : { id: who, publicKey: keyOf(who), username: who, avatar: "avatar-01" } }} locale={locale} isAtTeams={isAtTeams} />
        {talks.map((name, nth) => <Talk key={nth} name={name} />)}
      </SwitchesProvider>
    </SocialLineProvider>
  );
}

async function open(first: PageProps = {}, unread = 0, letters = 0) {
  const { rerender } = render(<Page {...first} />);
  act(() => void StubSocket.last.up());
  await tell(firstWord(unread, letters));
  return async (next: PageProps): Promise<void> => {
    rerender(<Page {...first} {...next} />);
    await settle();
  };
}

beforeEach(() => {
  stubSockets();
  localStorage.clear();
  act(() => noticesShown.set(true));
  token = `token ${(pages += 1)}`;
  mine = asMember();
  asked = [];
  vi.stubGlobal("fetch", async (address: string) => {
    const { pathname } = new URL(address);
    if (pathname === "/switches") return Response.json({ off: [] });
    asked.push(pathname);
    if (mine === null) throw new TypeError("no network");
    return Response.json(mine);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a notice", () => {
  it("says who has done what, and never what was written", async () => {
    await open();
    await tell(wrote("LunaDeals", "Nobody else may read this"));
    expect([said(), spoken()]).toEqual(["LunaDeals wrote in Teams", "LunaDeals wrote in Teams"]);
    expect(document.body.textContent).not.toContain("Nobody else");
  });

  it("is there for its time, and gone", async () => {
    await open();
    await tell(joined("TileFox"));
    expect(said()).toBe("TileFox joined the team");
    itsTimeIsOver();
    expect([notice(), spoken()]).toEqual([null, ""]);
  });

  it("is one at a time: the three that come meanwhile are one of three", async () => {
    await open();
    await tell(joined("TileFox"));
    await tell(wrote("Ann"), wrote("Cid"));
    await tell(wrote("Ann"));
    expect([document.querySelectorAll(".notice").length, said()]).toEqual([1, "TileFox joined the team"]);
    itsTimeIsOver();
    expect([said(), spoken()]).toEqual(["3 new in Teams", "3 new in Teams"]);
    itsTimeIsOver();
    expect(notice()).toBeNull();
  });

  it("says a single one that has come meanwhile in its own words, and says it again to who listens when it is the same", async () => {
    await open();
    await tell(wrote("Ann"));
    const first = screen.getByRole("status").firstChild;
    await tell(wrote("Ann"));
    itsTimeIsOver();
    expect(said()).toBe("Ann wrote in Teams");
    expect(screen.getByRole("status").firstChild).not.toBe(first);
  });

  it("is of its own what is about the player, however much has come with it: one after another, and then the rest together", async () => {
    await open();
    await tell(joined("TileFox"));
    await tell(wrote("Ann"), line({ kind: "granted", player: named(ME), by: named("Ann"), amount: 500 }), wrote("Cid"), line({ kind: "leader", player: named(ME), by: named("Ann") }), line({ kind: "leader", player: named("Cid"), by: null }));
    const all: unknown[] = [];
    while (notice() !== null) {
      all.push(said());
      itsTimeIsOver();
    }
    expect(all).toEqual(["TileFox joined the team", "You received 500", "You are the leader now", "3 new in Teams"]);
  });

  it("does not come for what was there before the page: that is told by the dots", async () => {
    await open({}, 5);
    expect([notice(), spoken()]).toEqual([null, ""]);
    // Nor when the line comes anew.
    await tell(firstWord(7));
    expect(notice()).toBeNull();
  });

  it("does not come for a request's other ends: they have lines of their own", async () => {
    await open();
    await tell({ type: "SOCIAL_TEAM_REQUEST", requestId: "r1", state: "expired", notice: false }, { type: "SOCIAL_TEAM_REQUEST", requestId: "r2", state: "cancelled", notice: true });
    expect(notice()).toBeNull();
  });

  it("waits a second for its crest, and no longer", async () => {
    const come: (() => void)[] = [];
    vi.stubGlobal("Image", class { decode = () => new Promise<void>((resolve) => come.push(resolve)); });
    await open();
    await tell(joined("TileFox"));
    expect(notice()).toBeNull();
    come[0]!();
    await settle();
    expect(said()).toBe("TileFox joined the team");
    itsTimeIsOver();
    await tell(wrote("Ann"));
    await settle(800);
    expect(notice()).toBeNull();
    await settle(250);
    expect(said()).toBe("Ann wrote in Teams");
  });

  it("does not come for what the server says is none", async () => {
    await open();
    await tell(line({ kind: "text", author: person("Ann"), text: "Hello" }, false), line({ kind: "deposit", player: named("Ann"), amount: 5 }), { type: "SOCIAL_TEAM_CHANGED", what: "bank", applicant: null }, { type: "SOCIAL_FRIEND", kind: "asked", player: person("Ann"), waiting: 1 });
    expect(notice()).toBeNull();
  });

  it("can not be pressed, and takes the focus from nothing", async () => {
    await open();
    screen.getByRole("button", { name: "Play" }).focus();
    await tell(joined("TileFox"));
    expect(notice()!.querySelector("button, a, [tabindex]")).toBeNull();
    // A screen reader has its own line, and would else say it twice.
    expect(notice()!.getAttribute("aria-hidden")).toBe("true");
    expect([document.activeElement, notice()!.dataset.frame]).toEqual([screen.getByRole("button", { name: "Play" }), "off"]);
  });

  it("is lifted over the windows of the browser's own", async () => {
    const lifted: Element[] = [];
    Object.assign(HTMLElement.prototype, { showPopover(this: Element) { lifted.push(this); } });
    await open();
    await tell(joined("TileFox"));
    expect(lifted).toEqual([notice()]);
    Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
  });

  it("waits while nobody sees the page, and has its whole time then", async () => {
    const isSeen = (state: DocumentVisibilityState) => {
      vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
      act(() => void document.dispatchEvent(new Event("visibilitychange")));
    };
    await open();
    isSeen("hidden");
    await tell(joined("TileFox"));
    await tell(wrote("Ann"), wrote("Ann"));
    expect(notice()).toBeNull();
    isSeen("visible");
    expect(said()).toBe("TileFox joined the team");
    itsTimeIsOver();
    expect(said()).toBe("2 new in Teams");
  });
});

describe("whose notices they are", () => {
  it("does not come over the screen of Teams, where all of it is seen", async () => {
    const become = await open({ isAtTeams: true });
    await tell(joined("TileFox"));
    expect(notice()).toBeNull();
    await become({ isAtTeams: false });
    expect(notice()).toBeNull();
    await tell(wrote("Ann"));
    expect(said()).toBe("Ann wrote in Teams");
    await become({ isAtTeams: true });
    expect(notice()).toBeNull();
  });

  it("comes to nobody who has turned it off on this device, and what came meanwhile is not told later", async () => {
    await open();
    act(() => noticesShown.set(false));
    await tell(joined("TileFox"));
    expect(notice()).toBeNull();
    act(() => noticesShown.set(true));
    await settle();
    expect(notice()).toBeNull();
    await tell(wrote("Ann"));
    expect(said()).toBe("Ann wrote in Teams");
  });

  it("tells whoever signs in next nothing of who was here before", async () => {
    const become = await open();
    await tell(joined("TileFox"));
    await tell(wrote("Ann"));
    await become({ who: "Cid" });
    expect(notice()).toBeNull();
    await become({ who: null });
    expect(notice()).toBeNull();
  });
});

describe("a letter", () => {
  /** What is beside the words: a crest, a face or a sign. */
  const picture = (): string | undefined => notice()?.querySelector<HTMLElement>(".reliefIcon")?.dataset.icon ?? notice()?.querySelector("img")?.getAttribute("src")?.replace(/^.*\/(avatars|teams\/crest)\/.*$/u, "$1");

  it("is told by who has written it, beside their face, and never by its words", async () => {
    await open();
    await tell(letter("Ann", { text: "Nobody else may read this" }));
    expect([said(), spoken(), notice()!.querySelector("b")!.textContent]).toEqual(["Ann sent you a letter", "Ann sent you a letter", "Ann"]);
    expect(notice()!.querySelector("img")!.getAttribute("src")).toContain(person("Ann").avatar);
    expect(document.body.textContent).not.toContain("Nobody else");
    expect(asked, "nothing is asked for it").toEqual([]);
  });

  it("of a stranger says no more than that", async () => {
    await open();
    await tell(letter("Dan", { state: "asks", text: "We sat at one table" }));
    expect(said()).toBe("Dan sent you a letter");
  });

  it("that came while the player was away is told by the dot alone, also when the line comes anew", async () => {
    await open({}, 0, 3);
    await tell(firstWord(0, 4));
    expect([notice(), spoken()]).toEqual([null, ""]);
  });

  it("is not told where it was written, nor where its talk has only changed", async () => {
    await open();
    const { thread, unread } = letter("Ann");
    await tell(letter("Ann", { mine: true, isShown: false }), { type: "SOCIAL_THREAD", thread, unread });
    expect(notice()).toBeNull();
  });

  it("is not told while it is seen in its talk, and another one's is", async () => {
    const become = await open({ talks: ["Ann"] });
    await tell(letter("Ann"));
    expect(notice()).toBeNull();
    await tell(letter("Cid"));
    expect(said()).toBe("Cid sent you a letter");
    itsTimeIsOver();
    // Her letters stand in two places, and one of them goes.
    await become({ talks: ["Ann", "Ann"] });
    await become({ talks: ["Ann"] });
    await tell(letter("Ann"));
    expect(notice()).toBeNull();
    await become({ talks: [] });
    await tell(letter("Ann"));
    expect(said()).toBe("Ann sent you a letter");
  });

  it("is one of several when more have come at once: with the face of the one who wrote them all, or the sign of friends", async () => {
    await open();
    await tell(letter("Ann"));
    await tell(letter("Cid"), letter("Cid"));
    itsTimeIsOver();
    expect([said(), picture()]).toEqual(["2 new letters", "avatars"]);
    await tell(letter("Ann"), { ...letter("Dan"), thread: { ...letter("Dan").thread, with: { ...person("Dan"), avatar: "avatar-09" } } }, letter("Ann"));
    itsTimeIsOver();
    expect([said(), picture()]).toEqual(["3 new letters", "friends"]);
  });

  it("is counted together with what has happened in the team, in words that fit both", async () => {
    await open();
    await tell(joined("TileFox"));
    await tell(wrote("Ann"), letter("Cid"), wrote("Ann"));
    itsTimeIsOver();
    expect([said(), picture()]).toEqual(["3 new", "chat"]);
    await tell(wrote("Ann"), wrote("Dan"));
    itsTimeIsOver();
    expect([said(), picture()]).toEqual(["2 new in Teams", "teams/crest"]);
  });

  it("does not wait for what is asked about the team", async () => {
    let answer = (): void => undefined;
    vi.stubGlobal("fetch", (address: string) => (address.endsWith("/switches") ? Promise.resolve(Response.json({ off: [] })) : new Promise((resolve) => (answer = () => resolve(Response.json(mine))))));
    await open();
    await tell(joined("TileFox"));
    await tell(letter("Ann"));
    expect(said()).toBe("Ann sent you a letter");
    answer();
    await settle();
    itsTimeIsOver();
    expect(said()).toBe("TileFox joined the team");
  });

  it("is told over the screen of Teams too, and what has happened in the team is not", async () => {
    const become = await open();
    await tell(joined("TileFox"));
    await tell(wrote("Ann"), letter("Cid"));
    await become({ isAtTeams: true });
    expect(said()).toBe("Cid sent you a letter");
    await tell(joined("Dan"));
    itsTimeIsOver();
    expect(notice()).toBeNull();
    await become({ isAtTeams: false });
    await tell(joined("TileFox"));
    await tell(wrote("Ann"), letter("Cid"));
    itsTimeIsOver();
    expect(said()).toBe("2 new");
    await become({ isAtTeams: true });
    expect(said(), "what is left of the two").toBe("Cid sent you a letter");
  });

  it("is not told while letters are switched off, nor the one that waited then; the team's news are", async () => {
    await open();
    await tell(letter("Ann"));
    await tell(letter("Ann"), joined("TileFox"));
    await tell(switchedOff("letters"));
    expect(said()).toBe("TileFox joined the team");
    await tell(letter("Ann"));
    itsTimeIsOver();
    expect(notice()).toBeNull();
    await tell(switchedOff());
    expect(notice()).toBeNull();
    await tell(letter("Ann"));
    expect(said()).toBe("Ann sent you a letter");
  });

  it("is not told before it is known whether letters are on", async () => {
    vi.stubGlobal("fetch", (address: string) => (address.endsWith("/switches") ? new Promise(() => undefined) : Promise.resolve(Response.json(mine))));
    await open();
    await tell(letter("Ann"), joined("TileFox"));
    expect(said()).toBe("TileFox joined the team");
  });

  it("is not told to who has turned the notices off", async () => {
    await open();
    await tell(letter("Ann"));
    await tell(letter("Cid"));
    act(() => noticesShown.set(false));
    await tell(letter("Ann"));
    expect(notice()).toBeNull();
    act(() => noticesShown.set(true));
    await settle();
    expect(notice()).toBeNull();
  });

  it("has its words in every language", async () => {
    for (const { code } of locales) {
      await open({ locale: code });
      await tell(letter("Ann"));
      expect(notice()!.querySelector("b")!.textContent, code).toBe("Ann");
      await tell(letter("Ann"), letter("Ann"), letter("Ann"));
      itsTimeIsOver();
      const letters = said();
      expect(letters, code).toMatch(/3/u);
      await tell(letter("Ann"), joined("Cid"), letter("Ann"));
      itsTimeIsOver();
      expect(said(), code).toMatch(/3/u);
      cleanup();
      token = `token ${(pages += 1)}`;
    }
  });
});

describe("the team it is about", () => {
  it("is asked for once, however much comes at once, and never without a notice", async () => {
    await open();
    expect(asked).toEqual([]);
    await tell(wrote("Ann"), wrote("Cid"), joined("Dan"));
    expect(asked).toEqual(["/teams/mine"]);
    expect(notice()!.querySelector("img")!.getAttribute("src")).toContain("/teams/crest/3-7-12-4-11-2-v1");
    expect(said()).toBe("Ann wrote in Teams");
  });

  it("is the new one for who was let in, whatever was known before", async () => {
    mine = outside({ ended: { how: "closed", team: "Bears", at: NOW, share: 0 } });
    await open();
    await tell(line({ kind: "removed", player: named(ME) }));
    expect(said()).toBe("You were removed from Bears");
    itsTimeIsOver();
    mine = asMember();
    await tell(joined(ME));
    expect(said()).toBe("You are now in Owls");
  });

  it("is the new one also where the page still thinks of the old one", async () => {
    await open();
    await tell(wrote("Ann"));
    itsTimeIsOver();
    mine = asMember({ name: "Bears" });
    await tell(joined(ME));
    expect(said()).toBe("You are now in Bears");
  });

  it("is still the old one for who was put out of it", async () => {
    await open();
    await tell(wrote("Ann"));
    itsTimeIsOver();
    mine = outside();
    await tell(line({ kind: "removed", player: named(ME) }));
    expect(said()).toBe("You were removed from Owls");
  });

  it("does not keep the next one back when one could not be told", async () => {
    const pictures = [() => Promise.resolve(), () => { throw new Error("no memory left"); }];
    vi.stubGlobal("Image", class { decode = () => pictures.pop()!(); });
    await open();
    await tell(joined("TileFox"));
    expect(notice()).toBeNull();
    await tell(wrote("Ann"));
    expect(said()).toBe("Ann wrote in Teams");
  });

  it("is not made up: without a connection there is no notice, and the next one comes again", async () => {
    mine = null;
    await open();
    await tell(joined("TileFox"));
    expect(notice()).toBeNull();
    mine = asMember();
    await tell(wrote("Ann"));
    expect(said()).toBe("Ann wrote in Teams");
  });
});

describe("the words", () => {
  const request = { requestId: "r1", amount: 5_000, reason: "The room at eight" };
  it.each<[string, object, string]>([
    ["somebody has joined", joined("TileFox"), "TileFox joined the team"],
    ["somebody has left", line({ kind: "left", player: named("Ann") }), "Ann left the team"],
    ["somebody was put out", line({ kind: "removed", player: named("Ann") }), "Ann was removed from the team"],
    ["another leads", line({ kind: "leader", player: named("Ann"), by: null }), "Ann is the leader now"],
    ["one leads oneself", line({ kind: "leader", player: named(ME), by: named("Ann") }), "You are the leader now"],
    ["somebody asks for coins", line({ kind: "request", player: named("Ann"), ...request }), "Ann asks for 5,000"],
    ["coins came", line({ kind: "granted", player: named(ME), by: named("Ann"), amount: 1_250_000 }), "You received 1,250,000"],
    ["coins came to each", line({ kind: "gaveEach", by: named("Ann"), amount: 300 }), "You received 300"],
    ["the leader said no", line({ kind: "declined", player: named(ME), requestId: "r1", amount: 5 }), "Your request was declined"],
    ["nobody has answered", { type: "SOCIAL_TEAM_REQUEST", requestId: "r1", state: "expired", notice: true }, "Your request has expired"],
    ["somebody asks to be let in", { type: "SOCIAL_TEAM_CHANGED", what: "applications", applicant: person("Dan") }, "Dan wants to join"],
    ["the team is disbanded", line({ kind: "disband", player: named("Ann"), closesAt: NOW + 7 * 86_400_000 }), "Owls closes in 7 days"],
    ["it is not after all", line({ kind: "kept", player: named("Ann"), saved: true }), "Owls stays"],
    ["somebody has invested", line({ kind: "invested", player: named("Ann"), amount: 900 }), "Ann invested 900 in the crystal"],
    ["the crystal has its first level", line({ kind: "level", level: 1 }), "Level 1 pays the bank up to 10,000 a day"],
    ["the crystal has grown, and pays more", line({ kind: "level", level: 4 }), "Level 4: up to 70,000 a day, before 45,000"],
    ["the crystal has grown, and pays no more than before", line({ kind: "level", level: 21 }), "The crystal reached level 21"]
  ])("when %s", async (_what, news, words) => {
    await open();
    await tell(news);
    expect([said(), spoken()]).toEqual([words, words]);
  });

  it("give the name a line of its own only where nothing of the sentence stands on both sides of it, and leave its marks with it", async () => {
    for (const [locale, name, isInside, words] of [["en", "Ann", false, "Ann was removed from the team"], ["lv", "Ann", false, "No komandas izslēdza Ann"], ["es", "Ann", true, "Se eliminó a Ann del equipo"]] as const) {
      await open({ locale });
      await tell(line({ kind: "removed", player: named("Ann") }));
      expect([said(), notice()!.querySelector("b")!.textContent, notice()!.querySelector("p")!.hasAttribute("data-inside")]).toEqual([words, name, isInside]);
      cleanup();
    }
    await open({ locale: "lt" });
    await tell(line({ kind: "removed", player: named(ME) }));
    expect([said(), notice()!.querySelector("b")!.textContent, notice()!.querySelector("p")!.hasAttribute("data-inside")]).toEqual(["Jus pašalino iš komandos „Owls“", "„Owls“", false]);
  });

  it.each<[string, object, boolean]>([
    ["somebody was let in", joined(ME), true],
    ["somebody else was", joined("Dan"), false],
    ["they were put out", line({ kind: "removed", player: named(ME) }), true],
    ["somebody else was put out", line({ kind: "removed", player: named("Dan") }), false],
    ["coins came to each", line({ kind: "gaveEach", by: named("Ann"), amount: 300 }), true],
    ["the leader said no", line({ kind: "declined", player: named(ME), requestId: "r1", amount: 5 }), true],
    ["nobody has answered", { type: "SOCIAL_TEAM_REQUEST", requestId: "r1", state: "expired", notice: true }, true],
    ["somebody asks for coins", line({ kind: "request", player: named("Ann"), ...request }), false],
    ["somebody asks to be let in", { type: "SOCIAL_TEAM_CHANGED", what: "applications", applicant: person("Dan") }, false],
    ["the team stays", line({ kind: "kept", player: named("Ann"), saved: true }), false]
  ])("are told among others where they are about the player: %s", async (_what, news, isOwn) => {
    await open();
    await tell(wrote("Ann"));
    await tell(wrote("Cid"), news);
    itsTimeIsOver();
    expect(said() !== "2 new in Teams").toBe(isOwn);
    itsTimeIsOver();
    expect(said()).toBe(isOwn ? "Cid wrote in Teams" : undefined);
  });

  it("are of a new level the same as in the chat of the team, in every language", async () => {
    for (const { code } of locales) {
      await open({ locale: code });
      for (const level of [1, 8]) {
        await tell(line({ kind: "level", level }));
        expect(said(), code).toBe(levelWords(teamTexts(code), level));
        itsTimeIsOver();
      }
      cleanup();
      token = `token ${(pages += 1)}`;
    }
  });

  it("are there in every language, with the name and the coins in them", async () => {
    for (const { code } of locales) {
      await open({ locale: code });
      await tell(line({ kind: "request", player: named("Ann"), ...request }));
      expect(notice()!.querySelector("b")!.textContent, code).toBe("Ann");
      expect(notice()!.querySelector("strong")!.textContent!.replaceAll(/\D/gu, ""), code).toBe("5000");
      await tell(wrote("Ann"), wrote("Ann"), wrote("Ann"));
      itsTimeIsOver();
      expect(said(), code).toMatch(/3/u);
      expect(said(), code).not.toBe(getAppStrings(code).you);
      cleanup();
      token = `token ${(pages += 1)}`;
    }
  });
});
