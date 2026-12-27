import { Pool, type PoolClient } from "pg";

/** The database as a process has it that dies after `left` more statements: its connections are cut, and no transaction of it ends. */
export class DyingPool {
  left = Infinity;
  isDead = false;
  private readonly pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString, max: 4 });
    this.pool.on("error", () => undefined);
  }

  private live(): void {
    if (this.left <= 0) {
      this.isDead = true;
      throw new Error("the process is dead");
    }
    this.left -= 1;
  }

  async query(text: string, values?: unknown[]): Promise<never> {
    this.live();
    return (await this.pool.query(text, values)) as never;
  }

  async connect(): Promise<{ query: PoolClient["query"]; release: () => void }> {
    const client = await this.pool.connect();
    const query = async (text: string, values?: unknown[]): Promise<unknown> => (this.live(), client.query(text, values));
    return { query: query as unknown as PoolClient["query"], release: () => client.release(this.isDead) };
  }

  end(): Promise<void> {
    return this.pool.end();
  }
}
