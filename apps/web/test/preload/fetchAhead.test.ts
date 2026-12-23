import { describe, expect, it } from "vitest";

import { createFetchAhead } from "../../lib/preload/fetchAhead";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A browser that is asked for files of 10 bytes, and holds each until it is let come. */
function browser() {
  const asked: string[] = [];
  const held: ((bytes: number | null) => void)[] = [];
  const fetchFile = (path: string): Promise<number> => {
    asked.push(path);
    return new Promise((resolve, reject) => held.push((bytes) => (bytes === null ? reject(new Error("offline")) : resolve(bytes))));
  };
  const come = async (count = 1, bytes: number | null = 10): Promise<void> => {
    for (let nth = 0; nth < count; nth += 1) held.shift()?.(bytes);
    await settle();
  };
  return { asked, fetchFile, come };
}
const FILES = ["1", "2", "3", "4", "5", "6", "7"];

describe("files loaded ahead", () => {
  it("are asked for in their order, three at a time", async () => {
    const { asked, fetchFile, come } = browser();
    createFetchAhead(fetchFile, 1_000).start(FILES);
    expect(asked).toEqual(["1", "2", "3"]);
    await come();
    expect(asked).toEqual(["1", "2", "3", "4"]);
    await come(6);
    expect(asked).toEqual(FILES);
  });

  it("end when as much has come as may, in all the visits to the lobby together", async () => {
    const { asked, fetchFile, come } = browser();
    const ahead = createFetchAhead(fetchFile, 40);
    ahead.start(FILES);
    await come(7);
    await come(7);
    expect(asked).toEqual(["1", "2", "3", "4", "5", "6"]);
    ahead.start(FILES);
    expect(asked).toHaveLength(6);
  });

  it("wait while a game goes on, and go on after it from where they were", async () => {
    const { asked, fetchFile, come } = browser();
    const ahead = createFetchAhead(fetchFile, 1_000);
    const stop = ahead.start(FILES);
    stop();
    await come(3);
    expect(asked).toEqual(["1", "2", "3"]);
    ahead.start(FILES);
    expect(asked).toEqual(["1", "2", "3", "4", "5", "6"]);
  });

  it("do not end with one that does not come", async () => {
    const { asked, fetchFile, come } = browser();
    createFetchAhead(fetchFile, 1_000).start(FILES);
    await come(3, null);
    expect(asked).toEqual(["1", "2", "3", "4", "5", "6"]);
  });
});
