import { Pool, type PoolConfig } from "pg";

/**
 * Every pool of the server is opened here. PostgreSQL compiles a statement it takes for a
 * large one (JIT, on by default) each time it runs: with a player's card that took half a
 * second for a millisecond of reading, on tables whose sizes it had only guessed. All that
 * the game asks is small, so nothing is ever compiled.
 */
export function openPool(config: PoolConfig): Pool {
  // Not in the address's own `options`, which would then be lost. A connection is given out only after this.
  return new Pool({ ...config, onConnect: (client) => client.query("SET jit = off") });
}
