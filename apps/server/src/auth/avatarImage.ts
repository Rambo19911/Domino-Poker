import { FULL_AVATAR_SIZE } from "@domino-poker/shared";
import sharp, { type Sharp } from "sharp";

import type { SmallAvatars } from "./AuthStore.js";
import { readImageInfo } from "./imageInfo.js";

/**
 * Lielākā pieņemamā avatara mala pikseļos. Klients vienmēr sūta tieši 512×512
 * (`AVATAR_TARGET_SIZE` iekš `apps/web/lib/auth/avatarUpload.ts`); lielāks attēls nav
 * no mūsu klienta un liktu citu spēlētāju pārlūkiem dekodēt nevajadzīgi lielu bildi.
 */
export const MAX_AVATAR_DIMENSION = FULL_AVATAR_SIZE;

/** WebP kvalitāte pārkodētajam avataram (klients pats sūta ~0.8). */
const AVATAR_WEBP_QUALITY = 82;

function decode(bytes: Uint8Array): Sharp {
  return sharp(bytes, {
    // Otra robeža pret dekompresijas bumbu, ja galvene melo par izmēriem.
    limitInputPixels: MAX_AVATAR_DIMENSION * MAX_AVATAR_DIMENSION,
    animated: false
  }).rotate(); // piemēro EXIF orientāciju, pirms metadati tiek atmesti
}

/**
 * Pārvērš augšupielādētus baitus par avataru, ko drīkst glabāt un rādīt citiem: vienmēr
 * nekustīgs WebP, ko serveris pats ir iekodējis. Atgriež `undefined`, ja ievade nav derīga.
 *
 * Divi soļi:
 *  1) lēta galvenes pārbaude (tips, nav animēts, izmēri) — atmet acīmredzamo, pirms
 *     dekoderis vispār redz failu;
 *  2) pilna dekodēšana un pārkodēšana. Citiem spēlētājiem tiek pasniegti TIKAI servera
 *     radīti baiti: bojāti pikseļi tiek noraidīti, bet metadati (EXIF ar atrašanās vietu,
 *     iegulti dati aiz attēla beigām) tālāk netiek.
 */
export async function normalizeAvatar(bytes: Buffer): Promise<Buffer | undefined> {
  const info = readImageInfo(bytes);
  if (
    info === undefined ||
    info.animated ||
    info.width > MAX_AVATAR_DIMENSION ||
    info.height > MAX_AVATAR_DIMENSION
  ) {
    return undefined;
  }
  try {
    return await decode(bytes).webp({ quality: AVATAR_WEBP_QUALITY }).toBuffer();
  } catch {
    return undefined;
  }
}

/**
 * The small copies of a stored avatar, cropped square as the round avatar shows it. `undefined`
 * when it cannot be read: an avatar from before the server encoded them itself may be anything.
 */
export async function smallAvatars(source: Uint8Array): Promise<SmallAvatars | undefined> {
  const copy = (size: number) => decode(source).resize(size, size).webp({ quality: AVATAR_WEBP_QUALITY }).toBuffer();
  try {
    const [at48, at96] = await Promise.all([copy(48), copy(96)]);
    return { 48: at48, 96: at96 };
  } catch {
    return undefined;
  }
}
