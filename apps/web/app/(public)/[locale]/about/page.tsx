import { PublicPageShell } from "../../../../components/public/PublicPageShell";
import { getAbout } from "../../../../lib/publicContent";
import { publicMetadataOf, publicStaticParams, resolvePublicPage } from "../../../../lib/publicPage";
import { GITHUB_REPO_URL } from "../../../../lib/site";

export function generateStaticParams() {
  return publicStaticParams("about");
}

export const generateMetadata = publicMetadataOf("about");

export default async function AboutPage({
  params
}: {
  readonly params: Promise<{ locale: string }>;
}) {
  const { locale, doc } = await resolvePublicPage(params, "about");
  const about = getAbout(locale);

  return (
    <PublicPageShell doc={doc}>
      <p className="publicLead">{about.intro}</p>
      {/* Fakti ir termins–vērtība pāri, tāpēc `<dl>` ir pareizā semantika. */}
      <dl className="publicFacts">
        {about.facts.map((fact) => (
          <div className="publicFact" key={fact.label}>
            <dt>{fact.label}</dt>
            <dd>
              {fact.value === GITHUB_REPO_URL ? (
                <a href={GITHUB_REPO_URL} rel="noopener noreferrer">
                  {GITHUB_REPO_URL}
                </a>
              ) : (
                fact.value
              )}
            </dd>
          </div>
        ))}
      </dl>
      {about.coinsNotes.map((paragraph) => (
        <p key={paragraph} className="publicNote">
          {paragraph}
        </p>
      ))}
    </PublicPageShell>
  );
}
