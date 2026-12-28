import type { PublicKey, social } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { WhoIsHere } from "../src/whoIsHere.js";

const [ANN, BOB, CID] = ["a", "b", "c"].map((sign) => sign.repeat(32) as PublicKey) as [PublicKey, PublicKey, PublicKey];
const at = (u: PublicKey, place: social.Place | null = null): social.PersonState => ({ u, friend: true, online: true, place });
const gone = (u: PublicKey): social.PersonState => ({ u, friend: true, online: false, seenAt: null });
const state = (...online: social.PersonState[]): social.ServerMessage => ({ type: "SOCIAL_STATE", now: 1, online, unread: { letters: 0, requests: 0, team: 0, teamRequests: 0, friends: 0 } });
const news = (...changes: social.PersonState[]): social.ServerMessage => ({ type: "SOCIAL_PRESENCE", changes });

describe("WhoIsHere: what a page knows of its friends", () => {
  it("knows nothing before the first message, not even that nobody is here", () => {
    const page = new WhoIsHere();
    expect(page.knows([])).toBe(false);
    page.take(state());
    expect(page.knows([])).toBe(true);
  });

  it("knows those who are here, no fewer and no more", () => {
    const page = new WhoIsHere();
    page.take(state(at(ANN)));
    expect(page.knows([ANN, BOB])).toBe(false);
    page.take(news(at(BOB), at(CID)));
    expect(page.knows([ANN, BOB])).toBe(false);
    page.take(news(gone(CID)));
    expect(page.knows([ANN, BOB])).toBe(true);
  });

  it("the first message of a new line forgets what the old one told", () => {
    const page = new WhoIsHere();
    page.take(state(at(ANN), at(BOB)));
    page.take(state(at(BOB)));
    expect(page.knows([BOB])).toBe(true);
  });

  it("counts who sits at a table", () => {
    const page = new WhoIsHere();
    page.take(state(at(ANN, { kind: "private" }), at(BOB)));
    expect(page.atTables()).toBe(1);
    page.take(news(at(BOB, { kind: "cup" }), at(ANN)));
    page.take({ type: "SOCIAL_PARCEL" });
    expect(page.atTables()).toBe(1);
    page.take(news(gone(BOB)));
    expect(page.atTables()).toBe(0);
  });
});
