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
const FILES = Array.from({ length: 20 }, (_, nth) => `/${nth + 1}`);
const upTo = (count: number): string[] => FILES.slice(0, count);

describe("files loaded ahead", () => {
  it("are asked for in their order, six at a time", async () => {
    const { asked, fetchFile, come } = browser();
    createFetchAhead(fetchFile, 1_000).start(FILES);
    expect(asked).toEqual(upTo(6));
    await come();
    expect(asked).toEqual(upTo(7));
    for (let round = 0; round < 4; round += 1) await come(6);
    expect(asked).toEqual(FILES);
  });

  it("end when as much has come as may, in all the visits to the lobby together", async () => {
    const { asked, fetchFile, come } = browser();
    const ahead = createFetchAhead(fetchFile, 70);
    ahead.start(FILES);
    for (let round = 0; round < 4; round += 1) await come(6);
    expect(asked).toEqual(upTo(12));
    ahead.start(FILES);
    expect(asked).toHaveLength(12);
  });

  it("wait while a game goes on, and go on after it from where they were", async () => {
    const { asked, fetchFile, come } = browser();
    const ahead = createFetchAhead(fetchFile, 1_000);
    const stop = ahead.start(FILES);
    stop();
    await come(6);
    expect(asked).toEqual(upTo(6));
    ahead.start(FILES);
    expect(asked).toEqual(upTo(12));
  });

  it("do not end with one that does not come", async () => {
    const { asked, fetchFile, come } = browser();
    createFetchAhead(fetchFile, 1_000).start(FILES);
    await come(6, null);
    expect(asked).toEqual(upTo(12));
  });
});
