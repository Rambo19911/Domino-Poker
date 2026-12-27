// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render } from "@testing-library/react";
// The server's dependency (avatars), borrowed: a WebP tells nothing of its places without being decoded.
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";

import { VolumeIcon, VolumeOffIcon } from "../components/AudioControls";
import { DailyTasksIcon } from "../components/daily/DailyWindow";
import { ExitIcon } from "../components/GameDialogs";
import { TrophyIcon } from "../components/LeaderboardDialog";
import { HelpIcon } from "../components/RulesDialog";
import { SlotsIcon } from "../components/SlotsDialog";
import { StoreIcon } from "../components/StoreDialog";
import { RELIEF_SIGNS, ReliefIcon } from "../components/ui/ReliefIcon";
import { WhatsNewIcon } from "../components/WhatsNewDialog";

const WEB = join(import.meta.dirname, "..");
const style = readFileSync(join(WEB, "styles/relief-icon.css"), "utf8");
/** The one picture the style sheet asks for. */
const files = [...style.matchAll(/url\("([^"]+)"\)/gu)].map(([, url]) => url!);
const sheet = join(WEB, "public", files[0]!);

/** What is seen of one place of the sheet, as text: `row` 0 is the relief, 1 is where the second colour goes. */
async function drawnAt(nth: number, row: 0 | 1): Promise<{ readonly solid: number; readonly picture: string }> {
  const { height } = await sharp(sheet).metadata();
  const cell = height / 2;
  const alpha = await sharp(sheet).extract({ left: nth * cell, top: row * cell, width: cell, height: cell }).ensureAlpha().extractChannel(3).raw().toBuffer();
  return { solid: alpha.filter((value) => value > 200).length / alpha.length, picture: alpha.toString("base64") };
}

const signOf = (element: React.ReactElement): HTMLElement | null => render(element).container.querySelector<HTMLElement>(".reliefIcon");

describe("the relief signs", () => {
  afterEach(cleanup);

  it("lie in one sheet, two rows high and as wide as the list is long", async () => {
    expect(new Set(files).size).toBe(1);
    const { width, height } = await sharp(sheet).metadata();
    expect(width / (height / 2)).toBe(RELIEF_SIGNS.length);
  });

  it("each has a place of its own there, with a relief and something for the second colour", async () => {
    const reliefs = await Promise.all(RELIEF_SIGNS.map((_, nth) => drawnAt(nth, 0)));
    const seconds = await Promise.all(RELIEF_SIGNS.map((_, nth) => drawnAt(nth, 1)));
    expect(Math.min(...reliefs.map(({ solid }) => solid))).toBeGreaterThan(0.15);
    expect(Math.min(...seconds.map(({ solid }) => solid))).toBeGreaterThan(0.02);
    expect(new Set(reliefs.map(({ picture }) => picture)).size).toBe(RELIEF_SIGNS.length);
    expect(new Set(RELIEF_SIGNS).size).toBe(RELIEF_SIGNS.length);
  });

  it("each is drawn from its place, and the button has the name", () => {
    for (const [nth, name] of RELIEF_SIGNS.entries()) {
      const sign = signOf(<ReliefIcon name={name} />)!;
      expect([sign.dataset.icon, sign.style.getPropertyValue("--nth"), sign.style.getPropertyValue("--signs")], name).toEqual([name, `${nth}`, `${RELIEF_SIGNS.length}`]);
      expect(sign.getAttribute("aria-hidden")).toBe("true");
      cleanup();
    }
  });

  it.each([
    ["help", <HelpIcon key="" />],
    ["exit", <ExitIcon key="" />],
    ["trophy", <TrophyIcon key="" />],
    ["calendar", <DailyTasksIcon key="" />],
    ["store", <StoreIcon key="" />],
    ["slots", <SlotsIcon key="" />],
    ["news", <WhatsNewIcon key="" />]
  ])("%s is what its old name draws", (name, icon) => {
    expect(signOf(icon)?.dataset.icon).toBe(name);
  });

  it("the rows of the sound settings stay flat lines", () => {
    for (const icon of [<VolumeIcon key="on" />, <VolumeOffIcon key="off" />]) expect(signOf(icon)).toBeNull();
  });
});
