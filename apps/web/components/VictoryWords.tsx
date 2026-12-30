import type { VictoryWinner } from "../lib/victory/winner";
import { PlayerName } from "./PlayerName";

/** With more letters than this a name is written smaller. */
const LONG_NAME = 12;

export interface WordsProps {
  /** What the winner is called, over the name. */
  readonly title: string;
  readonly winner: VictoryWinner;
  readonly titleId?: string;
  readonly nameId?: string;
}

/** Who has won: what they are called, and their name on the nameplate they wear. */
export function VictoryWords({ title, winner, titleId, nameId }: WordsProps) {
  return (
    <div className="victoryWords">
      <p className="victoryTitle" id={titleId}>{title}</p>
      <PlayerName as="strong" variant="full" loadout={winner.loadout} className="victoryName" id={nameId} data-long={winner.name.length > LONG_NAME || undefined}>
        {winner.name}
      </PlayerName>
    </div>
  );
}
