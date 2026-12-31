import { randomUUID } from "node:crypto";

import { league, PROTOCOL_VERSION } from "@domino-poker/shared";
import type { WebSocket } from "ws";

import { playsOf, type Play } from "../../../../tools/load-test/src/plays.js";
import type { Account, Server } from "../wayback/server.js";

/** A page that plays the league's game of the day by itself, over the socket of a server that runs. */

export type LeagueView = Extract<league.ServerMessage, { type: "LEAGUE_TABLE" }>["view"];

export interface DayAtTheTable {
  /** Of today, once it is over; `undefined` when the page was closed before. */
  readonly points: number | undefined;
  /** The game as it was seen first, and last. */
  readonly first: LeagueView;
  readonly last: LeagueView;
  /** Every frame as it was sent. */
  readonly heard: readonly string[];
}

/** What a page of the league hears that the game does not take. The next play of the list is then tried. */
const REFUSED = "refused";
/** Between two questions whether the week before is counted by now. */
const ASKS_AGAIN_MS = 50;

export interface HowToPlay {
  /** What is bid in every round. */
  readonly bid?: number;
  /** The page is closed as soon as it sees this. */
  readonly until?: (view: LeagueView) => boolean;
}

/** The middle of a game. */
export const HALF = (view: LeagueView): boolean => view.currentRound === 4 && view.completedTricks.length === 3;

/** By what a game is known that goes on. Not all of the view: a bot may have played one tile more before the server heard that the page was closed. */
export const sameGame = ({ currentRound, hand, players, completedTricks }: LeagueView): object => ({
  currentRound,
  hand,
  completedTricks,
  players: players.map(({ bid, tricksWon, totalScore }) => ({ bid, tricksWon, totalScore }))
});

/** The account opens the game of today, plays, and closes the page. */
export async function playToday(server: Server, who: Account, { bid = 2, until = () => false }: HowToPlay = {}): Promise<DayAtTheTable> {
  const line = await server.line("/ws");
  try {
    return await atTheTable(line, who, bid, until);
  } finally {
    line.close();
  }
}

function atTheTable(line: WebSocket, who: Account, bid: number, until: (view: LeagueView) => boolean): Promise<DayAtTheTable> {
  const heard: string[] = [];
  const views: LeagueView[] = [];
  let today = "";
  let turn = "";
  let plays: readonly Play[] = [];
  const say = (message: object): void => line.send(JSON.stringify({ requestId: randomUUID(), ...message }));
  const open = (): void => say({ type: "LEAGUE_OPEN" });
  const playNext = (): void => {
    const [play, ...others] = plays;
    if (play === undefined) throw new Error(`${who.name} finds nothing to play`);
    plays = others;
    if ("bid" in play) say({ type: "LEAGUE_BID", turnId: turn, bid });
    else say({ type: "LEAGUE_MOVE", turnId: turn, move: play.move });
  };

  return new Promise((resolve, reject) => {
    const end = (points?: number): void => resolve({ points, first: views[0]!, last: views.at(-1)!, heard });
    const hear = (frame: league.ServerMessage | { readonly type: "WELCOME" }): void => {
      if (frame.type === "WELCOME") return open();
      if (frame.type === "LEAGUE_TABLE") {
        const { day, view } = frame;
        today = day;
        views.push(view);
        if (until(view)) return end();
        const next = playsOf(view);
        if (next.length === 0 || turn === view.turnId) return;
        turn = view.turnId!;
        plays = next;
        return playNext();
      }
      if (frame.type === "LEAGUE_OVER") {
        // That of yesterday is told once more when its club bot has played, and that may be now.
        if (frame.day === today) end(frame.points);
        return;
      }
      if (frame.type !== "LEAGUE_ERROR") return;
      if (frame.code === REFUSED) return playNext();
      if (frame.code === "counting") return void setTimeout(open, ASKS_AGAIN_MS);
      // The day is over, and that is told next.
      if (frame.code !== "closed") throw new Error(`${who.name} is told ${frame.code}`);
    };
    line.on("message", (data) => {
      const text = String(data);
      heard.push(text);
      try {
        hear(JSON.parse(text) as league.ServerMessage);
      } catch (error) {
        reject(error as Error);
      }
    });
    line.on("close", () => reject(new Error(`the connection of ${who.name} was closed`)));
    say({ type: "HELLO", protocolVersion: PROTOCOL_VERSION, clientBuild: "league", clientId: randomUUID(), capabilities: [league.LEAGUE_CAPABILITY], authToken: who.token });
  });
}
