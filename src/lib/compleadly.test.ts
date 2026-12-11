import { describe, expect, it } from "vitest";
import { cleanName, decide, parseCompleadlyFile, parseDate, type CompleadlyRecord } from "./compleadly";

const NOW = new Date("2026-12-10T10:00:00Z");
const sec = (d: string) => Math.floor(new Date(d).getTime() / 1000);

describe("CompLeadly-Import: Lesen", () => {
  it("liest das CompLeadly-Lead-Format (JSON) und säubert Namen", () => {
    const json = JSON.stringify({ contacts: [{
      first_name: "Jürgen", last_name: ".", full_name: "Jürgen Lobach• 1.", gender: 2, connected: true,
      connected_since: 0, send_opener: false, last_message: 0, profile_link_linkedin: "https://www.linkedin.com/in/jürgen-lobach-21225b16/",
      slogan: "Chief Fleet Officer", image_link: "https://media.licdn.com/x.jpg",
    }] });
    const { records } = parseCompleadlyFile(json);
    expect(records).toHaveLength(1);
    const r = records[0];
    expect(r.firstName).toBe("Jürgen");
    expect(r.lastName).toBe("");
    expect(r.gender).toBe("m");
    expect(r.connected).toBe(true);
    expect(r.connectedAt).toBeNull();
    expect(r.hasPhoto).toBe(true);
    expect(cleanName("Jürgen Lobach• 1.")).toBe("Jürgen Lobach");
  });

  it("liest Smart-Chat-Verläufe und erkennt Antworten", () => {
    const chat = {
      full_name: "Leif Jacobsen", first_name: "Leif", last_name: "Jacobsen", contactDegree: 1,
      profile_link_linkedin: "https://www.linkedin.com/in/leif-jacobsen-1a99bb44a/",
      lastMessageFrom: "Leif Jacobsen", lastMessageFromUser: false, hasAnswered: true,
      inboundMessageTimestamps: [sec("2026-12-09T10:00:00Z")],
      messages: [
        { messageSentFrom: "Cedric Orth", messageText: "Hallo Leif, danke für die Vernetzung.", timestamp: sec("2026-12-01T08:00:00Z") },
        { messageSentFrom: "Leif Jacobsen", messageText: "Ja, gerne.", timestamp: sec("2026-12-09T10:00:00Z") },
      ],
    };
    const { records } = parseCompleadlyFile(JSON.stringify([chat]));
    const r = records[0];
    expect(r.messages.map((m) => m.direction)).toEqual(["raus", "rein"]);
    expect(r.replied).toBe(true);
    expect(r.openerSent).toBe(true);
    expect(decide(r, true, NOW).status).toBe("geantwortet");
    expect(decide(r, true, NOW).block).toBe(true);
  });

  it("führt Lead und Chat zum selben Profil zusammen", () => {
    const url = "https://www.linkedin.com/in/anna-beispiel/";
    const data = [
      { profile_link_linkedin: url, first_name: "Anna", last_name: "Beispiel", connected: true, connected_since: sec("2026-12-05T00:00:00Z") },
      { profile_link_linkedin: url, full_name: "Anna Beispiel", lastMessageFrom: "Max", lastMessageFromUser: true,
        messages: [{ messageSentFrom: "Max", messageText: "Hallo", timestamp: sec("2026-12-06T00:00:00Z") }] },
    ];
    const { records } = parseCompleadlyFile(JSON.stringify(data));
    expect(records).toHaveLength(1);
    expect(records[0].connectedAt).not.toBeNull();
    expect(records[0].messages).toHaveLength(1);
  });

  it("liest CSV mit deutschen Spalten und Datumsangaben", () => {
    const csv = "Vorname;Nachname;LinkedIn URL;Vernetzt;Vernetzt seit\nPetra;Schmidt;https://www.linkedin.com/in/petra-s;ja;03.12.2026\n;;keine-url;;";
    const { records, skipped } = parseCompleadlyFile(csv);
    expect(records).toHaveLength(1);
    expect(skipped).toBe(1);
    expect(records[0].connected).toBe(true);
    expect(records[0].connectedAt?.toISOString().slice(0, 10)).toBe("2026-12-03");
    expect(parseDate(1796895017)?.getUTCFullYear()).toBe(2026);
  });
});

describe("CompLeadly-Import: Entscheidung", () => {
  const base = {
    profileUrl: "https://www.linkedin.com/in/x", firstName: "X", lastName: "Y", company: "", headline: "", gender: null, hasPhoto: true,
    connected: true, connectedAt: new Date("2026-12-05T00:00:00Z"), openerSent: false, lastMessageAt: null, replied: false, campaignHint: "", messages: [],
  } satisfies CompleadlyRecord as CompleadlyRecord;

  it("sperrt standardmäßig alle", () => {
    expect(decide({ ...base }, false, NOW)).toMatchObject({ status: "vernetzt", block: true, continues: false });
  });
  it("setzt frisch Vernetzte fort, ältere nicht", () => {
    expect(decide({ ...base }, true, NOW).continues).toBe(true);
    expect(decide({ ...base, connectedAt: new Date("2026-11-01T00:00:00Z") }, true, NOW).continues).toBe(false);
    expect(decide({ ...base, connectedAt: null }, true, NOW).continues).toBe(false);
  });
  it("setzt nach Nachricht 1 nur mit bekanntem Datum fort", () => {
    const m1 = { direction: "raus" as const, text: "Hallo", at: new Date("2026-12-01T00:00:00Z") };
    expect(decide({ ...base, openerSent: true, messages: [m1] }, true, NOW)).toMatchObject({ status: "nachricht1", continues: true });
    expect(decide({ ...base, openerSent: true }, true, NOW).continues).toBe(false);
  });
  it("nie fortsetzen, wenn nicht vernetzt", () => {
    expect(decide({ ...base, connected: false, connectedAt: null }, true, NOW)).toMatchObject({ status: "neu", block: true });
  });
});
