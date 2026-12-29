import type { KeptChat, OwnProfile, Parcel } from "@domino-poker/shared";
import { expect } from "vitest";

import { open, waiting } from "../friends.js";
import type { Account, Server } from "../server.js";
import { story } from "../story.js";
import { chatOf, foundTeam, newPress, press, type Team } from "../teams.js";

/** The one thing of a team that comes in a box. */
const TROPHY = "trophy.team-founder";
const boxFor = async (server: Server, who: Account): Promise<readonly Parcel[]> => (await waiting(server, who)).filter(({ item }) => item === TROPHY);

interface Said {
  readonly line: { readonly seq: number };
  readonly isNew: boolean;
}
const say = (server: Server, who: Account, team: Team, message: object): Promise<Said> => press<Said>(server, who, team, "chat", message);

/** Each line as it is read: its number, what it is, what was said, and who it names. */
const read = ({ lines }: KeptChat): readonly (readonly unknown[])[] =>
  lines.map((line) => [line.seq, line.kind, "text" in line ? line.text : null, ("author" in line ? line.author : "player" in line ? line.player : null)?.name]);

export default story("the chat of a team, and the box for founding one", async function* (live, rows) {
  const [ann, fay] = [await live.register("ann"), await live.register("fay")];

  const next = yield;
  const ben = await next.register("ben");
  const team = await foundTeam(next, rows, ["Loud Table", "LOUD"], ann, [ben]);
  await foundTeam(next, rows, ["Quiet Table", "HUSH"], fay);
  const hello = { ...newPress(), text: "Hello at the table" };
  await say(next, ann, team, hello);
  const answer = await say(next, ben, team, { ...newPress(), text: "Hello, and good luck" });
  await press(next, ben, team, "chat/read", { seq: answer.line.seq });
  await say(next, ann, team, { ...newPress(), text: "Who plays tonight?" });
  const bens = await chatOf(next, ben);
  expect(read(bens)).toEqual([
    [1, "created", null, ann.name],
    [2, "joined", null, ben.name],
    [3, "text", "Hello at the table", ann.name],
    [4, "text", "Hello, and good luck", ben.name],
    [5, "text", "Who plays tonight?", ann.name]
  ]);
  // Both founders have earned the trophy. One opens the box and shows what was in it, that of the other waits.
  const [fays] = await boxFor(next, fay);
  await open(next, fay, fays);
  await next.ask(fay, "/profile/me", { publicStats: true, showcase: [TROPHY] }, "PUT");
  const anns = await boxFor(next, ann);
  expect(anns).toMatchObject([{ kind: "egg", coins: 0 }]);

  const liveAgain = yield;
  // They look what waits and at each other's cards, and one of them takes another name.
  for (const who of [ann, fay]) await waiting(liveAgain, who);
  const { player } = await liveAgain.ask<{ player: { u: string } }>(ben, `/friends/find?name=${fay.name}`);
  await liveAgain.ask(ben, `/profile/${player.u}`);
  const max = { ...ben, name: ben.name.replace("ben", "max") };
  await liveAgain.ask(ben, "/auth/me", { username: max.name, avatar: "avatar-01" }, "PATCH");

  const nextAgain = yield;
  const maxs = await chatOf(nextAgain, max);
  // What somebody says is said under the name they have now, and what happened to them under that of the day.
  expect(read(maxs), "the chat").toEqual(read(bens).map((line) => (line[1] === "text" && line[3] === ben.name ? [...line.slice(0, 3), max.name] : line)));
  expect(maxs.readSeq, "up to where it is read").toBe(answer.line.seq);
  expect(await say(nextAgain, ann, team, hello), "a message that is sent again").toMatchObject({ isNew: false, line: { seq: 3 } });
  expect(await say(nextAgain, max, team, { ...newPress(), text: "I do" })).toMatchObject({ isNew: true, line: { seq: 6 } });

  expect(await boxFor(nextAgain, fay), "the box that was opened").toEqual([]);
  expect((await nextAgain.ask<OwnProfile>(fay, "/profile/me")).showcase, "what fay shows").toEqual([TROPHY]);
  expect(await boxFor(nextAgain, ann), "the box that waits").toEqual(anns);
  await open(nextAgain, ann, anns[0]);
  expect(await boxFor(nextAgain, ann), "that box once it is opened").toEqual([]);
});
