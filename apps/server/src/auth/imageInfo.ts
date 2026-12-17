/**
 * Nolasa attēla tipu un izmērus no faila galvenes (bez attēlu bibliotēkas). Tīra funkcija:
 * baiti iekšā, fakti ārā. Atgriež `undefined`, ja fails nav WebP/JPEG ar nolasāmu galveni —
 * ar pareiziem pirmajiem baitiem vien nepietiek.
 *
 * Tas NAV pilns dekoderis: pikseļu dati netiek pārbaudīti. Tas pasargā no faila, kas tikai
 * izliekas par attēlu, un no attēla ar nepieņemamiem izmēriem; pārlūks bojātus pikseļus
 * vienkārši neattēlo.
 */
export interface ImageInfo {
  readonly type: "image/webp" | "image/jpeg";
  readonly width: number;
  readonly height: number;
  /** Animēts WebP (VP8X animācijas karogs). JPEG vienmēr `false`. */
  readonly animated: boolean;
}

export function readImageInfo(bytes: Buffer): ImageInfo | undefined {
  return readWebp(bytes) ?? readJpeg(bytes);
}

/** WebP: `RIFF <izmērs> WEBP <pirmais gabals>`; izmēri atkarīgi no gabala veida. */
function readWebp(bytes: Buffer): ImageInfo | undefined {
  if (
    bytes.length < 30 ||
    bytes.toString("latin1", 0, 4) !== "RIFF" ||
    bytes.toString("latin1", 8, 12) !== "WEBP"
  ) {
    return undefined;
  }
  const size = readWebpSize(bytes, bytes.toString("latin1", 12, 16));
  if (size === undefined || size.width < 1 || size.height < 1) {
    return undefined;
  }
  return { type: "image/webp", ...size };
}

function readWebpSize(
  bytes: Buffer,
  chunk: string
): { width: number; height: number; animated: boolean } | undefined {
  switch (chunk) {
    case "VP8 ": {
      // Lossy: 3 baitu kadra tags, starta kods 9D 01 2A, tad 14 bitu platums un augstums.
      if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) {
        return undefined;
      }
      return {
        width: bytes.readUInt16LE(26) & 0x3fff,
        height: bytes.readUInt16LE(28) & 0x3fff,
        animated: false
      };
    }
    case "VP8L": {
      // Lossless: paraksts 2F, tad 14 biti (platums − 1) un 14 biti (augstums − 1).
      if (bytes[20] !== 0x2f) {
        return undefined;
      }
      const bits = bytes.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, animated: false };
    }
    case "VP8X":
      // Paplašinātais: karogu baits, tad 24 bitu (audekla platums − 1) un (augstums − 1).
      return {
        width: bytes.readUIntLE(24, 3) + 1,
        height: bytes.readUIntLE(27, 3) + 1,
        animated: (bytes[20]! & 0x02) !== 0
      };
    default:
      return undefined;
  }
}

/**
 * JPEG: pēc `FF D8` seko segmenti `FF <marķieris> <garums>`; izmēri ir pirmajā SOF
 * segmentā (C0–CF, izņemot C4/C8/CC, kas nav kadra galvenes).
 */
function readJpeg(bytes: Buffer): ImageInfo | undefined {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return undefined;
  }
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) {
      return undefined;
    }
    const marker = bytes[offset + 1]!;
    if (marker === 0xff) {
      offset += 1; // aizpildījuma baits pirms marķiera
      continue;
    }
    const length = bytes.readUInt16BE(offset + 2);
    if (length < 2) {
      return undefined;
    }
    if (isStartOfFrame(marker)) {
      if (offset + 9 > bytes.length) {
        return undefined;
      }
      const height = bytes.readUInt16BE(offset + 5);
      const width = bytes.readUInt16BE(offset + 7);
      return width > 0 && height > 0
        ? { type: "image/jpeg", width, height, animated: false }
        : undefined;
    }
    offset += 2 + length;
  }
  return undefined;
}

function isStartOfFrame(marker: number): boolean {
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}
