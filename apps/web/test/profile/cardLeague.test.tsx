// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlayerCardDialog } from "../../components/profile/PlayerCardDialog";
import { viewer } from "../../lib/friends/viewer";
import { getAppStrings, type Locale } from "../../lib/i18n";
import type { Switches } from "../../lib/switches/SwitchBoard";
import { SwitchesContext } from "../../lib/switches/useSwitches";
import { keyOf, PUBLIC_KEY } from "../publicKey";
import { IN_LEAGUE, profileServer, type ProfileServer } from "./profileServer";

/** Somebody with an account looks at the card. */
beforeEach(() => act(() => viewer.is({ token: "their-token", key: keyOf("Ben") })));
afterEach(() => {
  cleanup();
  act(() => viewer.is(null));
  vi.unstubAllGlobals();
});

async function open({ own = false, locale = "en" }: { readonly own?: boolean; readonly locale?: Locale } = {}): Promise<HTMLElement> {
  render(<PlayerCardDialog labels={getAppStrings(locale)} locale={locale} playerKey={PUBLIC_KEY} ownToken={own ? "token-1" : undefined} onClose={() => undefined} />);
  await screen.findByText(getAppStrings(locale).statsWins, {}, { timeout: 4_000 });
  return screen.getByRole("dialog");
}
function inLeague(told: Partial<ProfileServer["league"] & object> = {}): ProfileServer {
  const server = profileServer();
  server.league = { ...IN_LEAGUE, ...told };
  return server;
}
const askedForLeague = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes("/league/"));
const LEAGUE_OFF: Switches = { isSettled: true, isOn: (key) => key !== "league" };
const place = () => screen.queryByRole("group", { name: "Weekly League" });

describe("the league on a player's card", () => {
  it("says the level and the highest one, with the medal of the level, and the rating with its line", async () => {
    inLeague();
    await open();
    const league = place()!;
    expect(within(league).getByText("Level 7")).toBeTruthy();
    expect(within(league).getByText("Best 9")).toBeTruthy();
    expect(league.querySelector("img[src*='/L07-1-5-192.avif']")).not.toBeNull();
    expect(within(league).getByText("1,184")).toBeTruthy();
    expect(within(league).getByRole("img", { name: "Rating over the last weeks: from 1,120 to 1,184" })).toBeTruthy();
    expect(within(league).queryAllByRole("button")).toEqual([]);
  });

  it("keeps no place for somebody who has never played in it", async () => {
    profileServer();
    const card = await open();
    expect(card.textContent).toContain("1,128");
    expect(place()).toBeNull();
    expect(card.querySelector("[class*='cardLeague']")).toBeNull();
  });

  it("without a rating keeps no place for one", async () => {
    inLeague({ rating: null });
    await open();
    expect(place()!.textContent).toBe("Level 7Best 9");
    expect(within(place()!).queryByRole("img")).toBeNull();
  });

  it("has the rating alone of somebody who has only played at online tables", async () => {
    inLeague({ league: null });
    await open();
    expect(within(place()!).getByText("1,184")).toBeTruthy();
    expect(place()!.textContent).not.toMatch(/Level|Best/u);
    expect(place()!.querySelector("img")).toBeNull();
  });

  it("has no line when no week of the last twelve has moved the rating", async () => {
    inLeague({ rating: { now: 1040, weeks: [] } });
    await open();
    expect(place()!.textContent).toBe("Level 7Best 91,040Rating");
    expect(within(place()!).queryByRole("img")).toBeNull();
  });

  it("is written as the reader's language does", async () => {
    inLeague();
    await open({ locale: "lv" });
    expect(screen.getByText("7. līmenis")).toBeTruthy();
  });

  it("stands without it when that question is not answered", async () => {
    inLeague().league = null;
    expect((await open()).textContent).toContain("1,128");
    expect(place()).toBeNull();
  });

  it("is there for a guest too, who asks as a guest", async () => {
    inLeague();
    act(() => viewer.is(null));
    await open();
    expect(place()!.textContent).toContain("Level 7Best 9");
    const [[, init]] = askedForLeague() as [[string, RequestInit]];
    expect(new Headers(init.headers).has("authorization")).toBe(false);
  });

  it.each([true, false])("while the league is switched off is not asked for, and not shown (the own card: %s)", async (own) => {
    inLeague();
    const card = () => <PlayerCardDialog labels={getAppStrings("en")} locale="en" playerKey={PUBLIC_KEY} ownToken={own ? "token-1" : undefined} onClose={() => undefined} />;
    render(<SwitchesContext value={{ get: () => LEAGUE_OFF, subscribe: () => () => undefined }}>{card()}</SwitchesContext>);
    expect(await screen.findByText("1,128", {}, { timeout: 4_000 })).toBeTruthy();
    expect(place()).toBeNull();
    expect(askedForLeague()).toEqual([]);
  });

  it("on the own card shows what the others see: with the numbers private the level stays, and the rating goes and comes back with them", async () => {
    inLeague();
    await open({ own: true });
    const shows = screen.getByRole("switch");
    expect(place()!.textContent).toContain("1,184");
    act(() => shows.click());
    expect(place()!.textContent).toBe("Level 7Best 9");
    act(() => shows.click());
    expect(place()!.textContent).toContain("1,184");
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
  });

  it("is there at once when the card is opened again", async () => {
    inLeague();
    await open();
    cleanup();
    vi.mocked(fetch).mockClear();
    render(<PlayerCardDialog labels={getAppStrings("en")} locale="en" playerKey={PUBLIC_KEY} ownToken={undefined} onClose={() => undefined} />);
    expect(place()!.textContent).toContain("Level 7");
    expect(askedForLeague()).toEqual([]);
  });
});
