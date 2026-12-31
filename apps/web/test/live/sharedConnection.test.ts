import { describe, expect, it } from "vitest";

import type { LinkState } from "../../lib/live/sharedConnection";

import { fakeConnection as harness } from "./fakeServer";

describe("one connection for the whole app", () => {
  it("opens nothing until someone holds it, and one socket however many hold it", () => {
    const { connection, sockets } = harness();
    expect(sockets).toHaveLength(0);
    expect(connection.link()).toBe("idle");

    connection.hold("cup");
    connection.hold("game");

    expect(sockets).toHaveLength(1);
    expect(connection.link()).toBe("connecting");
  });

  it("closes the socket when the last holder lets go, and a second release changes nothing", () => {
    const { connection, sockets } = harness();
    const releaseCup = connection.hold("cup");
    const releaseGame = connection.hold("game");
    sockets[0]!.up();

    releaseCup();
    expect(sockets[0]!.closed).toBe(false);
    releaseGame();
    releaseGame();
    releaseCup();

    expect(sockets[0]!.closed).toBe(true);
    expect(sockets).toHaveLength(1);
    expect(connection.link()).toBe("idle");
  });

  it("gives the game a session of its own: when the game leaves while the cup stays, the socket starts afresh", () => {
    const { connection, sockets } = harness();
    connection.hold("cup");
    const releaseGame = connection.hold("game");
    sockets[0]!.up();
    sockets[0]!.emit({ type: "ERROR", code: "ROOM_FULL", message: "full" });
    expect(connection.gameView().lastError?.code).toBe("ROOM_FULL");

    releaseGame();

    expect(sockets[0]!.closed).toBe(true);
    expect(sockets).toHaveLength(2);
    expect(connection.gameView().lastError).toBeUndefined();
  });

  it("starts again with the new token when the account changes, and not for the same token", () => {
    const { connection, sockets, tokens } = harness();
    connection.setAuthToken("token-1");
    connection.hold("cup");
    sockets[0]!.up();

    connection.setAuthToken("token-1");
    expect(sockets).toHaveLength(1);

    connection.setAuthToken("token-2");
    expect(sockets[0]!.closed).toBe(true);
    expect(sockets).toHaveLength(2);
    expect(tokens).toEqual(["token-1", "token-2"]);
    sockets[1]!.open();
    expect(sockets[1]!.sent[0]).toMatchObject({ type: "HELLO", authToken: "token-2", capabilities: ["cup1"] });
  });

  it("tells the cup each time the server welcomes a socket, and when it is lost", () => {
    const { connection, last, runTimers } = harness();
    const seen: LinkState[] = [];
    connection.onLink((state) => seen.push(state));
    connection.hold("cup");

    last().up();
    last().handlers.onClose(1006);
    runTimers();
    last().up();

    expect(seen).toEqual(["connecting", "open", "lost", "open"]);
  });

  it("counts as dropped only once it was open, until it is open again or nobody holds it", () => {
    const { connection, last, runTimers } = harness();
    const release = connection.hold("cup");
    expect(connection.isDropped()).toBe(false);
    last().handlers.onClose(1006);
    expect([connection.link(), connection.isDropped()]).toEqual(["lost", false]);
    runTimers();
    last().up();
    expect(connection.isDropped()).toBe(false);

    last().handlers.onClose(1006);
    expect(connection.isDropped()).toBe(true);
    connection.retry();
    expect([connection.link(), connection.isDropped()]).toEqual(["connecting", true]);
    last().up();
    expect(connection.isDropped()).toBe(false);

    last().handlers.onClose(1006);
    release();
    expect(connection.isDropped()).toBe(false);
    connection.hold("cup");
    last().handlers.onClose(1006);
    expect(connection.isDropped()).toBe(false);
  });

  it("is not dropped while a new socket takes the place of one that was well", () => {
    const { connection, last } = harness();
    connection.hold("cup");
    last().up();
    connection.setAuthToken("token-2");
    expect([connection.link(), connection.isDropped()]).toEqual(["connecting", false]);
    last().handlers.onClose(1006);
    expect(connection.isDropped()).toBe(true);
  });

  it("hands the cup its frames and never the game", () => {
    const { connection, last } = harness();
    const frames: unknown[] = [];
    connection.onCupFrame((frame) => frames.push(frame));
    connection.hold("cup");
    last().up();
    const before = connection.gameView();

    last().emit({ type: "CUP_SNAPSHOT", topic: "me", v: 1, now: 2, data: {} });

    expect(frames).toEqual([{ type: "CUP_SNAPSHOT", topic: "me", v: 1, now: 2, data: {} }]);
    expect(connection.gameView()).toBe(before);
  });

  it("sends a cup frame on the socket of the moment, and says when it could not", () => {
    const { connection, last } = harness();
    expect(connection.sendCup({ type: "CUP_CHAMPIONS", requestId: "c1" })).toBe(false);
    connection.hold("cup");
    last().up();

    expect(connection.sendCup({ type: "CUP_CHAMPIONS", requestId: "c2" })).toBe(true);
    expect(last().sent.at(-1)).toEqual({ type: "CUP_CHAMPIONS", requestId: "c2" });
  });

  it("hands Classic its frames, and sends Classic's on the socket of the moment", () => {
    const { connection, last } = harness();
    const frames: unknown[] = [];
    connection.onClassicFrame((frame) => frames.push(frame));
    expect(connection.sendClassic({ type: "CLASSIC_LIST_SUBSCRIBE" })).toBe(false);
    connection.hold("classic");
    last().up();

    last().emit({ type: "CLASSIC_ROOMS", serverNow: 1, rooms: [] });
    expect(frames).toEqual([{ type: "CLASSIC_ROOMS", serverNow: 1, rooms: [] }]);
    expect(connection.sendClassic({ type: "CLASSIC_LIST_SUBSCRIBE" })).toBe(true);
    expect(last().sent.at(-1)).toEqual({ type: "CLASSIC_LIST_SUBSCRIBE" });
  });

  it("hands the league its frames and nobody else, and sends the league's on the socket of the moment", () => {
    const { connection, last } = harness();
    const frames: unknown[] = [];
    const others: unknown[] = [];
    const stop = connection.onLeagueFrame((frame) => frames.push(frame));
    connection.onCupFrame((frame) => others.push(frame));
    connection.onClassicFrame((frame) => others.push(frame));
    connection.onSocialFrame((frame) => others.push(frame));
    expect(connection.sendLeague({ type: "LEAGUE_LEAVE" })).toBe(false);
    connection.hold("league");
    last().up();
    const before = connection.gameView();

    const over = { type: "LEAGUE_OVER", day: "20261231", points: 5 };
    last().emit(over);
    expect(connection.sendLeague({ type: "LEAGUE_LEAVE" })).toBe(true);
    expect(last().sent.at(-1)).toEqual({ type: "LEAGUE_LEAVE" });
    stop();
    last().emit(over);
    expect(frames).toEqual([over]);
    expect(others).toEqual([]);
    expect(connection.gameView()).toBe(before);
  });

  it("hands on nothing more from a socket it let go of when the account changed", () => {
    const { connection, sockets } = harness();
    const cupFrames: unknown[] = [];
    const classicFrames: unknown[] = [];
    connection.onCupFrame((frame) => cupFrames.push(frame));
    connection.onClassicFrame((frame) => classicFrames.push(frame));
    connection.hold("cup");
    sockets[0]!.up();
    connection.setAuthToken("token-2");
    const view = connection.gameView();

    sockets[0]!.emit({ type: "CUP_SNAPSHOT", topic: "me", v: 1, now: 2, data: {} });
    sockets[0]!.emit({ type: "CLASSIC_ROOMS", serverNow: 1, rooms: [] });
    sockets[0]!.emit({ type: "ERROR", code: "ROOM_FULL", message: "full" });

    expect(cupFrames).toEqual([]);
    expect(classicFrames).toEqual([]);
    expect(connection.gameView()).toBe(view);
  });

  it("hands the social line its frames, and nobody else", () => {
    const { connection, last } = harness();
    const [social, others]: unknown[][] = [[], []];
    connection.onSocialFrame((frame) => social!.push(frame));
    connection.onCupFrame((frame) => others!.push(frame));
    connection.onClassicFrame((frame) => others!.push(frame));
    connection.hold("social");
    last().up();
    const before = connection.gameView();

    last().emit({ type: "SOCIAL_PARCEL" });

    expect(social).toEqual([{ type: "SOCIAL_PARCEL" }]);
    expect(others).toEqual([]);
    expect(connection.gameView()).toBe(before);
  });

  it("keeps the socket when the game leaves while Classic holds it, as for the cup", () => {
    const { connection, sockets } = harness();
    connection.hold("classic");
    const releaseGame = connection.hold("game");
    sockets[0]!.up();
    releaseGame();
    expect(sockets).toHaveLength(2);
  });

  it("tries again at once when asked to, while the socket is lost", () => {
    const { connection, sockets, last } = harness();
    connection.hold("cup");
    last().up();
    connection.retry();
    expect(sockets).toHaveLength(1);

    last().handlers.onClose(1006);
    expect(connection.link()).toBe("lost");
    connection.retry();

    expect(sockets).toHaveLength(2);
    expect(connection.link()).toBe("connecting");
  });

  it("stops when another tab or device takes the session over, and takes it back only when asked", () => {
    const { connection, sockets, last } = harness();
    connection.hold("cup");
    last().up();

    last().handlers.onClose(4003);
    expect(connection.link()).toBe("stopped");
    expect(sockets).toHaveLength(1);

    connection.retry();
    expect(sockets).toHaveLength(2);
    expect(connection.link()).toBe("connecting");
  });

  it("tells the game every view of its own session", () => {
    const { connection, last } = harness();
    const views: string[] = [];
    connection.onGameView((view) => views.push(view.connection));
    connection.hold("game");
    last().up();

    expect(views.at(-1)).toBe("connected");
    expect(connection.game()).toBeDefined();
  });
});
