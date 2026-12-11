"use server";

import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { mailConfigured, sendMail } from "@/engine/notify";

export async function requestReset(_prev: string | undefined, formData: FormData) {
  if (!mailConfigured() || !process.env.APP_URL) {
    return "E-Mail-Versand ist auf diesem Server nicht eingerichtet. Bitte wende dich an den Verwalter, er kann dir ein neues Passwort setzen.";
  }
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  if (user) {
    const token = randomBytes(32).toString("base64url");
    await db.insert(schema.passwordResets).values({
      tokenHash: createHash("sha256").update(token).digest("hex"), userId: user.id, expiresAt: new Date(Date.now() + 3600_000),
    });
    await sendMail(user.email, "Passwort zurücksetzen",
      `Hallo ${user.name},\n\nüber diesen Link kannst du ein neues Passwort setzen (1 Stunde gültig):\n${process.env.APP_URL}/passwort-neu?token=${token}\n\nWenn du das nicht angefordert hast, ignoriere diese E-Mail.\n`);
  }
  // Immer dieselbe Antwort, damit niemand herausfinden kann, welche E-Mails es gibt
  return "Wenn es ein Konto mit dieser E-Mail gibt, ist ein Link unterwegs.";
}
