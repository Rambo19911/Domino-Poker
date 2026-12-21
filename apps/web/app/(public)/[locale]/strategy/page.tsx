import { PublicPageShell } from "../../../../components/public/PublicPageShell";
import { getStrategy } from "../../../../lib/publicContent";
import { publicMetadataOf, publicStaticParams, resolvePublicPage } from "../../../../lib/publicPage";

export function generateStaticParams() {
  return publicStaticParams("strategy");
}

export const generateMetadata = publicMetadataOf("strategy");

export default async function StrategyPage({
  params
}: {
  readonly params: Promise<{ locale: string }>;
}) {
  const { locale, doc } = await resolvePublicPage(params, "strategy");
  const strategy = getStrategy(locale);

  return (
    <PublicPageShell doc={doc}>
      <p className="publicLead">{strategy.intro}</p>
      {strategy.sections.map((section) => (
        <section className="publicSection" key={section.heading}>
          <h2>{section.heading}</h2>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </section>
      ))}
      <p className="publicNote">{strategy.disclaimer}</p>
    </PublicPageShell>
  );
}
