import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiUpdate, apiUpdateAction } from "../lib/api";
import type { UpdateAction, UpdateAnswer } from "../lib/update";
import { UpdateSession } from "../lib/updateSession";
import { COUNTDOWN, IDLE, QUIET, updateOf } from "./updateFixtures";

/** The page's state against a server whose answers the test gives, in the order it likes. */
describe("UpdateSession", () => {
  let answers: ((answer: UpdateAnswer) => void)[];
  let pressed: UpdateAction[];
  let stopwatch: number;
  let signedOut: number;
  let drawn: number;
  let session: UpdateSession;
  const question = (): Promise<UpdateAnswer> => new Promise((resolve) => answers.push(resolve));
  const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

  beforeEach(() => {
    [answers, pressed, stopwatch, signedOut, drawn] = [[], [], 100, 0, 0];
    session = new UpdateSession({
      ask: question,
      act: (action) => (pressed.push(action), question()),
      stopwatch: () => stopwatch,
      signedOut: () => void (signedOut += 1)
    });
    session.subscribe(() => (drawn += 1));
  });
  async function answered(index: number, answer: UpdateAnswer): Promise<void> {
    answers[index]!(answer);
    await settle();
  }
  async function seen(view = QUIET): Promise<void> {
    void session.refresh();
    await answered(answers.length - 1, { kind: "view", view });
  }

  it("knows nothing at first, then what the server says and when it came", async () => {
    expect(session.read()).toEqual({ known: { view: null, at: 0, awaySince: null, refused: null }, asked: null, busy: false, error: null });
    const refreshed = session.refresh();
    stopwatch = 140;
    await answered(0, { kind: "view", view: QUIET });
    await refreshed;
    expect(session.read().known).toEqual({ view: QUIET, at: 140, awaySince: null, refused: null });
    expect(drawn).toBe(1);
  });

  it("a slow answer does not take the place of a newer one", async () => {
    void session.refresh();
    void session.refresh();
    await answered(1, { kind: "view", view: COUNTDOWN });
    await answered(0, { kind: "view", view: IDLE });
    expect(session.read().known.view).toBe(COUNTDOWN);
  });

  it("signs out on a 401 alone; a server that is away leaves the admin where they are", async () => {
    await seen();
    void session.refresh();
    await answered(1, { kind: "away" });
    expect(session.read().known).toMatchObject({ view: QUIET, awaySince: 100 });
    expect(signedOut).toBe(0);
    void session.refresh();
    await answered(2, { kind: "signed_out" });
    expect(signedOut).toBe(1);
  });

  it("a dialog opens, closes, and is closed by what it asked for being done", async () => {
    await seen();
    session.open("cancel");
    expect(session.read().asked).toBe("cancel");
    session.close();
    expect(session.read().asked).toBeNull();

    session.open("force");
    const done = session.confirm();
    expect(session.read()).toMatchObject({ asked: "force", busy: true });
    await answered(1, { kind: "view", view: COUNTDOWN });
    await done;
    expect(pressed).toEqual(["force"]);
    expect(session.read()).toMatchObject({ asked: null, busy: false, error: null, known: { view: COUNTDOWN } });
  });

  it("a refused button says so in its dialog, and the page stays as it was", async () => {
    await seen();
    session.open("cancel");
    void session.confirm();
    await answered(1, { kind: "refused", error: "nothing_waiting" });
    expect(session.read()).toMatchObject({ asked: "cancel", busy: false, error: "Nothing is waiting any more: there is nothing to act on.", known: { view: QUIET, refused: null } });

    session.open("rollback");
    expect(session.read().error).toBeNull();
  });

  it("a server that refuses the page itself is said on the page", async () => {
    void session.refresh();
    await answered(0, { kind: "refused", error: "not_found" });
    expect(session.read().known.refused).toBe("not_found");
  });

  it("without an answer it does not claim to know whether the button worked", async () => {
    await seen();
    session.open("rollback");
    void session.confirm();
    await answered(1, { kind: "away" });
    expect(session.read()).toMatchObject({ asked: "rollback", busy: false, known: { awaySince: 100 } });
    expect(session.read().error).toContain("not known whether this was done");
    void session.confirm();
    expect(session.read()).toMatchObject({ busy: true, error: null });
  });

  it("signed out in a dialog it leaves without a word", async () => {
    await seen();
    session.open("force");
    void session.confirm();
    await answered(1, { kind: "signed_out" });
    expect(signedOut).toBe(1);
    expect(session.read()).toMatchObject({ busy: false, error: null });
  });

  it("with no dialog open there is nothing to confirm", async () => {
    await session.confirm();
    expect(pressed).toEqual([]);
  });

  it("tells nobody who has stopped listening", async () => {
    session.subscribe(() => (drawn += 100))();
    await seen();
    expect(drawn).toBe(1);
  });
});

describe("asking the server", () => {
  let calls: [string, RequestInit][];
  let reply: () => Promise<Response>;

  beforeEach(() => {
    calls = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return reply();
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  const says = (status: number, body: string) => (): Promise<Response> => Promise.resolve(new Response(body, { status }));

  it("reads the page's state, with the admin's cookies", async () => {
    const view = updateOf();
    reply = says(200, JSON.stringify(view));
    expect(await apiUpdate()).toEqual({ kind: "view", view });
    expect(calls[0]![0]).toMatch(/\/admin\/update$/u);
    expect(calls[0]![1]).toMatchObject({ method: "GET", credentials: "include" });
    expect(calls[0]![1].signal).toBeInstanceOf(AbortSignal);
  });

  it("presses a button with a POST", async () => {
    reply = says(409, '{"error":"nothing_waiting"}');
    expect(await apiUpdateAction("cancel")).toEqual({ kind: "refused", error: "nothing_waiting" });
    expect(calls[0]![0]).toMatch(/\/admin\/update\/cancel$/u);
    expect(calls[0]![1].method).toBe("POST");
  });

  it("a server that refuses the connection, a proxy with nobody behind it and half an answer are all \"away\"", async () => {
    reply = () => Promise.reject(new TypeError("Failed to fetch"));
    expect(await apiUpdate()).toEqual({ kind: "away" });
    reply = says(502, "<html>Bad gateway</html>");
    expect(await apiUpdate()).toEqual({ kind: "away" });
    reply = says(200, '{"enabled":tr');
    expect(await apiUpdate()).toEqual({ kind: "away" });
    reply = says(401, '{"error":"unauthorized"}');
    expect(await apiUpdate()).toEqual({ kind: "signed_out" });
  });
});
