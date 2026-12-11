/**
 * Schnittstelle zu LinkedIn. Zwei Umsetzungen:
 * - SimulatedProvider: erfundenes LinkedIn für Tests, sendet nichts
 * - UnipileProvider: echtes LinkedIn über Unipile (nur nach Freigabe)
 */
export type Profile = {
  providerId: string;
  publicId: string | null;
  firstName: string;
  lastName: string;
  headline: string | null;
  company?: string | null;
  /** LinkedIn-ID der aktuellen Firma (für „Unternehmensseite folgen“) */
  companyProviderId?: string | null;
  profileUrl: string;
  hasPhoto: boolean;
  /** Offenes Profil (InMail kostenlos möglich) */
  openProfile?: boolean;
  /** Bereits vernetzt */
  isRelation?: boolean;
  /** Offene Einladung von uns */
  invitationPending?: boolean;
  /** LinkedIn Premium (nur beim Besuch bekannt) */
  premium?: boolean | null;
  /** Anzahl Kontakte und Follower (nur beim Besuch bekannt) */
  connections?: number | null;
  followers?: number | null;
};

export type SentInvitation = { invitationId: string; providerId: string | null; publicId: string | null; sentAt: Date | null };
export type Relation = { providerId: string; publicId: string | null; connectedAt: Date };

/** Ereignisse, die normalerweise per Webhook kommen (Simulator liefert sie per Abfrage) */
export type ProviderEvent =
  | { type: "message"; externalId: string; chatId: string; senderProviderId: string; text: string; at: Date }
  | { type: "relation"; providerId: string; publicId: string | null; at: Date }
  | { type: "account_status"; status: string };

export type ProviderErrorCode = "restricted" | "credentials" | "rate_limit" | "busy" | "invite_limit" | "not_supported" | "not_found" | "already_done" | "other";

export class ProviderError extends Error {
  constructor(public code: ProviderErrorCode, message: string, public retryAfterSec?: number) {
    super(message);
    this.name = "ProviderError";
  }
  /** Fehler, bei denen das ganze Konto sofort pausieren muss */
  get pausesAccount() {
    return this.code === "restricted" || this.code === "credentials" || this.code === "rate_limit";
  }
}

export interface LinkedInProvider {
  readonly live: boolean;
  /** Personen, die das eigene Profil angesehen haben (neueste zuerst) */
  profileViewers(limit: number): Promise<Profile[]>;
  /** Nächste Seite der Zielgruppen-Suche */
  search(searchUrl: string, cursor: string | null): Promise<{ profiles: Profile[]; cursor: string | null }>;
  /** Profil besuchen (zählt als Besuch, die Person sieht es) */
  visit(providerIdOrPublicId: string): Promise<Profile>;
  follow(providerId: string): Promise<void>;
  /** Version 2: neuesten eigenen Beitrag der Person liken. false = kein passender Beitrag */
  likeLatestPost(providerId: string): Promise<boolean>;
  /** Version 2: Unternehmensseite folgen */
  followCompany(companyProviderId: string): Promise<void>;
  /** note: Notiz zur Einladung (leer = ohne Notiz, höchstens 300 Zeichen) */
  invite(providerId: string, note?: string): Promise<{ invitationId: string }>;
  sentInvitations(): Promise<SentInvitation[]>;
  cancelInvitation(invitationId: string): Promise<void>;
  /** Neueste Vernetzungen */
  relations(limit: number): Promise<Relation[]>;
  /** Gibt es schon einen Nachrichtenverlauf mit der Person? */
  hasConversation(providerId: string): Promise<boolean>;
  /** Hat die Person seit diesem Zeitpunkt geschrieben? */
  repliedSince(providerId: string, chatId: string | null, since: Date): Promise<boolean>;
  sendMessage(providerId: string, chatId: string | null, text: string): Promise<{ chatId: string; messageId: string }>;
  /** InMail an eine nicht vernetzte Person (braucht LinkedIn Premium) */
  sendInMail(providerId: string, subject: string, text: string): Promise<{ chatId: string; messageId: string }>;
  /** Nur Simulator: Ereignisse, die sonst als Webhook kämen */
  pollEvents?(since: Date): Promise<ProviderEvent[]>;
}
