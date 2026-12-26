import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  ASSET_MANIFEST,
  RUNTIME_ASSET_URLS,
  createBundleManifest,
  getAssetDefinition,
  type AssetId
} from "../components/slots/config/assetManifest";
import { toSpinResult } from "../components/slots/spinAdapter";
import type { SlotSpinView } from "../lib/slots/slotsApi";

/**
 * Pārnests no standalone spēles `tools/asset-audit.ts` + `tests/unit/assetAudit.spec.ts`,
 * pārregulēts no 116 uz **112**: šis repo tur tikai IZPILDLAIKA kopu, jo `qa-only` un
 * `reserved` faili netika kopēti (integrācijas plāns, Fāze 4). Tāpēc audits pārbauda
 * `RUNTIME_ASSET_URLS`, nevis pilnu definīciju sarakstu.
 */

const PUBLIC_DIR = fileURLToPath(new URL("../public", import.meta.url));

/** `/assets/slots/A086-cup.webp` -> absolūts ceļš uz diska. */
function toDiskPath(url: string): string {
  return `${PUBLIC_DIR}${url}`;
}

/** Width and height as the WebP file itself states them (VP8, VP8L or VP8X header). */
function webpSize(path: string): { width: number; height: number } {
  const b = readFileSync(path);
  expect(b.toString("latin1", 0, 4) + b.toString("latin1", 8, 12), path).toBe("RIFFWEBP");
  const kind = b.toString("latin1", 12, 16);
  if (kind === "VP8X") return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
  if (kind === "VP8L") {
    const bits = b.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
}

describe("slot asset manifest", () => {
  it("resolves exactly the 112 runtime assets that were copied", () => {
    expect(RUNTIME_ASSET_URLS).toHaveLength(112);
  });

  // The game refuses to start when a picture's size is not the declared one (`assertTextureDimensions`).
  it("every runtime asset is on disk in the declared size", () => {
    const wrong: string[] = [];
    for (const { id, url, sourceSize } of Object.values(ASSET_MANIFEST)) {
      if (!RUNTIME_ASSET_URLS.includes(url)) continue;
      if (!existsSync(toDiskPath(url))) wrong.push(`${id} missing`);
      else {
        const { width, height } = webpSize(toDiskPath(url));
        if (width !== sourceSize.width || height !== sourceSize.height) wrong.push(`${id} is ${width}x${height}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("a file's name starts with its number, and no other picture lies in the folder", () => {
    const declared = Object.values(ASSET_MANIFEST).filter(({ url }) => RUNTIME_ASSET_URLS.includes(url));
    for (const { id, url } of declared) expect(url).toMatch(new RegExp(`^/assets/slots/${id}-[a-z0-9-]+\\.webp$`, "u"));
    const files = readdirSync(`${PUBLIC_DIR}/assets/slots`).filter((name) => name !== "sounds");
    expect(files.sort()).toEqual(declared.map(({ url }) => url.split("/").at(-1)).sort());
  });

  it("a sheet holds all its frames", () => {
    for (const { id, placement, sourceSize } of Object.values(ASSET_MANIFEST)) {
      if (placement.kind !== "atlas") continue;
      expect(sourceSize, id).toEqual({
        width: placement.columns * placement.frameSize.width,
        height: Math.ceil(placement.frameCount / placement.columns) * placement.frameSize.height
      });
    }
  });

  it("excludes the qa-only screenshot and the reserved assets", () => {
    const excluded: readonly AssetId[] = ["A013", "A014", "A016", "A100"];
    for (const id of excluded) {
      const definition = getAssetDefinition(id);
      expect(RUNTIME_ASSET_URLS).not.toContain(definition.url);
      // Tie arī nedrīkst būt nokopēti mērķī.
      expect(existsSync(toDiskPath(definition.url)), definition.filePath).toBe(false);
    }
  });

  it("loads every runtime asset through exactly one bundle", () => {
    const bundles = createBundleManifest().bundles;
    const bundled = bundles.flatMap((bundle) => bundle.assets.map((asset) => asset.src));
    expect(new Set(bundled).size).toBe(bundled.length);
    expect([...bundled].sort()).toEqual([...RUNTIME_ASSET_URLS].sort());
  });

  it("registers all 116 definitions but ships only the runtime subset", () => {
    expect(Object.keys(ASSET_MANIFEST)).toHaveLength(116);
  });
});

describe("spin adapter", () => {
  const view: SlotSpinView = {
    spinId: "abc",
    lineBet: 20,
    totalBet: 220,
    payout: 500,
    grid: [
      [
        { symbol: "WILD_FULL", fromFullWildColumn: true },
        { symbol: "0-0", fromFullWildColumn: false },
        { symbol: "VASE", fromFullWildColumn: false },
        { symbol: "JACKPOT", fromFullWildColumn: false },
        { symbol: "0-2", fromFullWildColumn: false }
      ],
      [
        { symbol: "WILD_FULL", fromFullWildColumn: true },
        { symbol: "0-0", fromFullWildColumn: false },
        { symbol: "VASE", fromFullWildColumn: false },
        { symbol: "JACKPOT", fromFullWildColumn: false },
        { symbol: "0-2", fromFullWildColumn: false }
      ],
      [
        { symbol: "WILD_FULL", fromFullWildColumn: true },
        { symbol: "0-0", fromFullWildColumn: false },
        { symbol: "VASE", fromFullWildColumn: false },
        { symbol: "JACKPOT", fromFullWildColumn: false },
        { symbol: "0-2", fromFullWildColumn: false }
      ]
    ],
    lines: [
      {
        lineIndex: 0,
        category: "EXACT",
        startColumn: 0,
        length: 3,
        targetSymbol: "0-0",
        multiplierHundredths: 45,
        winCoins: 9
      }
    ],
    jackpotCount: 3,
    scatterWin: 1100,
    mathVersion: "domino-slots-math-v3"
  };

  it("converts the wire numbers back into bigint coins", () => {
    const result = toSpinResult(view);
    expect(result.totalBet).toBe(220n);
    expect(result.scatterWin).toBe(1100n);
    expect(result.lines[0]?.winCoins).toBe(9n);
  });

  it("uses the payout the server actually paid, not a recomputation", () => {
    // Ja šis kādreiz tiktu pārrēķināts no līnijām, HUD rādītu citu skaitli nekā bilance.
    const result = toSpinResult(view);
    expect(result.totalWin).toBe(500n);
  });

  it("preserves the full wild column marker the renderer animates", () => {
    const result = toSpinResult(view);
    expect(result.grid[0][0].fromFullWildColumn).toBe(true);
    expect(result.grid[0][1].fromFullWildColumn).toBe(false);
  });
});
