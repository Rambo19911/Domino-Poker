/// <reference types="node" />
import { createHash, createHmac } from "node:crypto";

import { shuffleMultiplayerDominoSet } from "@domino-poker/core/multiplayer";
import { describe, expect, it } from "vitest";

import { dealSeed, drawKey, eyeSeed, firstDealer, hmacSha256, lightningSeed, seedCommitment, tieKey } from "../../src/cup/seed.js";
import type { PublicKey } from "../../src/avatarCatalog.js";
import { keyOf } from "./keys.js";

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");
const ascii = (text: string): Uint8Array => Uint8Array.from(Buffer.from(text, "ascii"));
const filled = (length: number, byte: number): Uint8Array => new Uint8Array(length).fill(byte);
/** Fixed, uneven bytes: no randomness in tests. */
const pattern = (length: number, salt: number): Uint8Array =>
  Uint8Array.from({ length }, (_, i) => (i * 31 + salt * 17 + 7) & 0xff);
const nodeHmac = (key: Uint8Array, message: Uint8Array | string): string =>
  createHmac("sha256", key).update(message).digest("hex");

describe("hmacSha256: RFC 4231 test cases", () => {
  it("case 1: 20-byte key", () => {
    expect(hex(hmacSha256(filled(20, 0x0b), ascii("Hi There")))).toBe(
      "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7"
    );
  });

  it("case 2: key shorter than the hash", () => {
    expect(hex(hmacSha256(ascii("Jefe"), ascii("what do ya want for nothing?")))).toBe(
      "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
    );
  });

  it("case 3: key and data with the high bit set", () => {
    expect(hex(hmacSha256(filled(20, 0xaa), filled(50, 0xdd)))).toBe(
      "773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe"
    );
  });

  it("case 4: 25-byte key", () => {
    const key = Uint8Array.from({ length: 25 }, (_, i) => i + 1);
    expect(hex(hmacSha256(key, filled(50, 0xcd)))).toBe(
      "82558a389a443c0ea4cc819899f2083a85f0faa3e578f8077a2e3ff46729665b"
    );
  });

  it("case 5: output truncated to 128 bits", () => {
    expect(hex(hmacSha256(filled(20, 0x0c), ascii("Test With Truncation"))).slice(0, 32)).toBe(
      "a3b6167473100ee06e0c796c2955552b"
    );
  });

  it("case 6: key longer than the block is hashed first", () => {
    const data = ascii("Test Using Larger Than Block-Size Key - Hash Key First");
    expect(hex(hmacSha256(filled(131, 0xaa), data))).toBe(
      "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54"
    );
  });

  it("case 7: key and data both longer than the block", () => {
    const data = ascii(
      "This is a test using a larger than block-size key and a larger than block-size data. " +
        "The key needs to be hashed before being used by the HMAC algorithm."
    );
    expect(hex(hmacSha256(filled(131, 0xaa), data))).toBe(
      "9b09ffa71b942fcb27635fbcd5b0e944bfdc63644f0713938a7f51535c3a35e2"
    );
  });
});

describe("hmacSha256: agreement with node:crypto", () => {
  it("matches for key lengths around the 64-byte block and message lengths around the padding edges", () => {
    const keyLengths = [0, 1, 31, 32, 33, 63, 64, 65, 100, 200];
    const messageLengths = [0, 1, 54, 55, 56, 63, 64, 65, 119, 120, 128, 300];
    for (const keyLength of keyLengths) {
      for (const messageLength of messageLengths) {
        const key = pattern(keyLength, keyLength);
        const message = pattern(messageLength, messageLength + 1);
        expect(hex(hmacSha256(key, message)), `key ${keyLength}, message ${messageLength}`).toBe(
          nodeHmac(key, message)
        );
      }
    }
  });
});

describe("cup derivations from the MasterSeed", () => {
  const seed = pattern(32, 1);
  const otherSeed = pattern(32, 2);

  it("draw key is HMAC-SHA256(seed, 'draw|<stage>|<public key>') in lowercase hex", () => {
    expect(drawKey(seed, 0, keyOf("user-17"))).toBe(nodeHmac(seed, `draw|0|${keyOf("user-17")}`));
    expect(drawKey(seed, 3, keyOf("user-17"))).toBe(nodeHmac(seed, `draw|3|${keyOf("user-17")}`));
    expect(drawKey(seed, 0, keyOf("user-17"))).toMatch(/^[0-9a-f]{64}$/);
  });

  it("tie key is HMAC-SHA256(seed, 'tie|<stage>|<table>|<public key>')", () => {
    expect(tieKey(seed, 1, 39, keyOf("user-17"))).toBe(nodeHmac(seed, `tie|1|39|${keyOf("user-17")}`));
  });

  it("deal seed is HMAC-SHA256(seed, 'deal|<stage>|<table>|<round>|<dealAttempt>')", () => {
    expect(dealSeed(seed, 2, 7, 3, 0)).toBe(nodeHmac(seed, "deal|2|7|3|0"));
  });

  it("encodes its text as UTF-8, so anyone can recompute it with a standard tool", () => {
    expect(drawKey(seed, 0, "lietotājs-ž" as PublicKey)).toBe(nodeHmac(seed, "draw|0|lietotājs-ž"));
  });

  it("changes with every input, and with the seed", () => {
    const keys = [
      drawKey(seed, 0, keyOf("a")),
      drawKey(seed, 1, keyOf("a")),
      drawKey(seed, 0, keyOf("b")),
      drawKey(otherSeed, 0, keyOf("a")),
      tieKey(seed, 0, 1, keyOf("a")),
      tieKey(seed, 0, 2, keyOf("a")),
      tieKey(seed, 1, 1, keyOf("a")),
      tieKey(seed, 0, 1, keyOf("b")),
      tieKey(otherSeed, 0, 1, keyOf("a")),
      dealSeed(seed, 0, 1, 1, 0),
      dealSeed(seed, 1, 1, 1, 0),
      dealSeed(seed, 0, 2, 1, 0),
      dealSeed(seed, 0, 1, 2, 0),
      dealSeed(seed, 0, 1, 1, 1),
      dealSeed(otherSeed, 0, 1, 1, 0)
    ];
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("keeps fields apart: digits cannot move from one number to the next", () => {
    expect(tieKey(seed, 1, 23, keyOf("a"))).not.toBe(tieKey(seed, 12, 3, keyOf("a")));
    expect(dealSeed(seed, 1, 23, 1, 0)).not.toBe(dealSeed(seed, 12, 3, 1, 0));
  });

  it("deal seed drives the game's existing shuffle: same seed same deal, a re-deal differs", () => {
    const tiles = (attempt: number) =>
      JSON.stringify(shuffleMultiplayerDominoSet(dealSeed(seed, 0, 5, 2, attempt)));
    expect(tiles(0)).toBe(tiles(0));
    expect(JSON.parse(tiles(0))).toHaveLength(28);
    expect(tiles(1)).not.toBe(tiles(0));
  });
});

describe("firstDealer: the seat that deals round 1 at a table", () => {
  const seed = pattern(32, 1);
  const tables = Array.from({ length: 2000 }, (_, i) => ({ stage: i % 5, tableNo: 1 + Math.floor(i / 5) }));

  it("is the first byte of HMAC-SHA256(seed, 'dealer|<stage>|<table>') modulo 4", () => {
    for (const { stage, tableNo } of tables) {
      const firstByte = Number.parseInt(nodeHmac(seed, `dealer|${stage}|${tableNo}`).slice(0, 2), 16);
      expect(firstDealer(seed, stage, tableNo)).toBe(firstByte % 4);
    }
  });

  it("gives every seat the deal about as often as the others", () => {
    const deals = [0, 0, 0, 0];
    for (const { stage, tableNo } of tables) {
      deals[firstDealer(seed, stage, tableNo)]! += 1;
    }
    for (const count of deals) {
      expect(count).toBeGreaterThan(430);
      expect(count).toBeLessThan(570);
    }
  });

  it("changes with the seed, the stage and the table", () => {
    const dealers = (of: (i: number) => number) => Array.from({ length: 64 }, (_, i) => of(i)).join("");
    const byTable = dealers((i) => firstDealer(seed, 0, i + 1));

    expect(dealers((i) => firstDealer(seed, 1, i + 1))).not.toBe(byTable);
    expect(dealers((i) => firstDealer(pattern(32, 2), 0, i + 1))).not.toBe(byTable);
    expect(new Set(byTable).size).toBe(4);
  });
});

describe("lightningSeed: what Lightning at a table draws from", () => {
  it("is the seed in lowercase hex, the stage, the table and the word", () => {
    const seed = pattern(32, 1);
    expect(lightningSeed(seed, 2, 41)).toBe(`${hex(seed)}:2:41:lightning`);
  });
});

describe("eyeSeed: what the order of the backs at a table is drawn from", () => {
  const seed = pattern(32, 1);

  it("is the HMAC of its name, the stage, the table and the deal attempt, as any standard tool gives it", () => {
    expect(eyeSeed(seed, 2, 41, 3)).toBe(createHmac("sha256", seed).update("eye|2|41|3").digest("hex"));
  });

  it("is another one after a crash: an order that was seen says nothing of the round that is dealt anew", () => {
    expect(eyeSeed(seed, 2, 41, 4)).not.toBe(eyeSeed(seed, 2, 41, 3));
  });
});

describe("seedCommitment", () => {
  it("is SHA-256 of the seed's bytes in lowercase hex, as any standard tool gives it", () => {
    const seed = pattern(32, 1);
    expect(seedCommitment(seed)).toBe(createHash("sha256").update(seed).digest("hex"));
    expect(seedCommitment(seed)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("differs for a different seed", () => {
    expect(seedCommitment(pattern(32, 1))).not.toBe(seedCommitment(pattern(32, 2)));
  });
});
