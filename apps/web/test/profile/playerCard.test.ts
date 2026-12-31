import { SHOWCASE_SIZE, TROPHY_IDS, type TrophyId } from "@domino-poker/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createPlayerCard, ownPlayerCard, type PlayerCard } from "../../lib/profile/playerCard";
import { keyOf, PUBLIC_KEY } from "../publicKey";
import { FULL, IN_LEAGUE, profileServer } from "./profileServer";

afterEach(() => vi.unstubAllGlobals());

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const theirs = () => createPlayerCard(PUBLIC_KEY, undefined);
const mine = () => createPlayerCard(PUBLIC_KEY, "token-1");

async function opened(card: PlayerCard): Promise<PlayerCard> {
  await card.load();
  return card;
}

/** What the card shows, once it is there. */
function shown(card: PlayerCard) {
  const state = card.get();
  if (state.status !== "ready") throw new Error(`the card is ${state.status}`);
  const { trophies, stats } = state.card;
  return { trophies, stats, unsaved: state.unsaved };
}

describe("another player's card", () => {
  it("is loading, and then what the server tells", async () => {
    profileServer();
    const card = theirs();
    expect(card.get()).toEqual({ status: "loading" });
    await card.load();
    expect(card.get()).toEqual({ status: "ready", unsaved: false, card: { username: "Marta", avatar: "avatar-02", loadout: FULL.loadout, trophies: FULL.trophies, stats: FULL.stats, patron: false, standing: null, rating: null, own: null } });
  });

  it("has the step of the player's tree, also on the player's own card, and none when the server tells none", async () => {
    const steps = async () => (await Promise.all([theirs(), mine()].map(opened))).map((card) => {
      const state = card.get();
      return state.status === "ready" ? state.card.tree : state.status;
    });
    profileServer({ ...FULL, tree: 4 });
    expect(await steps()).toEqual([4, 4]);
    profileServer(FULL);
    expect(await steps()).toEqual([undefined, undefined]);
  });

  it("has the player's team, also on the player's own card, and none when the server tells none, as one from before Teams does", async () => {
    const teams = async () => (await Promise.all([theirs(), mine()].map(opened))).map((card) => {
      const state = card.get();
      return state.status === "ready" ? state.card.team : state.status;
    });
    const team = { name: "Night Owls", tag: "OWL", crest: "1-11-1-1-2-1-v1" };
    profileServer({ ...FULL, team });
    expect(await teams()).toEqual([team, team]);
    profileServer(FULL);
    expect(await teams()).toEqual([undefined, undefined]);
  });

  it("says that its stats are private when the server does not send them", async () => {
    profileServer(FULL, { publicStats: false });
    expect(shown(await opened(theirs())).stats).toBe("private");
  });

  it("is missing when no account has the key", async () => {
    profileServer();
    const card = createPlayerCard(keyOf("nobody"), undefined);
    await card.load();
    expect(card.get()).toEqual({ status: "missing" });
  });

  it.each([500, "unreachable", "nonsense"] as const)("has failed when the server's answer is %s, and can be asked for again", async (read) => {
    const server = profileServer();
    server.read = read;
    const card = await opened(theirs());
    expect(card.get()).toEqual({ status: "failed" });
    server.read = "answers";
    const again = card.load();
    expect(card.get()).toEqual({ status: "loading" });
    await again;
    expect(shown(card).trophies).toEqual(FULL.trophies);
  });
});

describe("the player's own card", () => {
  const EARNED: readonly TrophyId[] = ["trophy.cup-champion", "trophy.vault-master", "trophy.win-streak"];

  it("has failed when only one of its two answers came", async () => {
    profileServer();
    const card = createPlayerCard(PUBLIC_KEY, "another-token");
    await card.load();
    expect(card.get()).toEqual({ status: "failed" });
  });

  it("shows a trophy put on or taken off at once, and saves it", async () => {
    const server = profileServer(FULL, { earned: EARNED, showcase: ["trophy.win-streak"] });
    server.hold = true;
    const card = await opened(mine());
    card.toggleTrophy("trophy.cup-champion");
    expect(shown(card).trophies).toEqual(["trophy.win-streak", "trophy.cup-champion"]);
    server.letGo();
    await settle();
    card.toggleTrophy("trophy.win-streak");
    expect(shown(card).trophies).toEqual(["trophy.cup-champion"]);
    server.letGo();
    await settle();
    expect(server.own.showcase).toEqual(["trophy.cup-champion"]);
    expect(shown(card)).toMatchObject({ trophies: ["trophy.cup-champion"], unsaved: false });
  });

  it("begins from the trophies shown when none were ever chosen, and leaves that so until one is", async () => {
    const server = profileServer(FULL, { earned: EARNED });
    const card = await opened(mine());
    card.showStats(false);
    await settle();
    expect(server.saves).toEqual([{ publicStats: false, showcase: null }]);
    card.toggleTrophy("trophy.vault-master");
    await settle();
    expect(server.saves.at(-1)).toEqual({ publicStats: false, showcase: ["trophy.cup-champion", "trophy.win-streak"] });
  });

  it("can show no trophy at all", async () => {
    const server = profileServer(FULL, { earned: EARNED, showcase: ["trophy.win-streak"] });
    const card = await opened(mine());
    card.toggleTrophy("trophy.win-streak");
    await settle();
    expect(server.own.showcase).toEqual([]);
    expect(shown(card).trophies).toEqual([]);
  });

  it("never asks for a trophy that is not earned, not even one chosen before", async () => {
    const server = profileServer(FULL, { earned: EARNED, showcase: ["trophy.high-roller", "trophy.win-streak"] });
    const card = await opened(mine());
    card.toggleTrophy("trophy.boss-slayer");
    await settle();
    expect(server.saves).toEqual([]);
    card.toggleTrophy("trophy.cup-champion");
    await settle();
    expect(server.own.showcase).toEqual(["trophy.win-streak", "trophy.cup-champion"]);
  });

  it("has room for every trophy there is to earn", async () => {
    profileServer({ ...FULL, trophies: [...TROPHY_IDS] });
    expect(shown(await opened(theirs())).trophies).toHaveLength(11);
    expect(SHOWCASE_SIZE, "with fewer, a full card needs a way to say so").toBe(TROPHY_IDS.length);
  });

  it("hides its stats and shows them again at once", async () => {
    const server = profileServer();
    const card = await opened(mine());
    card.showStats(false);
    expect(shown(card).stats).toBe("private");
    card.showStats(true);
    expect(shown(card).stats).toEqual(FULL.stats);
    await settle();
    expect(server.own.publicStats).toBe(true);
  });

  it("asks for the stats it never saw once they are public", async () => {
    profileServer(FULL, { publicStats: false });
    const card = await opened(mine());
    expect(shown(card).stats).toBe("private");
    card.showStats(true);
    expect(shown(card).stats).toBe("loading");
    await settle();
    expect(shown(card).stats).toEqual(FULL.stats);
  });

  it("sends quick changes one after another, and of those made meanwhile only the last", async () => {
    const server = profileServer(FULL, { earned: EARNED, showcase: [] });
    server.hold = true;
    const card = await opened(mine());
    card.toggleTrophy("trophy.cup-champion");
    card.toggleTrophy("trophy.vault-master");
    card.showStats(false);
    expect(server.saves).toHaveLength(1);
    server.letGo();
    await settle();
    expect(server.saves).toEqual([
      { publicStats: true, showcase: ["trophy.cup-champion"] },
      { publicStats: false, showcase: ["trophy.cup-champion", "trophy.vault-master"] }
    ]);
    expect(shown(card).trophies).toEqual(["trophy.cup-champion", "trophy.vault-master"]);
    server.letGo();
    await settle();
    expect(server.own).toMatchObject({ publicStats: false, showcase: ["trophy.cup-champion", "trophy.vault-master"] });
  });

  it.each([400, 500] as const)("goes back to what is saved when the server answers %i, says so, and forgets that with the next change", async (save) => {
    const server = profileServer(FULL, { earned: EARNED });
    const card = await opened(mine());
    server.save = save;
    card.toggleTrophy("trophy.vault-master");
    expect(shown(card).trophies).toEqual(["trophy.cup-champion", "trophy.win-streak"]);
    await settle();
    expect(shown(card)).toMatchObject({ trophies: EARNED, unsaved: true });
    server.save = "answers";
    card.showStats(false);
    expect(shown(card).unsaved).toBe(false);
    await settle();
    expect(shown(card)).toMatchObject({ stats: "private", unsaved: false });
  });

  it("opened again while a change is on its way, waits for it", async () => {
    const server = profileServer(FULL, { earned: EARNED, showcase: [] });
    server.hold = true;
    const card = await opened(mine());
    card.toggleTrophy("trophy.cup-champion");
    const again = mine();
    const opening = again.load();
    await settle();
    expect(again.get()).toEqual({ status: "loading" });
    server.letGo();
    await opening;
    expect(shown(again).trophies).toEqual(["trophy.cup-champion"]);
  });
});

describe("the player's own card, opened again", () => {
  const again = (): PlayerCard => ownPlayerCard(PUBLIC_KEY, "token-1");
  const wins = (card: PlayerCard): unknown => shown(card).stats;

  it("is there at once as it was, and quietly becomes what the server says now", async () => {
    const server = profileServer();
    await opened(again());
    const stats = { ...FULL.stats!, wins: 1129 };
    server.profile = { ...FULL, stats };
    const card = again();
    const seen: string[] = [];
    card.subscribe(() => seen.push(card.get().status));
    const loading = card.load();
    expect(wins(card)).toEqual(FULL.stats);
    await loading;
    expect(wins(card)).toEqual(stats);
    expect(new Set(seen)).toEqual(new Set(["ready"]));
  });

  it("stays as it was when the server does not answer", async () => {
    const server = profileServer();
    await opened(again());
    server.read = 500;
    expect(wins(await opened(again()))).toEqual(FULL.stats);
  });

  it("keeps what it knows of the league when only that question is not answered", async () => {
    const server = profileServer();
    server.league = IN_LEAGUE;
    await opened(again());
    server.league = null;
    const card = await opened(again());
    expect(card.get()).toMatchObject({ card: { standing: IN_LEAGUE.league, rating: IN_LEAGUE.rating } });
    server.league = { league: { level: 8, bestLevel: 9 }, rating: null };
    await card.load();
    expect(card.get()).toMatchObject({ card: { standing: { level: 8, bestLevel: 9 }, rating: null } });
  });

  it("shows nothing of the account that was signed in before", async () => {
    profileServer();
    await opened(again());
    expect(ownPlayerCard(keyOf("next"), "token-2").get()).toEqual({ status: "loading" });
    expect(again().get(), "nor when the first one comes back").toEqual({ status: "loading" });
  });

  it("does not take back a change made while it was asked for", async () => {
    const server = profileServer();
    const card = await opened(again());
    const loading = card.load();
    card.showStats(false);
    await loading;
    expect(server.own.publicStats).toBe(false);
    expect(wins(card)).toBe("private");
  });

  it("still says that such a change was not saved", async () => {
    const server = profileServer();
    const card = await opened(again());
    server.save = 500;
    const loading = card.load();
    card.showStats(false);
    await loading;
    expect(shown(card)).toMatchObject({ stats: FULL.stats, unsaved: true });
    await card.load();
    expect(shown(card).unsaved).toBe(false);
  });
});
