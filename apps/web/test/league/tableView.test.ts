import { botLoadout, type PublicLoadout } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { NO_GAME, reduceLeague, type LeagueState } from "../../lib/league/gameState";
import { leagueOpening, leagueTable, personOf } from "../../lib/league/tableView";
import { keyOf } from "../publicKey";
import { SERVER_NOON, tableFrame, view, type View } from "./leagueServer";

const LOOK: PublicLoadout = { back: "back.obsidian-hex", entrance: "reward.entrance.grand" };
const USER = { id: "u", publicKey: keyOf("u"), username: "Marta", avatar: "avatar-03", avatarVersion: 2 };
const me = personOf({ user: USER, stats: { wins: 0, losses: 0, gamesPlayed: 0 }, rankBadge: "gold" as never }, LOOK);

const at = (more: Partial<View> = {}): LeagueState => reduceLeague({ ...NO_GAME, link: "open" }, { type: "told", message: tableFrame(more), now: SERVER_NOON });
const heldAt = (more: Partial<View> = {}) => at(more).table!;

describe("who sits at the league's table", () => {
  it("is the player as a room has them, and three bots that wear what a room's bots wear", () => {
    const [own, ...bots] = leagueTable(at(), me)!.seats;
    expect(own).toMatchObject({ gameSeatIndex: 0, isViewer: true, isAI: false, isHost: false, displayId: "Marta", avatar: "avatar-03", publicKey: keyOf("u"), title: "mushroom", rankBadge: "gold", loadout: LOOK });
    expect(bots.map(({ loadout }) => loadout)).toEqual([1, 2, 3].map((seat) => botLoadout(view().gameId, seat, "middle")));
    expect(bots.map(({ isAI, displayId, isHost }) => [isAI, displayId, isHost])).toEqual(Array(3).fill([true, undefined, false]));
  });

  it("has the picture the player has sent in by an address that tells its versions apart", () => {
    const avatar = (user: object | null) => personOf({ user: user as never, stats: null, rankBadge: null }, {}).avatar;
    expect(avatar({ ...USER, avatar: "custom" })).toBe(`custom:${keyOf("u")}:2`);
    expect(avatar({ ...USER, avatar: "custom", avatarVersion: undefined })).toBe(`custom:${keyOf("u")}:`);
    expect(avatar(null)).toBeUndefined();
  });
});

describe("a turn at the league's table", () => {
  it("is offered only while something can go for it", () => {
    const asked = at();
    const actionIn = (state: LeagueState) => leagueTable(state, me)!.turnAction;
    expect(actionIn(asked)).toBe("bid");
    expect(actionIn(reduceLeague(asked, { type: "moved", requestId: "r", turnId: "turn-1" }))).toBe("none");
    expect(actionIn(reduceLeague(asked, { type: "link", link: "lost" }))).toBe("none");
    expect(actionIn(reduceLeague(asked, { type: "dayPassed" }))).toBe("none");
    expect(leagueTable(NO_GAME, me)).toBeNull();
  });

  it("has no clock and no count to a start", () => {
    expect(leagueTable(at(), me)).toMatchObject({ deadlineAt: undefined, preGameStartsAt: undefined, pot: 0 });
  });
});

describe("the player's entrance to the league's table", () => {
  it("is while the first round is bid for, and on a phone gives way to their turn", () => {
    expect(leagueOpening(heldAt(), me, false)).toEqual({ table: heldAt().day, countdown: null, comers: [{ seat: 0, who: "Marta", isOwn: true, look: LOOK }] });
    expect(leagueOpening(heldAt(), me, true)).toBeNull();
    expect(leagueOpening(heldAt({ currentPlayerIndex: 2 }), me, true)).not.toBeNull();
    expect(leagueOpening(heldAt({ phase: "playing" }), me, false)).toBeNull();
    expect(leagueOpening(heldAt({ currentRound: 2 }), me, false)).toBeNull();
    expect(leagueOpening(heldAt(), { ...me, loadout: {} }, false)?.comers).toEqual([]);
  });
});
