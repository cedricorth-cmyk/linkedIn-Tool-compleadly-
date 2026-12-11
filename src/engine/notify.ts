import nodemailer from "nodemailer";

/**
 * Meldungen an den Nutzer (Auto-Pause, Montagsmeldung).
 * Per E-Mail, wenn SMTP eingerichtet ist. Sonst nur im Protokoll und in der Oberfläche.
 */
export function mailConfigured() {
  return !!(process.env.SMTP_HOST && process.env.SMTP_FROM);
}

export async function sendMail(to: string, subject: string, text: string): Promise<"email" | "nur-app"> {
  if (!mailConfigured()) {
    console.log(`[Meldung an ${to}] ${subject}\n${text}`);
    return "nur-app";
  }
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: Number(process.env.SMTP_PORT ?? 587) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
  });
  await transport.sendMail({ from: process.env.SMTP_FROM, to, subject, text });
  return "email";
}

/** Was in den Einstellungen angezeigt wird (ohne Passwort) */
export function mailInfo() {
  return {
    configured: mailConfigured(),
    host: process.env.SMTP_HOST || null,
    port: Number(process.env.SMTP_PORT ?? 587),
    from: process.env.SMTP_FROM || null,
    user: process.env.SMTP_USER ? true : false,
  };
}
