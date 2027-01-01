// @vitest-environment happy-dom
import type { MayWrite, PublicKey, social } from "@domino-poker/shared";
import { act, fireEvent, render, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OpenPlayer } from "../../components/profile/OpenPlayer";
import { PlayerWindows, usePlayerOpener } from "../../components/profile/PlayerWindows";
import { viewer } from "../../lib/friends/viewer";
import { getAppStrings, type Locale } from "../../lib/i18n";
import { accountOf, type Player } from "../../lib/profile/player";
import { NOTHING_PLAYED } from "../../lib/profile/tablePlay";
import { SocialLineProvider } from "../../lib/social/SocialLineProvider";
import { SwitchesProvider } from "../../lib/switches/SwitchesProvider";
import { isTalkOnScreen } from "../../lib/notices/talkOnScreen";
import { listsOf, news, person, server, settle, state, stubMedia, tell, token } from "../friends/friendsWindow";
import { StubSocket } from "../live/stubSocket";
import { keyOf } from "../publicKey";

/** A letter from a player's card: who may write has a button, and under it the line to write in. */

/** Another reader for each test: what one has begun to write outlives the card. */
let me: PublicKey;
let readers = 0;
const NOW = Date.now();
const letter = (seq: number, text: string, mine: boolean): social.Letter => ({ seq, at: NOW + seq, mine, text });

/** The server of letters, for the talk with Marta. */
const post = {
  may: "open" as MayWrite,
  /** `null`: nobody has written yet. */
  state: null as social.ThreadRow["state"] | null,
  letters: [] as readonly social.Letter[],
  /** What the next letter comes to, if it does not go. */
  refuses: null as { readonly status: number; readonly error: string } | null,
  isAway: false,
  asked: [] as string[],
  sent: [] as { readonly to: PublicKey; readonly pressId: string; readonly text: string }[]
};
const thread = (): social.ThreadRow => {
  const { seq, ...last } = post.letters.at(-1)!;
  return { id: "talk", with: person("Marta"), state: post.state!, last, unread: 0, readSeq: seq };
};
function answer(path: string, body: unknown): Response | null {
  post.asked.push(path);
  if (post.isAway) return null;
  if (path.startsWith("/with/")) return Response.json({ thread: post.state === null || post.state === "gone" ? null : thread(), letters: post.letters, may: post.may });
  if (path === "/send") {
    const sent = body as (typeof post.sent)[number];
    post.sent.push(sent);
    if (post.refuses !== null) return Response.json({ error: post.refuses.error }, { status: post.refuses.status });
    const said = letter(post.letters.length + 1, sent.text, true);
    post.letters = [...post.letters, said];
    [post.state, post.may] = post.may === "request" ? ["waits", "waits"] : ["open", "open"];
    return Response.json({ letter: said, thread: thread() });
  }
  if (path === "/answer") {
    post.state = (body as { readonly accept: boolean }).accept ? "open" : "gone";
    return Response.json({ thread: thread() });
  }
  return Response.json({ threads: [], requests: [], from: "all" });
}

beforeEach(() => {
  Object.assign(post, { may: "open", state: null, letters: [], refuses: null, isAway: false, asked: [], sent: [] });
  server.lists = listsOf(["Marta"]);
  server.letters = answer;
  me = keyOf(`reader ${(readers += 1)}`);
  viewer.is({ token, key: me });
});
afterEach(() => {
  viewer.is(null);
  vi.restoreAllMocks();
});

const MARTA = accountOf(keyOf("Marta"), { name: "Marta", avatarSrc: null, loadout: undefined })!;

function Opener({ who }: { readonly who: Player }) {
  const opener = usePlayerOpener()(who, 1);
  return opener === undefined ? null : <OpenPlayer {...opener} />;
}

const pressPicture = async (): Promise<void> => {
  fireEvent.click(document.querySelector<HTMLElement>(".openPlayer")!);
  await settle();
};
/** Opens the card at a table or from a list. `turn`: the player's turn comes. */
async function open({ player = MARTA, atTable = false, locale = "en" as Locale } = {}): Promise<{ readonly turn: (name: string | null) => void }> {
  const drawn = (ownTurn: string | null) => (
    <SocialLineProvider token={token}>
      <SwitchesProvider>
        <PlayerWindows labels={getAppStrings(locale)} playClick={vi.fn()} {...(atTable && { table: { play: { ...NOTHING_PLAYED, round: 1, ownTurn }, clock: null } })}>
          <Opener who={player} />
        </PlayerWindows>
      </SwitchesProvider>
    </SocialLineProvider>
  );
  const view = render(drawn(null));
  act(() => void StubSocket.last?.up());
  if (StubSocket.last !== undefined) tell(state());
  await settle();
  expect(post.asked.filter((path) => path.startsWith("/with/")), "nothing is asked before a card opens").toEqual([]);
  await pressPicture();
  return { turn: (name) => act(() => view.rerender(drawn(name))) };
}

const card = (): HTMLElement | null => document.querySelector<HTMLElement>(".playerCardDialog");
const row = (): string[] => [...card()!.querySelectorAll(".cardActions button")].map((each) => each.getAttribute("aria-label") ?? each.textContent!);
const message = (): HTMLElement | null => within(card()!).queryByRole("button", { name: "Message" });
/** What stands under the button. */
const line = (): HTMLElement => card()!.querySelector<HTMLElement>(".cardLetter")!;
const field = (): HTMLInputElement | null => line().querySelector("input");
const type = (text: string): void => void fireEvent.change(field()!, { target: { value: text } });
async function write(text: string): Promise<void> {
  type(text);
  fireEvent.submit(field()!.form!);
  await settle();
}
const pressMessage = (): void => void fireEvent.click(message()!);

describe("at a table", () => {
  it("the turn comes and the card closes: what was begun is there when it is opened again", async () => {
    const { turn } = await open({ atTable: true });
    pressMessage();
    expect(document.activeElement).toBe(field());
    type("Good game! Once mo");
    turn("t1");
    expect(card()).toBeNull();
    turn(null);
    await pressPicture();
    expect(field()!.value).toBe("Good game! Once mo");
    expect(document.activeElement, "nobody has pressed to write now").not.toBe(field());
    await write("Good game! Once more?");
    expect(post.sent.map(({ to, text }) => [to, text])).toEqual([[keyOf("Marta"), "Good game! Once more?"]]);
  });

  it("has the button beside what the two can be to each other, under the gift and the mute", async () => {
    server.lists = listsOf([]);
    post.may = "request";
    await open({ atTable: true });
    expect(row()).toEqual(["Add friend", "Message", "Marta: more"]);
    expect(message()!.getAttribute("data-variant")).toBe("secondary");
  });
});

describe("whom one may write to", () => {
  it("a friend, a team mate and who wrote first: the button opens the line, and closes it with what was begun", async () => {
    await open();
    expect(row()).toEqual(["Message", "Marta: more"]);
    expect(message()!.getAttribute("aria-expanded")).toBe("false");
    expect(line().childElementCount, "its place is there, and empty").toBe(0);
    pressMessage();
    expect(message()!.getAttribute("aria-expanded")).toBe("true");
    expect(field()!.getAttribute("aria-label")).toBe("Write to Marta");
    expect(document.activeElement).toBe(field());
    type("Hel");
    pressMessage();
    expect(field()).toBeNull();
    pressMessage();
    expect(field()!.value).toBe("Hel");
  });

  it("the whole card stands over a phone's keyboard, as long as the field is there", async () => {
    vi.stubGlobal("visualViewport", Object.assign(new EventTarget(), { height: 400, offsetTop: 0, scale: 1 }));
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ bottom: 740 } as DOMRect);
    await open();
    const around = card()!.closest<HTMLElement>(".modalBackdrop")!;
    expect(around.style.paddingBottom).toBe("");
    pressMessage();
    expect(around.style.paddingBottom).toBe("348px");
    pressMessage();
    expect(around.style.paddingBottom).toBe("");
  });

  it("the field is empty once the letter has gone, says what went, and takes the next one", async () => {
    await open();
    pressMessage();
    await write("Hello");
    expect(field()!.value).toBe("");
    expect(field()!.placeholder).toBe("You: Hello");
    expect(within(line()).getByRole("status").textContent).toBe("You: Hello");
    await write("Hello");
    expect(post.sent.map(({ text }) => text)).toEqual(["Hello", "Hello"]);
    expect(new Set(post.sent.map(({ pressId }) => pressId)).size, "two letters").toBe(2);
  });

  it("a stranger of today's table gets one letter: then the line says that they have not answered, and the keyboard is on the card", async () => {
    server.lists = listsOf([]);
    post.may = "request";
    await open();
    expect(message()!.getAttribute("data-variant"), "to ask them is the first").toBe("secondary");
    pressMessage();
    await write("Good game");
    expect(line().textContent).toBe("Marta has not accepted yet");
    expect(field()).toBeNull();
    expect(row(), "nothing in the row has moved").toEqual(["Add friend", "Message", "Marta: more"]);
    expect(document.activeElement).toBe(card()!.querySelector(".playerCard"));
    // Their yes: the field comes, and does not take the keyboard by itself.
    [post.state, post.may] = ["open", "open"];
    tell({ type: "SOCIAL_THREAD", thread: thread(), unread: { letters: 0, requests: 0 } });
    await settle();
    expect(field()).not.toBeNull();
    expect(document.activeElement).not.toBe(field());
  });

  it("who waits for a yes since yesterday reads it after a press, also after a block they are not told of", async () => {
    server.lists = listsOf([]);
    Object.assign(post, { state: "waits", may: "closed", letters: [letter(1, "Hello", true)] });
    await open();
    expect(line().childElementCount).toBe(0);
    pressMessage();
    expect(line().textContent).toBe("Marta has not accepted yet");
  });

  it("a stranger's request is answered on their card: there is no button before the yes", async () => {
    server.lists = listsOf([]);
    Object.assign(post, { state: "asks", letters: [letter(1, "Hello", false)] });
    await open();
    expect(row()).toEqual(["Add friend", "Marta: more"]);
    expect(line().textContent).toContain("Marta wants to write to you");
    fireEvent.click(within(line()).getByRole("button", { name: /^Accept/u }));
    await settle();
    expect(line().childElementCount).toBe(0);
    expect(row()).toEqual(["Add friend", "Message", "Marta: more"]);
  });

  it.each([
    ["asking", ["Write to Marta", "Decline", "Accept", "Marta: more"]],
    ["asked", ["Write to Marta", "Cancel", "Marta: more"]]
  ] as const)("beside other signs the button is one too: %s", async (list, signs) => {
    server.lists = listsOf([], { [list]: ["Marta"] });
    await open();
    expect(row()).toEqual(signs);
    fireEvent.click(within(card()!).getByRole("button", { name: "Write to Marta" }));
    expect(field()).not.toBeNull();
  });
});

describe("the first letter to somebody", () => {
  /** The sheets that flew, as they stood on the page then. */
  let flown: boolean[];
  beforeEach(() => {
    flown = [];
    Object.assign(Element.prototype, {
      animate(this: Element) {
        if (this.className === "sentLetter") flown.push(this.isConnected);
        return { finished: Promise.resolve() };
      }
    });
    stubMedia(/nothing/u);
  });
  afterEach(() => void Reflect.deleteProperty(Element.prototype, "animate"));
  const openLine = async (): Promise<void> => {
    await open();
    pressMessage();
  };

  it("flies off from the card once it has gone, and the second one does not", async () => {
    await openLine();
    post.refuses = { status: 409, error: "closed" };
    await write("Good game");
    expect([post.letters.length, flown], "it has not gone").toEqual([0, []]);
    post.refuses = null;
    fireEvent.submit(field()!.form!);
    await settle();
    expect([post.letters.length, flown]).toEqual([1, [true]]);
    await write("Once more?");
    expect([post.letters.length, flown]).toEqual([2, [true]]);
    expect(document.querySelectorAll(".sentLetter, .writtenLetter"), "and nothing of it is left").toHaveLength(0);
  });

  it("flies to a stranger too, though the field goes with it", async () => {
    Object.assign(server, { lists: listsOf([]) });
    post.may = "request";
    await openLine();
    await write("Good game");
    expect(field()).toBeNull();
    expect(flown).toEqual([true]);
  });

  it("is no first one where they have written before", async () => {
    Object.assign(post, { state: "open", letters: [letter(1, "Good luck", false)] });
    await openLine();
    await write("Thank you");
    expect([post.letters.length, flown]).toEqual([2, []]);
  });
});

it("a letter that comes while the line is open is still told by a notice, for the card does not show it", async () => {
  Object.assign(post, { state: "open", letters: [letter(1, "Good luck", false)] });
  await open();
  pressMessage();
  expect(field()).not.toBeNull();
  expect(isTalkOnScreen(keyOf("Marta"))).toBe(false);
});

describe("there is no button, and no line", () => {
  it.each([
    ["for somebody far away", "not_allowed"],
    ["for who takes no letters, or has blocked the player", "closed"]
  ] as const)("%s", async (_who, may) => {
    server.lists = listsOf([]);
    post.may = may;
    await open({ atTable: true });
    expect(row()).toEqual(["Add friend", "Marta: more"]);
    expect(line().childElementCount).toBe(0);
  });

  it("for who is blocked", async () => {
    server.lists = listsOf([], { blocked: ["Marta"] });
    await open();
    expect(row()).toEqual(["Unblock"]);
  });

  it("any more once the player blocks them", async () => {
    await open();
    pressMessage();
    server.lists = listsOf([], { blocked: ["Marta"] });
    tell(news("gone", "Marta"));
    await settle();
    expect(row()).toEqual(["Unblock"]);
    expect(line().childElementCount).toBe(0);
  });

  it("when nobody knows whether one may: the rest of the card is as it was", async () => {
    post.isAway = true;
    await open();
    expect(row()).toEqual(["Marta: more"]);
  });

  it.each([
    ["on one's own card", () => viewer.is({ token, key: keyOf("Marta") })],
    ["for a guest who looks", () => viewer.is(null)],
    ["while letters are switched off", () => void (server.letters = null)]
  ])("%s, and nothing is asked", async (_when, set) => {
    set();
    await open({ atTable: true });
    expect(message()).toBeNull();
    expect(card()!.querySelector(".cardLetter")).toBeNull();
    expect(post.asked).toEqual([]);
  });

  it.each(["bot", "guest"] as const)("in the small window of a %s", async (kind) => {
    await open({ atTable: true, player: { kind, name: "Cids", avatarSrc: null, loadout: undefined } });
    const note = document.querySelector<HTMLElement>(".playerNoteDialog")!;
    expect(within(note).queryByRole("button", { name: "Message" })).toBeNull();
    expect(note.querySelector(".cardLetter")).toBeNull();
    expect(post.asked).toEqual([]);
  });

  it("they go from an open card when letters are switched off", async () => {
    await open();
    pressMessage();
    tell({ type: "SOCIAL_SWITCHES", off: ["letters"] });
    expect(row()).toEqual(["Marta: more"]);
    expect(card()!.querySelector(".cardLetter")).toBeNull();
  });
});

describe("while the server answers", () => {
  const room = (): Element | null => card()!.querySelector(".cardMessageRoom");

  it("the button has its place beside the other one before it comes, and gives it up when it does not", async () => {
    server.lists = listsOf([]);
    await open();
    fireEvent.keyDown(document, { key: "Escape" });
    await settle(500);
    server.delay = 50;
    await pressPicture();
    expect(row(), "known from before").toEqual(["Add friend", "Marta: more"]);
    expect(room()).not.toBeNull();
    await settle(60);
    expect(row()).toEqual(["Add friend", "Message", "Marta: more"]);
    expect(room()).toBeNull();
  });

  it("no button comes under the hand: it waits until the hand is still", async () => {
    server.lists = listsOf([]);
    post.may = "not_allowed";
    await open();
    const hand = card()!.querySelector(".cardActions")!;
    fireEvent.pointerMove(hand);
    post.may = "request";
    tell(state());
    await settle(500);
    expect(row()).toEqual(["Add friend", "Marta: more"]);
    await settle(600);
    expect(row()).toEqual(["Add friend", "Message", "Marta: more"]);
  });

  it("nobody who may not be written to keeps the place", async () => {
    server.lists = listsOf([]);
    post.may = "not_allowed";
    await open();
    expect(room()).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    await settle(500);
    post.isAway = true;
    await pressPicture();
    expect(room(), "nobody knows").toBeNull();
  });
});

describe("a letter that did not go", () => {
  it("is back in the field with the reason over it, and the same press again is the same letter", async () => {
    await open();
    pressMessage();
    post.refuses = { status: 409, error: "enough_new" };
    await write("Hello");
    expect(within(line()).getByRole("alert").textContent).toBe("You can send no more requests today. Try again tomorrow.");
    expect(field()!.value).toBe("Hello");
    post.refuses = null;
    fireEvent.submit(field()!.form!);
    await settle();
    expect(within(line()).queryByRole("alert")).toBeNull();
    expect(new Set(post.sent.map(({ pressId }) => pressId)).size).toBe(1);
  });

  it("is told on the card opened after the turn that closed it", async () => {
    server.delay = 50;
    const { turn } = await open({ atTable: true });
    await settle(60);
    pressMessage();
    post.refuses = { status: 409, error: "closed" };
    type("Hello");
    fireEvent.submit(field()!.form!);
    turn("t1");
    await settle(60);
    turn(null);
    await pressPicture();
    await settle(60);
    expect(field()!.value).toBe("Hello");
    expect(within(line()).getByRole("alert").textContent).toBe("Marta is not taking letters.");
  });

  it("whose answer was lost is found among the letters, and is not sent twice", async () => {
    await open();
    pressMessage();
    type("Hello");
    post.isAway = true;
    fireEvent.submit(field()!.form!);
    await settle(10_000);
    expect(field()!.value).toBe("Hello");
    post.isAway = false;
    Object.assign(post, { state: "open", letters: [letter(1, "Hello", true)] });
    tell({ type: "SOCIAL_LETTER", letter: post.letters[0]!, thread: thread(), notice: false, unread: undefined });
    await settle();
    expect(field()!.value).toBe("");
    expect(within(line()).queryByRole("alert")).toBeNull();
  });
});
