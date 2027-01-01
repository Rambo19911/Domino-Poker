import type { FriendDeedDone, FriendLists, FriendRefusal, InvitedFriend, InvitedFriends, InviteMarks, PublicKey, social, SwitchKey } from "@domino-poker/shared";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

import { FriendsWindow } from "../../components/friends/FriendsWindow";
// The window asks for its words and for the tab Letters as it opens, and the first test would not wait for the files to be read.
import "../../components/letters/LettersTab";
import "../../lib/friends/texts";
import { getAppStrings, type Locale } from "../../lib/i18n";
import type { Table } from "../../lib/shell/useInviteLink";
import { SocialLineProvider } from "../../lib/social/SocialLineProvider";
import { SwitchesProvider } from "../../lib/switches/SwitchesProvider";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { keyOf } from "../publicKey";

/** The window Friends as a player opens it, and the server behind it, played by the test. */

export const OWN = "K7QM2X";
export const audio = { play: vi.fn() } as unknown as AudioSettings;
export const person = (name: string): social.Person => ({ u: keyOf(name), name, avatar: "avatar-01" });
export const listsOf = (names: readonly string[], more: Partial<Record<"asked" | "asking" | "blocked", readonly string[]>> = {}): FriendLists => {
  const people = (list: readonly string[] = []) => list.map(person);
  return { friends: people(names), asked: people(more.asked), asking: people(more.asking), blocked: people(more.blocked), code: OWN };
};

/** Somebody who came by the player's link. */
export const came = (name: string, games: number, days: number, online: boolean, state: InvitedFriend["state"] = "plays"): InvitedFriend => ({ player: person(name), games, days, online, state });
export const invitedOf = (invited: readonly InvitedFriend[], played = 0, own: InviteMarks | null = null): InvitedFriends => ({ invited: [...invited], played, own });

export const here = (name: string, place: social.Place | null = null): social.PersonState => ({ u: keyOf(name), friend: true, online: true, place });
export const table = (kind: "poker" | "classic" | "fives" = "poker", taken = 1, fee = 0) => ({ kind, state: "waiting", taken, seats: 4, join: { roomId: `room-of-${kind}`, fee } }) as const;
export const state = (...online: social.PersonState[]) => ({ type: "SOCIAL_STATE", now: 1, online, unread: { letters: 0, requests: 0, team: 0, teamRequests: 0, friends: 0 } });
export const presence = (...changes: social.PersonState[]) => ({ type: "SOCIAL_PRESENCE", changes });
export const news = (kind: "asked" | "waits" | "accepted" | "gone", name: string) => ({ type: "SOCIAL_FRIEND", kind, player: person(name), waiting: 0 });

/** What a deed comes to: the server's answer, one of its refusals, a status without a word it knows, or no connection. */
export type Reply = FriendDeedDone | FriendRefusal | number | "offline";
export interface Sent {
  readonly path: string;
  readonly name?: string;
  readonly player?: PublicKey;
  readonly accept?: boolean;
}

export const server = {
  /** What `GET /friends` says next; null: there is no connection. */
  lists: null as FriendLists | null,
  /** For how long the server thinks about anything. */
  delay: 0,
  /** How often it was asked for the lists. */
  asked: 0,
  /** What `GET /friends/invited` says next; null: there is no connection. */
  invited: null as InvitedFriends | null,
  askedInvited: 0,
  /** Who can be found by name. */
  players: [] as readonly string[],
  /** What the next search and deeds come to, by the last word of their path. */
  replies: {} as Readonly<Record<string, Reply>>,
  /** Every search and every deed, in order. */
  sent: [] as Sent[],
  /** The parts of the game that are off. */
  off: [] as readonly SwitchKey[],
  /** What the server of letters says; null: letters are switched off. `null` from it: there is no connection. */
  letters: null as ((path: string, body: unknown) => Response | null) | null
};

const DONE: readonly Reply[] = ["asked", "friends", "declined", "removed", "blocked", "unblocked"];

function replied(reply: Reply): Response | null {
  if (reply === "offline") return null;
  if (typeof reply === "number") return Response.json({ error: reply === 429 ? "rate_limited" : "internal_error" }, { status: reply });
  return DONE.includes(reply) ? Response.json({ answer: reply }) : Response.json({ error: reply }, { status: 409 });
}

function answerTo(address: URL, init: RequestInit): Response | null {
  const path = address.pathname.split("/").at(-1)!;
  if (path === "friends") {
    server.asked += 1;
    return server.lists === null ? null : Response.json(server.lists);
  }
  if (path === "invited") {
    server.askedInvited += 1;
    return server.invited === null ? null : Response.json(server.invited);
  }
  if (path === "find") {
    const name = address.searchParams.get("name")!;
    server.sent.push({ path, name });
    const reply = server.replies.find;
    const found = server.players.find((player) => player.toLowerCase() === name.toLowerCase());
    return reply === undefined ? Response.json({ player: found === undefined ? null : person(found) }) : replied(reply);
  }
  server.sent.push({ path, ...(JSON.parse(String(init.body)) as object) });
  return replied(server.replies[path]!);
}

/** Another account for each test: what is kept of the last answer is one account's. */
export let token: string;
let tests = 0;

/** The page's media queries: those that `yes` finds are true. */
export const stubMedia = (yes: RegExp): void => void vi.stubGlobal("matchMedia", (query: string) => ({ matches: yes.test(query), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
/** A phone held upright. */
export const onPhone = (): void => stubMedia(/portrait|reduced-motion/u);

beforeEach(() => {
  vi.useFakeTimers();
  stubSockets();
  Object.assign(server, { lists: listsOf(["Ben", "Anna", "Carl"]), delay: 0, asked: 0, invited: invitedOf([]), askedInvited: 0, players: [], replies: {}, sent: [], off: [], letters: null });
  token = `token-${(tests += 1)}`;
  stubMedia(/reduced-motion/u);
  vi.stubGlobal("fetch", (address: string, init: RequestInit = {}) => {
    const url = new URL(address);
    if (url.pathname === "/switches") return Promise.resolve(Response.json({ off: server.letters === null ? [...server.off, "letters"] : server.off }));
    const isLetters = url.pathname.startsWith("/letters") && server.letters !== null;
    if (!isLetters && !url.pathname.startsWith("/friends")) return new Promise(() => undefined);
    const answer = isLetters ? server.letters!(url.pathname.slice("/letters".length) + url.search, init.body === undefined ? null : JSON.parse(String(init.body))) : answerTo(url, init);
    const say = (): Response => {
      if (answer === null) throw new Error("offline");
      return answer;
    };
    return server.delay === 0 ? Promise.resolve().then(say) : new Promise((arrive) => setTimeout(arrive, server.delay)).then(say);
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

export const settle = (ms = 20): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
export const pass = (ms: number): void => act(() => void vi.advanceTimersByTime(ms));
export const tell = (...frames: object[]): void => act(() => frames.forEach((frame) => StubSocket.last.emit(frame)));

interface Opened {
  readonly onJoin: (table: Table) => void;
  readonly onClose: () => void;
}
export async function open({ locale = "en" as Locale, atTable = false, tells = [state()] as readonly object[] } = {}): Promise<Opened> {
  const ways = { onJoin: vi.fn(), onClose: vi.fn() };
  render(
    <SocialLineProvider token={token}>
      <SwitchesProvider>
        <FriendsWindow audio={audio} labels={getAppStrings(locale)} locale={locale} token={token} ownAvatar="/assets/avatars/avatar-07.png" onJoin={atTable ? undefined : ways.onJoin} onClose={ways.onClose} />
      </SwitchesProvider>
    </SocialLineProvider>
  );
  act(() => void StubSocket.last.up());
  tell(...tells);
  await settle();
  return ways;
}

/** The friends, under how many they are. */
export const list = (): HTMLElement => screen.getAllByRole("list").at(-1)!;
export const rows = (): HTMLElement[] => within(list()).getAllByRole("listitem");
export const names = (): string[] => rows().map((row) => row.querySelector("b")!.textContent!);
export const row = (name: string): HTMLElement => rows().find((each) => each.querySelector("b")!.textContent === name)!;
export const line = (name: string): string | undefined => row(name).querySelector("small")?.textContent ?? undefined;
/** What the dot on their face says; undefined: they have none. */
export const dot = (name: string): string | undefined => row(name).querySelector(".personFace > .onlineSign")?.getAttribute("aria-label") ?? undefined;
export const join = (name: string): HTMLElement | null => within(row(name)).queryByRole("button", { name: `Join ${name}` });
export const card = (name: string): HTMLElement => within(row(name)).getByRole("button", { name: `Profile of ${name}` });
