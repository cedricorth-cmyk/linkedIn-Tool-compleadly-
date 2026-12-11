/**
 * Legt den ersten Verwalter an (einmalig auf dem Server).
 * Aufruf: ADMIN_EMAIL=… ADMIN_NAME=… ADMIN_PASSWORD=… npm run admin:create
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { db, schema } from "../src/db";
import { DEFAULT_ACCOUNT_LIMITS } from "../src/lib/defaults";

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const name = process.env.ADMIN_NAME?.trim();
  const password = process.env.ADMIN_PASSWORD ?? "";
  if (!email || !name || password.length < 10) {
    console.error("ADMIN_EMAIL, ADMIN_NAME und ADMIN_PASSWORD (mind. 10 Zeichen) setzen.");
    process.exit(1);
  }
  const [exists] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  if (exists) {
    await db.update(schema.users).set({ isAdmin: true }).where(eq(schema.users.id, exists.id));
    console.log(`${email} ist jetzt Verwalter.`);
    process.exit(0);
  }
  const [u] = await db.insert(schema.users).values({ email, name, passwordHash: await bcrypt.hash(password, 12), isAdmin: true }).returning();
  await db.insert(schema.linkedinAccounts).values({ userId: u.id, name, senderName: name, limits: DEFAULT_ACCOUNT_LIMITS });
  console.log(`Verwalter ${email} mit einem LinkedIn-Konto angelegt.`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
