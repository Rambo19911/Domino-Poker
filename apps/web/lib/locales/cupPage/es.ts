import type { CupPageMessages } from "./types";

/** The public Weekly Cup page's own texts, Spanish. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const es = {
  title: "{cup} — el torneo semanal de {site}",
  description: "El torneo semanal de {site}: cómo se juega la eliminatoria en tiempo real, la inscripción y la confirmación, los tiempos y el reparto del bote.",
  lead: "El {cup} es el torneo semanal de {site}: un torneo eliminatorio en tiempo real, abierto a cualquier jugador con cuenta. La cuota de entrada y los premios son monedas de oro, la moneda virtual del juego, sin valor real.",
  contents: "Contenido",
  starts: "Empieza cada semana",
  patrons: "Hasta el inicio, cualquier jugador con cuenta puede aportar monedas: la mitad va a los premios y la otra mitad sale del juego. Los mecenas llevan una insignia hasta que termine la final y conservan un emblema y un trofeo. Si se cancela el torneo, se devuelven todas las monedas.",
  play: "Abrir el torneo en el juego",
  footer: "El {cup} forma parte de {site}, un juego de navegador gratuito y de código abierto.",
  shareImageAlt: "{cup}: el resumen del torneo con la inscripción abierta, con la cuenta atrás hasta el próximo inicio, el bote de premios y su reparto entre los finalistas, el camino de la fase previa a la final y el emblema Weekly Cup."
} as const satisfies CupPageMessages;
