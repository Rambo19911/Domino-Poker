import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createPlayerCard } from "../../lib/profile/playerCard";
import { keepProfile, keptProfile, type KnownCard } from "../../lib/profile/profileCache";
import { keyOf, PUBLIC_KEY } from "../publicKey";
import { EMPTY, FULL, profileServer } from "./profileServer";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(1_000_000);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const open = async (token?: string) => {
  const card = createPlayerCard(PUBLIC_KEY, token);
  const first = card.get().status;
  await card.load();
  return { card, first };
};
/** For the card itself; its league is asked for beside it. */
const asked = (): number => vi.mocked(fetch).mock.calls.filter(([address]) => String(address).includes(`/profile/${PUBLIC_KEY}`)).length;

describe("a card opened again", () => {
  it("within a minute is there at once and does not ask the server; after it, it is asked for", async () => {
    profileServer();
    expect((await open()).first).toBe("loading");
    vi.setSystemTime(1_059_000);
    const again = await open();
    expect([again.first, asked()]).toEqual(["ready", 1]);
    vi.setSystemTime(1_061_000);
    expect([(await open()).first, asked()]).toEqual(["loading", 2]);
  });

  it("asks again when the last answer was not a card", async () => {
    const server = profileServer();
    server.read = 500;
    await open();
    server.read = "answers";
    expect((await open()).card.get().status).toBe("ready");
  });

  it("shows what its owner has just chosen", async () => {
    profileServer();
    await open();
    const { card } = await open("token-1");
    card.showStats(false);
    await vi.waitFor(async () => expect((await open()).card.get()).toMatchObject({ card: { stats: "private" } }));
  });
});

it("keeps the twenty last cards", () => {
  profileServer();
  const [full, empty] = [FULL, EMPTY].map((profile) => ({ profile, league: undefined })) as [KnownCard, KnownCard];
  for (let index = 0; index < 21; index += 1) keepProfile(keyOf(`u${index}`), index === 20 ? full : empty);
  expect(keptProfile(keyOf("u0"))).toBeUndefined();
  expect(keptProfile(keyOf("u1"))).toBe(empty);
  expect(keptProfile(keyOf("u20"))).toBe(full);
});
