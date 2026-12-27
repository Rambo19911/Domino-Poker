import { vi } from "vitest";

/** The server as far as `GET /switches` goes: every question the page has asked, answered when the test says so. */
export class SwitchesServer {
  private readonly questions: { readonly init: RequestInit | undefined; readonly answer: (response: Response) => void; readonly fail: (error: Error) => void }[] = [];

  /** In the place of the browser's `fetch`. What is asked at another address is never answered. */
  static stub(): SwitchesServer {
    const server = new SwitchesServer();
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (!url.endsWith("/switches")) return new Promise(() => undefined);
      return new Promise<Response>((answer, fail) => {
        server.questions.push({ init, answer, fail });
        init?.signal?.addEventListener("abort", () => fail(new DOMException("signal timed out", "TimeoutError")));
      });
    });
    return server;
  }

  get asked(): number {
    return this.questions.length;
  }

  /** Where the browser may take the answer from. */
  cacheOf(nth: number): RequestCache | undefined {
    return this.question(nth).init?.cache;
  }

  /** Answers the `nth` question, the first one is 1. */
  answer(nth: number, body: unknown, status = 200): void {
    this.question(nth).answer(typeof body === "string" ? new Response(body, { status }) : Response.json(body, { status }));
  }

  off(nth: number, ...parts: readonly string[]): void {
    this.answer(nth, { off: parts });
  }

  /** The `nth` question finds no server. */
  fail(nth: number): void {
    this.question(nth).fail(new TypeError("Failed to fetch"));
  }

  private question(nth: number): (typeof this.questions)[number] {
    const question = this.questions[nth - 1];
    if (question === undefined) throw new Error(`the page has asked ${this.asked} times, not ${nth}`);
    return question;
  }
}
