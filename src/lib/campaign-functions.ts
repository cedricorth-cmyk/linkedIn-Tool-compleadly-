import { Building2, Eye, Mail, MailPlus, Send, Settings, ThumbsUp, Undo2, UserPlus, type LucideIcon } from "lucide-react";
import type { CampaignSettings } from "@/db/schema";

/** Funktionen einer Kampagne, in der Reihenfolge, in der ein Lauf sie abarbeitet (Namen wie in CompLeadly) */
export const CAMPAIGN_FUNCTIONS: { key: string; name: string; Icon: LucideIcon; max?: (s: CampaignSettings) => number }[] = [
  { key: "allgemein", name: "Allgemeine Einstellungen", Icon: Settings },
  { key: "profilbesucher", name: "Profilbesucher vernetzen", Icon: UserPlus, max: (s) => s.visitorInvites.max },
  { key: "besuchen", name: "Besuchen und Folgen", Icon: Eye, max: (s) => s.visitFollow.max },
  { key: "inmail", name: "InMail an offene Profile", Icon: MailPlus, max: (s) => s.inmail?.max ?? 0 },
  { key: "einladen", name: "Vernetzen", Icon: UserPlus, max: (s) => s.invites.max },
  { key: "zurueckziehen", name: "Einladungen zurückziehen", Icon: Undo2, max: (s) => s.withdraw.max },
  { key: "nachricht1", name: "Kampagnennachricht 1", Icon: Send, max: (s) => s.message1.max },
  { key: "nachricht2", name: "Kampagnennachricht 2", Icon: Mail, max: (s) => s.message2.max },
  { key: "liken", name: "Beiträge liken", Icon: ThumbsUp, max: (s) => s.likePosts?.max ?? 0 },
  { key: "firmen", name: "Unternehmensseiten folgen", Icon: Building2, max: (s) => s.followCompany?.max ?? 0 },
];

export const campaignFunction = (key: string) => CAMPAIGN_FUNCTIONS.find((f) => f.key === key);
