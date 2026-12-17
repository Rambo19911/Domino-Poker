import { getFullSet } from "../dominoTile";
import { shuffleWithCutAndOverhand, type ShuffleRng } from "../shuffleAlgorithm";
import type { DominoTile } from "../types";
import { sha256 } from "./sha256";

export type MultiplayerRng = ShuffleRng;

/**
 * Izdales RNG: SHA-256 skaitītāja režīmā, atslēgots ar visu sēklu.
 *
 * Aizstāj `createSeededRng` visur, kur iznākumam jāpaliek NOSLĒPUMAM (kava, dīleris).
 * Vecais ceļš saspieda sēklu 32 bitos, tāpēc spēlētājs pēc saviem 7 kauliņiem varēja
 * pārlasīt visus 2^32 stāvokļus un, tā kā raundu sēklas atvasina no tās pašas sēklas,
 * uzzināt visas rokas līdz mača beigām. Šeit plūsmu nosaka pilna sēkla (UUID = 122 biti),
 * un izvade neatklāj ne sēklu, ne citu raundu plūsmas.
 *
 * Jaukšanas algoritms (`shuffleWithCutAndOverhand`) NAV mainīts — mainās tikai tas,
 * no kurienes tas ņem nejaušos skaitļus.
 */
export function createDealRng(seed: string): MultiplayerRng {
  const key = sha256(utf16Bytes(requireSeed(seed)));
  const input = new Uint8Array(key.length + 4);
  input.set(key);
  const counter = new DataView(input.buffer, key.length);

  let block: DataView = new DataView(new ArrayBuffer(0));
  let blockIndex = 0;
  let offset = 0;

  return () => {
    if (offset >= block.byteLength) {
      counter.setUint32(0, blockIndex);
      blockIndex += 1;
      block = new DataView(sha256(input).buffer);
      offset = 0;
    }
    const value = block.getUint32(offset);
    offset += 4;
    return value / 4294967296;
  };
}

/**
 * Ātrs 32 bitu PRNG (FNV-1a → mulberry32). TIKAI ne-slepeniem atvasinājumiem,
 * piemēram, publiskajam `displayId` — tā stāvokļa telpa ir pārlasāma, tāpēc
 * izdalei jālieto `createDealRng`.
 */
export function createSeededRng(seed: string): MultiplayerRng {
  let state = hashSeed(seed);

  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleMultiplayerDominoSet(seed: string): DominoTile[] {
  return shuffleWithCutAndOverhand(getFullSet(), createDealRng(seed));
}

function requireSeed(seed: string): string {
  if (seed.length === 0) {
    throw new Error("Multiplayer seed must not be empty.");
  }
  return seed;
}

/** Sēklas UTF-16 koda vienības kā baiti (big-endian) — deterministiski visās vidēs. */
function utf16Bytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length * 2);
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < text.length; index += 1) {
    view.setUint16(index * 2, text.charCodeAt(index));
  }
  return bytes;
}

function hashSeed(seed: string): number {
  let hash = 2166136261;
  for (let index = 0; index < requireSeed(seed).length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return hash >>> 0;
}
