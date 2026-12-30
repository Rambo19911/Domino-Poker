// @vitest-environment happy-dom
import { existsSync } from "node:fs";
import { expect, it, vi } from "vitest";

import { askForEye, isEyeHere } from "../../lib/eye/pictures";

/** The pictures asked for, and whether they are lost on their way. */
const pictures = vi.hoisted(() => ({ asked: [] as string[], areLost: true }));
vi.mock("../../lib/slam/picture", () => ({
  loadPicture: async (src: string) => {
    pictures.asked.push(src);
    if (pictures.areLost) throw new Error("not come");
    return new Image();
  }
}));

it("what the Eye is drawn with is asked for again where it did not come, and once it has it is not", async () => {
  await askForEye();
  expect([pictures.asked.length, isEyeHere()]).toEqual([3, false]);
  pictures.areLost = false;
  await askForEye();
  await askForEye();
  expect([pictures.asked.length, isEyeHere()]).toEqual([6, true]);
  expect(pictures.asked.filter((address) => !existsSync(`public${address}`))).toEqual([]);
});
