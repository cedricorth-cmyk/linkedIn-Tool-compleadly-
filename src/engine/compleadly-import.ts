/** Übernimmt einen CompLeadly-Export in die Datenbank (Leads, Status, Verläufe, Sperrliste) */
import { and, eq, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { decide, type CompleadlyRecord } from "@/lib/compleadly";
import { guessGender } from "./gender";
import { normalizeProfileUrl, publicIdFromUrl } from "./profile";

const { leads, messages, blocklist, campaigns } = schema;

export type CompleadlyImportResult = {
  imported: number;
  continued: number;
  blocked: number;
  known: number;
  messages: number;
};

export const IMPORT_SKIP_REASON = "aus CompLeadly übernommen";

export async function importCompleadlyRecords(
  accountId: number,
  records: CompleadlyRecord[],
  opts: { campaignId: number | null; continueSequences: boolean; now?: Date },
): Promise<CompleadlyImportResult> {
  const now = opts.now ?? new Date();
  const accountCampaigns = await db.select({ id: campaigns.id, name: campaigns.name }).from(campaigns).where(eq(campaigns.accountId, accountId));
  const campaignFor = (hint: string): number | null => {
    if (opts.campaignId) return opts.campaignId;
    const h = hint.toLowerCase();
    if (!h) return null;
    return accountCampaigns.find((c) => h.includes(c.name.toLowerCase()) || c.name.toLowerCase().includes(h))?.id ?? null;
  };

  const res: CompleadlyImportResult = { imported: 0, continued: 0, blocked: 0, known: 0, messages: 0 };
  for (const rec of records) {
    const publicId = publicIdFromUrl(rec.profileUrl);
    const profileUrl = normalizeProfileUrl(rec.profileUrl);
    const [existing] = await db.select({ id: leads.id }).from(leads)
      .where(and(eq(leads.accountId, accountId), publicId ? or(eq(leads.profileUrl, profileUrl), eq(leads.publicId, publicId)) : eq(leads.profileUrl, profileUrl)))
      .limit(1);
    const campaignId = campaignFor(rec.campaignHint);
    const d = decide(rec, opts.continueSequences && campaignId !== null, now);
    const name = `${rec.firstName} ${rec.lastName}`.trim();

    if (d.block) {
      const added = await db.insert(blocklist).values({ accountId, profileUrl, publicId, name: name || null, reason: "Bereits über CompLeadly kontaktiert" })
        .onConflictDoNothing().returning({ id: blocklist.id });
      if (added.length) res.blocked++;
    }
    if (existing) {
      res.known++;
      continue;
    }

    const repliedAt = rec.replied ? (rec.messages.find((m) => m.direction === "rein")?.at ?? rec.lastMessageAt ?? now) : null;
    const [lead] = await db.insert(leads).values({
      accountId, campaignId, profileUrl, publicId,
      firstName: rec.firstName || "?", lastName: rec.lastName,
      gender: rec.gender ?? guessGender(rec.firstName),
      company: rec.company || null, headline: rec.headline || null,
      hasPhoto: rec.hasPhoto ?? true,
      source: "compleadly_import",
      status: d.status,
      skipReason: d.continues ? null : IMPORT_SKIP_REASON,
      connectedAt: rec.connected ? (rec.connectedAt ?? null) : null,
      message1At: d.message1At, message2At: d.message2At, repliedAt,
      replyHandledAt: repliedAt, // alte Antworten nicht als offen anzeigen
      createdAt: now,
    }).onConflictDoNothing().returning();
    if (!lead) {
      res.known++;
      continue;
    }
    res.imported++;
    if (d.continues) res.continued++;

    // Verlauf übernehmen. Gesendete Kampagnen-Nachrichten markieren, damit sie nie ein zweites Mal rausgehen.
    let outCount = 0;
    const rows: (typeof messages.$inferInsert)[] = [];
    for (const m of rec.messages) {
      const kind = m.direction === "rein" ? "antwort" : outCount === 0 ? "nachricht1" : outCount === 1 ? "nachricht2" : "manuell";
      if (m.direction === "raus") outCount++;
      rows.push({ leadId: lead.id, direction: m.direction, kind, body: m.text, sentAt: m.at ?? now });
    }
    if (!rec.messages.length && rec.openerSent) {
      rows.push({ leadId: lead.id, direction: "raus", kind: "nachricht1", body: "(in CompLeadly gesendet, Text nicht im Export)", sentAt: d.message1At ?? now });
    }
    if (rows.length) {
      await db.insert(messages).values(rows).onConflictDoNothing();
      res.messages += rows.length;
    }
  }
  return res;
}
