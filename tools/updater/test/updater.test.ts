import { update } from "@domino-poker/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { cancel, enqueue, rollback } from "../src/queue.ts";
import { Killed, World } from "./world.ts";

let world: World;
const put = (version: string, emergency = false) => enqueue(world.files, world.releases, world.host, { version, emergency });
const result = () => world.files.readResult();

beforeEach(() => {
  world = new World();
});

describe("switching", () => {
  it("puts the release on when the server is ready, and says what a rollback would go to", async () => {
    put("8.4");
    world.decide("ready");
    await world.run(1);
    expect(world).toMatchObject({ link: "8.4", running: "8.4", restarts: 1 });
    expect(world.files.readPending()).toBeNull();
    expect(world.files.readSwitching()).toBeNull();
    expect(result()).toEqual({
      version: "8.4",
      outcome: "applied",
      at: world.time - 5_000,
      reason: null,
      commandId: null,
      previousVersion: "8.3"
    });
    expect(update.updateResultSchema.parse(result())).toEqual(result());
  });

  it("gives the new release the old one's page files before anybody can ask for them", async () => {
    put("8.4");
    world.decide("ready");
    await world.run(1);
    expect(world.shared).toEqual(["8.3>8.4"]);
  });

  it.each(["idle", "blocked", "quiet", "countdown", "stalled"] as const)("touches nothing in phase %s", async (phase) => {
    put("8.4");
    world.decide(phase);
    await world.run(20);
    expect(world).toMatchObject({ link: "8.3", running: "8.3", restarts: 0 });
    expect(world.files.readPending()?.version).toBe("8.4");
  });

  it("waits for a release that needs its time", async () => {
    put("8.4");
    world.decide("ready");
    const up = world.time + 55_000;
    world.host.restartServices = async () => void (world.running = null);
    const sleep = world.host.sleep;
    world.host.sleep = async (ms) => {
      await sleep(ms);
      world.running = world.time >= up ? world.link : null;
    };
    await world.run(1);
    expect(result()).toMatchObject({ version: "8.4", outcome: "applied" });
  });

  it("gives a release sixty seconds, not more", async () => {
    world.broken.add("8.4");
    put("8.4");
    world.decide("ready");
    const start = world.time;
    await world.updater().tick();
    expect(world.time - start).toBe(60_000);
  });

  it("goes back when the new release does not come up, and tells why", async () => {
    world.broken.add("8.4");
    put("8.4");
    world.decide("ready");
    await world.run(5);
    expect(world).toMatchObject({ link: "8.3", running: "8.3", restarts: 2 });
    expect(world.files.readPending()).toBeNull();
    expect(result()).toMatchObject({ version: "8.4", outcome: "failed", previousVersion: null });
    expect(result()?.reason).toBe("8.4: not up after 60 s, /health: refused; 8.3 runs again");
  });

  it("says so when the old release does not come up either", async () => {
    world.broken.add("8.4").add("8.3");
    put("8.4");
    world.decide("ready");
    await world.run(1);
    expect(world.link).toBe("8.3");
    expect(result()?.reason).toMatch(/; 8\.3: not up after 60 s, \/health: refused$/);
  });

  it("goes back at once when the services may not be restarted", async () => {
    world.restartError = "sudo: a password is required";
    put("8.4");
    world.decide("ready");
    await world.run(1);
    expect(world).toMatchObject({ link: "8.3", running: "8.3" });
    expect(result()?.reason).toMatch(/^8\.4: the restart failed: sudo: a password is required; /);
  });

  it("refuses a release that is no longer on the disk without a restart", async () => {
    put("8.4");
    world.decide("ready");
    world.onDisk = ["8.3"];
    await world.run(1);
    expect(world).toMatchObject({ link: "8.3", restarts: 0 });
    expect(world.files.readPending()).toBeNull();
    expect(result()).toMatchObject({ outcome: "failed", reason: "8.4 is not in releases/" });
  });

  it("does not depend on the old page files or on deleting old releases", async () => {
    world.releases.shareStatic = world.releases.remove = () => {
      throw new Error("EACCES");
    };
    put("8.4");
    world.decide("ready");
    await world.run(3);
    expect(world).toMatchObject({ running: "8.4", restarts: 1 });
    expect(result()?.outcome).toBe("applied");
    expect(world.log.filter((line) => line.includes("EACCES"))).toHaveLength(2);
  });

  it("keeps the three newest releases and the ones still needed", async () => {
    world.onDisk = ["8.0", "8.1", "8.2", "8.3", "8.4", "8.5", "8.6"];
    put("8.4");
    world.decide("ready");
    await world.run(1);
    expect(world.onDisk).toEqual(["8.3", "8.4", "8.5", "8.6"]);
  });
});

describe("a server that does not run", () => {
  it("is switched at the third refused check", async () => {
    world.running = null;
    put("8.4");
    const updater = world.updater();
    await world.run(2, updater);
    expect(world.restarts).toBe(0);
    await world.run(1, updater);
    expect(world).toMatchObject({ running: "8.4", restarts: 1 });
  });

  it("is not one that answered in between", async () => {
    put("8.4");
    const updater = world.updater();
    for (let round = 0; round < 4; round += 1) {
      world.running = null;
      await world.run(2, updater);
      world.running = "8.3";
      await world.run(1, updater);
    }
    expect(world.restarts).toBe(0);
  });

  it("gets its three checks from the moment a release waits", async () => {
    world.running = null;
    const updater = world.updater();
    await world.run(10, updater);
    put("8.4");
    await world.run(2, updater);
    expect(world.restarts).toBe(0);
  });

  it("is left alone when nothing waits", async () => {
    world.running = null;
    await world.run(10);
    expect(world).toMatchObject({ restarts: 0, effects: 0 });
  });
});

describe("the queue", () => {
  it("holds one release: the second takes the place, the wait goes on", async () => {
    put("8.4", true);
    const since = world.time;
    world.time += 50_000;
    world.onDisk.push("8.5");
    put("8.5");
    const pending = world.files.readPending();
    expect(pending).toEqual({ id: "id-2", version: "8.5", emergency: true, builtAt: 5000, firstPendingAt: since });
    expect(update.pendingReleaseSchema.parse(pending)).toEqual(pending);
    world.decide("ready");
    await world.run(3);
    expect(world).toMatchObject({ running: "8.5", restarts: 1 });
  });

  it("takes only a release that was built", () => {
    expect(() => put("9.9")).toThrow("9.9 is not in releases/");
    expect(world.files.readPending()).toBeNull();
  });

  it("does not lose a release that was put in during the switch", async () => {
    put("8.4");
    world.decide("ready");
    world.onDisk.push("8.5");
    world.host.restartServices = async () => {
      world.running = world.link;
      put("8.5");
    };
    await world.run(1);
    expect(result()).toMatchObject({ version: "8.4", outcome: "applied" });
    expect(world.files.readPending()?.version).toBe("8.5");
  });

  it("can be emptied, but not while the release is being put on", () => {
    put("8.4");
    expect(cancel(world.files)?.version).toBe("8.4");
    expect(world.files.readPending()).toBeNull();
    expect(cancel(world.files)).toBeNull();
    world.files.write("switching", { id: "x", from: "8.3", to: "8.4", stage: "checking", reason: null });
    expect(() => cancel(world.files)).toThrow("8.4 is being put on");
  });

  it("puts the previous release in as an emergency for a rollback", async () => {
    put("8.4");
    world.decide("ready");
    await world.run(1);
    rollback(world.files, world.releases, world.host, "r1");
    expect(world.files.readPending()).toMatchObject({ id: "r1", version: "8.3", emergency: true });
    world.decide("ready");
    await world.run(1);
    expect(world.running).toBe("8.3");
    expect(() => rollback(world.files, world.releases, world.host, "r2")).toThrow("there is no release to go back to");
  });
});

// Nobody would ever take it out: the game server does not decide about the version it runs itself.
describe("the release that runs", () => {
  const DAY = 24 * 60 * 60_000;
  const putOn = async (version: string, emergency = false) => {
    put(version, emergency);
    world.decide("ready");
    await world.run(1);
    expect(world.running).toBe(version);
  };
  /** What an updater from before could leave in the queue. */
  const leftBehind = (version: string) =>
    world.files.write("pending", { id: "old", version, emergency: true, builtAt: 1, firstPendingAt: 1 });

  beforeEach(() => {
    world.onDisk.push("8.5");
  });

  it("does not wait when it is put in again, and the next release begins a wait of its own", async () => {
    await putOn("8.4", true);
    put("8.4", true);
    expect(world.files.readPending()).toBeNull();
    world.time += 2 * DAY;
    put("8.5");
    expect(world.files.readPending()).toMatchObject({ version: "8.5", emergency: false, firstPendingAt: world.time });
  });

  it("is taken out of a queue that already holds it, without a restart, also when the server is down", async () => {
    for (const running of ["8.3", null]) {
      leftBehind("8.3");
      world.running = running;
      await world.run(5);
      expect(world.files.readPending()).toBeNull();
      expect(world.restarts).toBe(0);
      expect(result()).toBeNull();
    }
  });

  it("hands nothing on when a new release comes before the updater's turn", () => {
    leftBehind("8.3");
    put("8.4");
    expect(world.files.readPending()).toMatchObject({ version: "8.4", emergency: false, firstPendingAt: world.time });
  });

  it("takes the place of a newer one that waits: nothing waits any more", async () => {
    put("8.4");
    put("8.3");
    expect(world.files.readPending()).toBeNull();
    world.decides = "ready";
    await world.run(3);
    expect(world).toMatchObject({ running: "8.3", restarts: 0 });
  });

  describe("while it is being put on", () => {
    /** Does `meanwhile` as the services restart for the first time. */
    const switchTo = async (version: string, meanwhile: () => void) => {
      const { restartServices } = world.host;
      world.host.restartServices = async () => {
        world.host.restartServices = restartServices;
        meanwhile();
        await restartServices();
      };
      put(version, true);
      world.decide("ready");
      await world.run(1);
    };

    it("is not put in a second time", async () => {
      await switchTo("8.4", () => void put("8.4", true));
      expect(result()).toMatchObject({ version: "8.4", outcome: "applied" });
      expect(world.files.readPending()).toBeNull();
    });

    it("hands nothing on to a release that comes meanwhile", async () => {
      const since = world.time;
      world.time += DAY;
      await switchTo("8.4", () => void put("8.5"));
      expect(world.files.readPending()).toMatchObject({ version: "8.5", emergency: false, firstPendingAt: since + DAY });
    });

    it("may be put in again once it is being taken back", async () => {
      world.broken.add("8.4");
      const { restartServices } = world.host;
      await switchTo("8.4", () => {
        world.host.restartServices = async () => {
          put("8.4");
          await restartServices();
        };
      });
      expect(result()).toMatchObject({ version: "8.4", outcome: "failed" });
      expect(world.files.readPending()).toMatchObject({ version: "8.4" });
    });

    it("leaves the release before in the queue only until that one runs again by itself", async () => {
      world.broken.add("8.4");
      await switchTo("8.4", () => void put("8.3"));
      expect(world).toMatchObject({ running: "8.3", restarts: 2 });
      await world.run(1);
      expect(world.files.readPending()).toBeNull();
      expect(world.restarts).toBe(2);
      expect(result()).toMatchObject({ version: "8.4", outcome: "failed" });
    });
  });

  it("does not stand in the way of a rollback, time after time", async () => {
    for (let round = 0; round < 2; round += 1) {
      await putOn("8.4");
      rollback(world.files, world.releases, world.host);
      rollback(world.files, world.releases, world.host);
      expect(world.files.readPending()).toMatchObject({ version: "8.3", emergency: true });
      world.decide("ready");
      await world.run(1);
      expect(world.running).toBe("8.3");
      expect(world.files.readPending()).toBeNull();
    }
    expect(world.restarts).toBe(4);
  });
});

describe("an admin's command", () => {
  const command = (id: string, kind: "cancel" | "rollback") => world.files.write("command", { id, kind, at: world.time });

  it("cancels the waiting release once", async () => {
    put("8.4");
    command("c1", "cancel");
    const updater = world.updater();
    await world.run(1, updater);
    expect(world.files.readPending()).toBeNull();
    expect(result()).toMatchObject({ version: "8.4", outcome: "cancelled", commandId: "c1" });
    put("8.4");
    await world.run(5, updater);
    expect(world.files.readPending()?.version).toBe("8.4");
  });

  it("is answered even when nothing waits", async () => {
    command("c1", "cancel");
    await world.run(1);
    expect(result()).toMatchObject({ version: "8.3", outcome: "cancelled", commandId: "c1", reason: "nothing was waiting" });
  });

  it("rolls back once, and the answer keeps what the last work was", async () => {
    put("8.4");
    world.decide("ready");
    await world.run(1);
    command("c2", "rollback");
    await world.run(1);
    expect(result()).toMatchObject({ version: "8.4", outcome: "applied", commandId: "c2" });
    world.decide("ready");
    await world.run(5);
    expect(world).toMatchObject({ running: "8.3", restarts: 2 });
    expect(result()).toMatchObject({ version: "8.3", outcome: "applied", commandId: "c2", previousVersion: null });
  });

  it("fails when there is nothing to go back to", async () => {
    command("c3", "rollback");
    await world.run(1);
    expect(world.files.readPending()).toBeNull();
    expect(result()).toMatchObject({ version: "8.3", outcome: "failed", commandId: "c3", reason: "there is no release to go back to" });
  });
});

// The updater is killed at every single effect of a whole switch, before it and after it,
// and started again. Whatever the moment, the end is the same.
describe("killed at any point and started again", () => {
  const final = () => ({
    link: world.link,
    running: world.running,
    onDisk: world.onDisk,
    pending: world.files.readPending(),
    switching: world.files.readSwitching(),
    version: result()?.version,
    outcome: result()?.outcome,
    reason: result()?.reason,
    commandId: result()?.commandId,
    previousVersion: result()?.previousVersion
  });

  const scenarios = {
    "a good release": () => {
      put("8.4");
      world.decides = "ready";
    },
    "a release that does not start": () => {
      world.broken.add("8.4");
      put("8.4");
      world.decides = "ready";
    },
    "a server that does not run": () => {
      world.running = null;
      put("8.4");
    },
    "an admin's rollback": () => {
      world.files.write("result", { version: "8.3", outcome: "applied", at: 1, reason: null, commandId: null, previousVersion: "8.2" });
      world.files.write("command", { id: "c1", kind: "rollback", at: 1 });
      world.decides = "ready";
    }
  };

  it.each(Object.entries(scenarios))("%s", async (_name, prepare) => {
    prepare();
    await world.run(6);
    const expected = final();
    const effects = world.effects;
    expect(effects).toBeGreaterThan(1);

    for (let effect = 1; effect <= effects; effect += 1) {
      for (const when of ["before", "after"] as const) {
        world = new World();
        prepare();
        world.killAt = { effect, when };
        await expect(world.run(6)).rejects.toThrow(Killed);
        await world.run(6);
        expect([effect, when, final()]).toEqual([effect, when, expected]);
      }
    }
  });

  it("does not restart again when it was killed after the restart", async () => {
    put("8.4");
    world.decide("ready");
    const { sleep } = world.host;
    world.broken.add("8.4");
    world.host.sleep = () => Promise.reject(new Killed());
    await expect(world.run(1)).rejects.toThrow(Killed);
    world.host.sleep = sleep;
    world.running = "8.4";
    await world.run(1);
    expect(world.restarts).toBe(1);
    expect(result()?.outcome).toBe("applied");
  });

  it("does not restart services that already run the new release", async () => {
    put("8.4");
    world.files.write("switching", { id: "id-1", from: "8.3", to: "8.4", stage: "checking", reason: null });
    world.link = world.running = "8.4";
    await world.run(1);
    expect(world.restarts).toBe(0);
    expect(result()?.outcome).toBe("applied");
  });
});

describe("the files", () => {
  it("may be missing: that is no news", async () => {
    world.files.remove("pending");
    await world.run(1);
    expect(world.log).toEqual([]);
  });

  it("counts a damaged file as nothing and says so once", async () => {
    world.files.write("pending", { id: "p", version: "../../etc", emergency: true, builtAt: 1, firstPendingAt: 1 });
    await world.run(3);
    expect(world.restarts).toBe(0);
    expect(world.log.filter((line) => line.includes("pending.json"))).toHaveLength(1);
  });
});
