import { STARTING_COINS } from "@domino-poker/shared";
import { expect } from "vitest";

import { adminOf } from "../admin.js";
import { purse } from "../friends.js";
import type { Server } from "../server.js";
import { story } from "../story.js";
import { booksOf, chatOf, expectCoinsToAddUp, foundTeam, newPress, prepare, press, requestCoins, seenBy } from "../teams.js";

export default story(
  "Teams switched off, the live release back, and switched on again",
  async function* (live, rows) {
    const ann = await live.register("ann");

    const next = yield;
    const [ben, dan] = [await next.register("ben"), await next.register("dan")];
    await prepare(next, rows, ann, 25_000);
    const team = await foundTeam(next, rows, ["Dark Hall", "DARK"], ann, [ben]);
    await press(next, ann, team, "deposit", { ...newPress(), amount: 25_000 });
    await press(next, ann, team, "chat", { ...newPress(), text: "See you when the light is on" });
    const waits = await requestCoins(next, ben, team, 6_000);
    await press(next, dan, team, "apply");
    const all = async (server: Server) => ({ team: await seenBy(server, ann), books: await booksOf(server, ann), chat: await chatOf(server, ann), purse: await purse(server, ann) });
    const before = await all(next);
    expect(before).toMatchObject({ team: { bank: 25_000, members: [ann.name, ben.name], requests: [[ben.name, 6_000, "for a frame"]], applicants: [dan.name] }, purse: STARTING_COINS });
    const expectNoTeams = (server: Server) => expect(seenBy(server, ann)).rejects.toThrow('503 {"error":"switched_off"}');
    await (await adminOf(next, rows)).turn("teams", false);
    await expectNoTeams(next);

    const liveAgain = yield;
    expect(await purse(liveAgain, ann), "the purse of ann").toBe(STARTING_COINS);
    await liveAgain.ask(ben, "/switches");
    await (await adminOf(liveAgain, rows)).look("/admin/switches");

    const nextAgain = yield;
    await expectNoTeams(nextAgain);
    await (await adminOf(nextAgain, rows)).turn("teams", true);
    expect(await all(nextAgain), "all of the team").toEqual(before);
    await press(nextAgain, ann, team, "grant", { items: [{ requestId: waits, amount: 6_000 }] });
    expect(await purse(nextAgain, ben), "the purse of ben").toBe(STARTING_COINS + 6_000);
    await expectCoinsToAddUp(rows);
  },
  { leavesOff: true }
);
