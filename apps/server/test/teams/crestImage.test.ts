import { existsSync, readdirSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

import { CREST_PARTS, crestCode, crestFiles, parseCrest, PLAIN_CREST, type CrestDesign, type CrestSize } from "@domino-poker/shared";
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";

import { Crests, drawCrest, type CrestPictures } from "../../src/teams/crestImage.js";

const FOLDER = fileURLToPath(new URL("../../../web/public/assets/teams/crest/", import.meta.url));
const design = (code: string): CrestDesign => parseCrest(code)!;

/** Red, green, blue and cover of the point at x, y, in parts of the picture. */
async function pointOf(picture: Uint8Array, x: number, y: number): Promise<readonly number[]> {
  const { data, info } = await sharp(picture).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * 4;
  return [...data.subarray(at, at + 4)];
}

describe("the parts of the crest", () => {
  it("lie in the game, every one that can be chosen in both sizes, and none that nobody can choose", () => {
    const { shield: shields, pattern: patterns, figure: figures, frame: frames } = CREST_PARTS;
    const wanted = new Set<string>();
    const want = (choice: Partial<CrestDesign>) => {
      for (const small of [false, true]) {
        const { shield, pattern, figure, frame, laurel } = crestFiles({ ...design(PLAIN_CREST), ...choice }, small);
        for (const file of [shield.light, shield.gloss, pattern?.light, pattern?.gloss, figure, frame, laurel]) if (file) wanted.add(`${file}.webp`);
      }
    };
    for (const shield of shields) {
      for (const pattern of patterns) want({ shield, pattern });
      for (const frame of frames) want({ shield, frame });
    }
    for (const figure of figures) want({ figure });

    expect(wanted.size).toBe(234);
    expect([...wanted].filter((file) => !existsSync(`${FOLDER}${file}`))).toEqual([]);
    // From T51 on other things lie there.
    expect(readdirSync(FOLDER).filter((file) => /^T([0-4]\d|50)-/u.test(file) && !wanted.has(file))).toEqual([]);
  });
});

describe("the picture of a crest", { timeout: 60_000 }, () => {
  it("is a WebP in each width, clear round the shield, in the colours of the team", async () => {
    // The first colour left, the second right.
    const pictures = await drawCrest(design("1-2-19-7-3-1-v1"));
    for (const [size, picture] of Object.entries(pictures)) {
      expect(await sharp(picture).metadata()).toMatchObject({ format: "webp", width: Number(size), height: Number(size), hasAlpha: true });
      expect((await pointOf(picture, 0.01, 0.01))[3]).toBe(0);
      // Beside the star.
      const [left, right] = [await pointOf(picture, 0.28, 0.4), await pointOf(picture, 0.72, 0.4)] as const;
      expect([left[3], right[3]]).toEqual([255, 255]);
      expect([left[0]! > 1.5 * left[2]!, right[2]! > 1.5 * right[0]!]).toEqual([true, true]);
    }
  });

  it("is as fine as the parts are: made half as large and large again, it is another one", async () => {
    const { 1024: large } = await drawCrest(design("1-2-19-7-3-1-v1"));
    const half = await sharp(large).resize(512).png().toBuffer();
    const [fine, coarse] = await Promise.all([large, await sharp(half).resize(1024).png().toBuffer()].map((one) => sharp(one).ensureAlpha().raw().toBuffer()));
    const change = fine!.reduce((sum, part, n) => sum + Math.abs(part - coarse![n]!), 0) / fine!.length;
    // 4.2; put together from the small copies it would be 2.9.
    expect(change).toBeGreaterThan(3.5);
  });

  it("is the same every time", async () => {
    const [first, second] = [await drawCrest(design(PLAIN_CREST)), await drawCrest(design(PLAIN_CREST))];
    for (const size of [96, 256, 1024] as const) expect(Buffer.compare(Buffer.from(first[size]), Buffer.from(second[size]))).toBe(0);
  });

  it("is put together while the server goes on: its own thread is hardly busy", async () => {
    const before = performance.eventLoopUtilization();
    await drawCrest(design(crestCode({ shield: "round", pattern: "border", figure: "dragon", ground: "black", accent: "gold", frame: "laurel" })));
    // Some 0.05. Put together in this thread it would be 0.4 and more.
    expect(performance.eventLoopUtilization(before).utilization).toBeLessThan(0.25);
  });
});

describe("the crests the server keeps", () => {
  const [SILVER, LAUREL, GOLD] = ["3-7-12-4-11-2-v1", "2-8-3-7-4-6-v1", "2-8-3-7-4-1-v1"] as const;
  let kept: Map<string, CrestPictures>;
  /** The crests in the rows of teams. */
  let worn: Set<string>;
  /** What was begun and what was ended, in this order. */
  let steps: string[];
  let asked: number;
  let failures: unknown[];
  let isBroken: boolean;
  let crests: Crests;

  beforeEach(() => {
    [kept, worn, steps, asked, failures, isBroken] = [new Map(), new Set(), [], 0, [], false];
    crests = new Crests({
      store: {
        findTeamCrest: async (code, size, standsFor = code) => {
          asked += 1;
          return { bytes: kept.get(code)?.[size] ?? null, isWorn: worn.has(code) || worn.has(standsFor) };
        },
        keepTeamCrest: async (code, pictures) => void kept.set(code, pictures)
      },
      draw: async (wanted) => {
        const code = crestCode(wanted);
        steps.push(`draws ${code}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
        steps.push(`ends ${code}`);
        if (isBroken) throw new Error("no such file");
        return { 96: Uint8Array.of(96), 256: Uint8Array.of(0), 1024: Uint8Array.of(4) };
      },
      clock: () => 5,
      onFailure: (error) => failures.push(error)
    });
  });
  const find = (code: string, size: CrestSize = 96) => crests.find(code, size);

  it("of a team is there in all widths once it is prepared, and is drawn once, however often", async () => {
    worn.add(SILVER);
    expect(await find(SILVER)).toEqual({ bytes: null, isWorn: true });
    await crests.prepare(SILVER);
    expect([(await find(SILVER, 96))?.bytes, (await find(SILVER, 256))?.bytes, (await find(SILVER, 1024))?.bytes]).toEqual([Uint8Array.of(96), Uint8Array.of(0), Uint8Array.of(4)]);
    await crests.prepare(SILVER);
    expect(steps).toEqual([`draws ${SILVER}`, `ends ${SILVER}`]);
  });

  it("with a laurel is followed by the one that is shown for it where there is little room, and nobody waits for that", async () => {
    worn.add(LAUREL);
    expect(await find(GOLD)).toEqual({ bytes: null, isWorn: true });
    await crests.prepare(LAUREL);
    expect([...kept.keys()]).toEqual([LAUREL]);
    await crests.settled();
    expect([...kept.keys()]).toEqual([LAUREL, GOLD]);
  });

  it("are drawn one after another, and one that many want at once is drawn for them all", async () => {
    await Promise.all([crests.draw(SILVER), crests.prepare(LAUREL), crests.draw(SILVER), crests.draw(GOLD)]);
    expect(steps).toEqual([SILVER, LAUREL, GOLD].flatMap((code) => [`draws ${code}`, `ends ${code}`]));
  });

  it("that no team has are not there, and one nobody can have does not even ask the database", async () => {
    for (const code of ["", "9-1-1-1-1-1-v1", "01-1-1-1-2-1-v1", "x".repeat(10_000)]) expect(await find(code)).toBeUndefined();
    expect(asked).toBe(0);
    expect(await find(SILVER)).toBeUndefined();
    expect([asked, steps]).toEqual([1, []]);
    // Somebody else's laurel does not make another crest known.
    worn.add(LAUREL);
    expect(await find(SILVER)).toBeUndefined();
  });

  it("are given also when no team has them any more, and the plainest one belongs to the house", async () => {
    await crests.draw(SILVER);
    expect((await find(SILVER))?.bytes).toEqual(Uint8Array.of(96));
    expect(await find(PLAIN_CREST)).toEqual({ bytes: null, isWorn: false });
  });

  it("that could not be drawn hurt nobody, hold up no other, and are drawn when they are asked for again", async () => {
    isBroken = true;
    await crests.prepare(LAUREL);
    await crests.settled();
    expect([kept.size, failures.length]).toEqual([0, 2]);
    isBroken = false;
    await crests.draw(LAUREL);
    expect([[...kept.keys()], failures.length]).toEqual([[LAUREL], 2]);
  });

  it("are all done when the server wants to stop", async () => {
    void crests.draw(SILVER);
    void crests.draw(GOLD);
    await crests.settled();
    expect([...kept.keys()]).toEqual([SILVER, GOLD]);
  });
});
