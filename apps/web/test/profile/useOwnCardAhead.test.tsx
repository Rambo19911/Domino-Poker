// @vitest-environment happy-dom
import type { PublicLoadout } from "@domino-poker/shared";
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { AuthUser } from "../../lib/auth/authApi";
import { ownPlayerCard } from "../../lib/profile/playerCard";
import { useOwnCardAhead } from "../../lib/profile/useOwnCardAhead";
import { PUBLIC_KEY } from "../publicKey";
import { FULL, profileServer } from "./profileServer";

const MARTA: AuthUser = { id: "u1", publicKey: PUBLIC_KEY, username: "Marta", avatar: "avatar-02" };
interface Page {
  readonly token: string | null;
  readonly user: AuthUser | null;
  readonly worn?: PublicLoadout;
  readonly inLobby: boolean;
}
const open = (page: Page) => renderHook(({ token, user, worn, inLobby }: Page) => useOwnCardAhead({ token, user }, worn, inLobby), { initialProps: page });
const asked = (): number => vi.mocked(fetch).mock.calls.length;
const rest = () => vi.advanceTimersByTimeAsync(5_000);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("has the card at hand once the lobby is at rest, asked for once however much came meanwhile", async () => {
  profileServer();
  const page = open({ token: "token-1", user: MARTA, inLobby: true });
  expect(asked()).toBe(0);
  page.rerender({ token: "token-1", user: { ...MARTA }, worn: {}, inLobby: true });
  await rest();
  expect(asked(), "the card, and what only its owner sees").toBe(2);
  expect(ownPlayerCard(PUBLIC_KEY, "token-1").get()).toMatchObject({ status: "ready", card: { stats: FULL.stats } });
});

it("asks again after a game, and not during one", async () => {
  const server = profileServer();
  const page = open({ token: "token-1", user: MARTA, inLobby: true });
  await rest();
  page.rerender({ token: "token-1", user: MARTA, inLobby: false });
  const stats = { ...FULL.stats!, wins: 1129 };
  server.profile = { ...FULL, stats };
  await rest();
  expect(asked()).toBe(2);
  page.rerender({ token: "token-1", user: MARTA, inLobby: true });
  await rest();
  expect(ownPlayerCard(PUBLIC_KEY, "token-1").get()).toMatchObject({ card: { stats } });
});

it("asks nothing for a guest", async () => {
  profileServer();
  open({ token: null, user: null, inLobby: true });
  await rest();
  expect(asked()).toBe(0);
});
