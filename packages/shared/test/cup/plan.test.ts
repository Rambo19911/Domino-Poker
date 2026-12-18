import { describe, expect, it } from "vitest";

import { CUP_CONFIG } from "../../src/cup/config.js";
import { plan, type Stage } from "../../src/cup/plan.js";

/** Players who leave a stage for the next one, by the stage's own rule. */
function advancing(stage: Stage): number {
  switch (stage.rule) {
    case "heats":
      return stage.tables + stage.lucky;
    case "top2":
      return stage.tables * 2;
    case "win":
      return stage.tables;
    case "final":
      return 0;
  }
}

const isPowerOfTwo = (value: number): boolean => Number.isInteger(Math.log2(value));

describe("plan: the examples of the rules page", () => {
  it("9 players: 3 heats tables with 3 bots, winners plus 1 runner-up, then the final", () => {
    expect(plan(9)).toEqual([
      { index: 0, rule: "heats", name: "heats", players: 9, tables: 3, lucky: 1, bots: 3, rounds: 7 },
      { index: 1, rule: "final", name: "final", players: 4, tables: 1, bots: 0, rounds: 40 }
    ]);
  });

  it("22 players: 6 heats tables with 2 bots, 6 + 2 through, semifinals, final", () => {
    expect(plan(22)).toEqual([
      { index: 0, rule: "heats", name: "heats", players: 22, tables: 6, lucky: 2, bots: 2, rounds: 7 },
      { index: 1, rule: "top2", name: "semifinals", players: 8, tables: 2, rounds: 20 },
      { index: 2, rule: "final", name: "final", players: 4, tables: 1, bots: 0, rounds: 40 }
    ]);
  });

  it("100 players: 25 full heats tables, 25 + 7 through, 32 (top two), 16, final", () => {
    expect(plan(100)).toEqual([
      { index: 0, rule: "heats", name: "heats", players: 100, tables: 25, lucky: 7, bots: 0, rounds: 7 },
      { index: 1, rule: "top2", name: "roundOf", players: 32, tables: 8, rounds: 7 },
      { index: 2, rule: "win", name: "semifinals", players: 16, tables: 4, rounds: 20 },
      { index: 3, rule: "final", name: "final", players: 4, tables: 1, bots: 0, rounds: 40 }
    ]);
  });

  it("298 players: 75 heats tables with 2 bots, 75 + 53 through, 128 (top two), 64, 16, final", () => {
    expect(plan(298)).toEqual([
      { index: 0, rule: "heats", name: "heats", players: 298, tables: 75, lucky: 53, bots: 2, rounds: 7 },
      { index: 1, rule: "top2", name: "roundOf", players: 128, tables: 32, rounds: 7 },
      { index: 2, rule: "win", name: "roundOf", players: 64, tables: 16, rounds: 7 },
      { index: 3, rule: "win", name: "semifinals", players: 16, tables: 4, rounds: 20 },
      { index: 4, rule: "final", name: "final", players: 4, tables: 1, bots: 0, rounds: 40 }
    ]);
  });

  it("998 players: 250 heats tables with 2 bots, 250 + 6 through, 256, 64, 16, final", () => {
    expect(plan(998)).toEqual([
      { index: 0, rule: "heats", name: "heats", players: 998, tables: 250, lucky: 6, bots: 2, rounds: 7 },
      { index: 1, rule: "win", name: "roundOf", players: 256, tables: 64, rounds: 7 },
      { index: 2, rule: "win", name: "roundOf", players: 64, tables: 16, rounds: 7 },
      { index: 3, rule: "win", name: "semifinals", players: 16, tables: 4, rounds: 20 },
      { index: 4, rule: "final", name: "final", players: 4, tables: 1, bots: 0, rounds: 40 }
    ]);
  });
});

describe("plan: how many rounds a table of a stage plays", () => {
  it("the heats and the stages before the semifinals play 7, the semifinals 20, the final 40", () => {
    expect(plan(298).map((stage) => [stage.name, stage.players, stage.rounds])).toEqual([
      ["heats", 298, 7],
      ["roundOf", 128, 7],
      ["roundOf", 64, 7],
      ["semifinals", 16, 20],
      ["final", 4, 40]
    ]);
  });

  it("a field of four or fewer plays only the final, and plays the final's 40", () => {
    for (const n of [1, 2, 3, 4]) {
      expect(plan(n).map((stage) => stage.rounds)).toEqual([40]);
    }
  });

  it("for every field size each stage plays what the config says for its name", () => {
    for (let n = 1; n <= 2000; n += 1) {
      for (const stage of plan(n)) {
        expect(stage.rounds, `plan(${n}) stage ${stage.index}`).toBe(CUP_CONFIG.roundsByStage[stage.name]);
      }
    }
  });
});

describe("plan: small fields", () => {
  it("four or fewer players go straight to one final table, bots fill the empty seats", () => {
    expect(plan(4)).toEqual([{ index: 0, rule: "final", name: "final", players: 4, tables: 1, bots: 0, rounds: 40 }]);
    expect(plan(3)).toEqual([{ index: 0, rule: "final", name: "final", players: 3, tables: 1, bots: 1, rounds: 40 }]);
    expect(plan(1)).toEqual([{ index: 0, rule: "final", name: "final", players: 1, tables: 1, bots: 3, rounds: 40 }]);
  });

  it("five players need heats: two tables, both runners-up advance", () => {
    expect(plan(5)).toEqual([
      { index: 0, rule: "heats", name: "heats", players: 5, tables: 2, lucky: 2, bots: 3, rounds: 7 },
      { index: 1, rule: "final", name: "final", players: 4, tables: 1, bots: 0, rounds: 40 }
    ]);
  });

  it("13 to 16 players fill four heats tables and no runner-up advances", () => {
    expect(plan(13)[0]).toMatchObject({ tables: 4, lucky: 0, bots: 3 });
    expect(plan(16)[0]).toMatchObject({ tables: 4, lucky: 0, bots: 0 });
    expect(plan(16)).toHaveLength(2);
    expect(plan(17)[0]).toMatchObject({ tables: 5, lucky: 3, bots: 3 });
  });
});

describe("plan: the stage after the heats", () => {
  it("is played top-two when it has 8, 32, 128 or 512 players and winner-only otherwise", () => {
    const secondStage = (n: number) => {
      const stage = plan(n)[1]!;
      return [stage.players, stage.rule];
    };
    expect(secondStage(32)).toEqual([8, "top2"]);
    expect(secondStage(64)).toEqual([16, "win"]);
    expect(secondStage(128)).toEqual([32, "top2"]);
    expect(secondStage(256)).toEqual([64, "win"]);
    expect(secondStage(512)).toEqual([128, "top2"]);
    expect(secondStage(1024)).toEqual([256, "win"]);
    expect(secondStage(2000)).toEqual([512, "top2"]);
  });

  it("is called semifinals with 8 or 16 players and round-of-p above that", () => {
    const names = (n: number) => plan(n).map((stage) => `${stage.name}:${stage.players}`);
    expect(names(32)).toEqual(["heats:32", "semifinals:8", "final:4"]);
    expect(names(64)).toEqual(["heats:64", "semifinals:16", "final:4"]);
    expect(names(2000)).toEqual([
      "heats:2000",
      "roundOf:512",
      "roundOf:256",
      "roundOf:64",
      "semifinals:16",
      "final:4"
    ]);
  });

  it("keeps the same alternation above the sizes the rules page lists", () => {
    expect(plan(5000).map((stage) => [stage.rule, stage.players])).toEqual([
      ["heats", 5000],
      ["top2", 2048],
      ["win", 1024],
      ["win", 256],
      ["win", 64],
      ["win", 16],
      ["final", 4]
    ]);
  });
});

describe("plan: every field from 1 to 2 000", () => {
  const fields = Array.from({ length: 2000 }, (_, i) => i + 1);

  it("uses at most three bots, and only where a table cannot be filled with people", () => {
    for (const n of fields) {
      const [first, ...later] = plan(n);
      const bots = first!.rule === "heats" || first!.rule === "final" ? first!.bots : -1;
      expect(bots, `n=${n}`).toBe(first!.tables * 4 - n);
      expect(bots, `n=${n}`).toBeGreaterThanOrEqual(0);
      expect(bots, `n=${n}`).toBeLessThanOrEqual(3);
      for (const stage of later) {
        expect("bots" in stage ? stage.bots : 0, `n=${n} stage ${stage.index}`).toBe(0);
      }
    }
  });

  it("from the minimum field of 9 up, leaves at most one seat per table to a bot", () => {
    for (const n of fields.filter((field) => field >= 9)) {
      const heats = plan(n)[0]!;
      // People are spread evenly, so the emptiest table has floor(n / tables) of them.
      expect(Math.floor(n / heats.tables), `n=${n}`).toBeGreaterThanOrEqual(3);
    }
    // Below the minimum it can be two: 5 players sit 3 and 2.
    expect(Math.floor(5 / plan(5)[0]!.tables)).toBe(2);
  });

  it("never promises more runner-up places than there are heats tables", () => {
    for (const n of fields.filter((field) => field > 4)) {
      const heats = plan(n)[0]!;
      if (heats.rule !== "heats") throw new Error(`n=${n} has no heats`);
      expect(heats.lucky, `n=${n}`).toBeGreaterThanOrEqual(0);
      expect(heats.lucky, `n=${n}`).toBeLessThanOrEqual(heats.tables);
      // Every table has a runner-up to send: at least two people sit at each.
      expect(Math.floor(n / heats.tables), `n=${n}`).toBeGreaterThanOrEqual(2);
      // From the minimum field up, a runner-up place is never guaranteed.
      if (n >= 9) expect(heats.lucky, `n=${n}`).toBeLessThan(heats.tables);
    }
  });

  it("fills every later stage exactly: a power of two, four to a table", () => {
    for (const n of fields) {
      const stages = plan(n);
      stages.forEach((stage, i) => expect(stage.index, `n=${n}`).toBe(i));
      for (const stage of stages.slice(1)) {
        expect(isPowerOfTwo(stage.players), `n=${n} stage ${stage.index}`).toBe(true);
        expect(stage.tables * 4, `n=${n} stage ${stage.index}`).toBe(stage.players);
      }
    }
  });

  it("sends exactly as many players forward as the next stage seats", () => {
    for (const n of fields) {
      const stages = plan(n);
      for (let i = 0; i + 1 < stages.length; i += 1) {
        expect(advancing(stages[i]!), `n=${n} stage ${i}`).toBe(stages[i + 1]!.players);
      }
    }
  });

  it("ends with one final table of four seats and has no other final", () => {
    for (const n of fields) {
      const stages = plan(n);
      const last = stages[stages.length - 1]!;
      expect(last.rule, `n=${n}`).toBe("final");
      expect(last.tables, `n=${n}`).toBe(1);
      if (n >= 4) expect(last.players, `n=${n}`).toBe(4);
      expect(stages.filter((stage) => stage.rule === "final"), `n=${n}`).toHaveLength(1);
      expect(stages.filter((stage) => stage.rule === "heats").length, `n=${n}`).toBe(n > 4 ? 1 : 0);
    }
  });
});

describe("plan: the owner-approved prototype", () => {
  /** `plan(n)` of docs/mockups/2026-12-growth/lobby-hub.html, kept as written there. */
  function prototypePlan(n: number) {
    if (n <= 4) return [{ name: "Final", players: n, tables: 1, rule: "final" }];
    const t1 = Math.ceil(n / 4); let L = 4; while (L < t1) L *= 2;
    const st: Array<Record<string, unknown>> = [{ name: "Heats", players: n, tables: t1, rule: "heats", lucky: L - t1, bots: t1 * 4 - n }];
    for (let p = L; p > 4;) { const two = [8, 32, 128, 512].includes(p); st.push({ name: p <= 16 ? "Semifinals" : "Round of " + p, players: p, tables: p / 4, rule: two ? "top2" : "win" }); p = two ? p / 2 : p / 4; }
    st.push({ name: "Final", players: 4, tables: 1, rule: "final" });
    return st;
  }

  const shownName = (stage: Stage): string =>
    ({ heats: "Heats", semifinals: "Semifinals", roundOf: `Round of ${stage.players}`, final: "Final" })[stage.name];

  it("gives the same path, with the same names, for every field from 1 to 2 000", () => {
    for (let n = 1; n <= 2000; n += 1) {
      const ours = plan(n).map((stage) => ({
        name: shownName(stage),
        players: stage.players,
        tables: stage.tables,
        rule: stage.rule,
        ...(stage.rule === "heats" ? { lucky: stage.lucky, bots: stage.bots } : {})
      }));
      expect(ours, `n=${n}`).toEqual(prototypePlan(n));
    }
  });
});
