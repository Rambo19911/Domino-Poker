import sharp from "sharp";

// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

/**
 * The browser does not always draw round edges and glows the same way. Between two pictures of one
 * table up to 56 pixels were seen to differ by more than 8 of 255, all of them scattered; one tile
 * of another material changes thousands.
 */
const NOTICED = 8;
const FEW_PIXELS = 200;

/** Whether two screenshots look the same. */
export async function samePicture(one: Buffer, other: Buffer): Promise<boolean> {
  if (one.equals(other)) return true;
  const [a, b] = await Promise.all([one, other].map((picture) => sharp(picture).removeAlpha().raw().toBuffer({ resolveWithObject: true })));
  if (a!.info.width !== b!.info.width || a!.info.height !== b!.info.height) return false;
  let different = 0;
  for (let at = 0; at < a!.data.length; at += 3) {
    if ([0, 1, 2].some((part) => Math.abs(a!.data[at + part]! - b!.data[at + part]!) > NOTICED)) different += 1;
  }
  return different <= FEW_PIXELS;
}
