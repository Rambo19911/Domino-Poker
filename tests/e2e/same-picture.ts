import sharp from "sharp";

// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

/** Of 255: the browser does not always round the edge of a turned or scaled thing the same way. */
const ROUNDING = 2;

/** Whether two screenshots look the same at every pixel. */
export async function samePicture(one: Buffer, other: Buffer): Promise<boolean> {
  if (one.equals(other)) return true;
  const [a, b] = await Promise.all([one, other].map((picture) => sharp(picture).raw().toBuffer({ resolveWithObject: true })));
  return a!.info.width === b!.info.width && a!.info.height === b!.info.height && a!.data.every((value, at) => Math.abs(value - b!.data[at]!) <= ROUNDING);
}
