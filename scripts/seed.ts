/**
 * Legt Testdaten an (Etappe 1). Löscht vorher ALLE Daten in der Datenbank.
 * Aufruf: npm run db:seed
 * Login-Daten kommen aus SEED_EMAIL / SEED_PASSWORD, sonst wird ein Passwort erzeugt und ausgegeben.
 */
import "dotenv/config";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";
import { db, schema } from "../src/db";
import { DEFAULT_ACCOUNT_LIMITS, DEFAULT_CAMPAIGN_SETTINGS } from "../src/lib/defaults";
import { SAMPLE_CAMPAIGNS as TEMPLATES } from "./sample-data";
import { renderMessage } from "../src/lib/salutation";

const { users, linkedinAccounts, campaigns, leads, messages, logEntries, blocklist } = schema;

// Fester Zufall, damit die Testdaten bei jedem Lauf gleich aussehen
let s = 42;
const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
const daysAgo = (d: number, h = 10) => new Date(Date.now() - d * 86400_000 - h * 3600_000 * rnd());
/** Nie in der Zukunft */
const past = (t: Date | null) => (t && t.getTime() > Date.now() - 1800_000 ? new Date(Date.now() - 1800_000 - 3600_000 * rnd()) : t);

const MEN = ["Jens", "Thomas", "Michael", "Stefan", "Andreas", "Frank", "Markus", "Klaus", "Peter", "Jürgen", "Matthias", "Ralf"];
const WOMEN = ["Anna", "Sabine", "Petra", "Claudia", "Julia", "Katrin", "Susanne", "Nicole", "Birgit", "Andrea"];
const UNSURE = ["Kim", "Alex", "Robin", "Sascha", "Andrea"];
const LAST = ["Müller", "Schmidt", "Schneider", "Fischer", "Weber", "Meyer", "Wagner", "Becker", "Schulz", "Hoffmann",
  "Koch", "Richter", "Klein", "Wolf", "Neumann", "Schwarz", "Braun", "Zimmermann", "Hartmann", "Krüger", "K.", ".", "Lange, MBA"];
const MB_COMP = ["Hansa Antriebstechnik GmbH", "Nordwerk Maschinenbau", "Elbe Fördertechnik", "Kessler Sondermaschinen", "Brandt Präzision AG"];
const GH_COMP = ["Hanseatic Trade GmbH", "Weser Großhandel KG", "Alster Technikhandel", "Nord-Ost Elektrogroßhandel", "Bauer Sanitär Großhandel"];
const MB_ROLE = ["Geschäftsführer", "Leiter Vertrieb", "Head of Sales", "Vertriebsleiterin", "Inhaber"];
const GH_ROLE = ["Geschäftsführerin", "Leiter Einkauf", "Prokurist", "Bereichsleiter Vertrieb", "Inhaber"];
const REPLIES = [
  "Ja, gerne.", "Ja", "Danke, eher Bestandskunden. Schicken Sie mir gern den Leitfaden.",
  "Kein Interesse, bitte keine weiteren Nachrichten.", "Spannende Frage, lassen Sie uns telefonieren.",
];

async function main() {
  await db.execute(sql`TRUNCATE ${schema.runs}, ${schema.webhookEvents}, ${schema.appSettings}, ${messages}, ${logEntries}, ${blocklist}, ${leads}, ${campaigns}, ${linkedinAccounts}, ${users} RESTART IDENTITY CASCADE`);

  const email = (process.env.SEED_EMAIL ?? "test@example.com").toLowerCase();
  const password = process.env.SEED_PASSWORD ?? randomBytes(9).toString("base64url");
  const [me] = await db.insert(users).values({ email, name: "Test-Verwalter", passwordHash: await bcrypt.hash(password, 12), isAdmin: true }).returning();
  // Zweites Login, um zu prüfen, dass jeder nur seine Daten sieht
  const [other] = await db.insert(users).values({
    email: "kollege@example.com", name: "Testkollege", passwordHash: await bcrypt.hash(password, 12),
  }).returning();

  const [acc] = await db.insert(linkedinAccounts).values({ userId: me.id, name: "Testkonto", senderName: "Max Mustermann", limits: DEFAULT_ACCOUNT_LIMITS }).returning();
  const [otherAcc] = await db.insert(linkedinAccounts).values({ userId: other.id, name: "Testkollege", senderName: "Erika Beispiel", limits: DEFAULT_ACCOUNT_LIMITS }).returning();

  const camps = await db.insert(campaigns).values([
    { accountId: acc.id, ...TEMPLATES.maschinenbau, weekdays: [...TEMPLATES.maschinenbau.weekdays], settings: DEFAULT_CAMPAIGN_SETTINGS, searchUrls: ["https://www.linkedin.com/search/results/people/?keywords=maschinenbau%20gesch%C3%A4ftsf%C3%BChrer"] },
    { accountId: acc.id, ...TEMPLATES.grosshandel, weekdays: [...TEMPLATES.grosshandel.weekdays], settings: DEFAULT_CAMPAIGN_SETTINGS, searchUrls: ["https://www.linkedin.com/search/results/people/?keywords=gro%C3%9Fhandel%20gesch%C3%A4ftsf%C3%BChrer"] },
    { accountId: otherAcc.id, ...TEMPLATES.maschinenbau, name: "Kampagne Kollege", weekdays: [1, 3, 5], settings: DEFAULT_CAMPAIGN_SETTINGS },
  ]).returning();

  // Verteilung der Status, grob wie nach einigen Wochen Betrieb
  const plan: (typeof leads.status.enumValues)[number][] = [
    ...Array(12).fill("neu"), ...Array(10).fill("besucht"), ...Array(14).fill("eingeladen"),
    ...Array(6).fill("zurueckgezogen"), ...Array(6).fill("vernetzt"), ...Array(9).fill("nachricht1"),
    ...Array(7).fill("nachricht2"), ...Array(6).fill("geantwortet"), ...Array(2).fill("gesperrt"),
  ];

  let n = 0;
  for (const status of plan) {
    n++;
    const camp = camps[n % 2];
    const isMB = camp.name === "Maschinenbau";
    const kind = rnd();
    const gender = kind < 0.55 ? "m" : kind < 0.9 ? "w" : null;
    const firstName = gender === "m" ? pick(MEN) : gender === "w" ? pick(WOMEN) : pick(UNSURE);
    const lastName = pick(LAST);
    const company = pick(isMB ? MB_COMP : GH_COMP);
    const source = n % 9 === 0 ? "profilbesucher" : "zielgruppe";

    const age = 2 + Math.floor(rnd() * 25);
    const visitedAt = status === "neu" ? null : daysAgo(age + 3);
    const invitedAt = ["neu", "besucht"].includes(status) ? null : daysAgo(age + 2);
    const withdrawnAt = status === "zurueckgezogen" ? daysAgo(age - 5 > 0 ? age - 5 : 1) : null;
    const connected = ["vernetzt", "nachricht1", "nachricht2", "geantwortet", "gesperrt"].includes(status);
    // Nachricht 2 braucht mind. 7 Tage Abstand, daher ältere Vernetzung
    const connectedAt = connected ? daysAgo(status === "nachricht2" ? 9 + Math.floor(rnd() * 4) : Math.min(age, 13)) : null;
    const m1 = ["nachricht1", "nachricht2", "geantwortet", "gesperrt"].includes(status);
    const message1At = m1 && connectedAt ? past(new Date(connectedAt.getTime() + 86400_000 * (0.3 + rnd()))) : null;
    const message2At = status === "nachricht2" && message1At ? past(new Date(message1At.getTime() + 7.5 * 86400_000)) : null;
    const repliedAt = ["geantwortet", "gesperrt"].includes(status) && message1At ? past(new Date(message1At.getTime() + 86400_000 * (0.2 + rnd() * 2))) : null;

    const [lead] = await db.insert(leads).values({
      accountId: acc.id, campaignId: camp.id, firstName, lastName, gender, company, source, status,
      headline: `${pick(isMB ? MB_ROLE : GH_ROLE)} bei ${company}`,
      profileUrl: `https://www.linkedin.com/in/test-${n}-${firstName.toLowerCase()}`,
      publicId: `test-${n}-${firstName.toLowerCase()}`,
      providerId: `SEED${n}A${acc.id}`,
      invitationId: invitedAt ? `SEEDINV${n}` : null,
      hasPhoto: rnd() > 0.1,
      visitedAt, invitedAt, withdrawnAt, connectedAt, message1At, message2At, repliedAt,
      createdAt: visitedAt ?? daysAgo(1),
    }).returning();

    const log = (action: string, at: Date | null, detail?: string) =>
      at && db.insert(logEntries).values({ accountId: acc.id, campaignId: camp.id, leadId: lead.id, action, detail, createdAt: at });
    const name = `${firstName} ${lastName}`;
    await log(source === "profilbesucher" ? "Profilbesucher besucht" : "Profil besucht und gefolgt", visitedAt, name);
    await log("Einladung gesendet", invitedAt, name);
    await log("Einladung zurückgezogen", withdrawnAt, `${name}: älter als 5 Tage`);
    await log("Vernetzung angenommen", connectedAt, name);
    if (message1At) {
      await db.insert(messages).values({ leadId: lead.id, direction: "raus", kind: "nachricht1", body: renderMessage(camp.message1, lead, acc.senderName), sentAt: message1At });
      await log("Nachricht 1 gesendet", message1At, name);
    }
    if (message2At) {
      await db.insert(messages).values({ leadId: lead.id, direction: "raus", kind: "nachricht2", body: renderMessage(camp.message2, lead, acc.senderName), sentAt: message2At });
      await log("Nachricht 2 gesendet", message2At, name);
    }
    if (repliedAt) {
      const body = status === "gesperrt" ? REPLIES[3] : pick(REPLIES.filter((_, i) => i !== 3));
      await db.insert(messages).values({ leadId: lead.id, direction: "rein", kind: "antwort", body, sentAt: repliedAt });
      await log("Antwort erhalten", repliedAt, `${name}: Ablauf gestoppt`);
      if (status === "gesperrt") {
        await db.insert(blocklist).values({ accountId: acc.id, profileUrl: lead.profileUrl, publicId: lead.publicId, providerId: lead.providerId, name, reason: "Absage per Antwort", createdAt: repliedAt });
        await db.update(leads).set({ replyHandledAt: repliedAt }).where(sql`${leads.id} = ${lead.id}`);
        await log("Gesperrt", repliedAt, `${name}: Absage per Antwort`);
      }
    }
  }

  await db.insert(logEntries).values([
    { accountId: acc.id, action: "Testdaten angelegt", detail: `${plan.length} Leads, nichts davon ist echt`, createdAt: new Date() },
    { accountId: acc.id, level: "warnung", action: "Profil ohne Foto übersprungen", detail: "Beispiel für eine Warnung", createdAt: daysAgo(1) },
  ]);

  console.log(`Fertig: ${plan.length} Test-Leads.`);
  console.log(`Login: ${email} / ${password}`);
  console.log(`(Verwalter, Konto "Testkonto" im Simulationsmodus)`);
  console.log(`Zweites Login (zum Testen der Trennung): kollege@example.com / ${password}`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
