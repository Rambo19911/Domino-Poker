import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { normalizeAvatar } from "../../src/auth/avatarImage.js";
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
