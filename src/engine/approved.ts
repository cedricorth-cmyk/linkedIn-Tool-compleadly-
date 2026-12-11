/**
 * Freigegebener Probelauf: Der echte Lauf darf nur genau die Personen (und Firmen) bearbeiten,
 * die der Probelauf gezeigt hat. Alles andere bricht den Lauf ab, bevor etwas an LinkedIn geht.
 */
import type { LinkedInProvider, Profile, SentInvitation } from "./provider";

export type ApprovedProfile = {
  providerId: string;
  publicId: string | null;
  firstName: string;
  lastName: string;
  headline: string | null;
  profileUrl: string;
  hasPhoto: boolean;
  source: string | null;
  companyProviderId?: string | null;
};
export type Approval = {
  fromRunId: number;
  profiles: ApprovedProfile[];
  companies: string[];
  /** Stand der Zielgruppen-Suche nach dem Probelauf, damit der nächste Lauf dort weitermacht */
  search?: { searchIndex: number; searchCursor: string | null; searchExhaustedAt: Date | null };
};

/** Gehört die Person zur Freigabe? Ohne Freigabe ist alles erlaubt. */
export function isApproved(a: Approval | undefined, p: { providerId?: string | null; publicId?: string | null }) {
  if (!a) return true;
  return a.profiles.some((x) => (!!p.providerId && (x.providerId === p.providerId || x.publicId === p.providerId))
    || (!!p.publicId && (x.publicId === p.publicId || x.providerId === p.publicId)));
}

/** So lange (Minuten) lässt sich ein Probelauf "genau so" echt ausführen */
export const PROBE_MAX_AGE_MIN = 30;

export class NotApproved extends Error {}

const toProfile = (p: ApprovedProfile): Profile => ({
  providerId: p.providerId, publicId: p.publicId, firstName: p.firstName, lastName: p.lastName,
  headline: p.headline, profileUrl: p.profileUrl, hasPhoto: p.hasPhoto, companyProviderId: p.companyProviderId ?? null,
});

export class ApprovedOnlyProvider implements LinkedInProvider {
  readonly live: boolean;
  private ids: Set<string>;
  constructor(private inner: LinkedInProvider, private approval: Approval) {
    this.live = inner.live;
    this.ids = new Set(approval.profiles.flatMap((p) => [p.providerId, p.publicId].filter((x): x is string => !!x)));
  }
  private check(id: string, what: string) {
    if (!this.ids.has(id)) throw new NotApproved(`${what}: Person war im freigegebenen Probelauf nicht enthalten, Lauf gestoppt`);
  }
  async profileViewers() {
    return this.approval.profiles.filter((p) => p.source === "profilbesucher").map(toProfile);
  }
  async search(): Promise<{ profiles: Profile[]; cursor: string | null }> {
    // Der freigegebene Lauf sucht nicht neu (die Reihenfolge wechselt), siehe fillFromSearch
    throw new NotApproved("Neue Suche ist im freigegebenen Lauf nicht erlaubt");
  }
  async visit(id: string) { this.check(id, "Besuch"); return this.inner.visit(id); }
  async follow(id: string) { this.check(id, "Folgen"); return this.inner.follow(id); }
  async likeLatestPost(id: string) { this.check(id, "Liken"); return this.inner.likeLatestPost(id); }
  async followCompany(id: string) {
    if (!this.approval.companies.includes(id)) throw new NotApproved("Firma folgen: nicht im freigegebenen Probelauf, Lauf gestoppt");
    return this.inner.followCompany(id);
  }
  async invite(id: string, note?: string) { this.check(id, "Einladung"); return this.inner.invite(id, note); }
  // Zurückziehen ist im freigegebenen Lauf aus (es war nicht Teil der gezeigten Liste)
  async sentInvitations(): Promise<SentInvitation[]> { return []; }
  async cancelInvitation(): Promise<void> { throw new NotApproved("Zurückziehen ist im freigegebenen Lauf nicht erlaubt"); }
  async relations(limit: number) { return this.inner.relations(limit); }
  async hasConversation(id: string) { return this.inner.hasConversation(id); }
  async repliedSince(id: string, chatId: string | null, since: Date) { return this.inner.repliedSince(id, chatId, since); }
  async sendMessage(id: string, chatId: string | null, text: string) { this.check(id, "Nachricht"); return this.inner.sendMessage(id, chatId, text); }
  async sendInMail(id: string, subject: string, text: string) { this.check(id, "InMail"); return this.inner.sendInMail(id, subject, text); }
}
