// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { readInvitation } from "../../app/(link)/invitation";
import { useOwnCode } from "../../components/share/useOwnCode";
import { friendTexts } from "../../lib/friends/texts";
import { card, dot, here, join, line, list, listsOf, names, news, onPhone, open, OWN, pass, presence, row, server, settle, state, table, tell, token } from "./friendsWindow";

/** The window Friends as a player uses it: who is in it, who is here, where Join leads, and what it does while it is looked at. */

describe("who is in it", () => {
  it("are all friends, those online first and then by name, each with where they are", async () => {
    await open({ tells: [state(here("Carl", table("poker", 2)))] });
    expect(screen.getByRole("dialog", { name: "Friends and letters" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "3 of 100 friends" })).toBeTruthy();
    expect(names()).toEqual(["Carl", "Anna", "Ben"]);
    expect(["Carl", "Anna"].map((name) => [dot(name), line(name)])).toEqual([["Online", "Domino Poker, 2 of 4"], [undefined, undefined]]);
  });

  it("have a green dot when they are here and no word beside it; who hears the page is told of both", async () => {
    await open({ tells: [state(here("Ben"))] });
    expect(["Ben", "Anna"].map((name) => [dot(name), line(name), row(name).title])).toEqual([["Online", undefined, "Ben · Online"], [undefined, undefined, "Anna · Offline"]]);
    expect(within(row("Anna")).getByText("Offline").className).toBe("srOnly");
  });

  it("those one can join stand before the others who are online", async () => {
    await open({ tells: [state(here("Anna"), here("Carl", table()))] });
    expect(names()).toEqual(["Carl", "Anna", "Ben"]);
    cleanup();
    await open({ atTable: true, tells: [state(here("Anna"), here("Carl", table()))] });
    expect(names()).toEqual(["Anna", "Carl", "Ben"]);
  });

  it("a table with an entry fee has the coins in the row, named with the game's own word", async () => {
    await open({ tells: [state(here("Anna", table("poker", 2, 1_000)), here("Ben", table()))] });
    const fee = within(row("Anna")).getByRole("img", { name: "Entry fee (gold): 1,000" });
    expect(fee.textContent).toBe("1,000");
    expect(line("Anna")).toBe("Domino Poker, 2 of 41,000");
    expect(join("Anna")!.getAttribute("aria-describedby")).toBe(fee.id);
    expect(within(row("Ben")).queryByRole("img", { name: /^Entry fee/u })).toBeNull();
    expect(join("Ben")!.getAttribute("aria-describedby")).toBeNull();
  });

  it("on a phone the coins have the room of the seats: neither is cut off", async () => {
    onPhone();
    await open({ tells: [state(here("Anna", table("fives", 2, 1_000)), here("Ben", table()))] });
    expect(line("Anna")).toBe("All Fives1,000");
    expect(line("Ben")).toBe("Domino Poker, 1 of 4");
  });

  it("a friend in a private room has the words and no Join", async () => {
    await open({ tells: [state(here("Anna", { kind: "private" }), here("Ben", table()))] });
    expect(line("Anna")).toBe("In a private room");
    expect(within(row("Anna")).queryByRole("button", { name: /^Join/u })).toBeNull();
    expect(join("Ben")).toBeTruthy();
  });

  it("is nobody yet, or it says that it could not be loaded, and asks again", async () => {
    server.lists = null;
    await open();
    expect(screen.getByRole("alert").textContent).toBe("Your friends could not be loaded.");
    server.lists = listsOf([]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await settle();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("No friends here yet")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("changes with the news: who was added, who has gone, and what was missed while the line was lost", async () => {
    await open();
    server.lists = listsOf(["Ben", "Anna", "Carl", "Dora"]);
    tell(news("accepted", "Dora"));
    await settle();
    expect(names()).toEqual(["Anna", "Ben", "Carl", "Dora"]);
    server.lists = listsOf(["Dora"]);
    tell(state());
    await settle();
    expect(names()).toEqual(["Dora"]);
  });

  it("does not go back to an answer that was on its way for longer than the next one", async () => {
    await open();
    server.delay = 200;
    tell(news("accepted", "Dora"));
    await settle();
    server.delay = 0;
    server.lists = listsOf(["Eve"]);
    tell(news("gone", "Dora"));
    await settle();
    expect(names()).toEqual(["Eve"]);
    await settle(300);
    cleanup();
    server.lists = null;
    await open();
    expect(names()).toEqual(["Eve"]);
  });

  it("is there at once the second time, and stays when the server does not answer", async () => {
    await open();
    cleanup();
    server.lists = null;
    await open();
    expect(names()).toEqual(["Anna", "Ben", "Carl"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("is a plain list by name while it is not known who is online", async () => {
    await open({ tells: [] });
    expect(names()).toEqual(["Anna", "Ben", "Carl"]);
    expect(names().map(line)).toEqual([undefined, undefined, undefined]);
    expect(document.querySelector("[data-online]")).toBeNull();
    tell(state(here("Ben")));
    expect(names()).toEqual(["Ben", "Anna", "Carl"]);
    expect(dot("Ben")).toBe("Online");
  });
});

describe("Join", () => {
  it("leads to the friend's table", async () => {
    const { onJoin } = await open({ tells: [state(here("Anna", table()))] });
    fireEvent.click(join("Anna")!);
    expect(onJoin).toHaveBeenCalledExactlyOnceWith({ game: "poker", roomId: "room-of-poker" });
  });

  it("comes and goes with the free seat", async () => {
    await open({ tells: [state(here("Anna"))] });
    expect(join("Anna")).toBeNull();
    tell(presence(here("Anna", table())));
    expect(join("Anna")).toBeTruthy();
    tell(presence(here("Anna", { kind: "poker", state: "playing" })));
    expect(join("Anna")).toBeNull();
    expect(line("Anna")).toBe("Domino Poker, playing");
  });

  it("is not there for who has a table to be at", async () => {
    await open({ atTable: true, tells: [state(here("Anna", table()))] });
    expect(line("Anna")).toBe("Domino Poker, 1 of 4");
    expect(join("Anna")).toBeNull();
  });

  it("gives the keyboard back to its row as it goes", async () => {
    await open({ tells: [state(here("Anna", table()))] });
    join("Anna")!.focus();
    tell(presence(here("Anna", { kind: "poker", state: "playing" })));
    expect(document.activeElement).toBe(card("Anna"));
  });
});

describe("a list that changes while it is looked at", () => {
  it("moves no row under the hand, and is in order again a moment after it", async () => {
    await open();
    fireEvent.pointerDown(list());
    tell(presence(here("Carl")));
    expect(names()).toEqual(["Anna", "Ben", "Carl"]);
    // What is said of a friend does not wait.
    expect(dot("Carl")).toBe("Online");
    pass(5_000);
    expect(names()).toEqual(["Anna", "Ben", "Carl"]);
    fireEvent.pointerUp(list());
    pass(900);
    expect(names()).toEqual(["Anna", "Ben", "Carl"]);
    pass(200);
    expect(names()).toEqual(["Carl", "Anna", "Ben"]);
  });

  it("keeps a friend who sits down in their row until the hand is still", async () => {
    await open({ tells: [state(here("Anna"), here("Carl"))] });
    fireEvent.pointerMove(list());
    tell(presence(here("Carl", table())));
    expect(names()).toEqual(["Anna", "Carl", "Ben"]);
    expect(join("Carl")).toBeTruthy();
    pass(1_100);
    expect(names()).toEqual(["Carl", "Anna", "Ben"]);
  });

  it("does not wait for a hand that lies still", async () => {
    await open();
    fireEvent.pointerMove(list());
    pass(1_100);
    tell(presence(here("Carl")));
    expect(names()).toEqual(["Carl", "Anna", "Ben"]);
  });

  it("does not move under an open menu, however long it is open", async () => {
    server.lists = listsOf(["Ben", "Anna", "Carl"], { asked: ["Dora"] });
    await open();
    server.lists = listsOf(["Ben", "Anna", "Carl", "Dora"]);
    tell(news("accepted", "Dora"));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Anna: more" }));
    pass(5_000);
    tell(presence(here("Carl")));
    expect(names()).toEqual(["Anna", "Ben", "Carl", "Dora"]);
    // The rows over the friends would pull them all up.
    expect(screen.queryAllByText("You and Dora are friends now", { selector: "b" })).toHaveLength(1);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    pass(1_100);
    expect(names()).toEqual(["Carl", "Anna", "Ben", "Dora"]);
    expect(screen.queryAllByText("You and Dora are friends now", { selector: "b" })).toHaveLength(0);
  });

  it("shows whoever comes and goes meanwhile, at the end and without a gap", async () => {
    await open();
    fireEvent.pointerDown(list());
    server.lists = listsOf(["Anna", "Carl", "Aaron"]);
    tell(news("accepted", "Aaron"));
    await settle();
    expect(names()).toEqual(["Anna", "Carl", "Aaron"]);
  });

  it("keeps the keyboard on the same friend", async () => {
    await open();
    card("Ben").focus();
    tell(presence(here("Carl"), here("Ben")));
    expect(names()).toEqual(["Ben", "Carl", "Anna"]);
    expect(document.activeElement).toBe(card("Ben"));
  });
});

describe("the windows it leads to", () => {
  it("are a friend's card, which takes its place and gives it back", async () => {
    await open();
    fireEvent.click(card("Ben"));
    await settle();
    expect(screen.queryByRole("dialog", { name: "Friends and letters" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await settle();
    expect(screen.getByRole("dialog", { name: "Friends and letters" })).toBeTruthy();
    expect(document.activeElement).toBe(card("Ben"));
  });

  it("are the rules, with the numbers of the game", async () => {
    const { onClose } = await open();
    fireEvent.click(screen.getByRole("button", { name: "How friends and letters work" }));
    const rules = screen.getByRole("dialog", { name: "How friends and letters work" });
    for (const said of ["within 30 days", "5,000 coins", "5 games on 3 different days, with at least one game online or in the league", "10,000 coins", "25,000 coins", "10 friends in 30 days", "a trophy for 25"]) expect(rules.textContent).toContain(said);
    expect(rules.textContent).not.toMatch(/\{/u);
    fireEvent.click(within(rules).getByRole("button", { name: "Close" }));
    await settle();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("the own link", () => {
  it("is the one friends are led by, with what it brings to both", async () => {
    await open();
    const written = vi.fn(async (_: string) => undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: written } });
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    const [address] = written.mock.lastCall!;
    expect(address).toBe(`https://domino-poker.com/i/${OWN}`);
    expect((screen.getByRole("textbox", { name: "Your link" }) as HTMLInputElement).value).toBe(`domino-poker.com/i/${OWN}`);
    const [, kind, ...codes] = new URL(address).pathname.split("/");
    expect([kind, readInvitation("i", codes).goesTo]).toEqual(["i", `/#friend=${OWN}`]);
    expect(screen.getByText("25,000")).toBeTruthy();
    expect(screen.getByText("15,000")).toBeTruthy();
    expect(screen.getAllByRole("link").map((way) => way.textContent)).toEqual(["WhatsApp", "Telegram", "Facebook", "X"]);
  });

  it("cannot be sent before it is known", async () => {
    server.lists = null;
    await open();
    expect(screen.queryByRole("button", { name: "Copy" })?.closest("[inert]")).toBeTruthy();
    server.lists = listsOf([]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await settle();
    expect(screen.getByRole("button", { name: "Copy" }).closest("[inert]")).toBeNull();
  });

  it("has one button on a phone, which opens the ways to give it on", async () => {
    onPhone();
    await open();
    expect(screen.queryAllByRole("link")).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(within(screen.getByRole("dialog", { name: "Share your link" })).getAllByRole("link")).toHaveLength(4);
  });

  it("is known to a table afterwards without another question", async () => {
    await open();
    cleanup();
    const before = server.asked;
    const OwnCode = () => <p>{useOwnCode(token)}</p>;
    render(<OwnCode />);
    expect(screen.getByText(OWN)).toBeTruthy();
    await settle();
    expect(server.asked).toBe(before);
  });
});

describe("in another language", () => {
  it("says everything in it", async () => {
    await open({ locale: "lv", tells: [state(here("Anna", { kind: "private" }))] });
    const words = friendTexts("lv");
    expect(screen.getByRole("dialog", { name: words("title") })).toBeTruthy();
    expect(line("Anna")).toBe(words("inPrivateRoom"));
    expect(screen.getByRole("heading", { name: words("inviteFriend") })).toBeTruthy();
  });
});
