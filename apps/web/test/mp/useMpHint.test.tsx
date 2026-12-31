// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import type { HintDeniedEvent, HintGrantedEvent } from "@domino-poker/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { GameSnapshot } from "../../lib/mp/clientView";
import { useMpHint, type UseMpHintParams } from "../../lib/mp/useMpHint";

// Mock bota aprēķinu (izvairās no Web Worker testā); atgriež fiksētu gājienu 1-2 (calledPip 3).
vi.mock("../../lib/mp/botView", () => ({
  computeMpHint: vi.fn(() => Promise.resolve({ tile: { side1: 1, side2: 2 }, declaredNumber: 3 }))
}));
import { computeMpHint } from "../../lib/mp/botView";

const snapshot = {} as GameSnapshot;

function setup(overrides: Partial<UseMpHintParams> = {}) {
  let handler: ((event: HintGrantedEvent | HintDeniedEvent) => void) | undefined;
  const requestHint = vi.fn<UseMpHintParams["requestHint"]>((again) => again ?? "req-1");
  const base: UseMpHintParams = {
    snapshot,
    turnId: "t1",
    line: "line-1",
    currentRound: 1,
    isViewerMoveTurn: true,
    hintsPerRound: 3,
    hintsUsed: undefined,
    requestHint,
    registerHintResponse: (h) => {
      handler = h;
    }
  };
  const { result, rerender } = renderHook((props: UseMpHintParams) => useMpHint(props), {
    initialProps: { ...base, ...overrides }
  });
  return { result, rerender, requestHint, base, emit: (event: HintGrantedEvent | HintDeniedEvent) => act(() => handler?.(event)) };
}

const granted = (requestId: string, hintsRemaining: number): HintGrantedEvent => ({
  type: "HINT_GRANTED",
  roomId: "room-1",
  requestId,
  turnId: "t1",
  hintsRemaining
});

beforeEach(() => {
  vi.mocked(computeMpHint).mockClear();
  vi.mocked(computeMpHint).mockResolvedValue({ tile: { side1: 1, side2: 2 }, declaredNumber: 3 });
});

describe("useMpHint (B daļa)", () => {
  it("starts with a full quota, enabled on the viewer's move turn", () => {
    const { result } = setup();
    expect(result.current.hintsRemaining).toBe(3);
    expect(result.current.hintEnabled).toBe(true);
    expect(result.current.recommendedTileKey).toBeNull();
  });

  it("starts with what the player's level gives, also when that is known only after the round began", () => {
    const { result, rerender, base } = setup({ hintsPerRound: 0 });
    expect(result.current.hintsRemaining).toBe(0);
    expect(result.current.hintEnabled).toBe(false);
    rerender({ ...base, hintsPerRound: 1 });
    expect(result.current.hintsRemaining).toBe(1);
    expect(result.current.hintEnabled).toBe(true);
  });

  it("has none left after the one hint of the first level, and one again in the next round", () => {
    const { result, rerender, base, emit } = setup({ hintsPerRound: 1 });
    act(() => result.current.useHint());
    emit(granted("req-1", 0));
    expect(result.current.hintsRemaining).toBe(0);
    expect(result.current.hintEnabled).toBe(false);
    rerender({ ...base, hintsPerRound: 1, currentRound: 2 });
    expect(result.current.hintsRemaining).toBe(1);
  });

  it("requests a hint, then highlights the computed move on HINT_GRANTED", async () => {
    const { result, requestHint, emit } = setup();
    act(() => result.current.useHint());
    expect(requestHint).toHaveBeenCalledTimes(1);
    expect(result.current.hintComputing).toBe(true);

    emit(granted("req-1", 2));

    await waitFor(() => expect(result.current.recommendedTileKey).toBe("1-2"));
    expect(result.current.recommendedDeclaredNumber).toBe(3);
    expect(result.current.hintsRemaining).toBe(2);
    expect(result.current.hintComputing).toBe(false);
    expect(computeMpHint).toHaveBeenCalledTimes(1);
  });

  it("syncs the counter to zero on a no_quota denial (no compute)", () => {
    const { result, emit } = setup();
    act(() => result.current.useHint());
    emit({ type: "HINT_DENIED", roomId: "room-1", requestId: "req-1", reason: "no_quota", hintsRemaining: 0 });

    expect(result.current.hintsRemaining).toBe(0);
    expect(result.current.hintComputing).toBe(false);
    expect(computeMpHint).not.toHaveBeenCalled();
  });

  it("ignores a response whose requestId does not match the latest request (D9)", () => {
    const { result, emit } = setup();
    act(() => result.current.useHint());
    emit(granted("stale-req", 2)); // cits requestId → ignorēts

    expect(result.current.recommendedTileKey).toBeNull();
    expect(result.current.hintsRemaining).toBe(3); // skaitītājs nemainās
    expect(computeMpHint).not.toHaveBeenCalled();
  });

  it("drops a stale computed hint when the turn changed before it resolved (D11)", async () => {
    let resolveCompute: (move: { tile: { side1: number; side2: number }; declaredNumber: number | undefined }) => void = () => {};
    vi.mocked(computeMpHint).mockReturnValue(
      new Promise((resolve) => {
        resolveCompute = resolve;
      })
    );
    const { result, rerender, base, emit } = setup();
    act(() => result.current.useHint());
    emit(granted("req-1", 2));
    // Turns mainās, kamēr worker vēl rēķina.
    rerender({ ...base, turnId: "t2" });
    await act(async () => {
      resolveCompute({ tile: { side1: 1, side2: 2 }, declaredNumber: 3 });
    });

    expect(result.current.recommendedTileKey).toBeNull(); // novecojis rezultāts netiek pielietots
    expect(result.current.hintComputing).toBe(false);
  });

  it("resets the quota and clears the recommendation on a new round", async () => {
    const { result, rerender, base, emit } = setup();
    act(() => result.current.useHint());
    emit(granted("req-1", 2));
    await waitFor(() => expect(result.current.recommendedTileKey).toBe("1-2"));

    rerender({ ...base, currentRound: 2 });

    expect(result.current.hintsRemaining).toBe(3);
    expect(result.current.recommendedTileKey).toBeNull();
  });

  it("does not double-spend on two rapid useHint() calls before a response (synchronous guard)", () => {
    const { result, requestHint } = setup();
    act(() => {
      result.current.useHint();
      result.current.useHint(); // otrais tajā pašā tickā — inFlightRef bloķē
    });
    expect(requestHint).toHaveBeenCalledTimes(1);
  });

  it("does not request when it is not the viewer's move turn", () => {
    const { result, requestHint } = setup({ isViewerMoveTurn: false });
    act(() => result.current.useHint());
    expect(requestHint).not.toHaveBeenCalled();
    expect(result.current.hintEnabled).toBe(false);
  });
});

describe("a tile that is opened with Crystal Eye in the same turn", () => {
  const tile = { side1: 6, side2: 5 } as const;
  const opened = { eyeTiles: [{ seat: 1, tile }] } as unknown as GameSnapshot;
  const shown = ({ result }: ReturnType<typeof setup>) => [result.current.recommendedTileKey, result.current.hintsRemaining, result.current.hintEnabled];
  const advised = async (at: ReturnType<typeof setup>) => waitFor(() => expect(at.result.current.recommendedTileKey).toBe("1-2"));

  it("takes the shown advice away; asked again in that turn the Sage counts it in, without a word to the server, once", async () => {
    const at = setup({ hintsPerRound: 1 });
    act(() => at.result.current.useHint());
    at.emit(granted("req-1", 0));
    await advised(at);
    expect(shown(at)).toEqual(["1-2", 0, false]);

    at.rerender({ ...at.base, hintsPerRound: 1, snapshot: opened });
    expect(shown(at)).toEqual([null, 0, true]);
    act(() => at.result.current.useHint());
    await advised(at);
    expect(shown(at)).toEqual(["1-2", 0, false]);
    expect(at.requestHint).toHaveBeenCalledTimes(1);
    expect(vi.mocked(computeMpHint).mock.calls).toEqual([[snapshot], [opened]]);
    act(() => at.result.current.useHint());
    expect([at.requestHint.mock.calls.length, vi.mocked(computeMpHint).mock.calls.length]).toEqual([1, 2]);
  });

  it("gives nothing free to who has not asked in that turn, nor in the next one", async () => {
    const at = setup();
    at.rerender({ ...at.base, snapshot: opened });
    act(() => at.result.current.useHint());
    expect(at.requestHint).toHaveBeenCalledTimes(1);

    const late = setup({ hintsPerRound: 1 });
    act(() => late.result.current.useHint());
    late.emit(granted("req-1", 0));
    await advised(late);
    late.rerender({ ...late.base, hintsPerRound: 1, snapshot: opened });
    late.rerender({ ...late.base, hintsPerRound: 1, snapshot: opened, turnId: "t2" });
    expect(shown(late)).toEqual([null, 0, false]);
  });

  it("while the Sage is thinking: what they thought of is never shown, and asking again is free", async () => {
    let answers: (move: Awaited<ReturnType<typeof computeMpHint>>) => void = () => undefined;
    vi.mocked(computeMpHint).mockReturnValueOnce(new Promise((resolve) => void (answers = resolve)));
    const at = setup({ hintsPerRound: 1 });
    act(() => at.result.current.useHint());
    at.emit(granted("req-1", 0));
    at.rerender({ ...at.base, hintsPerRound: 1, snapshot: opened });
    await act(async () => answers({ tile: { side1: 5, side2: 5 }, declaredNumber: undefined } as never));
    expect(shown(at)).toEqual([null, 0, true]);
    act(() => at.result.current.useHint());
    await advised(at);
    expect(at.requestHint).toHaveBeenCalledTimes(1);
  });

  it("before the server has answered: the one advice that comes knows the tile, and nothing is free", async () => {
    const at = setup({ hintsPerRound: 1 });
    act(() => at.result.current.useHint());
    at.rerender({ ...at.base, hintsPerRound: 1, snapshot: opened });
    at.emit(granted("req-1", 0));
    await advised(at);
    expect(vi.mocked(computeMpHint).mock.calls).toEqual([[opened]]);
    expect(shown(at)).toEqual(["1-2", 0, false]);
  });
});

describe("a hint asked for as the line drops", () => {
  const button = ({ result: { current } }: ReturnType<typeof setup>) => ({ left: current.hintsRemaining, enabled: current.hintEnabled, spins: current.hintComputing });
  const lit = ({ result }: ReturnType<typeof setup>) => result.current.recommendedTileKey;

  it("that could not be sent costs nothing, and the button can be pressed at once", () => {
    const at = setup();
    at.requestHint.mockReturnValueOnce(undefined);
    act(() => at.result.current.useHint());
    expect(button(at)).toEqual({ left: 3, enabled: true, spins: false });
    act(() => at.result.current.useHint());
    expect(at.requestHint).toHaveBeenCalledTimes(2);
  });

  it("whose answer is lost with the line is asked for again in that turn under its name, also when it was the only one of the round", async () => {
    const at = setup({ hintsPerRound: 1 });
    act(() => at.result.current.useHint());
    expect(button(at)).toEqual({ left: 1, enabled: false, spins: true });

    const back = { ...at.base, hintsPerRound: 1, hintsUsed: 1, line: "line-2" };
    at.rerender(back);
    expect(button(at)).toEqual({ left: 0, enabled: true, spins: false });
    act(() => {
      at.result.current.useHint();
      at.result.current.useHint();
    });
    expect(at.requestHint.mock.calls).toEqual([[undefined], ["req-1"]]);
    at.emit(granted("req-1", 0));
    await waitFor(() => expect(lit(at)).toBe("1-2"));
    expect(button(at)).toEqual({ left: 0, enabled: false, spins: false });
  });

  it("does not take the hints of the later turns: the button is alive there and says what the server has counted", () => {
    const at = setup();
    act(() => at.result.current.useHint());
    at.rerender({ ...at.base, line: "line-2", hintsUsed: 1, turnId: "t2" });
    expect(button(at)).toEqual({ left: 2, enabled: true, spins: false });
    at.requestHint.mockReturnValueOnce("req-2");
    act(() => at.result.current.useHint());
    expect(at.requestHint).toHaveBeenLastCalledWith(undefined);
  });

  it("shows nothing in a later turn, however late its answer comes, and does not stop what is asked there", async () => {
    const at = setup();
    act(() => at.result.current.useHint());
    at.rerender({ ...at.base, turnId: "t2" });
    at.emit(granted("req-1", 2));
    expect(computeMpHint).not.toHaveBeenCalled();
    expect(lit(at)).toBeNull();

    at.requestHint.mockReturnValueOnce("req-2");
    act(() => at.result.current.useHint());
    at.emit(granted("req-1", 2));
    expect(button(at).spins).toBe(true);
    at.emit(granted("req-2", 1));
    await waitFor(() => expect(lit(at)).toBe("1-2"));
    expect(button(at)).toEqual({ left: 1, enabled: true, spins: false });
  });

  it("does not stop the next turn's when the Sage is still thinking about the last one", async () => {
    let answers: (move: Awaited<ReturnType<typeof computeMpHint>>) => void = () => undefined;
    vi.mocked(computeMpHint).mockReturnValueOnce(new Promise((resolve) => void (answers = resolve)));
    const at = setup();
    act(() => at.result.current.useHint());
    at.emit(granted("req-1", 2));
    at.rerender({ ...at.base, turnId: "t2" });
    expect(button(at)).toEqual({ left: 2, enabled: true, spins: false });
    at.requestHint.mockReturnValueOnce("req-2");
    act(() => at.result.current.useHint());
    await act(async () => answers({ tile: { side1: 5, side2: 5 }, declaredNumber: undefined }));
    expect([lit(at), button(at).spins]).toEqual([null, true]);
  });

  it("is nothing in another round or game, though a turn there has the same name", async () => {
    let answers: (move: Awaited<ReturnType<typeof computeMpHint>>) => void = () => undefined;
    vi.mocked(computeMpHint).mockReturnValueOnce(new Promise((resolve) => void (answers = resolve)));
    const at = setup();
    act(() => at.result.current.useHint());
    at.emit(granted("req-1", 2));
    at.rerender({ ...at.base, currentRound: 2 });
    expect(button(at)).toEqual({ left: 3, enabled: true, spins: false });
    await act(async () => answers({ tile: { side1: 5, side2: 5 }, declaredNumber: undefined }));
    expect(lit(at)).toBeNull();
  });

  it("is asked for again before the free one that a tile opened in that turn gives", async () => {
    const at = setup();
    act(() => at.result.current.useHint());
    at.emit(granted("req-1", 2));
    await waitFor(() => expect(lit(at)).toBe("1-2"));
    at.requestHint.mockReturnValueOnce("req-2");
    act(() => at.result.current.useHint());
    at.rerender({ ...at.base, line: "line-2", hintsUsed: 2, snapshot: { eyeTiles: [{ seat: 1, tile: { side1: 6, side2: 5 } }] } as unknown as GameSnapshot });
    act(() => at.result.current.useHint());
    expect(at.requestHint).toHaveBeenLastCalledWith("req-2");
  });
});
