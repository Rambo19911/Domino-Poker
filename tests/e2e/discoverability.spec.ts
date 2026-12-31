import { expect, test, type Page } from "@playwright/test";

import { PUBLIC_DOCUMENTS } from "../../apps/web/lib/publicDocuments";
import { PUBLIC_PAGES } from "../../apps/web/lib/publicPages";
import { shellLanguages, shellNav } from "../../apps/web/lib/publicShell";
import { PUBLIC_ROUTES, SITE_URL, YOUTUBE_VIDEO_URL } from "../../apps/web/lib/site";
import { expectLocalPath, getLocal } from "./local-http";

// Atrodamības svīta ar IZSLĒGTU JavaScript (plāna 12.1).
//
// Kā šis atšķiras no jau esošajiem SEO testiem — tas ir vienīgais iemesls, kāpēc fails
// eksistē:
//
// - `metadata.spec.ts` un `structured-data.spec.ts` lasa NEAPSTRĀDĀTU HTTP atbildi. Tie
//   pierāda, ka pareizie baiti tiek nosūtīti.
// - ŠIS fails ielādē to pašu lapu ĪSTĀ pārlūkā ar `javaScriptEnabled: false` un pārbauda
//   REZULTĀTU. Tas sedz to, ko baiti nepierāda: vai saturs ir arī REDZAMS, vai `<h1>` ir
//   tikai viens renderētajā dokumentā, vai saites tiešām navigē bez JavaScript un vai
//   attēli reāli ielādējas.
//
// Tāpēc šeit netiek atkārtoti title/description/canonical/hreflang precīzo vērtību testi —
// tos jau sedz `metadata.spec.ts`. Šeit tiek pārbaudīts tikai tas, kas prasa renderēšanu.
//
// `page.evaluate()` darbojas arī ar izslēgtu JavaScript: Playwright to izpilda izolētā
// utility world, ko lapas JS aizliegums neietekmē. Empīriski pārbaudīts pirms rakstīšanas.
//
// The game's root `/` has one narrow test: its HTML leads to the public pages. The game itself
// needs JavaScript.

test.use({ javaScriptEnabled: false });

/** Visi iekšējie `<a href>` renderētajā dokumentā, kā arī `<img>` src/alt pāri. */
async function collect(page: Page) {
  return page.evaluate(() => ({
    lang: document.documentElement.getAttribute("lang"),
    h1: [...document.querySelectorAll("h1")].map((el) => el.textContent?.trim() ?? ""),
    // Tikai iekšējās saites: ārējās (GitHub, YouTube) nav šī testa atbildība.
    links: [...document.querySelectorAll("a[href]")]
      .map((el) => el.getAttribute("href") ?? "")
      .filter((href) => href.startsWith("/")),
    images: [...document.querySelectorAll("img")].map((el) => ({
      src: el.getAttribute("src") ?? "",
      alt: el.getAttribute("alt"),
      // `naturalWidth > 0` pierāda, ka attēls tiešām ielādējās, nevis tikai deklarēts.
      loaded: el.naturalWidth > 0
    })),
    jsonLd: [...document.querySelectorAll('script[type="application/ld+json"]')].map(
      (el) => el.textContent ?? ""
    )
  }));
}

test.describe("publiskās lapas bez JavaScript", () => {
  for (const doc of PUBLIC_DOCUMENTS) {
    test(`${doc.path} — saturs, virsraksts un valoda renderējas serverī`, async ({ page }) => {
      const response = await page.goto(doc.path);
      // Kanoniskajai adresei jāatbild `200` TIEŠI, bez pāradresācijas ķēdes.
      expect(response?.status(), `${doc.path} statuss`).toBe(200);
      expect(new URL(page.url()).pathname, `${doc.path} nemainīja adresi`).toBe(doc.path);

      const dom = await collect(page);

      // `<html lang>` jau sākotnējā dokumentā, ne pēc hidratācijas (D5). Bez JS hidratācija
      // nekad nenotiek, tāpēc šī vērtība var nākt TIKAI no servera.
      expect(dom.lang, `${doc.path} html lang`).toBe(doc.locale);

      // Tieši viens `h1`: otrs paslēptos aiz pirmā, ja tests skatītos tikai uz pirmo.
      expect(dom.h1, `${doc.path} h1 skaits`).toHaveLength(1);
      expect(dom.h1[0]).toBe(doc.heading);
      await expect(page.locator("h1"), `${doc.path} h1 nav redzams`).toBeVisible();

      // Būtiskais teksts ir REDZAMS, ne tikai klāt DOM. Slieksnis ir čaulas-vs-satura
      // trauksmes stieple, nevis satura kontrakts: mazākā reālā lapa (`/en/about`) dod 862
      // rakstzīmes, tukša čaula dotu dažus desmitus. Precīzos tekstus sedz `publicContent`
      // unit testi un `metadata.spec.ts`.
      const main = page.locator("main.publicMain");
      await expect(main, `${doc.path} pamatteksts nav redzams`).toBeVisible();
      expect(
        (await main.innerText()).trim().length,
        `${doc.path} pamatteksts par īsu — lapa, iespējams, renderēta tukša`
      ).toBeGreaterThan(400);

      // Kur ievads eksistē (visur, izņemot `/rules`, kas saturu būvē no noteikumu
      // dokumenta), tam jābūt redzamam.
      const lead = page.locator(".publicLead");
      if ((await lead.count()) > 0) {
        await expect(lead, `${doc.path} ievads nav redzams`).toBeVisible();
        expect(
          (await lead.innerText()).trim().length,
          `${doc.path} ievads ir tukšs`
        ).toBeGreaterThan(40);
      }

      // JSON-LD ir parsējams jau bez JavaScript (satura, ne skaita pārbaude —
      // `structured-data.spec.ts` sedz precīzo mezglu sastāvu).
      expect(dom.jsonLd.length, `${doc.path} JSON-LD bloku skaits`).toBeGreaterThan(0);
      for (const block of dom.jsonLd) {
        expect(() => JSON.parse(block), `${doc.path} JSON-LD nav parsējams`).not.toThrow();
      }
    });
  }

  test("the game's root has the links to the public pages in the HTML the server sends, and shows none", async ({ page }) => {
    // The game's screen shows no links (the owner, 2026-12-26). They are in Settings, under
    // About; the same ones stand hidden in the page, so that a crawler finds the pages from `/`.
    // The game itself does not run without JavaScript, and nobody says so here.
    const response = await page.goto("/");
    expect(response?.status(), "/ statuss").toBe(200);
    const links = page.locator("main nav[hidden] a[href]");
    expect(await links.evaluateAll((all) => all.map((link) => link.getAttribute("href")))).toEqual(PUBLIC_PAGES.map((item) => PUBLIC_ROUTES.en[item]));
    await expect(page.locator("main a:visible")).toHaveCount(0);
  });

  test("katrā lapā ir pilna, rāpojama navigācija uz visām publiskajām lapām", async ({ page }) => {
    // It walks through every public page, in every language.
    test.slow();
    for (const doc of PUBLIC_DOCUMENTS) {
      await page.goto(doc.path);
      const { links } = await collect(page);

      // Katra tās pašas valodas publiskā lapa ir sasniedzama ar parastu `<a href>`. A page
      // in a language the site's section is not written in has no page beside it.
      const beside = PUBLIC_DOCUMENTS.filter((other) => other.locale === doc.locale);
      const nav = (shellNav(doc)?.items ?? []).map((item) => item.href);
      expect(nav, `${doc.path} navigācija`).toEqual(beside.length > 1 ? beside.map((other) => other.path) : []);
      for (const href of nav) {
        expect(links, `${doc.path} trūkst saites uz ${href}`).toContain(href);
      }
      // Saite uz katru citu lapas valodu un uz spēli.
      const languages = shellLanguages(doc);
      expect(languages.length, `${doc.path} citu valodu skaits`).toBe(Object.keys(doc.alternates).length - 1);
      for (const language of languages) {
        expect(links, `${doc.path} trūkst saites uz ${language.locale}`).toContain(language.href);
      }
      expect(links, `${doc.path} trūkst saites uz spēli`).toContain("/");
      expect(links, `${doc.path} trūkst lapas pašas saites uz spēli`).toContain(doc.play.href);

      for (const href of links) expectLocalPath(href);
    }
  });

  test("saites tiešām navigē bez JavaScript", async ({ page }) => {
    // Rāpojamība nav tikai `href` esamība DOM: ja navigācija būtu piesieta JS klausītājam,
    // `href` varētu būt pareizs, bet klikšķis nedarītu neko. Ar izslēgtu JS to var pierādīt.
    await page.goto(PUBLIC_ROUTES.en.home);
    await page.locator(`.publicNav a[href="${PUBLIC_ROUTES.en.rules}"]`).click();
    await expect(page).toHaveURL(new RegExp(`${PUBLIC_ROUTES.en.rules}$`));

    // Valodas saite pārved uz to pašu lapu otrā valodā, nevis uz sākumlapu.
    await page.locator(".publicLangLink").click();
    await expect(page).toHaveURL(new RegExp(`${PUBLIC_ROUTES.lv.rules}$`));
    expect(await page.locator("html").getAttribute("lang")).toBe("lv");
  });

  test("attēliem ir alt teksts, un tie ielādējas arī bez JavaScript", async ({ page }) => {
    // It walks through every public page, in every language.
    test.slow();
    let checked = 0;
    for (const doc of PUBLIC_DOCUMENTS) {
      await page.goto(doc.path);

      // Ekrānattēli ir `loading="lazy"`, tāpēc uzreiz pēc ielādes `naturalWidth` vēl var būt
      // `0` — pārbaude bez šī soļa būtu sacīkste, nevis apgalvojums. Katrs attēls tiek
      // ieritināts skatā, un pēc tam tiek gaidīts, līdz visi ir `complete`.
      const images = page.locator("main.publicMain img");
      for (let index = 0; index < (await images.count()); index += 1) {
        await images.nth(index).scrollIntoViewIfNeeded();
      }
      await expect
        .poll(
          () =>
            page.evaluate(() =>
              [...document.querySelectorAll("main.publicMain img")].every(
                (img) => (img as HTMLImageElement).complete
              )
            ),
          { message: `${doc.path} attēli neieladējās noteiktajā laikā` }
        )
        .toBe(true);

      for (const image of (await collect(page)).images) {
        expect(image.src, `${doc.path} attēls bez src`).not.toBe("");
        // `alt=""` ir derīgs dekoratīvam attēlam, bet šie ir satura ekrānattēli — tukšs alt
        // tiem nozīmētu, ka nezinošam lietotājam saturs pazūd.
        expect((image.alt ?? "").trim().length, `${doc.path} attēls bez alt: ${image.src}`)
          .toBeGreaterThan(0);
        expect(image.loaded, `${doc.path} attēls neielādējās: ${image.src}`).toBe(true);
        checked += 1;
      }
    }
    // Sarga sargs: ja ekrānattēli kādreiz pazustu, cikls būtu tukšs un tests zaļš par neko.
    expect(checked, "nevienā publiskajā lapā nav attēlu").toBeGreaterThan(0);
  });

  test("on a phone the way into the game is seen without scrolling", async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: 390, height: 844 });
    for (const doc of PUBLIC_DOCUMENTS) {
      await page.goto(doc.path);
      const play = page.locator(".publicPlayNow a").first();
      await expect(play, doc.path).toHaveText(doc.play.label);
      await expect(play, doc.path).toHaveAttribute("href", doc.play.href);
      await expect(play, doc.path).toBeInViewport({ ratio: 1 });
    }
  });

  test("the overview has the game's video beside the way into the game, and no other page has it", async ({ page }) => {
    test.slow();
    for (const doc of PUBLIC_DOCUMENTS) {
      await page.goto(doc.path);
      const video = page.locator(".publicPlayNow").getByRole("link", { name: "YouTube" });
      await expect(video, doc.path).toHaveCount(doc.page === "home" ? 1 : 0);
      if (doc.page !== "home") continue;
      await expect(video).toHaveAttribute("href", YOUTUBE_VIDEO_URL);
      for (const width of [1366, 390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        const [play, watch] = await Promise.all([page.locator(".publicPlayNow a").first(), video].map(async (link) => (await link.boundingBox())!));
        // Side by side, or one under the other where there is no room; never one over the other or cut off.
        expect(watch!.x >= play!.x + play!.width || watch!.y >= play!.y + play!.height, `${doc.path} at ${width}`).toBe(true);
        expect(watch!.x + watch!.width, `${doc.path} at ${width}`).toBeLessThanOrEqual(width);
        if (width === 1366) expect(watch!.y).toBe(play!.y);
        expect(watch!.height).toBe(play!.height);
      }
    }
  });

  test("slīpsvītras variants novirza uz canonical ar VIENU pāradresāciju", async ({ request }) => {
    for (const doc of PUBLIC_DOCUMENTS) {
      const withSlash = `${doc.path}/`;
      expectLocalPath(withSlash);

      const baseURL = test.info().project.use.baseURL!;
      const response = await request.get(new URL(withSlash, baseURL).href, { maxRedirects: 0 });

      // Viena pāradresācija, ne ķēde: `maxRedirects: 0` atgriež pašu `3xx`.
      expect(response.status(), `${withSlash} statuss`).toBeGreaterThanOrEqual(300);
      expect(response.status(), `${withSlash} statuss`).toBeLessThan(400);

      // Mērķis ir tieši canonical ceļš — konsekventi ar to, ko izdod `<link rel=canonical>`
      // un sitemap. Salīdzina `pathname`, jo `Location` var būt relatīva vai absolūta.
      const location = response.headers()["location"] ?? "";
      const target = new URL(location, baseURL).pathname;
      expect(target, `${withSlash} Location`).toBe(doc.path);

      // 12.1 pēdējā punkta kodols: novirzes mērķis un CANONICAL ir viens un tas pats ceļš,
      // nevis divas atšķirīgas "pareizās" formas. Bez šī abas puses varētu būt iekšēji
      // konsekventas un tomēr norādīt uz dažādām adresēm.
      expect(new URL(doc.url).pathname, `${doc.path} canonical ceļš`).toBe(target);
      expect(new URL(doc.url).origin).toBe(SITE_URL.origin);

      // Un mērķis pats atbild `200` bez tālākas pāradresācijas.
      await getLocal(request, doc.path);
    }
  });
});
