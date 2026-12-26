"use client";

import { useEffect, useState } from "react";

import { reloadGate } from "../lib/pwa/reloadGate";
import { readLocalStorage } from "../lib/safeStorage";

const localeStorageKey = "domino-poker-locale";

/**
 * Rezerves teksts, ja `lib/i18n` chunk-u neizdodas ielādēt.
 *
 * Šis gadījums ir reāls tieši šeit: uzvedne parādās PĒC service worker nomaiņas, un tieši
 * tad iepriekšējā laidiena chunk-i uz servera var vairs neeksistēt. Bez rezerves lietotājs
 * paliktu uz novecojušas versijas BEZ pogas, ar ko to nomainīt — sliktāk nekā redzēt
 * netulkotu tekstu. Angļu valoda tāpēc, ka tā ir `defaultLocale`.
 */
const updateLabelFallback = "New version available — tap to update";

/**
 * Ielādē uzvednes tekstu TIKAI tad, kad tas tiešām vajadzīgs.
 *
 * `lib/i18n` statiski importē visas 21 valodas (~395 KB neapstrādāti / 114,7 KiB gzip).
 * Kamēr imports bija statisks, KATRA lapa — arī publiskās SEO lapas, kur šī poga
 * neparādās nekad — to ievilka sākotnējā ielādē. PageSpeed to nepamanīja, jo Chrome
 * coverage visu valodu tabulu skaita par "izmantotu": tā ir viens augšlīmeņa objekta
 * piešķīrums, kas izpildās pilnībā.
 *
 * The language is found here, not given by the server: the player's choice, then the
 * language of the public page the button is shown on.
 */
async function loadUpdateLabel(): Promise<string> {
  const [{ getAppStrings }, { firstLocale }] = await Promise.all([import("../lib/i18n"), import("../lib/shell/firstLocale")]);
  const { href, origin } = window.location;
  return getAppStrings(firstLocale({ kept: readLocalStorage(localeStorageKey), page: href, origin, languages: navigator.languages })).pwaUpdateReady;
}

/**
 * A new worker took the app over. It comes with every version: a page that already
 * is the server's version needs no reload, and one that is not goes the same way as
 * when the server tells it. Without the server's word, or the code to ask for it,
 * only the worker's is left. The code is fetched here: the public pages carry this
 * component too and never need it.
 */
async function onNewWorker(): Promise<void> {
  const reload = (): void => reloadGate.whenOpen(() => window.location.reload());
  try {
    const [{ fetchUpdateStatus }, { versionReload }] = await Promise.all([import("../lib/update/updateApi"), import("../lib/pwa/versionReload")]);
    const answer = await fetchUpdateStatus();
    if (answer.kind === "status") versionReload.serverIs(answer.status.version);
    else reload();
  } catch {
    reload();
  }
}

/**
 * Reģistrē service worker (tikai produkcijā) UN pārvalda jaunas versijas pieņemšanu:
 *  - `updateViaCache: "none"` + `registration.update()` (mount un atgriežoties cilnē) →
 *    pārlūks ātri ievēro jaunu sw.js, nevis ņem to no HTTP keša.
 *  - kad jaunais SW pārņem kontroli (`controllerchange`): spēlē lapu pārlādē kopīgie
 *    vārti (`reloadGate`), tiklīdz spēlētājs ir lobby un nekas nav atvērts; publiskajā
 *    lapā, kur vārtu nav, parādās soft-prompts (poga).
 *
 * sw.js jau dara `skipWaiting` + `clients.claim`, tāpēc `controllerchange` izšaujas
 * atjauninājumā bez papildu ziņojumiem. Pirmā instalācija (lapa vēl nebija kontrolēta)
 * pārlādi NEIZRAISA.
 */
export function PwaRegister() {
  // Teksts UN redzamība vienā stāvoklī: poga parādās tieši tad, kad teksts ir zināms.
  // Atsevišķs `updateReady` karogs ļautu renderēt pogu bez uzraksta, kamēr chunks ielādējas.
  const [updateLabel, setUpdateLabel] = useState<string | null>(null);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;

    const sw = navigator.serviceWorker;
    // Vai lapa JAU bija SW kontrolē mountējoties: tikai tad nākamais
    // `controllerchange` nozīmē atjauninājumu (nevis pirmo instalāciju).
    const hadController = sw.controller !== null;
    let cancelled = false;

    const onControllerChange = () => {
      if (!hadController) return;
      if (reloadGate.getPlace() !== "unknown") {
        void onNewWorker();
      } else {
        void loadUpdateLabel()
          .catch((error: unknown) => {
            // Non-fatāls, tāpat kā reģistrācijas un update kļūmes zemāk: netulkots uzraksts
            // ir noderīgāks nekā pazudusi poga, jo bez tās lietotājs paliek uz vecās versijas.
            console.warn("[pwa] update label load failed", error);
            return updateLabelFallback;
          })
          .then((label) => {
            if (!cancelled) setUpdateLabel(label);
          });
      }
    };

    sw.addEventListener("controllerchange", onControllerChange);

    // Non-fatāls (m12): update kļūme (piem. bezsaiste) nedrīkst lauzt lapu, bet to
    // izvadām debug paritātei ar reģistrācijas kļūdu.
    const warnUpdate = (error: unknown) =>
      console.warn("[pwa] service worker update check failed", error);

    let registration: ServiceWorkerRegistration | null = null;
    sw.register("/sw.js", { updateViaCache: "none" })
      .then((reg) => {
        registration = reg;
        // Aktīvi pārbauda jaunu versiju uzreiz (ne tikai pie navigācijas).
        void reg.update().catch(warnUpdate);
      })
      .catch((error) => {
        // Non-fatāls (m12): reģistrācijas kļūme nedrīkst lauzt lapu.
        console.warn("[pwa] service worker registration failed", error);
      });

    // Atgriežoties cilnē, pārbauda jaunu versiju (PWA bieži paliek atvērta ilgi).
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void registration?.update().catch(warnUpdate);
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      sw.removeEventListener("controllerchange", onControllerChange);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  if (updateLabel === null) return null;

  return (
    <button
      type="button"
      className="pwaUpdateBanner glass"
      onClick={() => window.location.reload()}
    >
      {updateLabel}
    </button>
  );
}
