import { AsyncLocalStorage } from "node:async_hooks";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL fehlt (siehe .env.example)");

const globalForDb = globalThis as unknown as { pg?: ReturnType<typeof postgres> };
const client = globalForDb.pg ?? postgres(url, { max: 5, onnotice: () => {} });
if (process.env.NODE_ENV !== "production") globalForDb.pg = client;

const baseDb = drizzle(client, { schema });
type Db = typeof baseDb;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Für den Probelauf: Innerhalb von `withTransaction` laufen alle Datenbank-Zugriffe
 * in einer Transaktion, die am Ende zurückgerollt werden kann.
 */
const txStore = new AsyncLocalStorage<Tx>();

export const db = new Proxy(baseDb, {
  get(target, prop, receiver) {
    const tx = txStore.getStore();
    const obj = (tx ?? target) as object;
    const value = Reflect.get(obj, prop, tx ? obj : receiver);
    return typeof value === "function" ? value.bind(obj) : value;
  },
}) as Db;

class Rollback extends Error {}

/** Führt fn aus und verwirft danach alle Änderungen an der Datenbank. */
export async function withRollback<T>(fn: () => Promise<T>): Promise<T> {
  let result: T | undefined;
  try {
    await baseDb.transaction(async (tx) => {
      result = await txStore.run(tx, fn);
      throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  return result as T;
}

export { schema };
