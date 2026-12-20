import { seatsFrom } from "./seats";
import type { RoundGain, Seat, Totals } from "./types";

/**
 * Vietas spēles beigās (R12), indekss 0 = 1. vieta. Augstāk ir lielāka kopsumma; 1. vieta
 * tāpēc ir tas, kurš sasniedza mērķi (R11: to var tikai viens). Vienādu kopsummu izšķir tas,
 * kurš to sasniedza agrāk: kura pēdējais uzvarētais raunds bija agrāk (katrs ieguvums ir
 * pozitīvs, tāpēc kopsumma mainās tikai uzvarot). Ja kopsumma ir 0 (nav uzvaru), augstāk ir
 * tas, kurš pēdējā raundā sēdēja agrāk gājienu secībā, sākot ar sācēju.
 */
export function classicStandings(totals: Totals, gains: readonly RoundGain[], lastLead: Seat): readonly Seat[] {
  const winners = gains.map((gain) => gain.seat);
  return seatsFrom(lastLead).sort(
    (a, b) => totals[b] - totals[a] || winners.lastIndexOf(a) - winners.lastIndexOf(b)
  );
}
