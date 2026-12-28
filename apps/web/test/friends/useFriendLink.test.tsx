// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { AuthUser } from "../../lib/auth/authApi";
import type { UseAuthUser } from "../../lib/auth/useAuthUser";
import { keepLink } from "../../lib/friends/inviter";
import { useFriendLink } from "../../lib/friends/useFriendLink";
import { keyOf } from "../publicKey";

/** What the whole game (`friendLink.test.tsx`) does not come to by itself: the order in which answers arrive. */

const CODE = "K7QM2X";
const JOAO = { u: keyOf("JoaoR"), name: "JoaoR", avatar: "avatar-03" };
const accountOf = (name: string): AuthUser => ({ id: name, publicKey: keyOf(name), username: name, avatar: "avatar-07" });
type Auth = Pick<UseAuthUser, "status" | "user" | "token">;
const GUEST: Auth = { status: "anonymous", user: null, token: null };
const signedIn = (name: string): Auth => ({ status: "authenticated", user: accountOf(name), token: name });

const claims: string[] = [];
/** The answer to a claim comes after this. */
let heard: Promise<void>;
let listsOf: (token: string) => Promise<Response>;
const lists = (...friends: readonly (typeof JOAO)[]): Response => Response.json({ friends, asked: [], asking: [], blocked: [], code: "ZZZZZ2" });

const settle = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)));
function play(first: Auth, register: UseAuthUser["register"] = vi.fn()) {
  return renderHook(({ auth }) => useFriendLink({ auth, register, isPersonal: false, isOnTheWay: false }), { initialProps: { auth: first } });
}

beforeEach(() => {
  localStorage.clear();
  claims.length = 0;
  heard = Promise.resolve();
  listsOf = () => Promise.resolve(lists());
  vi.stubGlobal("fetch", async (address: string, init: RequestInit = {}) => {
    const token = new Headers(init.headers).get("authorization")?.replace("Bearer ", "") ?? "";
    if (address.includes("/friends/invite/")) return Response.json({ player: JOAO });
    if (address.endsWith("/friends")) return listsOf(token);
    claims.push(token);
    await heard;
    return Response.json({ player: JOAO, friends: true });
  });
  keepLink(CODE);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("claims at once also when the account is on the page before its registration is over", async () => {
  let finish = (): void => undefined;
  const page = play(GUEST, () => new Promise((resolve) => (finish = () => resolve({ ok: true, data: { token: "Rita", user: accountOf("Rita") } }))));
  await settle();
  const over = page.result.current.register({ username: "Rita", password: "", email: "" });
  page.rerender({ auth: signedIn("Rita") });
  await settle();
  expect(claims).toEqual([]);
  finish();
  await act(() => over);
  await settle();
  expect(claims).toEqual(["Rita"]);
  expect(page.result.current.word).toMatchObject({ is: "met", person: JOAO });
});

it("does not take a late answer about one account for that about the next", async () => {
  let late = (): void => undefined;
  listsOf = (token) => (token === "Rita" ? new Promise((resolve) => (late = () => resolve(lists(JOAO)))) : Promise.resolve(lists()));
  const page = play(signedIn("Rita"));
  await settle();
  page.rerender({ auth: signedIn("Sofia") });
  await settle();
  late();
  await settle();
  expect(page.result.current.word).toEqual({ is: "ask", person: JOAO });
});

it("claims once though the account's name or picture comes anew meanwhile", async () => {
  let answer = (): void => undefined;
  heard = new Promise((resolve) => (answer = resolve));
  const page = play(GUEST, () => Promise.resolve({ ok: true, data: { token: "Rita", user: accountOf("Rita") } }));
  await settle();
  await act(async () => void (await page.result.current.register({ username: "Rita", password: "", email: "" })));
  page.rerender({ auth: signedIn("Rita") });
  await settle();
  expect(page.result.current.isClaiming).toBe(true);
  page.rerender({ auth: signedIn("Rita") });
  await settle();
  answer();
  await settle();
  expect(claims).toEqual(["Rita"]);
  expect(page.result.current).toMatchObject({ isClaiming: false, word: { is: "met", person: JOAO } });
});
