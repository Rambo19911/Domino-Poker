/** English. This file defines the keys: every other language has the same ones, with the same placeholders. */
export const en = {
  dailyTitle: "Daily Rewards",
  dailyTabs: "Parts of the window",
  dailyTabTasks: "Tasks",
  dailyTabWheel: "Wheel",
  dailyTabTree: "Tree",
  dailyTabPuzzles: "Puzzles",
  dailyWaits: "something waits here",
  wheelReady: {
    one: "{count} spin ready",
    other: "{count} spins ready"
  },
  wheelNone: "Play for a spin",
  wheelDone: "All spins used today",
  wheelRule: "Finish a game, win or lose, and get a free spin. Up to {spins} a day. Slots, practice pyramids and puzzles do not count.",
  wheelSpin: "Spin",
  wheelSkip: "Skip",
  wheelPlay: "Play a game",
  wheelTomorrow: "Come back tomorrow",
  wheelGolden: "Golden spin",
  wheelGoldenTitle: "Your golden spin",
  wheelGoldenReady: "Golden spin ready",
  wheelGoldenIn: {
    one: "{count} more spin day to a golden spin",
    other: "{count} more spin days to a golden spin"
  },
  wheelRingOpens: "The ring opens",
  wheelRing: "RING",
  wheelRespin: "+{coins} and a new spin",
  wheelOdds: "All {fields} fields have the same chance: 1 in {fields}. The arrows pay {coins} and spin again.",
  wheelRingOdds: "0-0 opens the ring: {prizes}, 1 in {fields} each. On average a spin pays {average} coins.",
  wheelGoldenOdds: "The ring: {prizes}, 1 in {fields} each. On average it pays {average} coins.",
  wheelReset: "New spins in {time}",
  wheelLate: "Yesterday's spins: use them in {time}",
  wheelMarks: "Spins today: {ready} ready, {used} used, {spins} at most",
  wheelError: "Could not spin right now. Try again.",
  dailyGoal: {
    one: "Win a game with {count} round on {difficulty}",
    other: "Win a game with {count} rounds on {difficulty}"
  },
  weeklyGoalMp: {
    one: "Play and finish {count} multiplayer game",
    other: "Play and finish {count} multiplayer games"
  },
  weeklyGoalWinEpic: {
    one: "Win {count} game with {rounds} rounds on Epic",
    other: "Win {count} games with {rounds} rounds on Epic"
  }
} as const;
