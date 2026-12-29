import type { KeptChat, social } from "@domino-poker/shared";

import { Kept } from "../social/Kept";
import { withLine } from "../social/withLine";
import { mine } from "./mine";
import { endIn, type RequestEnd } from "./requests";
import { fetchTeamChat, readTeamChat, sayInTeam, translateTeamLine, type Refused } from "./teamsApi";

export interface ChatNow {
  /** All that is kept, the oldest first; `null`: not known yet. */
  readonly lines: readonly social.TeamLine[] | null;
  /** How the requests ended that wait no more, by their ids. */
  readonly ends: ReadonlyMap<string, RequestEnd>;
  /** Up to which line the player had read as the server was asked. */
  readonly readSeq: number;
  /** The last question was not answered. What is known stays. */
  readonly hasFailed: boolean;
}

const NOTHING: ChatNow = { lines: null, ends: new Map(), readSeq: 0, hasFailed: false };

type Asked = KeptChat["requests"][number];

/** `null`: it still waits. */
function endOf({ state, granted, answer }: Asked): RequestEnd | null {
  switch (state) {
    case "open":
      return null;
    case "approved":
      return { state, granted: granted! };
    case "declined":
      return { state, answer };
    default:
      return { state };
  }
}

const isSame = (one: social.TeamLine | undefined, other: social.TeamLine): one is social.TeamLine => JSON.stringify(one) === JSON.stringify(other);

/** What is known, after the server was asked again. Lines that have come since are newer than its answer, and what has ended does not begin again. */
export function withAnswer(now: ChatNow, { lines, requests, readSeq }: KeptChat): ChatNow {
  const known = new Map(now.lines?.map((line) => [line.seq, line]));
  const last = lines.at(-1)?.seq ?? 0;
  const ends = requests.flatMap((request) => {
    const end = endOf(request);
    return end === null ? [] : [[request.requestId, end] as const];
  });
  return {
    lines: [...lines.map((line) => (isSame(known.get(line.seq), line) ? known.get(line.seq)! : line)), ...(now.lines ?? []).filter(({ seq }) => seq > last)],
    ends: new Map([...ends, ...now.ends]),
    readSeq,
    hasFailed: false
  };
}

/** The chat of one team, for as long as its page is open: what the server has kept, what the social line tells after that, and what the player writes. */
export class ChatOfTeam extends Kept<ChatNow> {
  private questions = 0;
  private answered = 0;
  /** The last line the player has seen. */
  private seen = 0;

  constructor(private readonly teamId: string) {
    super(NOTHING);
  }

  /** Asks for all of it. What is known stays meanwhile. */
  async ask(): Promise<void> {
    const nth = ++this.questions;
    const answer = await fetchTeamChat(this.token);
    if (nth < this.answered) return;
    if (answer === null) return this.become({ ...this.get(), hasFailed: true });
    this.answered = nth;
    // The player has come into another team meanwhile.
    if (answer.teamId !== this.teamId) return;
    this.become(withAnswer(this.get(), answer));
    // It was seen while there was no connection, or the server has not heard of it yet.
    if (answer.readSeq < this.seen) this.read(this.seen);
  }

  hear(message: social.ServerMessage): void {
    const told = endIn(message);
    if (told !== null) this.end(told.requestId, told.end);
    if (message.type === "SOCIAL_TEAM_LINE") this.add(message.line);
    // The line has opened again: what was said meanwhile was missed.
    if (message.type === "SOCIAL_STATE") void this.ask();
  }

  /** A request waits no more. */
  end(requestId: string, end: RequestEnd): void {
    const now = this.get();
    this.become({ ...now, ends: new Map(now.ends).set(requestId, end) });
  }

  /** `null`: it was said. `id`: of this wish to say it. */
  async say(text: string, id: string): Promise<Refused | null> {
    const outcome = await sayInTeam(this.token, { teamId: this.teamId, pressId: id, text });
    if (!outcome.ok) return outcome.refused;
    this.add(outcome.said.line);
    return null;
  }

  /** The player has seen all up to this line. */
  read(seq: number): void {
    this.seen = Math.max(this.seen, seq);
    void readTeamChat(this.token, { teamId: this.teamId, seq: this.seen });
  }

  translate(seq: number, targetLanguage: string): Promise<string | null> {
    return translateTeamLine(this.token, { teamId: this.teamId, seq, targetLanguage });
  }

  private add(line: social.TeamLine): void {
    const now = this.get();
    const lines = now.lines === null ? null : withLine(now.lines, line);
    if (lines === null) void this.ask();
    else if (lines !== now.lines) this.become({ ...now, lines });
  }

  /** That of whoever the team on the screen was told to. */
  private get token(): string {
    return mine.get()?.token ?? "";
  }
}
