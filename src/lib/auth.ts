import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";

const COOKIE = "session";
const MAX_AGE = 60 * 60 * 24 * 14; // 14 Tage

function key() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET fehlt oder ist zu kurz (mind. 32 Zeichen)");
  return new TextEncoder().encode(secret);
}

export async function createSession(userId: number) {
  const [u] = await db.select({ sv: schema.users.sessionVersion }).from(schema.users).where(eq(schema.users.id, userId));
  const token = await new SignJWT({ uid: userId, sv: u?.sv ?? 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(key());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function destroySession() {
  (await cookies()).delete(COOKIE);
}

export async function currentUser() {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    const uid = Number(payload.uid);
    const [user] = await db
      .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email, isAdmin: schema.users.isAdmin, sv: schema.users.sessionVersion })
      .from(schema.users)
      .where(eq(schema.users.id, uid));
    // Nach Passwortwechsel sind alte Anmeldungen ungültig
    if (!user || user.sv !== Number(payload.sv ?? 0)) return null;
    return { id: user.id, name: user.name, email: user.email, isAdmin: user.isAdmin };
  } catch {
    return null;
  }
}

/** Für Seiten und Server Actions: leitet ohne Login auf /login um. */
export async function requireUser() {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

/** Nur für Verwalter (Nutzer und Konten anlegen) */
export async function requireAdmin() {
  const user = await requireUser();
  if (!user.isAdmin) redirect("/");
  return user;
}
