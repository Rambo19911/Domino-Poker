import { league, type ServerEvent } from "@domino-poker/shared";
import { expect, vi } from "vitest";

import { LobbyChat } from "../../src/chat/LobbyChat.js";
import { DisplayIdRegistry } from "../../src/identity/DisplayIdRegistry.js";
import { LeagueGateway } from "../../src/league/leagueGateway.js";
import type { LeagueTableOutcome, LeagueTableView } from "../../src/league/LeagueTable.js";
import type { GatewayConnection } from "../../src/net/GatewayConnection.js";
import type { GatewayExtension } from "../../src/net/GatewayExtension.js";
import { CoreMessageRouter } from "../../src/net/messageRouter.js";
import { WebSocketGateway, type MessageBudget } from "../../src/net/WebSocketGateway.js";
import { RoomManager } from "../../src/rooms/RoomManager.js";
import { FakeClock } from "../cup/fakeClock.js";
import { publicKeyOf } from "../cup/keys.js";
import { on } from "./leagueWorld.js";
import { ServiceWorld, StoreInMemory } from "./serviceWorld.js";
import { actFor, isPersonsTurn, type PersonsAction } from "./tableWorld.js";

export type LeagueFrame = league.ServerMessage;
export type TableFrame = Extract<LeagueFrame, { type: "LEAGUE_TABLE" }>;
export type ErrorFrame = Extract<LeagueFrame, { type: "LEAGUE_ERROR" }>;

/**
 * The games' gateway with the league on it, as `index.ts` puts them together. A token is the account's id and name.
 * `messageBudget`: for a page that plays faster than anybody can; what is beyond it is dropped without an answer.
 */
export function gatewayWith(extension: GatewayExtension, clock: () => number, messageBudget?: MessageBudget): WebSocketGateway {
  const displayIds = new DisplayIdRegistry();
  const router = new CoreMessageRouter({ rooms: new RoomManager({ clock, displayIds }), chat: new LobbyChat({ clock }) });
  const gateway = new WebSocketGateway({
    clock,
    displayIds,
    router,
    ...(messageBudget === undefined ? {} : { messageBudget }),
    resolveAuth: async (token) => ({ userId: token, publicKey: publicKeyOf(token), username: `Name of ${token}`, avatar: "avatar-01", title: "student" })
  });
  gateway.attach(extension);
  return gateway;
}

/** What a page says and hears, whatever carries it. */
export class LeaguePage {
  /** Every frame as it was sent. */
  readonly heard: string[] = [];
  private readonly ofLeague: LeagueFrame[] = [];
  /** How many of `heard` are looked at. */
  private read = 0;
  private requests = 0;

  constructor(private readonly write: (text: string) => void) {}

  hear(text: string): void {
    this.heard.push(text);
  }

  say(message: object): void {
    this.write(JSON.stringify(message));
  }

  hello(account: string | undefined, client: string, capabilities: readonly string[] = ["cup1", league.LEAGUE_CAPABILITY]): void {
    this.say({ type: "HELLO", protocolVersion: "1", clientBuild: "t", clientId: client, capabilities, ...(account === undefined ? {} : { authToken: account }) });
  }

  /** Gives the id of the request. */
  open(): string {
    const requestId = `open-${(this.requests += 1)}`;
    this.say({ type: "LEAGUE_OPEN", requestId });
    return requestId;
  }

  /** Every frame of the league. None may carry what the protocol does not name. */
  frames(): readonly LeagueFrame[] {
    for (const text of this.heard.slice(this.read)) {
      const frame = JSON.parse(text) as { readonly type: string };
      this.read += 1;
      if (!frame.type.startsWith("LEAGUE")) continue;
      const message = league.serverMessageSchema.parse(frame);
      expect(message).toEqual(frame);
      this.ofLeague.push(message);
    }
    return [...this.ofLeague];
  }

  /** What every device of the account is told. */
  news(): readonly LeagueFrame[] {
    return this.frames().filter(({ type }) => type !== "LEAGUE_ERROR");
  }

  last(): LeagueFrame | undefined {
    return this.frames().at(-1);
  }

  tables(): readonly TableFrame[] {
    return this.frames().filter((frame) => frame.type === "LEAGUE_TABLE");
  }

  errors(): readonly ErrorFrame[] {
    return this.frames().filter((frame) => frame.type === "LEAGUE_ERROR");
  }

  view(): LeagueTableView {
    return this.tables().at(-1)!.view;
  }

  /** Sends a bid or a move for the turn that is seen, or another. */
  act(action: PersonsAction, turnId = this.view().turnId!): string {
    const requestId = `act-${(this.requests += 1)}`;
    if (action.type === "bid") this.say({ type: "LEAGUE_BID", requestId, turnId, bid: action.bid });
    else if (action.type === "move") this.say({ type: "LEAGUE_MOVE", requestId, turnId, move: { tile: action.tile, declaredNumber: action.declaredNumber } });
    else if (action.type === "eye") this.say({ type: "LEAGUE_OPEN_EYE", requestId, turnId, seat: action.seat, back: action.back });
    else this.say({ type: "LEAGUE_HINT", requestId, turnId });
    return requestId;
  }

  /** The person's bid or move, by the rules. `settled` waits until the answer is there. */
  takeTurn(settled: (hasAnswer: () => boolean) => Promise<void>): Promise<LeagueTableOutcome> {
    return actFor(this.view(), async (action) => {
      const before = this.frames().length;
      this.act(action);
      await settled(() => this.frames().length > before);
      const answer = this.frames()[before]!;
      return answer.type === "LEAGUE_ERROR" ? { ok: false, reason: "refused", code: answer.code } : { ok: true };
    });
  }
}

/** A page on a connection in memory. */
class Device extends LeaguePage implements GatewayConnection {
  closedWith: number | undefined;
  /** Bytes that wait because the page does not read. */
  unread = 0;

  constructor(
    readonly id: string,
    private readonly gateway: WebSocketGateway
  ) {
    super((text) => gateway.message(this, text));
  }

  send(event: ServerEvent): void {
    this.hear(JSON.stringify(event));
  }

  sendSerialized(payload: string): void {
    this.hear(payload);
  }

  bufferedAmount(): number {
    return this.unread;
  }

  close(code?: number): void {
    this.closedWith = code;
  }

  /** The person closes the page. */
  gone(): void {
    this.gateway.close(this);
  }
}

/** The league of one server behind the games' gateway, on a clock the test moves. */
export class NetWorld {
  readonly logs: string[] = [];
  readonly server: ServiceWorld;
  readonly gateway: WebSocketGateway;
  readonly extension: LeagueGateway;
  private devices = 0;

  constructor(
    readonly store = new StoreInMemory(),
    readonly clock = new FakeClock(on(0))
  ) {
    this.server = new ServiceWorld(store, clock, (userId, standing) => extension.tell(userId, standing));
    const extension: LeagueGateway = new LeagueGateway({ service: this.server.service, clock: clock.now, log: (line) => this.logs.push(line) });
    this.extension = extension;
    this.gateway = gatewayWith(extension, clock.now);
  }

  /** A page that has said HELLO, on a device of its own. */
  async page(account: string | undefined, capabilities?: readonly string[]): Promise<Device> {
    const id = `device-${(this.devices += 1)}`;
    const page = new Device(id, this.gateway);
    this.gateway.open(page);
    page.hello(account, id, capabilities);
    await vi.waitFor(() => expect(page.heard.join()).toContain("WELCOME"), { interval: 1 });
    return page;
  }

  /** A page at the table of its account. */
  async seated(account: string): Promise<Device> {
    const page = await this.page(account);
    page.open();
    await this.server.quiet();
    return page;
  }

  /** The page plays until `done`, or until its game is over. */
  async play(page: Device, done: (view: LeagueTableView) => boolean = () => false): Promise<void> {
    while (page.last()!.type !== "LEAGUE_OVER" && !done(page.view())) {
      if (isPersonsTurn(page.view())) await page.takeTurn(() => this.server.quiet());
      else await this.server.tick();
    }
  }
}
