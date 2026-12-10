"use server";

import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { and, count, eq, gte } from "drizzle-orm";
import { db, schema } from "@/db";
import { createSession } from "@/lib/auth";

export async function login(_prev: string | undefined, formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase().slice(0, 200);
  const password = String(formData.get("password") ?? "");
  // Schutz gegen Durchprobieren: höchstens 5 Fehlversuche in 15 Minuten je E-Mail
  const since = new Date(Date.now() - 15 * 60_000);
  const [{ n }] = await db.select({ n: count() }).from(schema.loginAttempts).where(and(
    eq(schema.loginAttempts.email, email), eq(schema.loginAttempts.success, false), gte(schema.loginAttempts.createdAt, since),
  ));
  if (n >= 5) return "Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.";
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  // Immer vergleichen, damit die Antwortzeit nichts verrät
  const ok = await bcrypt.compare(password, user?.passwordHash ?? "$2b$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv");
  await db.insert(schema.loginAttempts).values({ email, success: !!user && ok });
  if (!user || !ok) return "E-Mail oder Passwort stimmt nicht.";
  await createSession(user.id);
  redirect("/");
}
