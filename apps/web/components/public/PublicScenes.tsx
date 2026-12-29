import type { PageScene } from "../../lib/teams/rulesPage";

/**
 * What a part of the game gives, told as in the game itself: a large picture on clear ground beside a few large words,
 * the next one the other way round.
 */
export function PublicScenes({ scenes }: { readonly scenes: readonly PageScene[] }) {
  return (
    <div className="publicScenes">
      {scenes.map(({ picture, title: [white, gold], more }) => (
        <section className="publicScene" key={picture.src}>
          <img {...picture} decoding="async" />
          <div>
            <h2>
              {white} <span>{gold}</span>
            </h2>
            <p>{more}</p>
          </div>
        </section>
      ))}
    </div>
  );
}
