import sharp from "sharp";

import { readImageInfo } from "./imageInfo.js";

/**
 * Lielākā pieņemamā avatara mala pikseļos. Klients vienmēr sūta tieši 512×512
 * (`AVATAR_TARGET_SIZE` iekš `apps/web/lib/auth/avatarUpload.ts`); lielāks attēls nav
 * no mūsu klienta un liktu citu spēlētāju pārlūkiem dekodēt nevajadzīgi lielu bildi.
 */
export const MAX_AVATAR_DIMENSION = 512;

/** WebP kvalitāte pārkodētajam avataram (klients pats sūta ~0.8). */
const AVATAR_WEBP_QUALITY = 82;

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
    return await sharp(bytes, {
      // Otra robeža pret dekompresijas bumbu, ja galvene melo par izmēriem.
      limitInputPixels: MAX_AVATAR_DIMENSION * MAX_AVATAR_DIMENSION,
      animated: false
    })
      .rotate() // piemēro EXIF orientāciju, pirms metadati tiek atmesti
      .webp({ quality: AVATAR_WEBP_QUALITY })
      .toBuffer();
  } catch {
    return undefined;
  }
}
