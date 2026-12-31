// @vitest-environment happy-dom
import type { league } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LeagueTableScreen } from "../../components/league/LeagueTableScreen";
import { getAppStrings } from "../../lib/i18n";
import { useLeagueGame } from "../../lib/league/useLeagueGame";
import { LiveConnectionProvider } from "../../lib/live/LiveConnection";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { fakeConnection, type FakeSocket } from "../live/fakeServer";
import { keyOf } from "../publicKey";
import { daysOf, groupOf, myLeague, todayCounted } from "./answers";
import { endOf, HALF_A_DAY, refuseLast, SERVER_NOON, tableFrame, TODAY, type View } from "./leagueServer";

const fake = vi.hoisted(() => ({
  isPhone: false,
  owned: [] as readonly string[],
  /** What the Sage was asked about, and what they say. */
  sage: vi.fn()
}));
vi.mock("../../lib/mobileStage", async (original) => ({
  ...(await original<typeof import("../../lib/mobileStage")>()),
  useIsPhonePortrait: () => fake.isPhone
}));
vi.mock("../../lib/store/storeApi", () => ({ apiFetchOwned: async () => ({ ok: true, data: { owned: fake.owned } }) }));
vi.mock("../../lib/mp/botView", () => ({ computeMpHint: fake.sage }));

/** What the server says of the player's week and group; null: it does not answer. */
let said: { readonly me: league.MyLeague; readonly group: league.LeagueGroupTable } | null;
const audio = { play: vi.fn() } as unknown as AudioSettings;
const en = getAppStrings("en");
const MARTA = {
  user: { id: "u-marta", publicKey: keyOf("u-marta"), username: "Marta", avatar: "custom", avatarVersion: 7 },
  stats: { wins: 0, losses: 0, gamesPlayed: 0 },
  rankBadge: null,
  token: "token-1",
  getToken: () => "token-1"
} as unknown as Parameters<typeof LeagueTableScreen>[0]["auth"];

const HAND = [{ side1: 6, side2: 6 }, { side1: 5, side2: 3 }, { side1: 4, side2: 1 }] as const;
/** The person's turn to play the first tile of a trick. */
const toPlay = (more: Partial<View> = {}): Partial<View> => ({ phase: "playing", turnId: "turn-9", hand: HAND, ...more });

const onLeave = vi.fn();
function Page() {
  const seat = useLeagueGame(true, { status: "authenticated", token: "token-1" }, () => undefined);
  return <LeagueTableScreen seat={seat} auth={MARTA} audio={audio} labels={en} locale="en" onLeave={onLeave} />;
}

/** The player has gone to the table; `answer`: what the server says of the game. */
async function atTable(answer?: league.ServerMessage) {
  const world = fakeConnection();
  world.connection.setAuthToken("token-1");
  const { container } = render(<LiveConnectionProvider connection={world.connection} token="token-1"><Page /></LiveConnectionProvider>);
  const tell = (frame: object) => act(async () => void world.last().emit(frame));
  await act(async () => void world.last().up());
  if (answer !== undefined) await tell(answer);
  return { ...world, container, tell };
}
const sent = (socket: FakeSocket) => socket.leagueSent().at(-1);
const refuse = (socket: FakeSocket, code: league.LeagueErrorCode) => act(async () => refuseLast(socket, code));
const over = (points?: number): league.ServerMessage => ({ type: "LEAGUE_OVER", day: TODAY, ...(points === undefined ? {} : { points }) });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  fake.isPhone = false;
  fake.owned = [];
  said = null;
  vi.stubGlobal("fetch", async (address: string) => {
    const answer = { "/league/me": said?.me, "/league/group": said?.group }[new URL(address).pathname];
    return answer === undefined ? Response.json({ error: "not_found" }, { status: 404 }) : Response.json(answer);
  });
  fake.sage.mockReset().mockResolvedValue({ tile: HAND[1], declaredNumber: 5 });
  onLeave.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the league's table", () => {
  it.each([["a computer", false], ["a phone", true]])("is the multiplayer table on %s: the round, the points of the day, and no clock, no chat and no gifts", async (_where, isPhone) => {
    fake.isPhone = isPhone;
    const { players } = endOf(41);
    const { container } = await atTable(tableFrame(toPlay({ currentRound: 3, players })));
    expect(container.querySelectorAll(isPhone ? ".mpmProfileWrap" : ".playerProfileWrap")).toHaveLength(4);
    expect(container.querySelectorAll(isPhone ? ".mpmHandTile" : ".humanTileButton")).toHaveLength(3);
    expect(screen.getByText("Round 3 of 7")).toBeTruthy();
    expect(screen.getByText("Points today").textContent).toBe("Points today 41");
    // On a computer both stand in the panel under the table of points, and nothing at the top; on a phone the other way round.
    const words = screen.getByText("Round 3 of 7");
    expect([words.closest(".leagueTop") !== null, words.closest(".mpInfoColumn .aroundPanel") !== null]).toEqual([isPhone, !isPhone]);
    expect(container.querySelectorAll(".aroundPanel, .leagueTop")).toHaveLength(1);
    expect(container.querySelector(".mpmCountdown, .mpSeatTimer, [role=timer]")).toBeNull();
    expect(container.querySelector("[class*=hat]:not([class*=what])")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();

    // A bot's window is where a gift is given at the other tables.
    press("Profile of AI 2");
    expect(within(screen.getByRole("dialog")).queryByRole("button", { name: /gift/iu })).toBeNull();
  });

  it("has the player as every online table has them, and bots that wear what they wear in a room", async () => {
    const { container } = await atTable(tableFrame(toPlay()));
    const [me] = [...container.querySelectorAll(".playerProfileWrap")];
    expect(me!.textContent).toContain("Marta");
    expect(me!.querySelector("img")?.getAttribute("src")).toContain(`/auth/avatar/${encodeURIComponent(keyOf("u-marta"))}?v=7`);
    expect(screen.getByRole("button", { name: "Profile of Marta" })).toBeTruthy();
    expect(container.querySelectorAll(".playerProfileWrap .cupSeatBot")).toHaveLength(3);
  });

  it("shows a reaction at once, which nobody else has to hear of", async () => {
    const { container, last } = await atTable(tableFrame(toPlay()));
    const before = last().sent.length;
    press("Reactions");
    fireEvent.click(container.querySelector(".reactionChoices button")!);
    expect(container.querySelectorAll(".reactionBubble")).toHaveLength(1);
    expect(last().sent).toHaveLength(before);
  });
});

describe("a turn at the league's table", () => {
  it("takes a bid and a tile once, and offers both again when the server has not taken them", async () => {
    const { container, last, tell } = await atTable(tableFrame({ hand: HAND }));
    const bids = () => container.ownerDocument.querySelectorAll<HTMLElement>(".bidDialog .bidButton");
    fireEvent.click(bids()[2]!);
    expect(sent(last())).toMatchObject({ type: "LEAGUE_BID", turnId: "turn-1", bid: 2 });
    await waitFor(() => expect(bids()).toHaveLength(0));
    await refuse(last(), "refused");
    expect(screen.getByText("That did not work. Try again.")).toBeTruthy();
    expect(bids().length).toBeGreaterThan(0);

    await tell(tableFrame(toPlay()));
    fireEvent.click(container.querySelector(".humanTileButton")!);
    expect(sent(last())).toMatchObject({ type: "LEAGUE_MOVE", turnId: "turn-9", move: { tile: { side1: 6, side2: 6 } } });
    expect(container.querySelectorAll(".humanTileButton.valid")).toHaveLength(0);
  });

  it("says that a round is over until the next is dealt", async () => {
    const { tell } = await atTable(tableFrame({ phase: "roundEnd", currentRound: 3, hand: [], turnId: undefined }));
    expect(screen.getByText("Round 3 of 7 is over")).toBeTruthy();
    await tell(tableFrame({ currentRound: 4, turnId: "turn-20" }));
    expect(screen.queryByText("Round 3 of 7 is over")).toBeNull();
  });
});

describe("The Sage at the league's table", () => {
  const button = () => screen.getByRole<HTMLButtonElement>("button", { name: /hint/iu });
  const lit = (container: HTMLElement) => container.querySelectorAll(".humanTileButton.recommended").length;

  it("is not there for who has not bought it", async () => {
    await atTable(tableFrame(toPlay()));
    expect(screen.queryByRole("button", { name: /hint/iu })).toBeNull();
  });

  it("has nothing to say of a bid", async () => {
    fake.owned = ["bot.sage.apprentice"];
    const { tell } = await atTable(tableFrame({ hand: HAND }));
    expect(button().disabled).toBe(true);
    await tell(tableFrame(toPlay()));
    expect(button().disabled).toBe(false);
  });

  it("does not take an answer that comes late, to what was asked before the Eye opened a tile", async () => {
    fake.owned = ["bot.sage.apprentice"];
    let answerLate = (_move: object): void => undefined;
    fake.sage.mockReturnValueOnce(new Promise((resolve) => (answerLate = resolve)));
    const hinted = toPlay({ hintsUsed: 1, isHinted: true });
    const { container, tell } = await atTable(tableFrame(hinted));
    await tell(tableFrame({ ...hinted, eyeTiles: [{ seat: 1, tile: { side1: 2, side2: 2 } }] }));
    expect(lit(container)).toBe(1);
    await act(async () => answerLate({ tile: HAND[0] }));
    expect(container.querySelector(".humanTileButton.recommended")).toBe(container.querySelectorAll(".humanTileButton")[1]);
    expect(fake.sage).toHaveBeenCalledTimes(2);
  });

  it("counts a hint at the server, then shows the tile", async () => {
    fake.owned = ["bot.sage.apprentice"];
    const { container, last, tell } = await atTable(tableFrame(toPlay()));
    fireEvent.click(button());
    expect(button().disabled).toBe(true);
    fireEvent.click(button());
    expect(last().leagueSent().filter(({ type }) => type === "LEAGUE_HINT")).toEqual([{ type: "LEAGUE_HINT", requestId: expect.any(String), turnId: "turn-9" }]);
    expect(fake.sage).not.toHaveBeenCalled();
    await tell(tableFrame(toPlay({ hintsUsed: 1, isHinted: true })));
    expect(lit(container)).toBe(1);
    expect(button().disabled).toBe(true);
    expect(button().textContent).toBe("0");

    // The next turn has none yet, and none is left in this round.
    await tell(tableFrame(toPlay({ turnId: "turn-13", hintsUsed: 1 })));
    expect(lit(container)).toBe(0);
    expect(button().disabled).toBe(true);
    await tell(tableFrame(toPlay({ currentRound: 2, turnId: "turn-40" })));
    expect(button().disabled).toBe(false);
  });

  it("shows the tile again after a reload, and anew once the Eye has opened another, and asks for no second hint", async () => {
    fake.owned = ["bot.sage.apprentice"];
    const hinted = toPlay({ hintsUsed: 1, isHinted: true });
    const { container, last, tell } = await atTable(tableFrame(hinted));
    expect(lit(container)).toBe(1);
    fake.sage.mockResolvedValue({ tile: HAND[0] });
    await tell(tableFrame({ ...hinted, eyeTiles: [{ seat: 1, tile: { side1: 2, side2: 2 } }] }));
    expect(fake.sage).toHaveBeenCalledTimes(2);
    expect(container.querySelector(".humanTileButton.recommended")).toBe(container.querySelector(".humanTileButton"));
    expect(last().leagueSent().map(({ type }) => type)).toEqual(["LEAGUE_OPEN"]);
  });

  it("can be asked again for nothing when the tile could not be worked out, and after a refusal", async () => {
    fake.owned = ["bot.sage.apprentice"];
    fake.sage.mockRejectedValueOnce(new Error("no worker"));
    const { container, last, tell } = await atTable(tableFrame(toPlay()));
    fireEvent.click(button());
    await refuse(last(), "refused");
    expect(button().disabled).toBe(false);
    await tell(tableFrame(toPlay({ hintsUsed: 1, isHinted: true })));
    expect(lit(container)).toBe(0);
    const before = last().leagueSent().length;
    await act(async () => void fireEvent.click(button()));
    expect(lit(container)).toBe(1);
    expect(last().leagueSent()).toHaveLength(before);
  });
});

describe("Crystal Eye at the league's table", () => {
  it("tells the server which back was pressed", async () => {
    const { container, last } = await atTable(tableFrame(toPlay({ eyed: [0, 0, 0, 0], ownEye: "ready" })));
    fireEvent.click(container.querySelector(".eyeButton")!);
    fireEvent.click(container.querySelectorAll(".eyeTouch")[2]!);
    await waitFor(() => expect(sent(last())).toMatchObject({ type: "LEAGUE_OPEN_EYE", turnId: "turn-9", seat: 1, back: 2 }), { timeout: 5_000 });
    await refuse(last(), "stale_turn");
    expect(await screen.findByText("You can open a tile only when it is your turn.")).toBeTruthy();
  });
});

describe("leaving the league's table", () => {
  it("says until when the game stays open, and leaves when the player says so again", async () => {
    await atTable(tableFrame(toPlay({ currentRound: 3 })));
    press(en.exit);
    const asks = screen.getByRole("dialog", { name: "Leave the table?" });
    expect(asks.textContent).toContain("The game stays open until 00:00 UTC.");
    press("Stay");
    expect(onLeave).not.toHaveBeenCalled();
    press(en.exit);
    press("Leave");
    expect(onLeave).toHaveBeenCalledOnce();
  });

  it("does not go on asking when the day ends meanwhile", async () => {
    const { tell } = await atTable(tableFrame(toPlay()));
    press(en.exit);
    await tell(over());
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Leave the table?" })).toBeNull());
    expect(screen.getByRole("dialog", { name: "Weekly League" })).toBeTruthy();
  });

  it("asks nothing once the game is over", async () => {
    const { container, tell } = await atTable(tableFrame(toPlay()));
    await tell(over());
    fireEvent.click(container.querySelector(".safeControls > button:last-child")!);
    expect(onLeave).toHaveBeenCalledOnce();
  });
});

describe("the end at the league's table", () => {
  it("shows the four and their points, best first", async () => {
    const { tell } = await atTable({ type: "LEAGUE_TABLE", day: TODAY, serverNow: SERVER_NOON, dayEndsAt: SERVER_NOON + HALF_A_DAY, view: endOf(41) });
    await tell(over(41));
    const end = await screen.findByRole("dialog", { name: "Game Over" });
    expect([...end.querySelectorAll(".finalScores > div")].map((row) => row.textContent)[0]).toContain("Marta");
    expect(end.querySelectorAll(".finalScores > div")).toHaveLength(4);
    press("OK");
    expect(onLeave).toHaveBeenCalledOnce();
  });

  it("is told to a page that is loaded again after it", async () => {
    said = { me: myLeague({ points: 482, days: daysOf([118, 131, 96], todayCounted(137)) }), group: groupOf(23, { isOver: true }) };
    await atTable(over(41));
    const end = screen.getByRole("dialog", { name: "Weekly League" });
    expect(end.textContent).toContain("You have already played today.");
    // Those of the day, and not of the game alone.
    await waitFor(() => expect(end.querySelector(".lgResult")!.textContent).toBe("137 today"));
    expect(within(end).getByRole("table", { name: "Your group" })).toBeTruthy();
    press("OK");
    expect(onLeave).toHaveBeenCalledOnce();
  });

  it("tells what the day has brought once the server knows it, and does not leave the table before the player does", async () => {
    said = { me: myLeague({ days: daysOf([118, 131, 96], { day: TODAY, state: "counting", mine: 41 }) }), group: groupOf(23) };
    const { tell, last } = await atTable({ type: "LEAGUE_TABLE", day: TODAY, serverNow: SERVER_NOON, dayEndsAt: SERVER_NOON + HALF_A_DAY, view: endOf(41) });
    await tell(over(41));
    const end = await screen.findByRole("dialog", { name: "Game Over" });
    await waitFor(() => expect(within(end).getByRole("status").textContent).toBe("Counting the points"));
    said = { me: myLeague({ points: 482, days: daysOf([118, 131, 96], todayCounted(137)) }), group: groupOf(23, { isOver: true }) };
    await tell(over(41));
    await waitFor(() => expect(end.querySelector(".lgResult")!.textContent).toBe("137 today"), { timeout: 3_000 });
    expect(within(within(end).getByRole("table", { name: "Your group" })).queryAllByRole("button"), "nobody's window opens out of it").toEqual([]);
    expect(last().leagueSent().map(({ type }) => type)).toEqual(["LEAGUE_OPEN"]);
  });

  it.each([["over the table", true], ["without one", false]])("says %s that the day was over first", async (_how, hasTable) => {
    const { tell } = await atTable(hasTable ? tableFrame(toPlay()) : undefined);
    await tell(over());
    expect(screen.getByRole("dialog").textContent).toContain("The day is over. The unfinished game gives no points.");
    expect(document.querySelector(".lgDay")).toBeNull();
  });
});

describe("the line of the league's table", () => {
  it("is taken back from another tab at the table, and before it has come", async () => {
    for (const answer of [tableFrame(toPlay()), undefined]) {
      const { last, sockets } = await atTable(answer);
      await act(async () => void last().handlers.onClose(4003));
      expect(screen.getByText("This game is open elsewhere.")).toBeTruthy();
      press("Play here");
      expect(sockets).toHaveLength(2);
      cleanup();
    }
  });

  it("is said to be lost while it is", async () => {
    const { container, last } = await atTable(tableFrame(toPlay()));
    expect(container.querySelector(".mpConn-connected")).not.toBeNull();
    await act(async () => void last().handlers.onClose(1006));
    expect(container.querySelector(".mpConn-reconnecting")).not.toBeNull();
    expect(container.querySelectorAll(".humanTileButton.valid")).toHaveLength(0);
  });

  it("says why no game has come, with a way back", async () => {
    const { last } = await atTable();
    expect(screen.getByRole("status").textContent).toContain(en.mpConnConnecting);
    await refuse(last(), "counting");
    expect(screen.getByRole("status").textContent).toContain("Last week is being counted.");
    cleanup();
    const off = await atTable();
    await refuse(off.last(), "switched_off");
    expect(screen.getByRole("status").textContent).toContain("No new league games for now.");
    cleanup();
    const again = await atTable();
    await refuse(again.last(), "unavailable");
    expect(screen.getByRole("status").textContent).toContain("The league could not be loaded.");
    await act(async () => void again.last().handlers.onClose(1006));
    expect(screen.getByRole("status").textContent).toContain(en.mpConnReconnecting);
    press("Leave");
    expect(onLeave).toHaveBeenCalledOnce();
  });
});
