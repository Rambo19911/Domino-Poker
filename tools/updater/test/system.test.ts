import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, expect, it } from "vitest";

import { request } from "../src/system.ts";

const server = createServer((incoming, response) => {
  if (incoming.url === "/slow") {
    return;
  }
  response.writeHead(incoming.url === "/away" ? 307 : 503, { location: "/elsewhere" }).end("body");
});
const listen = () =>
  new Promise<string>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`))
  );

afterEach(() => {
  server.closeAllConnections();
  server.close();
});

// The difference decides whether a server counts as "does not run": a 503 or a hang is not that.
it("tells an answer, silence and a refused connection apart", async () => {
  const address = await listen();
  expect(await request(`${address}/health`, 1000)).toEqual({ status: 503, body: "body" });
  expect(await request(`${address}/away`, 1000)).toEqual({ status: 307, body: "body" });
  expect(await request(`${address}/slow`, 50)).toBe("silent");
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  expect(await request(`${address}/health`, 1000)).toBe("refused");
});
