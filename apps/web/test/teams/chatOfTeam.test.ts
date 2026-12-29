import type { social } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ChatOfTeam } from "../../lib/teams/chatOfTeam";
import { mine } from "../../lib/teams/mine";
import { asMember, NOW, person } from "./answers";
import { server, startServer } from "./server";

/** What a page knows of the chat, when answers and news cross on their way. What a reader sees of it is in `TeamChat.test.tsx`. */

const { teamId } = asMember();
const says = (seq: number, text = `words ${seq}`): social.TeamLine => ({ seq, at: NOW, kind: "text", author: person("Ann"), text });
const keeps = (...lines: readonly social.TeamLine[]): void => void (server.chat = { lines: [...lines], requests: [], readSeq: 0 });
const pass = (ms = 0): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);

beforeEach(async () => {
  vi.useFakeTimers({ now: NOW });
  vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => undefined });
  startServer();
  server.mine = asMember();
  await mine.ask("token of Ben");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function opened(...lines: readonly social.TeamLine[]): Promise<ChatOfTeam> {
  keeps(...lines);
  const chat = new ChatOfTeam(teamId);
  await chat.ask();
  return chat;
}

describe("the chat of a team, asked for again", () => {
  it("has the same objects for lines that have not changed, and another one for a line that has", async () => {
    const chat = await opened(says(1), says(2));
    const [first, second] = chat.get().lines!;
    keeps(says(1), { ...says(2), author: null } as social.TeamLine, says(3));
    await chat.ask();
    const now = chat.get().lines!;
    expect(now).toHaveLength(3);
    expect([now[0] === first, now[1] === second]).toEqual([true, false]);
    expect(now[1]).toMatchObject({ author: null });
  });

  it("does not go back to an answer that was late", async () => {
    const chat = await opened(says(1), says(2));
    server.waits = [50];
    const late = chat.ask();
    keeps(says(2), says(3));
    await chat.ask();
    await pass(50);
    await late;
    expect(chat.get().lines!.map(({ seq }) => seq)).toEqual([2, 3]);
  });

  it("takes a late answer when the newer question had none", async () => {
    keeps(says(1));
    const chat = new ChatOfTeam(teamId);
    server.waits = [50];
    const late = chat.ask();
    server.chat = null;
    await chat.ask();
    expect(chat.get()).toMatchObject({ lines: null, hasFailed: true });
    await pass(50);
    await late;
    expect(chat.get()).toMatchObject({ lines: [{ seq: 1 }], hasFailed: false });
  });

  it("does not take the chat of another team for its own", async () => {
    const chat = await opened(says(1));
    server.mine = asMember({ teamId: "another" });
    keeps(says(8, "not for them"));
    await chat.ask();
    expect(chat.get().lines).toEqual([says(1)]);
  });

  it("keeps what is known when there is no answer", async () => {
    const chat = await opened(says(1));
    server.chat = null;
    await chat.ask();
    expect(chat.get()).toMatchObject({ lines: [says(1)], hasFailed: true });
  });
});
