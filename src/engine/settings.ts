import { eq } from "drizzle-orm";
import { db, schema } from "@/db";

const { appSettings } = schema;

export async function getSetting<T>(key: string): Promise<T | null> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, key));
  return (row?.value as T) ?? null;
}

export async function setSetting(key: string, value: unknown) {
  await db.insert(appSettings).values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
}

export type KillSwitch = { active: boolean; by: string; at: string };

/** Not-Aus: stoppt sofort alle Konten aller Nutzer */
export async function killSwitch(): Promise<KillSwitch | null> {
  const k = await getSetting<KillSwitch>("notaus");
  return k?.active ? k : null;
}

export async function workerHeartbeat(): Promise<Date | null> {
  const v = await getSetting<string>("worker_heartbeat");
  return v ? new Date(v) : null;
}
