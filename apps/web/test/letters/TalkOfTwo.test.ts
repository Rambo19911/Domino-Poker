import { LETTERS_CONFIG, type social, type Talk } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TalkOfTwo } from "../../lib/letters/TalkOfTwo";
import { withThread } from "../../lib/letters/useLetters";
import { keyOf } from "../publicKey";

/** What the page knows of a talk that is longer than what is read at a time. */

const PAGE = LETTERS_CONFIG.pageLetters;
const BEN: social.Person = { u: keyOf("Ben"), name: "Ben", avatar: "avatar-01" };
const letter = (seq: number): social.Letter => ({ seq, at: seq, mine: seq % 2 === 0, text: `Letter ${seq}` });
const row = (id: string, last: number, state: social.ThreadRow["state"] = "open"): social.ThreadRow => ({ id, with: BEN, state, last: { at: last, mine: false, text: "" }, unread: 0, readSeq: 0 });

/** How many letters the server has, and in which talk. */
let has: number;
let id: string;
let asked: string[];
const page = (before = has + 1): Talk => {
  const last = Math.min(before - 1, has);
  const first = Math.max(1, last - PAGE + 1);
  return { thread: row(id, has), letters: Array.from({ length: Math.max(0, last - first + 1) }, (_, nth) => letter(first + nth)), may: "open" };
};

beforeEach(() => {
  [has, id, asked] = [120, "talk", []];
  vi.stubGlobal("fetch", async (address: string) => {
    const url = new URL(address);
    asked.push(url.search);
    const before = url.searchParams.get("before");
    return Response.json(page(before === null ? undefined : Number(before)));
  });
});
afterEach(() => vi.unstubAllGlobals());

const opened = async () => {
  const talk = new TalkOfTwo("token", BEN.u);
  await talk.ask();
  return talk;
};
/** The first and the last letter that are there, and whether any is missing between. */
const span = (talk: TalkOfTwo) => {
  const seqs = talk.get().letters!.map(({ seq }) => seq);
  return [seqs[0], seqs.at(-1), seqs.every((seq, nth) => seq === seqs[0]! + nth) ? "whole" : "a gap"];
};
const comes = (talk: TalkOfTwo, seq: number): void => talk.hear({ type: "SOCIAL_LETTER", letter: letter(seq), thread: row(id, seq), notice: true, unread: undefined });

describe("the letters of two", () => {
  it("come page by page to the first one of all, and then nobody asks again", async () => {
    const talk = await opened();
    expect(span(talk)).toEqual([71, 120, "whole"]);
    await Promise.all([talk.turnBack(), talk.turnBack()]);
    expect(span(talk)).toEqual([21, 120, "whole"]);
    await talk.turnBack();
    expect(span(talk)).toEqual([1, 120, "whole"]);
    await talk.turnBack();
    expect(asked).toEqual(["", "?before=71", "?before=21"]);
  });

  it("stay, and stay the same objects, when the newest are asked for again", async () => {
    const talk = await opened();
    await talk.turnBack();
    const before = talk.get().letters!;
    has = 125;
    await talk.ask();
    expect(span(talk)).toEqual([21, 125, "whole"]);
    expect(talk.get().letters!.slice(0, before.length).every((one, nth) => one === before[nth])).toBe(true);
    await talk.turnBack();
    expect(span(talk)).toEqual([1, 125, "whole"]);
  });

  it("begin anew where more was missed than is read at a time, and in a talk that is another one", async () => {
    const talk = await opened();
    await talk.turnBack();
    has = 300;
    await talk.ask();
    expect(span(talk)).toEqual([251, 300, "whole"]);
    [has, id] = [2, "another"];
    comes(talk, 2);
    await vi.waitFor(() => expect(span(talk)).toEqual([1, 2, "whole"]));
    expect(talk.get()).toMatchObject({ threadId: "another", isWhole: true });
  });

  it("do not lose one that came while the server was asked", async () => {
    const talk = await opened();
    const old = page();
    vi.stubGlobal("fetch", async () => {
      comes(talk, 121);
      return Response.json(old);
    });
    await talk.ask();
    expect(span(talk)).toEqual([71, 121, "whole"]);
    expect(talk.get().hasFailed).toBe(false);
  });

  it("are not taken back by an older answer that comes late, nor mixed with those of somebody else", async () => {
    const answers: ((answer: Response) => void)[] = [];
    vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => answers.push(resolve)));
    const talk = new TalkOfTwo("token", BEN.u);
    const both = [talk.ask(), talk.ask()];
    const old = page();
    [has, id] = [3, "another"];
    answers[1]!(Response.json(page()));
    await both[1];
    answers[0]!(Response.json(old));
    await both[0];
    expect([span(talk), talk.get().threadId]).toEqual([[1, 3, "whole"], "another"]);
    talk.hear({ type: "SOCIAL_LETTER", letter: letter(4), thread: { ...row("talk-dora", 4), with: { ...BEN, u: keyOf("Dora") } }, notice: true, unread: undefined });
    expect([span(talk), answers.length]).toEqual([[1, 3, "whole"], 2]);
  });

  it("have no gap when older ones come after the newest have begun anew", async () => {
    const talk = await opened();
    const older = page(71);
    vi.stubGlobal("fetch", async (address: string) => {
      if (!address.includes("before")) return Response.json(page());
      has = 300;
      await talk.ask();
      return Response.json(older);
    });
    await talk.turnBack();
    expect(span(talk)).toEqual([251, 300, "whole"]);
  });

  it("stay when the server does not answer", async () => {
    const talk = await opened();
    vi.stubGlobal("fetch", async () => Response.json({ error: "internal_error" }, { status: 500 }));
    await talk.ask();
    await talk.turnBack();
    expect([span(talk), talk.get().hasFailed]).toEqual([[71, 120, "whole"], true]);
  });
});

describe("the list with a talk that has changed", () => {
  const letters = { threads: [row("a", 5), row("b", 3)], requests: [row("c", 4, "asks")], from: "all" } as const;
  const after = (thread: social.ThreadRow) => {
    const { threads, requests, from } = withThread({ ...letters, threads: [...letters.threads], requests: [...letters.requests] }, thread);
    return [threads.map(({ id: name }) => name).join(), requests.map(({ id: name }) => name).join(), from];
  };

  it.each([
    ["a new letter brings it to the top", row("b", 6), ["b,a", "c", "all"]],
    ["a new one stands where its last letter puts it", row("d", 4, "waits"), ["a,d,b", "c", "all"]],
    ["a yes brings it over from those who ask", row("c", 4), ["a,c,b", "", "all"]],
    ["a stranger's stands with those who ask", row("d", 9, "asks"), ["a,b", "d,c", "all"]],
    ["one that is gone is on neither", row("a", 5, "gone"), ["b", "c", "all"]]
  ] as const)("%s", (_what, thread, lists) => {
    expect(after(thread)).toEqual(lists);
  });
});
