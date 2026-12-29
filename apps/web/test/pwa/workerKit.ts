import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

/** The service worker in a browser and on a network that a test plays: with files that a release changes, and with what the browser keeps from one worker to the next. */

const source = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
export const ORIGIN = "https://game.example";
const RUNNING = /const CACHE = "domino-poker-v([\d.]+)";/u;

interface FileOnServer {
  readonly bytes: Uint8Array<ArrayBuffer>;
  /** When it was put there. */
  readonly time: number;
}
interface Asked {
  readonly path: string;
  readonly status: number;
  /** How much of a file came over the wire. */
  readonly bytes: number;
}

/** `fill`: what it is, over and over. */
export const file = (length: number, fill = 1): Uint8Array<ArrayBuffer> => new Uint8Array(length).fill(fill);

/** What a file is, in a few words: a test that compares a million bytes takes minutes to say how they differ. */
export interface Given {
  readonly length: number;
  readonly fill: number | undefined;
}
const given = (bytes: Uint8Array): Given => ({ length: bytes.length, fill: bytes[0] });

/** The web server, as Next's is: the tag of a file is its length and its time, and a release gives all files a new time. */
export class Site {
  readonly files = new Map<string, FileOnServer>();
  readonly asked: Asked[] = [];
  /** What becomes of the next answers: the line breaks in the middle, there is none, a proxy's error, another site's file. */
  fate: "cut" | "away" | "opaque" | number | null = null;
  private time = 1;
  /** The errors that the browser's own cache still has: whoever takes what is there, however old it is, gets them again. */
  private readonly errors = new Map<string, number>();

  put(path: string, bytes: Uint8Array<ArrayBuffer>): void {
    this.files.set(path, { bytes, time: this.time });
  }

  release(): void {
    this.time += 1;
    for (const [path, { bytes }] of this.files) this.put(path, bytes);
  }

  readonly answer = async (asked: Request | string, init?: RequestInit): Promise<Response> => {
    const request = new Request(asked, init);
    const path = new URL(request.url).pathname;
    const told = (body: Uint8Array<ArrayBuffer> | null, status: number, headers: Record<string, string> = {}): Response => {
      this.asked.push({ path, status, bytes: body?.length ?? 0 });
      return new Response(body, { status, headers });
    };
    if (this.fate === "away") throw new TypeError("no network");
    if (this.fate === "opaque") return Response.error();
    if (request.cache === "force-cache" && this.errors.has(path)) return new Response(null, { status: this.errors.get(path)! });
    this.errors.delete(path);
    if (typeof this.fate === "number") {
      this.errors.set(path, this.fate);
      return told(null, this.fate);
    }
    const found = this.files.get(path);
    if (found === undefined) return told(null, 404);
    const { bytes, time } = found;
    if (this.fate === "cut") return new Response(cutOff(bytes), { headers: { "content-type": "image/avif", "content-length": String(bytes.length) } });
    const headers = { "content-type": "image/avif", "content-length": String(bytes.length), etag: `W/"${bytes.length}-${time}"` };
    // Asked for past its cache, a browser says that it wants all of it, unless the worker says otherwise.
    const wantsAll = request.cache === "no-store" && !request.headers.has("cache-control");
    if (!wantsAll && request.headers.get("if-none-match") === headers.etag) return told(null, 304, { etag: headers.etag });
    const range = /^bytes=(\d*)-(\d+)$/u.exec(request.headers.get("range") ?? "");
    if (range === null) return told(bytes, 200, headers);
    const from = range[1] === "" ? bytes.length - Number(range[2]) : Number(range[1]);
    // More of its end than it is long: Next's server refuses that.
    if (from < 0) return told(null, 416, { "content-range": `bytes */${bytes.length}` });
    const part = bytes.slice(from, range[1] === "" ? undefined : Number(range[2]) + 1);
    return told(part, 206, { ...headers, "content-length": String(part.length), "content-range": `bytes ${from}-${from + part.length - 1}/${bytes.length}` });
  };

  /** What has come of the files since the last time this was asked. */
  since(): readonly Asked[] {
    return this.asked.splice(0);
  }
}

/** Half of it comes, and then the line is gone. */
const cutOff = (bytes: Uint8Array<ArrayBuffer>): ReadableStream<Uint8Array> => {
  let hasBegun = false;
  return new ReadableStream({
    pull(stream) {
      if (hasBegun) return stream.error(new TypeError("the line is cut"));
      hasBegun = true;
      stream.enqueue(bytes.slice(0, bytes.length / 2));
    }
  });
};

interface Kept {
  readonly request: Request;
  readonly body: ArrayBuffer;
  readonly headers: Headers;
}

/** One of the browser's caches: in the order in which things were put in. */
class FakeCache {
  readonly kept = new Map<string, Kept>();

  readonly put = async (asked: Request | string, response: Response): Promise<void> => {
    if (response.status === 206) throw new TypeError("a part is not kept");
    const request = new Request(asked);
    const body = await response.arrayBuffer();
    this.kept.delete(request.url);
    this.kept.set(request.url, { request, body, headers: response.headers });
  };
  readonly addAll = async (): Promise<void> => undefined;
  readonly match = async (asked: Request | string): Promise<Response | undefined> => {
    const found = this.kept.get(new Request(asked).url);
    return found && new Response(found.body, { headers: found.headers });
  };
  readonly keys = async (): Promise<readonly Request[]> => [...this.kept.values()].map(({ request }) => request);
  readonly delete = async (asked: Request | string): Promise<boolean> => this.kept.delete(new Request(asked).url);
}

/** All the caches of one browser. */
export class Caches {
  readonly all = new Map<string, FakeCache>();

  readonly open = async (name: string): Promise<FakeCache> => {
    const cache = this.all.get(name) ?? new FakeCache();
    this.all.set(name, cache);
    return cache;
  };
  readonly keys = async (): Promise<readonly string[]> => [...this.all.keys()];
  readonly delete = async (name: string): Promise<boolean> => this.all.delete(name);
  readonly match = async (request: Request | string): Promise<Response | undefined> => {
    for (const cache of this.all.values()) {
      const found = await cache.match(request);
      if (found !== undefined) return found;
    }
    return undefined;
  };

  /** The paths in a cache, those that were put in first at the front. */
  paths(name: string): readonly string[] {
    return [...(this.all.get(name)?.kept.keys() ?? [])].map((url) => new URL(url).pathname);
  }
}

/** The worker of a release: `version` stands in its file as `deploy.sh` writes it there. */
export async function startWorker(version: string, caches: Caches, site: Site) {
  const handlers = new Map<string, (event: unknown) => void>();
  const self = {
    location: new URL(ORIGIN),
    addEventListener: (type: string, run: (event: unknown) => void) => handlers.set(type, run),
    skipWaiting: async () => undefined,
    clients: { claim: async () => undefined }
  };
  if (!RUNNING.test(source)) throw new Error("sw.js does not name its version as deploy.sh writes it");
  runInNewContext(source.replace(RUNNING, `const CACHE = "domino-poker-v${version}";`), { self, caches, fetch: site.answer, URL, Promise, Response, Request, Uint8Array, console: { warn: () => undefined } });

  /** Tells it of something, and waits for all it does then. */
  const tell = async (type: string, more: object = {}): Promise<Response | null> => {
    const works: Promise<unknown>[] = [];
    let answer: Promise<Response> | null = null;
    handlers.get(type)!({ ...more, waitUntil: (work: Promise<unknown>) => works.push(work), respondWith: (response: Promise<Response>) => void (answer = response) });
    const response = answer === null ? null : await (answer as Promise<Response>);
    for (let done = 0; done < works.length; done += 1) await works[done];
    return response;
  };
  await tell("install");
  await tell("activate");
  /** What the page is given, as `file` makes it; `null`: the worker leaves it to the browser. */
  return async (path: string, init: RequestInit = {}): Promise<Given | null> => {
    const response = await tell("fetch", { request: new Request(`${ORIGIN}${path}`, init) });
    return response && given(new Uint8Array(await response.arrayBuffer()));
  };
}
