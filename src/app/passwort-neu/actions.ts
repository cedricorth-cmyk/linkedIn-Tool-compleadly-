"use server";

import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";

export async function resetWithToken(_prev: { ok?: boolean; msg: string } | undefined, formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const pw = String(formData.get("password") ?? "");
  if (pw.length < 10) return { msg: "Das Passwort braucht mindestens 10 Zeichen." };
  const hash = createHash("sha256").update(token).digest("hex");
  const [row] = await db.update(schema.passwordResets).set({ usedAt: new Date() })
    .where(and(eq(schema.passwordResets.tokenHash, hash), isNull(schema.passwordResets.usedAt), gt(schema.passwordResets.expiresAt, new Date())))
    .returning();
  if (!row) return { msg: "Der Link ist abgelaufen oder wurde schon benutzt. Bitte neu anfordern." };
  await db.update(schema.users)
    .set({ passwordHash: await bcrypt.hash(pw, 12), sessionVersion: sql`${schema.users.sessionVersion} + 1` })
    .where(eq(schema.users.id, row.userId));
  return { ok: true, msg: "Passwort gesetzt. Du kannst dich jetzt anmelden." };
}
