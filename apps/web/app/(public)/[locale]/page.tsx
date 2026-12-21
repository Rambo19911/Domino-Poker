import type { Metadata } from "next";

import { JsonLd } from "../../../components/JsonLd";
import { PublicFigure } from "../../../components/public/PublicFigure";
import { PublicPageShell } from "../../../components/public/PublicPageShell";
import { gameStructuredData } from "../../../lib/gameStructuredData";
import { getHome, getScreenshots } from "../../../lib/publicContent";
import { publicPageMetadata, publicStaticParams, resolvePublicPage } from "../../../lib/publicPage";

// Metadati ir Server Component robežā un lasa to pašu kontrakta dokumentu, ko lapa,
// tāpēc redzamais saturs un `<title>`/apraksts nevar aiziet viens no otra.
export function generateStaticParams() {
  return publicStaticParams("home");
}

export async function generateMetadata({
  params
}: {
  readonly params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { doc } = await resolvePublicPage(params, "home");
  return publicPageMetadata(doc);
}

export default async function PublicHomePage({
  params
}: {
  readonly params: Promise<{ locale: string }>;
}) {
  const { locale, doc } = await resolvePublicPage(params, "home");
  const home = getHome(locale);
  const screenshots = getScreenshots(locale);

  return (
    <PublicPageShell doc={doc}>
      {/* Spēles entītija. Tikai šeit: abas valodu versijas apraksta VIENU spēli ar kopīgu
          `@id`, un atkārtošana pārējās lapās to tikai dublētu. */}
      <JsonLd data={gameStructuredData(locale)} />
      <p className="publicLead">{home.intro}</p>
      {home.sections.map((section) => (
        <section className="publicSection" key={section.heading}>
          <h2>{section.heading}</h2>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </section>
      ))}

      <section className="publicSection" id="screenshots">
        <h2>{home.galleryHeading}</h2>
        <div className="publicGallery">
          {screenshots.map((image) => (
            <PublicFigure image={image} key={image.slug} />
          ))}
        </div>
      </section>
    </PublicPageShell>
  );
}
