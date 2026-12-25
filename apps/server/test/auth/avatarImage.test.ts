import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { normalizeAvatar, smallAvatars } from "../../src/auth/avatarImage.js";
import { jpeg512, webpAlpha512, webpLossy512, webpLossy600 } from "./imageFixtures.js";

describe("normalizeAvatar", () => {
  it("re-encodes an accepted image as a still WebP of the same size", async () => {
    for (const image of [webpLossy512, jpeg512]) {
      const out = await normalizeAvatar(image);
      expect(out).toBeDefined();
      expect(await sharp(out!).metadata()).toMatchObject({ format: "webp", width: 512, height: 512 });
    }
  });

  it("drops embedded metadata", async () => {
    const withExif = await sharp({ create: { width: 300, height: 300, channels: 3, background: "red" } })
      .jpeg()
      .withExif({ IFD0: { Copyright: "secret-owner" } })
      .toBuffer();
    expect(withExif.includes("secret-owner")).toBe(true);

    const out = await normalizeAvatar(withExif);

    expect(out!.includes("secret-owner")).toBe(false);
    expect((await sharp(out!).metadata()).exif).toBeUndefined();
  });

  it("refuses a file whose header is fine but whose pixels are not", async () => {
    const corrupt = Buffer.concat([webpLossy512.subarray(0, 40), Buffer.alloc(600, 0x41)]);
    expect(await normalizeAvatar(corrupt)).toBeUndefined();
  });

  it("refuses oversized, animated and non-image input before decoding", async () => {
    const animated = Buffer.from(webpAlpha512);
    animated[20] = animated[20]! | 0x02;
    expect(await normalizeAvatar(webpLossy600)).toBeUndefined();
    expect(await normalizeAvatar(animated)).toBeUndefined();
    expect(await normalizeAvatar(Buffer.from("definitely-not-an-image"))).toBeUndefined();
  });
});

describe("smallAvatars", () => {
  it("are 48 and 96 px WebP, cropped square as the round avatar shows them", async () => {
    // Three bands: green, red, blue. The circle shows the square in the middle only, which is red.
    const band = (background: string) => sharp({ create: { width: 100, height: 100, channels: 3, background } }).png().toBuffer();
    const wide = await sharp({ create: { width: 300, height: 100, channels: 3, background: "red" } })
      .composite([{ input: await band("green"), left: 0, top: 0 }, { input: await band("blue"), left: 200, top: 0 }])
      .webp({ lossless: true }).toBuffer();
    const small = (await smallAvatars(wide))!;
    for (const size of [48, 96] as const) {
      expect(await sharp(small[size]).metadata()).toMatchObject({ format: "webp", width: size, height: size });
      const { channels } = await sharp(small[size]).stats();
      expect(channels[0]!.mean).toBeGreaterThan(200);
      expect(Math.max(channels[1]!.mean, channels[2]!.mean)).toBeLessThan(30);
    }
  });

  it("of what is no picture are none", async () => {
    expect(await smallAvatars(Buffer.from("definitely-not-an-image"))).toBeUndefined();
  });
});
