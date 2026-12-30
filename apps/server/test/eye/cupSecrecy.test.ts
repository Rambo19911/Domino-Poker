import { describe } from "vitest";

import { itPlaysFiftyGamesTwice, listenToTheLog } from "./twins.js";

listenToTheLog();

describe("a table of the cup with Crystal Eye is, for whoever may not know of it, the same table without it", () => {
  itPlaysFiftyGamesTwice("cup");
});
