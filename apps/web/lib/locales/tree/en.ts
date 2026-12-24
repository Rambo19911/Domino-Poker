/** English. This file defines the keys: every other language has the same ones, with the same placeholders. */
export const en = {
  treeStep1: "Seedling",
  treeStep2: "Sapling",
  treeStep3: "Coin Tree",
  treeStep4: "Crown Tree",
  treeStep5: "Star Tree",
  treePlantTitle: "Plant your tree",
  treePlantText: "Plant it once, for coins. After that, each day you finish a game it gives a fruit with coins. More played days and more coins let it grow. A day without a game costs nothing.",
  treeText: {
    one: "{count} played day so far. Each day you finish a game a fruit grows; the last {keep} wait for you.",
    other: "{count} played days so far. Each day you finish a game a fruit grows; the last {keep} wait for you."
  },
  treeCollect: "Collect {coins}",
  treeNoFruit: "No fruit now. Finish a game today and one grows.",
  treeCollected: "Collected today. The next fruit grows on your next played day.",
  treePerDay: "{coins} a played day",
  treePayback: {
    one: "pays back in {count} played day",
    other: "pays back in {count} played days"
  },
  treeNeedsDays: {
    one: "needs {count} day",
    other: "needs {count} days"
  },
  treeNow: "Now",
  treeGrown: "Grown",
  treePlant: "Plant it for {coins}",
  treeGrow: "Grow it for {coins}",
  treeCoinsShort: "{have} of {price} coins",
  treeDaysShort: {
    one: "{count} more played day to grow",
    other: "{count} more played days to grow"
  },
  treeAskPlant: {
    one: "Plant a {name} for {price} coins? It adds {coins} coins to each played day, so it pays back in {count} played day. This cannot be undone.",
    other: "Plant a {name} for {price} coins? It adds {coins} coins to each played day, so it pays back in {count} played days. This cannot be undone."
  },
  treeAskGrow: {
    one: "Grow it into a {name} for {price} coins? It adds {coins} coins to each played day, so it pays back in {count} played day. This cannot be undone.",
    other: "Grow it into a {name} for {price} coins? It adds {coins} coins to each played day, so it pays back in {count} played days. This cannot be undone."
  },
  treeAskNo: "Not now",
  treeAskYes: "Grow",
  treeFull: "Your tree is fully grown.",
  treeReset: "A new day in {time}",
  treeOnCard: "Domino Tree: {name}",
  treeError: "Could not do that right now. Try again."
} as const;
