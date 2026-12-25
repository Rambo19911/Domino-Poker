import { namesOf, SEATS } from "../../lib/classic/scene";
import type { TablePlaces } from "../../lib/classic/tableLayout";
import { isYou, type SeatNames } from "../../lib/classic/tableWords";
import type { ClassicTexts } from "../../lib/classic/texts";
import { scoredPlays, type FivesScene, type ScoredPlay } from "../../lib/fives/scene";
import { fivesTexts, type FivesTexts } from "../../lib/fives/texts";
import type { Locale } from "../../lib/i18n";
import { PlayerName } from "../PlayerName";
import { useLanded } from "./ScoreBurst";

/** The panel lists so many of the round's plays that scored. */
const SCORED_SHOWN = 5;

/**
 * All Fives' side panel, in Classic's place and look: every seat's points with a bar to the
 * target, the round's plays that scored, and what each seat got in the rounds so far. What
 * stands under the seats scrolls where the panel's place is too low for it; a phone has the
 * seats only.
 */
export function FivesPanel({ scene, places: { panel }, t, locale }: { readonly scene: FivesScene; readonly places: TablePlaces; readonly t: ClassicTexts; readonly locale: Locale }) {
  const own = fivesTexts(locale);
  const who: SeatNames = { names: namesOf(scene), self: scene.self };
  const plays = scoredPlays(useLanded(scene.view.laid).down);
  return (
    <aside className="classicPanel fivesPanel" data-frame="corners" style={{ left: panel.x, top: panel.y, width: panel.w, maxHeight: panel.bottom - panel.y }} aria-label={t("scoreLabel")}>
      <header>
        <b>{t("round", { round: scene.round })}</b>
        <span>{t("firstTo", { target: scene.target })}</span>
      </header>
      <Totals scene={scene} who={who} />
      {/* A round that ends brings the list back to its top, where the newest is. */}
      {plays.length + scene.history.length === 0 ? null : (
        <div key={scene.history.length} className="fivesLists" role="group" aria-labelledby="fives-scored fives-rounds" tabIndex={0}>
          <Scored plays={plays} who={who} t={t} own={own} />
          <Rounds scene={scene} who={who} t={t} own={own} />
        </div>
      )}
    </aside>
  );
}

interface ListProps {
  readonly who: SeatNames;
  readonly t: ClassicTexts;
  readonly own: FivesTexts;
}

/** Every seat's points; at the round's end with what they won by it. */
function Totals({ scene: { totals, target, seats, view, verdict }, who }: { readonly scene: FivesScene; readonly who: SeatNames }) {
  const won = verdict === null || verdict.kind === "blockedTie" ? null : verdict;
  return (
    <div className="classicRows">
      {SEATS.map((seat) => (
        <div key={seat} className={`classicRow${isYou(who, seat) ? " me" : ""}${view.turn === seat ? " turn" : ""}`} data-seat={seat}>
          <i aria-hidden="true">{isYou(who, seat) ? "▸" : ""}</i>
          <PlayerName variant="compact" loadout={seats[seat].person.loadout} className="classicRowName">
            {who.names[seat]}
          </PlayerName>
          <span className="classicBar" aria-hidden="true">
            <i style={{ width: `${Math.min(100, (totals[seat] / target) * 100)}%` }} />
          </span>
          <em>{won?.winner === seat ? `+${won.gain}` : ""}</em>
          <b className="classicTotal">{totals[seat]}</b>
        </div>
      ))}
    </div>
  );
}

/** The round's plays that scored, each with the ends that made its points. */
function Scored({ plays, who, t, own }: ListProps & { readonly plays: readonly ScoredPlay[] }) {
  if (plays.length === 0) return null;
  return (
    <>
      <h3 id="fives-scored">{own("scoredThisRound")}</h3>
      <ol className="fivesScored">
        {plays.slice(0, SCORED_SHOWN).map(({ seat, ends, points }, nth) => (
          <li key={plays.length - nth} className={isYou(who, seat) ? "me" : ""}>
            <span>{who.names[seat]}</span>
            <span>{t("addition", { sum: ends.join(" + "), gain: points })}</span>
            <span>+{points}</span>
          </li>
        ))}
      </ol>
    </>
  );
}

/** What each seat got in every round, the round's winner marked; and the round whose result is shown. */
function Rounds({ scene: { history, view, round: now }, who, t, own }: ListProps & { readonly scene: FivesScene }) {
  if (history.length === 0) return null;
  return (
    <>
      <h3 id="fives-rounds">{own("roundsSoFar")}</h3>
      <table className="fivesRounds" aria-labelledby="fives-rounds">
        <thead>
          <tr>
            <td />
            {SEATS.map((seat) => (
              <th key={seat} scope="col">
                {who.names[seat]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...history].reverse().map(({ round, points, seat: winner }) => (
            <tr key={round} className={view.open && round === now ? "now" : ""}>
              <th scope="row" aria-label={t("round", { round })}>
                {round}
              </th>
              {SEATS.map((seat) => (
                <td key={seat} className={seat === winner ? "won" : ""}>
                  {points[seat]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
