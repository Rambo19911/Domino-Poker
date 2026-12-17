import { describe, expect, it } from "vitest";

import { readImageInfo } from "../../src/auth/imageInfo.js";
import {
  jpeg512,
  jpeg600x400,
  jpegProgressive300x200,
  webpAlpha512,
  webpLossless512,
  webpLossy512,
  webpLossy600
} from "./imageFixtures.js";

describe("readImageInfo", () => {
  it("reads the size of every WebP flavour", () => {
    expect(readImageInfo(webpLossy512)).toEqual({ type: "image/webp", width: 512, height: 512, animated: false });
    expect(readImageInfo(webpLossless512)).toEqual({ type: "image/webp", width: 512, height: 512, animated: false });
    expect(readImageInfo(webpAlpha512)).toEqual({ type: "image/webp", width: 512, height: 512, animated: false });
    expect(readImageInfo(webpLossy600)).toMatchObject({ width: 600, height: 600 });
  });

  it("reads the size of baseline and progressive JPEGs", () => {
    expect(readImageInfo(jpeg512)).toEqual({ type: "image/jpeg", width: 512, height: 512, animated: false });
    expect(readImageInfo(jpegProgressive300x200)).toMatchObject({ width: 300, height: 200 });
    expect(readImageInfo(jpeg600x400)).toMatchObject({ width: 600, height: 400 });
  });

  it("flags an animated WebP", () => {
    const animated = Buffer.from(webpAlpha512);
    animated[20] = animated[20]! | 0x02; // VP8X animācijas karogs
    expect(readImageInfo(animated)).toMatchObject({ type: "image/webp", animated: true });
  });

  it("returns undefined for files that only carry the magic bytes", () => {
    const fakeWebp = Buffer.concat([Buffer.from("RIFF"), Buffer.from([20, 0, 0, 0]), Buffer.from("WEBP"), Buffer.alloc(20, 1)]);
    expect(readImageInfo(fakeWebp)).toBeUndefined();
    expect(readImageInfo(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 1, 2, 3]))).toBeUndefined();
    expect(readImageInfo(Buffer.from("definitely-not-an-image"))).toBeUndefined();
    expect(readImageInfo(Buffer.alloc(0))).toBeUndefined();
  });

  it("returns undefined for truncated real images instead of reading past the end", () => {
    for (const image of [webpLossy512, webpLossless512, webpAlpha512, jpeg512]) {
      for (let length = 0; length < 30; length += 1) {
        expect(() => readImageInfo(image.subarray(0, length))).not.toThrow();
      }
      expect(readImageInfo(image.subarray(0, 16))).toBeUndefined();
    }
  });
});
