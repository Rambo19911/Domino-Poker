import { readFileSync, statSync } from "node:fs";

// The server's dependency (avatars), borrowed: it reads how large a picture is.
import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { COIN_TURNS } from "../../lib/parcels/flight";
import { PARCEL_COIN, PARCEL_PICTURES } from "../../lib/parcels/parcelFiles";
import { PICTURE_SIDE } from "../../lib/parcels/wrappings";

const file = (path: string): URL => new URL(`../../public${path}`, import.meta.url);

describe("the pictures of the parcels", () => {
  it("are a relief and a map of its zones for each part of the four, and the coin; all together no more than 171 KB", () => {
    expect(PARCEL_PICTURES).toHaveLength(25);
    expect(PARCEL_PICTURES.reduce((sum, path) => sum + statSync(file(path)).size, 0)).toBeLessThanOrEqual(171 * 1024);
  });

  it.each(PARCEL_PICTURES)("%s has the size the code counts on", async (path) => {
    const { width, height, hasAlpha } = await sharp(readFileSync(file(path))).metadata();
    expect([width, height]).toEqual(path === PARCEL_COIN ? [96 * COIN_TURNS, 96] : [PICTURE_SIDE, PICTURE_SIDE]);
    expect(hasAlpha).toBe(!path.endsWith("-zones.webp"));
  });
});
