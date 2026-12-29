// @vitest-environment happy-dom
import { CREST_PARTS, TEAM_CONFIG, TEAM_PRICE, type CrestDesign } from "@domino-poker/shared";
import { act, cleanup, fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAppStrings } from "../../lib/i18n";
import { reloadGate } from "../../lib/pwa/reloadGate";
import { useDraft } from "../../lib/social/drafts";
import { teamTexts } from "../../lib/teams/texts";
import { asLeader, outside } from "./answers";
import { onClose, openLayer, play, settle, type Setup } from "./openLayer";
import { server, startServer } from "./server";

/** Founding a team: its crest is put together, its name and tag are judged while they are typed, and ten million coins go once. */

const t = teamTexts("en");
const labels = getAppStrings("en");
const RICH = 12_500_000;
/** Longer than the page waits after the last sign that was typed. */
const TYPED = 450;
/** Longer than the crest takes to come together, and its team to be shown. */
const TOGETHER = 4_000;

const group = (name: string): HTMLElement => screen.getByRole("radiogroup", { name });
const choice = (part: string, name: string): HTMLInputElement => within(group(part)).getByRole("radio", { name });
const pick = (part: string, name: string): void => void fireEvent.click(choice(part, name));
const field = (name: string): HTMLInputElement => screen.getByRole("textbox", { name });
const type = (name: string, words: string): void => void fireEvent.change(field(name), { target: { value: words } });
/** What stands beside a field. */
const said = (name: string): string | null => (field(name).getAttribute("aria-describedby") === null ? null : document.getElementById(field(name).getAttribute("aria-describedby")!)!.textContent);
const go = (): HTMLButtonElement => within(document.querySelector<HTMLElement>(".tmNew")!).getByRole("button", { name: /^Create the team/u });
const isOff = (): boolean => go().getAttribute("aria-disabled") === "true";
const window = (): HTMLElement => screen.getByRole("dialog");
const confirm = (): HTMLElement => within(window()).getByRole("button", { name: /^Create the team/u });
const title = (): string => screen.getByRole("heading", { level: 2 }).textContent!;
const created = () => server.came.filter(({ path }) => path === "create").map(({ body }) => body);
const press = async (button: HTMLElement): Promise<void> => {
  fireEvent.click(button);
  await settle();
};
/** What the server says of names and tags; of all others that they are free. */
const judged: { name: Record<string, string>; tag: Record<string, string> } = { name: {}, tag: {} };

/** The page on which a team is put together. */
async function openNew(setup: Partial<Setup> = {}) {
  const page = await openLayer({ who: "Ben", balance: RICH, ...setup });
  await press(screen.getByRole("button", { name: /^Create a team/u }));
  return page;
}
async function name(words = "Night Owls", tag = "owl"): Promise<void> {
  type(t("name"), words);
  type(t("tag"), tag);
  await settle(TYPED);
}
/** The window that asks once more. */
async function openWindow(): Promise<void> {
  await name();
  await press(go());
}

/** What the player has begun: it outlives the page, and a test as well. */
function begun(text: string): void {
  const { result, unmount } = renderHook(() => useDraft("new-team"));
  act(() => result.current.draft.type(text));
  unmount();
}

beforeEach(() => {
  startServer();
  server.purse = RICH;
  Object.assign(judged, { name: {}, tag: {} });
  // Whatever is asked for is answered by `judged`.
  server.others = new Proxy({}, {
    get: (_, address) => {
      const [path, query] = String(address).split("?");
      if (path !== "free") return undefined;
      return Object.fromEntries([...new URLSearchParams(query)].map(([what, words]) => [what, judged[what as "name" | "tag"][words] ?? "free"]));
    }
  });
  sessionStorage.clear();
  begun("");
  for (const spy of [play, onClose]) spy.mockReset();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the crest", () => {
  it("is of what was picked: each choice is one number of its code", async () => {
    await openNew();
    pick(t("partShield"), t("shieldKite"));
    pick(t("partPattern"), t("patternSaltire"));
    pick(t("partFigure"), t("figureStag"));
    pick(t("partField"), t("colourRose"));
    pick(t("partPatternColour"), t("colourIvory"));
    pick(t("partFrame"), t("frameMalachite"));
    await openWindow();
    await press(confirm());
    expect(created().map(({ crest }) => crest)).toEqual(["3-8-10-6-10-4-v1"]);
  });

  it("offers all there is, each by a name of its own, and says which are picked", async () => {
    await openNew();
    const rows = { shield: "partShield", pattern: "partPattern", figure: "partFigure", ground: "partField", accent: "partPatternColour", frame: "partFrame" } as const;
    for (const [part, words] of Object.entries(rows)) {
      const all = within(group(t(words))).getAllByRole("radio") as HTMLInputElement[];
      const names = all.map((one) => one.getAttribute("aria-label"));
      expect(names, part).toHaveLength(CREST_PARTS[part as keyof CrestDesign].length);
      expect(new Set(names).size, part).toBe(names.length);
      expect(all.filter((one) => one.checked), part).toHaveLength(1);
      // With the pointer over it a picture says its name too.
      expect(all.every((one) => one.closest("[title]")?.getAttribute("title") === one.getAttribute("aria-label")), part).toBe(true);
    }
  });

  it("has no second colour to pick while the field is plain", async () => {
    await openNew();
    expect(choice(t("partPatternColour"), t("colourRuby")).disabled).toBe(false);
    pick(t("partPattern"), t("patternPlain"));
    expect(choice(t("partPatternColour"), t("colourRuby")).disabled).toBe(true);
    expect(choice(t("partField"), t("colourRuby")).disabled).toBe(false);
  });

  it("answers each pick with the sound of a press", async () => {
    await openNew();
    play.mockReset();
    pick(t("partShield"), t("shieldRound"));
    pick(t("partFrame"), t("frameLaurel"));
    expect(play.mock.calls).toEqual([["uiClick"], ["uiClick"]]);
  });

  it("is there again after a way back, and after the layer was closed, and no reload takes it", async () => {
    await openNew();
    reloadGate.setPlace("free");
    expect(reloadGate.isOpen(), "nothing was chosen yet").toBe(true);
    pick(t("partFigure"), t("figureWolf"));
    type(t("name"), "Wolves");
    expect(reloadGate.isOpen()).toBe(false);
    await press(screen.getByRole("button", { name: t("back") }));
    expect(title()).toBe("Teams");
    await press(screen.getByRole("button", { name: /^Create a team/u }));
    expect(choice(t("partFigure"), t("figureWolf")).checked).toBe(true);
    cleanup();
    expect(reloadGate.isOpen()).toBe(true);
    await openNew();
    expect([choice(t("partFigure"), t("figureWolf")).checked, field(t("name")).value]).toEqual([true, "Wolves"]);
  });

  it("begins anew where what was kept can not be read any more", async () => {
    begun(JSON.stringify({ name: "Wolves", tag: "WLF", crest: "99-1-1-1-1-1-v1" }));
    await openNew();
    expect(choice(t("partShield"), t("shieldHeater")).checked).toBe(true);
    expect(field(t("name")).value).toBe("");
  });

  it("is one of the parts at a time on a phone, behind tabs, without the second colour while the field is plain", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    await openNew();
    const tabs = () => screen.getAllByRole("tab").map(({ textContent }) => textContent);
    expect(tabs()).toEqual([t("partShield"), t("partPattern"), t("partFigure"), t("partField"), t("partPatternColour"), t("partFrame")]);
    expect(screen.getAllByRole("radiogroup")).toEqual([group(t("partShield"))]);
    fireEvent.click(screen.getByRole("tab", { name: t("partPattern") }));
    expect(screen.getAllByRole("radiogroup")).toEqual([group(t("partPattern"))]);
    pick(t("partPattern"), t("patternPlain"));
    expect(tabs()).not.toContain(t("partPatternColour"));
  });
});

describe("the name and the tag", () => {
  it("say what they need before anything is typed, and nothing can be founded", async () => {
    await openNew();
    expect(title()).toBe(t("newTeam"));
    expect([said(t("name")), said(t("tag"))]).toEqual([t("lettersFromTo", TEAM_CONFIG.nameLength), t("lettersFromTo", TEAM_CONFIG.tagLength)]);
    expect(isOff()).toBe(true);
    expect(document.activeElement).toBe(field(t("name")));
    act(() => field(t("name")).blur());
    // The press leads to what is missing.
    await press(go());
    expect(document.activeElement).toBe(field(t("name")));
    expect(screen.queryByRole("dialog")).toBeNull();
    type(t("name"), "Night Owls");
    await settle(TYPED);
    await press(go());
    expect(document.activeElement).toBe(field(t("tag")));
  });

  it("that are taken are said to be so while they are typed, and no coins are asked for", async () => {
    judged.name["Night Owls"] = "name_taken";
    await openNew();
    await name();
    expect([said(t("name")), said(t("tag"))]).toEqual([t("taken"), t("free")]);
    expect(field(t("name")).getAttribute("aria-invalid")).toBe("true");
    expect(isOff()).toBe(true);
    await press(go());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(field(t("name")));
    type(t("name"), "Day Owls");
    await settle(TYPED);
    expect(said(t("name"))).toBe(t("free"));
    expect(isOff()).toBe(false);
    judged.tag.OWLS = "tag_taken";
    type(t("tag"), "owls");
    await settle(TYPED);
    expect(said(t("tag"))).toBe(t("taken"));
    expect(isOff()).toBe(true);
    expect(created()).toEqual([]);
  });

  it.each([
    ["name", "name_sign", "nameSign"],
    ["name", "name_two_alphabets", "nameTwoAlphabets"],
    ["name", "name_not_allowed", "notAllowed"],
    ["tag", "tag_sign", "tagSign"],
    ["tag", "tag_two_alphabets", "nameTwoAlphabets"],
    ["tag", "tag_not_allowed", "notAllowed"]
  ] as const)("say why a %s can not be used: %s", async (what, word, key) => {
    judged[what].WXYZ = word;
    await openNew();
    type(t(what), "WXYZ");
    await settle(TYPED);
    expect(said(t(what))).toBe(t(key));
    expect(isOff()).toBe(true);
  });

  it("are asked about once the typing rests, and only the last answer counts", async () => {
    judged.name.Owls = "name_taken";
    await openNew();
    server.asked = [];
    for (const words of ["Owl", "Owlz", "Owls"]) {
      type(t("name"), words);
      await settle(60);
    }
    // The first answer comes long after the second.
    server.waits = [1_000, 0];
    await settle(TYPED);
    type(t("name"), "Owls2");
    await settle(TYPED);
    expect(said(t("name"))).toBe(t("free"));
    await settle(700);
    expect(said(t("name"))).toBe(t("free"));
    expect(server.asked).toEqual(["free?name=Owls", "free?name=Owls2"]);
  });

  it("say nothing of the last answer while the next one is awaited", async () => {
    await openNew();
    await name();
    expect(isOff()).toBe(false);
    type(t("name"), "Night Owlss");
    expect([said(t("name")), isOff()]).toEqual([null, true]);
  });

  it("that nobody could judge do not stand in the way: the server has the last word", async () => {
    await openNew();
    const { others } = server;
    server.others = {};
    await name();
    expect([said(t("name")), said(t("tag"))]).toEqual([null, null]);
    expect(isOff()).toBe(false);
    // They are asked about again, until somebody knows.
    server.others = others;
    judged.tag.OWL = "tag_taken";
    await waitFor(() => expect([said(t("name")), said(t("tag"))]).toEqual([t("free"), t("taken")]), { timeout: 4_000 });
    expect(isOff()).toBe(true);
  }, 10_000);

  it("are no longer than they may be, a tag is written in capitals, and both stand under the crest", async () => {
    await openNew();
    type(t("name"), "W".repeat(30));
    type(t("tag"), "owlsx");
    expect([field(t("name")).value, field(t("tag")).value]).toEqual(["W".repeat(TEAM_CONFIG.nameLength.max), "owls"]);
    expect(document.querySelector(".tmStage")!.textContent).toBe(`${"W".repeat(20)} [OWLS]`);
    // As the server will write it.
    type(t("name"), "  Night   Owls ");
    expect(document.querySelector(".tmStage")!.textContent).toBe("Night Owls [OWLS]");
  });
});

describe("the window before the coins go", () => {
  it("names the price, what is there and what stays, and that all of it is chosen once", async () => {
    await openNew();
    await openWindow();
    expect(within(window()).getByRole("heading").textContent).toBe(t("createAsk", { team: "Night Owls", coins: TEAM_PRICE }));
    expect([...window().querySelectorAll("dl > div")].map((line) => line.textContent)).toEqual([`${t("youHave")}12,500,000`, `${t("leftAfter")}2,500,000`]);
    expect(window().textContent).toContain(t("chosenOnce"));
    expect(window().textContent).toContain("[OWL]");
    expect(confirm().textContent).toContain("10,000,000");
    // Whoever only hears the button hears all that too.
    const told = confirm().getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)!.textContent).join(" ");
    for (const words of ["2,500,000", t("chosenOnce")]) expect(told).toContain(words);
    expect(created()).toEqual([]);
  });

  it("can be left without anything done", async () => {
    await openNew();
    await openWindow();
    await press(within(window()).getByRole("button", { name: labels.close }));
    expect(created()).toEqual([]);
    expect(title()).toBe(t("newTeam"));
  });

  it("does not come with too few coins, and says how many are missing", async () => {
    const page = await openNew();
    await name();
    await page.become({ balance: TEAM_PRICE - 1 });
    expect(isOff()).toBe(true);
    expect(document.querySelector(".tmNew")!.textContent).toContain(t("needMore", { missing: 1 }));
    await press(go());
    expect(screen.queryByRole("dialog")).toBeNull();
    await page.become({ balance: TEAM_PRICE });
    expect(isOff()).toBe(false);
  });
});

describe("the coins", () => {
  it("go once, however often the button is pressed, and the window does not count again meanwhile", async () => {
    server.slow = [500];
    const page = await openNew();
    await openWindow();
    server.mine = asLeader();
    const button = confirm();
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button, { detail: 2 });
    expect(button.getAttribute("aria-busy")).toBe("true");
    // The new balance is here before the answer.
    await page.become({ balance: RICH - TEAM_PRICE });
    expect(within(window()).getAllByRole("definition").map(({ textContent }) => textContent)).toEqual(["12,500,000", "2,500,000"]);
    await settle(600);
    expect(created()).toHaveLength(1);
    expect(created()[0]).toMatchObject({ name: "Night Owls", tag: "OWL" });
    expect(server.purse).toBe(RICH - TEAM_PRICE);
  });

  it("go once when the answer is lost on the way and the button is pressed again", async () => {
    const page = await openNew();
    await openWindow();
    // The page asks once more by itself: that answer is lost as well.
    server.fates = ["lost", "lost"];
    await press(confirm());
    await settle(2_500);
    expect(within(window()).getByRole("alert").textContent).toBe(t("noConnection"));
    // The coins are gone from the purse already, and the window still counts as it did.
    await page.become({ balance: RICH - TEAM_PRICE });
    expect(within(window()).getAllByRole("definition").map(({ textContent }) => textContent)).toEqual(["12,500,000", "2,500,000"]);
    server.mine = asLeader();
    await press(confirm());
    await settle(50);
    expect(new Set(created().map(({ pressId }) => pressId)).size).toBe(1);
    expect(created().length).toBeGreaterThan(1);
    expect(server.purse).toBe(RICH - TEAM_PRICE);
    expect(screen.getByRole("status").textContent).toBe("Owls [OWL]");
  });

  it("that went although no answer came are not asked for again: the team is there as soon as the page can hear of it", async () => {
    await openNew();
    await openWindow();
    server.fates = ["lost", "lost"];
    server.mine = asLeader();
    await press(confirm());
    await waitFor(() => expect(screen.queryByRole("textbox", { name: t("name") })).toBeNull(), { timeout: 3_000 });
    expect(screen.getByRole("status").textContent).toBe("Owls [OWL]");
    expect(server.purse).toBe(RICH - TEAM_PRICE);
  });

  it.each([
    ["name_taken", "refusedNameTaken"],
    ["insufficient_coins", "refusedCoins"],
    ["switched_off", "teamsOff"]
  ] as const)("stay when the server says %s, which is said in the window", async (word, key) => {
    await openNew();
    await openWindow();
    server.fates = [word];
    await press(confirm());
    expect(within(window()).getByRole("alert").textContent).toBe(t(key));
    expect(confirm().getAttribute("aria-busy")).toBeNull();
    expect(server.purse).toBe(RICH);
  });

  it("that went elsewhere while the window was open are missed there, and how many is all it says", async () => {
    const page = await openNew();
    await openWindow();
    server.fates = ["insufficient_coins"];
    await press(confirm());
    await page.become({ balance: TEAM_PRICE - 1_234 });
    expect(within(window()).getByRole("alert").textContent).toBe(t("needMore", { missing: 1_234 }));
    expect(window().textContent).not.toContain(t("refusedCoins"));
    expect([...window().querySelectorAll("dl > div")].map((line) => line.textContent), "nothing would be left").toEqual([`${t("youHave")}9,998,766`]);
    expect(confirm().getAttribute("aria-disabled")).toBe("true");
    await press(confirm());
    expect(created()).toHaveLength(1);
  });

  it("a name that somebody was quicker to take is taken on the page too", async () => {
    await openNew();
    await openWindow();
    server.fates = ["name_taken"];
    judged.name["Night Owls"] = "name_taken";
    await press(confirm());
    await press(within(window()).getByRole("button", { name: labels.close }));
    await settle(TYPED);
    expect(said(t("name"))).toBe(t("taken"));
    expect(isOff()).toBe(true);
  });
});

describe("the team that was founded", () => {
  /** Founds it. The server knows of it at once. */
  async function found(): Promise<void> {
    await openNew();
    await openWindow();
    server.mine = asLeader();
    await press(confirm());
  }
  const scene = (): string | null => document.querySelector(".tmNew[data-founded] [role=status]")?.textContent ?? null;

  it("is shown with its crest once, and then it is there with all its parts", async () => {
    await found();
    expect(scene()).toBe("Owls [OWL]");
    expect(screen.queryByRole("textbox", { name: t("name") }), "nothing more can be chosen").toBeNull();
    expect(screen.queryByRole("region", { name: t("bank") })).toBeNull();
    await settle(TOGETHER);
    expect(scene()).toBeNull();
    expect(screen.queryByRole("region", { name: t("bank") })).not.toBeNull();
    expect(title()).toBe("Owls");
    // What was chosen is no draft any more.
    expect(JSON.parse(sessionStorage.getItem("domino-poker-draft:new-team")!)).toEqual({ text: "", sent: null });
  }, 10_000);

  it("is there at once when the player does not want to wait", async () => {
    await found();
    fireEvent.click(screen.getByRole("status"));
    await settle();
    expect(screen.queryByRole("region", { name: t("bank") })).not.toBeNull();
    // The keyboard goes on at the way to invite others.
    expect((document.activeElement as HTMLElement).textContent).toBe(t("inviteToTeam"));
  });

  it.each([["has come", true], ["does not come", false]])("gives its place on the marble to the first shard of the crystal once the picture of that %s", async (_how, comes) => {
    let settled = (): void => undefined;
    vi.stubGlobal(
      "Image",
      class {
        src = "";
        decode = (): Promise<void> =>
          new Promise((done, failed) => {
            if (this.src.includes("/crystal/")) settled = comes ? done : () => failed(new Error("No picture."));
            else done();
          });
      }
    );
    await openNew();
    await openWindow();
    server.mine = asLeader({ level: 0, crystal: { invested: 0, playedDays: 0, isOpen: true } });
    await press(confirm());
    fireEvent.click(screen.getByRole("status"));
    await settle();
    const crystal = (): HTMLElement => document.querySelector<HTMLElement>(".tmCrystal")!;
    expect(document.querySelector(".tmArt > .tmNewName")?.textContent, "until then its name is where the scene has left it").toContain("Owls");
    expect(crystal().dataset.come).toBeUndefined();
    settled();
    await settle();
    expect(crystal().dataset.come).toBe("true");
  });

  it("is shown by what was chosen until the server has told of it, however long that takes", async () => {
    await openNew();
    await openWindow();
    await press(confirm());
    expect(scene()).toBe("Night Owls [OWL]");
    fireEvent.click(screen.getByRole("status"));
    await settle();
    expect(scene(), "there is nothing else to show yet").toBe("Night Owls [OWL]");
    server.mine = asLeader();
    await settle(3_200);
    expect(scene()).toBeNull();
    expect(title()).toBe("Owls");
  }, 10_000);

  it("is not shown again when the next one is put together, also for who went back before it was there", async () => {
    server.slow = [600];
    const page = await openNew();
    await openWindow();
    server.mine = asLeader();
    fireEvent.click(confirm());
    await press(within(window()).getByRole("button", { name: labels.close }));
    await press(screen.getByRole("button", { name: t("back") }));
    await settle(700);
    expect(screen.queryByRole("region", { name: t("bank") })).not.toBeNull();
    // That team is no more, and there are coins for another.
    server.mine = outside();
    await page.become({ who: "Cid" });
    await settle(50);
    await press(screen.getByRole("button", { name: /^Create a team/u }));
    expect([scene(), title()]).toEqual([null, t("newTeam")]);
  });

  it("is not shown so to who was let into one", async () => {
    const page = await openNew();
    server.mine = asLeader();
    await page.become({ who: "Cid" });
    await settle(20);
    expect(scene()).toBeNull();
    expect(screen.queryByRole("region", { name: t("bank") })).not.toBeNull();
  });
});
