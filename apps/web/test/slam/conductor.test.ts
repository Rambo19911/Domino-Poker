import { describe, expect, it } from "vitest";

import { conduct, HOLD_AT_MOST_MS, START, type SlamCommand, type SlamEvent } from "../../lib/slam/conductor";

/** From the play to the strike of a slam that has no pause of its own. */
const FLIGHT = 495;

/** A table with a clock of its own; a play is a word here. */
function table() {
  let state = START as ReturnType<typeof conduct<string>>["state"];
  const seen: { readonly at: number; readonly did: string }[] = [];
  const send = (now: number, ...events: SlamEvent<string>[]): string[] => {
    const did = events.flatMap((event) => {
      const step = conduct(state, event, now);
      state = step.state;
      return step.commands.map(said);
    });
    seen.push(...did.map((what) => ({ at: now, did: what })));
    return did;
  };
  return { send, seen, /** Frame after frame, `from` to `to`. */ run: (from: number, to: number) => { for (let now = from; now <= to; now += 5) send(now, { type: "tick" }); } };
}

const said = (command: SlamCommand<string>): string =>
  command.do === "cue" ? `${command.cue}${command.heard ? "" : " (silent)"}` : command.do === "clear" ? "clear" : `${command.do} ${command.play}`;
const play = (name: string, flight = FLIGHT): SlamEvent<string> => ({ type: "play", play: name, flight });
const at = (seen: readonly { readonly at: number; readonly did: string }[], did: string) => seen.filter((step) => step.did === did).map((step) => step.at);

describe("the order of a table's effects", () => {
  it("starts a slam only once its tile is in its place on the screen", () => {
    const { send, seen, run } = table();
    expect(send(0, play("6-6"))).toEqual(["clear"]);
    run(5, 100);
    expect(seen.map(({ did }) => did)).toEqual(["clear"]);
    expect(send(100, { type: "placed" })).toEqual(["throw 6-6"]);
    run(105, 1000);
    expect(at(seen, "strike 6-6")).toEqual([595]);
  });

  it("ends the slam before with a new tile at once, and tells of its landing", () => {
    const { send, seen, run } = table();
    send(0, play("6-6"), { type: "placed" });
    run(5, 300);
    expect(send(300, play("5-5"), { type: "placed" })).toEqual(["clear", "landed", "throw 5-5"]);
    run(305, 2000);
    expect(at(seen, "strike 6-6")).toEqual([]);
    expect(at(seen, "strike 5-5")).toEqual([795]);
    // One that has struck only has its last sparks taken away.
    expect(send(2000, play("4-4"))).toEqual(["clear"]);
  });

  it("strikes once for two tiles 50 ms apart, and sounds each of them once", () => {
    const { send, seen, run } = table();
    send(0, play("6-6"), { type: "placed" });
    run(5, 45);
    send(50, play("5-5"), { type: "placed" });
    run(55, 3000);
    expect(seen.map(({ did }) => did)).toEqual(["clear", "throw 6-6", "clear", "landed", "throw 5-5", "strike 5-5", "landed"]);
    expect(at(seen, "landed")).toEqual([50, 545]);
  });

  it("keeps the trick, the round's points and the winner back until the strike, and lets them go in their order", () => {
    const { send, seen, run } = table();
    send(0, play("0-0"), { type: "placed" }, { type: "trickEnd" }, { type: "roundEnd" });
    run(5, 490);
    expect(seen.map(({ did }) => did)).toEqual(["clear", "throw 0-0"]);
    expect(send(495, { type: "tick" })).toEqual(["strike 0-0", "landed", "trickEnd", "clear", "roundEnd"]);
    // After the strike nothing waits. The table's windows open with no effect behind them.
    expect(send(900, { type: "trickEnd" })).toEqual(["trickEnd"]);
    expect(send(900, { type: "win" })).toEqual(["clear", "win"]);
  });

  it("never keeps them back for longer than the slowest strike takes, whatever became of the tile", () => {
    const { send, seen, run } = table();
    send(0, play("0-0"), { type: "trickEnd" });
    run(5, 3000);
    expect(seen.filter(({ did }) => did !== "clear")).toEqual([{ at: HOLD_AT_MOST_MS, did: "landed" }, { at: HOLD_AT_MOST_MS, did: "trickEnd" }]);
    // One that comes to its place too late to strike in time lies down without its effect.
    const late = table();
    late.send(0, play("0-0"), { type: "trickEnd" });
    expect(late.send(HOLD_AT_MOST_MS - FLIGHT + 1, { type: "placed" })).toEqual(["landed", "trickEnd"]);
  });

  it("lets what waits go before the next tile starts", () => {
    const { send } = table();
    send(0, play("0-0"), { type: "placed" }, { type: "trickEnd" });
    expect(send(200, play("5-3"), { type: "placed" })).toEqual(["clear", "landed", "trickEnd", "throw 5-3"]);
  });

  it("sounds a tile when it strikes, and one without a slam as soon as it is played", () => {
    const { send, seen, run } = table();
    send(0, play("6-6"), { type: "placed" });
    run(5, 600);
    expect(at(seen, "landed")).toEqual([495]);
    expect(send(1000, play("5-3", 0), { type: "placed" })).toEqual(["clear", "strike 5-3", "landed"]);
  });

  it("ends everything with the tab that is hidden, in silence, and lets the game go on", () => {
    const { send } = table();
    send(0, play("0-0"), { type: "placed" }, { type: "trickEnd" });
    expect(send(100, { type: "away" })).toEqual(["clear", "landed (silent)", "trickEnd (silent)"]);
    expect(send(5000, play("5-5"), { type: "placed" }, { type: "trickEnd" })).toEqual(["clear", "landed (silent)", "trickEnd (silent)"]);
  });

  it("does not play again what was missed: it comes in first when the table is looked at again", () => {
    const { send } = table();
    send(0, { type: "away" });
    send(9000, { type: "back", until: 10_000 });
    expect(send(9100, play("5-5"), { type: "placed" })).toEqual(["clear", "landed (silent)"]);
    expect(send(10_000, play("4-4"), { type: "placed" })).toEqual(["clear", "throw 4-4"]);
  });

  it("has nothing left to show after a computer that slept: the moment is gone", () => {
    const { send } = table();
    send(0, play("0-0"), { type: "placed" }, { type: "trickEnd" });
    expect(send(60_000, { type: "tick" })).toEqual(["clear", "landed (silent)", "trickEnd (silent)"]);
  });

  it("ends the round's last effect with the next deal", () => {
    const { send } = table();
    send(0, play("0-0"), { type: "placed" });
    expect(send(100, { type: "deal" })).toEqual(["clear", "landed", "deal"]);
  });
});
