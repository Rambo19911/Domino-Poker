// @vitest-environment happy-dom
import { TROPHIES, TROPHY_IDS, type PublicLoadout, type TrophyId } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthDialog } from "../../components/auth/AuthDialog";
import { PlayerCardDialog } from "../../components/profile/PlayerCardDialog";
import type { AuthUser } from "../../lib/auth/authApi";
import { getAppStrings, type Locale } from "../../lib/i18n";
import { trophyCondition } from "../../lib/profile/trophyTexts";
import type { UsePlayerStore } from "../../lib/store/usePlayerStore";
import { keyOf, PUBLIC_KEY } from "../publicKey";
import { EMPTY, FULL, profileServer } from "./profileServer";

const close = vi.fn();
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

beforeEach(() => void vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([new DOMRect(0, 0, 9, 9)] as unknown as DOMRectList));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  close.mockReset();
});

async function open({ own = false, locale = "en", playerKey = PUBLIC_KEY }: { readonly own?: boolean; readonly locale?: Locale; readonly playerKey?: typeof PUBLIC_KEY } = {}): Promise<HTMLElement> {
  render(<PlayerCardDialog labels={getAppStrings(locale)} locale={locale} playerKey={playerKey} ownToken={own ? "token-1" : undefined} onClose={close} />);
  await settle();
  return screen.getByRole("dialog");
}

async function press(element: HTMLElement): Promise<void> {
  element.focus();
  act(() => void fireEvent.click(element));
  await settle();
}
const escape = () => act(() => void fireEvent.keyDown(document, { key: "Escape" }));

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
/** Each number of the card with the words under it. */
const numbers = (): Record<string, string> =>
  Object.fromEntries(screen.getAllByRole("term").map((term) => [term.textContent ?? "", term.parentElement?.querySelector("dd")?.textContent?.replace(/\s/gu, " ") ?? ""]));
const fields = (): (string | null)[] => screen.getAllByRole("listitem").map((item) => item.textContent);

describe("another player's card", () => {
  it("shows who it is, all they wear, their trophies and their numbers, and nothing to press but the way out", async () => {
    profileServer();
    const card = await open();
    expect(screen.getByRole("dialog", { name: "Marta" })).toBe(card);
    expect(card.textContent).toContain("Trump Hunter");
    expect([...card.querySelectorAll("img")].map((img) => img.getAttribute("src"))).toEqual(
      expect.arrayContaining(["/assets/shop/banner/highroller.webp", "/assets/shop/frame/royal-velvet.webp", "/assets/shop/trophy/cup-champion.webp"])
    );
    expect(fields()).toEqual(["Cup Champion", "Vault Master", "Classic Champion", "Win Streak", "High Roller"]);
    expect(numbers()).toEqual({ Wins: "1,128", "Win rate": "41%", Games: "2,727", "Classic wins": "27" });
    expect(screen.getAllByRole("button").map((each) => each.getAttribute("aria-label"))).toEqual(["Close"]);
  });

  it("writes the numbers, and the title earned, as the reader's language does", async () => {
    profileServer({ ...FULL, loadout: {}, stats: { wins: 12_345, winRate: 0.4136, games: 67_890, classicWins: 0 } });
    const card = await open({ locale: "fi" });
    expect(Object.values(numbers())).toEqual(["12 345", "41 %", "67 890", "0"]);
    expect(card.textContent).toContain(getAppStrings("fi").titleUniverseGod);
  });

  it("has the seal of a patron after the name while the server says so, and otherwise not", async () => {
    profileServer({ ...FULL, patron: true });
    const card = await open({ locale: "lv" });
    expect(within(card).getByRole("img", { name: "Mecenāts" }).previousElementSibling?.textContent).toBe("Marta");
    cleanup();
    profileServer(FULL);
    await open();
    expect(screen.queryByRole("img", { name: "Patron" })).toBeNull();
  });

  it.each([
    ["en", 5, "Domino Tree: Star Tree"],
    ["en", 1, "Domino Tree: Seedling"],
    ["lv", 3, "Domino koks: Monētu koks"]
  ] as const)("has the player's tree at the end of the name's row, named in the reader's language (%s, step %i)", async (locale, tree, name) => {
    profileServer({ ...FULL, tree });
    const card = await open({ locale });
    const picture = within(card).getByRole("img", { name });
    expect(picture.getAttribute("src")).toBe(`/assets/daily/tree/step-${tree}.webp`);
    expect(picture.getAttribute("title")).toBe(name);
    expect(picture.previousElementSibling?.textContent).toBe("MartaTrump Hunter");
  });

  it("without a tree has no picture of one", async () => {
    profileServer(FULL);
    const card = await open();
    expect(card.querySelector("img[src*='/tree/']")).toBeNull();
    expect(screen.queryByRole("img", { name: /Tree/u })).toBeNull();
  });

  it.each([
    ["another player's", false],
    ["the player's own", true]
  ] as const)("names the team on %s card by its crest, its name and its tag, and there is nothing to press on it", async (_whose, own) => {
    profileServer({ ...FULL, tree: 5, team: { name: "Night Owls", tag: "OWL", crest: "1-11-1-1-2-1-v1" } });
    await open({ own });
    const team = screen.getByRole("group", { name: "Teams" });
    expect(team.textContent).toBe("Night Owls [OWL]");
    expect(team.querySelector("img")?.getAttribute("src")).toMatch(/\/teams\/crest\/1-11-1-1-2-1-v1\?s=\d+$/u);
    expect(within(team).queryAllByRole("button")).toEqual([]);
    expect(team.closest("button, a, [tabindex='0']")).toBeNull();
    // With who it is, before all that they have won.
    expect(team.closest(".cardHead")).not.toBeNull();
  });

  it("has the sign of Teams where the crest does not come", async () => {
    profileServer({ ...FULL, team: { name: "Night Owls", tag: "OWL", crest: "1-11-1-1-2-1-v1" } });
    await open();
    const team = screen.getByRole("group", { name: "Teams" });
    act(() => void fireEvent.error(team.querySelector("img")!));
    expect(team.querySelector("img")).toBeNull();
    expect(team.querySelector(".reliefIcon")).not.toBeNull();
    expect(team.textContent).toBe("Night Owls [OWL]");
  });

  it("of a player without a team says nothing of teams and keeps no place for one", async () => {
    profileServer(FULL);
    const card = await open();
    expect(screen.queryByRole("group", { name: "Teams" })).toBeNull();
    expect([...card.querySelector(".cardPerson")!.children].map((part) => part.className)).toEqual([expect.stringContaining("lobbyProfileAvatarWrap"), "cardWords"]);
  });

  it("without a trophy and a game says so, with a win rate of 0%", async () => {
    profileServer(EMPTY);
    const card = await open();
    expect(card.textContent).toContain("No trophies yet");
    expect(screen.queryAllByRole("listitem")).toEqual([]);
    expect(numbers()).toEqual({ Wins: "0", "Win rate": "0%", Games: "0", "Classic wins": "0" });
  });

  it("with private stats shows no number, and no title that would tell how many wins there are", async () => {
    profileServer({ ...FULL, loadout: {} }, { publicStats: false });
    const card = await open();
    expect(card.textContent).toContain("This player keeps their stats private");
    expect(screen.queryAllByRole("term")).toEqual([]);
    expect(card.querySelector(".cardWords")?.textContent).toBe("Marta");
  });

  it("says when it did not load, and tries again", async () => {
    const server = profileServer();
    server.read = 500;
    const card = await open();
    expect(card.textContent).toContain("This profile didn't load.");
    server.read = "answers";
    await press(button("Try again"));
    expect(screen.getByRole("dialog", { name: "Marta" })).toBe(card);
  });

  it("of an account that is gone is not worth trying again", async () => {
    profileServer();
    const card = await open({ playerKey: keyOf("gone") });
    expect(card.textContent).toContain("This profile didn't load.");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("is busy until it is there", () => {
    profileServer();
    render(<PlayerCardDialog labels={getAppStrings("en")} locale="en" playerKey={PUBLIC_KEY} ownToken={undefined} onClose={close} />);
    expect(screen.getByRole("dialog").querySelector("[aria-busy=true]")).not.toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("the player's own card", () => {
  const EARNED: readonly TrophyId[] = ["trophy.cup-champion", "trophy.vault-master", "trophy.win-streak"];
  const pressed = () => screen.getAllByRole("button").filter((each) => each.getAttribute("aria-pressed") === "true").map((each) => each.textContent);

  it("has a place to press for each trophy there is, which opens all the trophies there are to earn", async () => {
    profileServer(FULL, { earned: EARNED, showcase: ["trophy.win-streak"] });
    const card = await open({ own: true });
    expect(within(card).getAllByRole("listitem").map((item) => within(item).getByRole("button").textContent)).toEqual(["Win Streak", ...Array.from({ length: TROPHY_IDS.length - 1 }, () => "+Empty")]);
    await press(within(card).getAllByRole("button", { name: "Empty" })[1]!);
    expect(fields()).toEqual([
      "Cup Champion",
      "Vault Master",
      "First Boss WinBeat the bosses",
      "Club PatronSupport a Weekly Challenge as a patron",
      "Classic ChampionWin 25 rated Classic games",
      "Win Streak",
      "High RollerOwn goods worth 10,000,000",
      "Club HostInvite 25 friends who play",
      "Team FounderCreate a team",
      "Emerald KeeperInvest 960,000 coins in the crystal of your team before it reaches level 10",
      "Sapphire KeeperInvest 3,970,000 coins in the crystal of your team before it reaches level 20",
      "League ChampionReach the highest level of the league"
    ]);
    expect(pressed()).toEqual(["Win Streak"]);
  });

  it("takes the trophies earned on and off, and never one that is not", async () => {
    const server = profileServer(FULL, { earned: EARNED, showcase: ["trophy.win-streak"] });
    await open({ own: true });
    await press(button("Win Streak"));
    expect(button(/^First Boss Win/u).disabled).toBe(true);
    await press(button(/^First Boss Win/u));
    expect(server.saves).toEqual([]);
    await press(button("Vault Master"));
    await press(button("Win Streak"));
    expect(pressed()).toEqual(["Vault Master"]);
    expect(server.own.showcase).toEqual(["trophy.vault-master"]);
    await press(button("OK"));
    expect(fields()[0]).toBe("Vault Master");
  });

  it("goes back from the trophies with Escape to the place they were opened from, and only then closes", async () => {
    profileServer(FULL, { earned: EARNED });
    const card = await open({ own: true });
    const place = () => within(card).getAllByRole("listitem")[3]!.querySelector("button")!;
    await press(place());
    expect(card.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.textContent).toBe("Cup Champion");
    escape();
    expect(document.activeElement).toBe(place());
    expect(close).not.toHaveBeenCalled();
    escape();
    expect(close).toHaveBeenCalledOnce();
  });

  it("with nothing earned says so, and still shows what there is to earn", async () => {
    profileServer(EMPTY);
    const card = await open({ own: true });
    expect(card.textContent).toContain("No trophies yet");
    await press(within(card).getAllByRole("button", { name: "Empty" })[0]!);
    expect(screen.getAllByRole("listitem").map((item) => within(item).getByRole<HTMLButtonElement>("button").disabled)).toEqual(TROPHY_IDS.map(() => true));
    expect(document.activeElement).toBe(button("OK"));
  });

  it("hides and shows the numbers with its switch, as others will see them", async () => {
    const server = profileServer();
    const card = await open({ own: true });
    const shown = () => screen.getByRole<HTMLInputElement>("switch", { name: "Show my stats to others" });
    expect(shown().checked).toBe(true);
    await press(shown());
    expect(shown().checked).toBe(false);
    expect(card.textContent).toContain("This player keeps their stats private");
    expect(server.own.publicStats).toBe(false);
    await press(shown());
    expect(numbers().Wins).toBe("1,128");
  });

  it("says when a change was not saved, and shows what it was before", async () => {
    const server = profileServer();
    server.save = 500;
    await open({ own: true });
    await press(screen.getByRole("switch"));
    expect(screen.getByRole("alert").textContent).toBe("That didn't save. Try again.");
    expect(screen.getByRole<HTMLInputElement>("switch").checked).toBe(true);
  });
});

it("tells what each trophy takes in the same words as the server's list", () => {
  const told = TROPHIES.flatMap((trophy) => ("hidden" in trophy ? [] : [[trophyCondition("en", trophy.id), trophy.condition]]));
  for (const [here, there] of told) expect(here).toBe(there);
});

describe("in the profile", () => {
  const user: AuthUser = { id: "u1", publicKey: PUBLIC_KEY, username: "Marta", avatar: "avatar-02" };
  const nothing = vi.fn();
  const Profile = ({ user, worn }: { readonly user: AuthUser; readonly worn?: PublicLoadout }) => (
    <AuthDialog
      labels={getAppStrings("en")}
      locale="en"
      status="authenticated"
      user={user}
      register={nothing}
      login={nothing}
      logout={nothing}
      updateProfile={nothing}
      uploadAvatar={nothing}
      getToken={() => "token-1"}
      store={{ load: nothing, worn: worn && { loadout: {}, public: worn, saved: true } } as unknown as UsePlayerStore}
      onOpenStore={nothing}
      onClose={close}
    />
  );

  it("the player's own card is opened with a button, and closing it leads back to that button", async () => {
    profileServer();
    render(<Profile user={user} />);
    await press(button("My player card"));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    screen.getByRole("dialog", { name: "Marta" });
    expect(screen.getByRole("switch")).not.toBeNull();
    await press(button("Close"));
    expect(document.activeElement).toBe(button("My player card"));
    expect(close).not.toHaveBeenCalled();
  });
  it("stands there at once with the name, the avatar and all that is worn now, and opened again with the numbers too", async () => {
    profileServer();
    const look: PublicLoadout = { frame: "frame.gold-casino", banner: "banner.aurora" };
    render(<Profile user={{ ...user, username: "Marta II" }} worn={look} />);
    const pictures = () => [...screen.getByRole("dialog").querySelectorAll(".cardHead img")].map((img) => img.getAttribute("src"));
    const now = ["/assets/shop/banner/aurora.webp", "/assets/avatars/avatar-02.svg", "/assets/shop/frame/gold-casino.webp"];
    act(() => void fireEvent.click(button("My player card")));
    screen.getByRole("dialog", { name: "Marta II" });
    expect(pictures()).toEqual(now);
    await settle();
    // The card that came was made before the new look.
    screen.getByRole("dialog", { name: "Marta II" });
    expect(pictures()).toEqual(now);
    await press(button("Close"));
    act(() => void fireEvent.click(button("My player card")));
    expect(numbers().Wins).toBe("1,128");
    await settle();
  });
});
