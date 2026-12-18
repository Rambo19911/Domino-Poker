import { createHash } from "node:crypto";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, FEE, OPENS, SEED_A, SEED_B, START, World, hexOf } from "./world.js";

const sha256Hex = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

describeIfPostgres("Weekly Cup: creating a cup and opening check-in (real PostgreSQL)", () => {
  let world: World;

  beforeEach(async () => {
    world = await World.open();
  });

  afterEach(async () => {
    await world.expectBooksBalanced();
    await world.close();
  });

  it("the first wake creates the cup of the next start, open for registration, with no seed", async () => {
    const service = await world.instance();
    expect(await world.cups()).toEqual([]);

    await service.wake();

    expect(await world.cups()).toEqual([{ id: CUP_ID, state: "registration", rev: 0, seed: null, seed_commit: null }]);
    const view = await service.current();
    expect(view.cup).toMatchObject({
      id: CUP_ID,
      startsAt: START,
      checkInOpensAt: OPENS,
      state: "registration",
      entryFee: FEE,
      entries: 0,
      checkedIn: 0,
      seedCommitment: null
    });
  });

  it("asking for the current cup creates it when no wake has run yet", async () => {
    const service = await world.instance();
    expect((await service.current()).cup?.id).toBe(CUP_ID);
    expect(await world.cups()).toHaveLength(1);
  });

  it("waking again, or booting another server, changes nothing", async () => {
    const first = await world.instance();
    await first.wake();
    await first.wake();
    const second = await world.instance();
    await second.wake();
    world.clock.now = OPENS - 1;
    await second.wake();

    expect(await world.cups()).toEqual([{ id: CUP_ID, state: "registration", rev: 0, seed: null, seed_commit: null }]);
  });

  it("two servers waking at the same moment create one cup", async () => {
    const servers = await Promise.all([world.instance(), world.instance(), world.instance()]);
    await Promise.all(servers.flatMap((server) => [server.wake(), server.wake()]));

    expect(await world.cups()).toEqual([{ id: CUP_ID, state: "registration", rev: 0, seed: null, seed_commit: null }]);
  });

  it("opens check-in 15 minutes before the start and not a millisecond earlier", async () => {
    const service = await world.instance();
    world.clock.now = OPENS - 1;
    await service.wake();
    expect(await world.cups()).toEqual([{ id: CUP_ID, state: "registration", rev: 0, seed: null, seed_commit: null }]);

    world.clock.now = OPENS;
    await service.wake();

    expect(await world.cups()).toEqual([
      { id: CUP_ID, state: "check_in", rev: 1, seed: hexOf(SEED_A), seed_commit: sha256Hex(SEED_A) }
    ]);
    expect((await service.current()).cup).toMatchObject({ state: "check_in", seedCommitment: sha256Hex(SEED_A) });
  });

  it("opening check-in again does nothing: one seed, and its commitment never changes", async () => {
    const first = await world.instance({ seed: SEED_A });
    world.clock.now = OPENS;
    await first.wake();
    const second = await world.instance({ seed: SEED_B });
    await second.wake();
    await first.wake();
    world.clock.now = START - 1;
    await second.wake();

    expect(await world.cups()).toEqual([
      { id: CUP_ID, state: "check_in", rev: 1, seed: hexOf(SEED_A), seed_commit: sha256Hex(SEED_A) }
    ]);
  });

  it("two servers opening check-in at once open it once, and the commitment is of the seed that was kept", async () => {
    const first = await world.instance({ seed: SEED_A });
    const second = await world.instance({ seed: SEED_B });
    await first.wake();
    world.clock.now = OPENS;

    await Promise.all([first.wake(), second.wake(), first.wake(), second.wake()]);

    const [row] = await world.cups();
    expect(row).toMatchObject({ id: CUP_ID, state: "check_in", rev: 1 });
    expect([hexOf(SEED_A), hexOf(SEED_B)]).toContain(row?.seed);
    expect(row?.seed_commit).toBe(sha256Hex(Buffer.from(row?.seed ?? "", "hex")));
  });

  it("left to itself the service makes a seed of 32 random bytes, different every time", async () => {
    const seeds: string[] = [];
    for (let round = 0; round < 2; round += 1) {
      await world.close();
      world = await World.open();
      world.clock.now = OPENS;
      await (await world.instance({ seed: "random" })).wake();
      const [row] = await world.cups();
      expect(row?.seed).toMatch(/^[0-9a-f]{64}$/u);
      expect(row?.seed_commit).toBe(sha256Hex(Buffer.from(row?.seed ?? "", "hex")));
      seeds.push(row?.seed ?? "");
    }
    expect(seeds[0]).not.toBe(seeds[1]);
  });

  it("a wake that comes late still opens check-in; the cup then stays in check-in after its start", async () => {
    const service = await world.instance();
    await service.wake();
    world.clock.now = START + 60 * 60 * 1000;
    await service.wake();
    await service.wake();

    expect(await world.cups()).toEqual([
      { id: CUP_ID, state: "check_in", rev: 1, seed: hexOf(SEED_A), seed_commit: sha256Hex(SEED_A) },
      { id: "cup-2026-W52", state: "registration", rev: 0, seed: null, seed_commit: null }
    ]);
    // The cup that has not been played stays the current one.
    expect((await service.current()).cup?.id).toBe(CUP_ID);
  });

  it("from the instant a cup starts, next week's cup exists too", async () => {
    const service = await world.instance();
    world.clock.now = START - 1;
    await service.wake();
    expect((await world.cups()).map((row) => row.id)).toEqual([CUP_ID]);

    world.clock.now = START;
    await service.wake();
    expect((await world.cups()).map((row) => row.id)).toEqual([CUP_ID, "cup-2026-W52"]);
  });

  it("a request that arrives after check-in should have opened opens it before it answers", async () => {
    const service = await world.instance();
    await service.wake();
    world.clock.now = OPENS;

    const view = await service.current();

    expect(view.cup).toMatchObject({ state: "check_in", seedCommitment: sha256Hex(SEED_A) });
  });

  it("the seed is in no answer and on no console line", async () => {
    const lines: string[] = [];
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation((...parts: unknown[]) => {
        lines.push(parts.map((part) => (typeof part === "string" ? part : JSON.stringify(part))).join(" "));
      })
    );
    try {
      await world.addUser("u1", FEE);
      const service = await world.instance();
      world.clock.now = OPENS;
      const answers = [
        await service.current(),
        await service.current("u1"),
        await service.register("u1", CUP_ID),
        await service.checkIn("u1", CUP_ID),
        await service.withdraw("u1", CUP_ID)
      ];
      await service.wake();

      const seed = hexOf(SEED_A);
      expect((await world.cups())[0]?.seed).toBe(seed);
      expect(JSON.stringify(answers)).not.toContain(seed);
      expect(JSON.stringify(answers)).toContain(sha256Hex(SEED_A));
      expect(lines.join("\n")).not.toContain(seed);
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  });
});
