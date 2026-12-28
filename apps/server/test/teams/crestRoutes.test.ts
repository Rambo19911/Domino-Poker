import { smallCrest, TEAM_PRICE } from "@domino-poker/shared";
import { expect, it, vi } from "vitest";

import { CREST, describeTeamsOverHttp, ORIGIN } from "./teamWorld.js";

const LAUREL = "2-8-3-7-4-6-v1";

describeTeamsOverHttp("the pictures of crests", (world) => {
  const { turned, press, pay, wish, sql, pass, purseOf } = world;
  const get = (path: string, from?: string) => world.send(null, "GET", `/teams/crest/${path}`, undefined, from);
  /** What a guest gets: the picture, or the status with the refusal. */
  const see = async (path: string, from?: string): Promise<string> => {
    const response = await get(path, from);
    return response.status === 200 ? response.text() : `${response.status} ${((await response.json()) as { error: string }).error}`;
  };
  const found = async (crest: string, name?: string, tag?: string) => {
    await pay("ann", TEAM_PRICE);
    return press("ann", "create", { ...wish(name, tag), crest });
  };

  it("a new team has its crest at once, in three widths, for everybody and for ever", async () => {
    await found(CREST);
    expect(turned.drawn).toEqual([CREST]);
    expect(await Promise.all([96, 256, 1024].map((size) => see(`${CREST}?s=${size}`)))).toEqual([`${CREST} 96`, `${CREST} 256`, `${CREST} 1024`]);
    const { headers } = await get(`${CREST}?s=96`);
    expect(Object.fromEntries(["content-type", "cache-control", "x-content-type-options", "content-length", "access-control-allow-origin"].map((name) => [name, headers.get(name)]))).toEqual({
      "content-type": "image/webp", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff",
      "content-length": String(`${CREST} 96`.length), "access-control-allow-origin": ORIGIN
    });
    expect(turned.drawn).toEqual([CREST]);
  });

  it("nobody answers a second time after a crest was given", async () => {
    await found(CREST);
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await see(`${CREST}?s=96`);
    await see("1-1-1-1-1-1-v1?s=96");
    expect(said.mock.calls).toEqual([]);
    said.mockRestore();
  });

  it("a laurel is drawn with the frame that is shown for it when small", async () => {
    await found(LAUREL);
    expect([await see(`${LAUREL}?s=256`), await see(`${smallCrest(LAUREL)}?s=96`)]).toEqual([`${LAUREL} 256`, `${smallCrest(LAUREL)} 96`]);
    expect(turned.drawn).toEqual([LAUREL, smallCrest(LAUREL)]);
  });

  it("a code no team has is not found, however often and in whatever form it is asked for, and nothing is drawn", async () => {
    await found(CREST);
    for (const code of ["1-1-1-1-1-1-v1", "9-1-1-1-1-1-v1", "03-7-12-4-11-2-v1", "", "%", "%00", "..%2f..%2fetc", `${CREST}/`, "x".repeat(4_000)]) expect(await see(`${code}?s=96`), code).toBe("404 not_found");
    for (let n = 0; n < 50; n += 1) expect((await get(`1-1-1-1-1-1-v1?s=96`)).status).toBe(404);
    expect(turned.drawn).toEqual([CREST]);
  });

  it("another width is refused, and so is none", async () => {
    await found(CREST);
    for (const asked of ["", "?s=", "?s=512", "?s=096", "?s=96&s=96", "?s=96px"]) expect(await see(`${CREST}${asked}`), asked).toBe("400 invalid_input");
  });

  it("no team is founded with a crest that can not be put together, and nothing is paid", async () => {
    for (const crest of ["9-1-1-1-1-1-v1", "1-1-25-1-1-1-v1", "01-1-1-1-1-1-v1", "1-1-1-1-1-1-v2"]) expect(await found(crest)).toBe("400 invalid_input");
    expect([await sql("SELECT id FROM teams"), await purseOf("ann"), turned.drawn]).toEqual([[], 4 * TEAM_PRICE, []]);
  });

  it("who can not pay has nothing drawn, nor who sends a press again, whatever crest is in it", async () => {
    expect(await press("ben", "create", wish())).toBe("409 insufficient_coins");
    expect(turned.drawn).toEqual([]);
    await pay("ann", TEAM_PRICE);
    const first = wish();
    expect(await press("ann", "create", first)).toMatchObject({ isNew: true });
    expect(await press("ann", "create", first)).toMatchObject({ isNew: false });
    expect(await press("ann", "create", { ...first, crest: LAUREL })).toMatchObject({ isNew: false });
    expect(turned.drawn).toEqual([CREST]);
  });

  it("a crest that could not be drawn hinders no team, and is drawn when somebody first asks for it", async () => {
    turned.canDraw = false;
    expect(await found(CREST)).toEqual({ teamId: expect.any(String), balance: 0, isNew: true });
    expect(await see(`${CREST}?s=96`)).toBe("500 internal_error");
    turned.canDraw = true;
    turned.drawn = [];
    expect(await Promise.all([see(`${CREST}?s=96`), see(`${CREST}?s=1024`), see(`${CREST}?s=96`)])).toEqual([`${CREST} 96`, `${CREST} 1024`, `${CREST} 96`]);
    expect(turned.drawn).toEqual([CREST]);
  });

  it("one address has only so many drawn in an hour; what is drawn it still gets, and others are not held up", async () => {
    await found(LAUREL);
    // Drawn after the founder has the answer.
    expect(await see(`${smallCrest(LAUREL)}?s=96`, "203.0.113.3")).toBe(`${smallCrest(LAUREL)} 96`);
    await sql("DELETE FROM team_crests WHERE code = @1", LAUREL);
    turned.canDraw = false;
    turned.drawn = [];
    for (let n = 0; n < 20; n += 1) expect(await see(`${LAUREL}?s=96`)).toBe("500 internal_error");
    expect(await see(`${LAUREL}?s=96`)).toBe("429 rate_limited");
    expect(turned.drawn).toHaveLength(20);
    expect(await see(`${smallCrest(LAUREL)}?s=96`)).toBe(`${smallCrest(LAUREL)} 96`);
    turned.canDraw = true;
    expect(await see(`${LAUREL}?s=96`, "203.0.113.2")).toBe(`${LAUREL} 96`);
    await sql("DELETE FROM team_crests WHERE code = @1", LAUREL);
    pass(3_600_000 - 1);
    expect(await see(`${LAUREL}?s=96`)).toBe("429 rate_limited");
    pass(1);
    expect(await see(`${LAUREL}?s=96`)).toBe(`${LAUREL} 96`);
  });

  it("goes with the switch of the teams, and leaves every other path to them", async () => {
    await found(CREST);
    turned.isOn = false;
    expect(await see(`${CREST}?s=96`)).toBe("503 switched_off");
    turned.isOn = true;
    expect((await world.send("ann", "GET", "/teams/mine")).status).toBe(200);
    expect((await world.send("ann", "POST", `/teams/crest/${CREST}?s=96`)).status).toBe(404);
    expect((await world.send(null, "OPTIONS", `/teams/crest/${CREST}?s=96`)).status).toBe(204);
  });

  it("tells nothing of a fault but that there is one", async () => {
    await sql("DROP TABLE team_crests");
    expect(await see(`${CREST}?s=96`)).toBe("500 internal_error");
  });
});
