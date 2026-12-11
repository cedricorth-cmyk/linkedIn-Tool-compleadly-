import { describe, expect, it } from "vitest";
import { berlinDay, berlinTime, berlinWeekday } from "./time";
import { guessGender } from "./gender";
import { isOptOut } from "./optout";
import { nameKey } from "./profile";
import { rampedLimit, pickCount } from "./limits";
import { publicIdFromUrl } from "./profile";
import { seededRng } from "./rng";
import { peopleFromCsv } from "@/lib/csv";

describe("Zeit (Berlin)", () => {
  it("rechnet Winter- und Sommerzeit richtig", () => {
    expect(berlinTime("2026-12-10", "08:30").toISOString()).toBe("2026-12-10T07:30:00.000Z");
    expect(berlinTime("2026-07-10", "08:30").toISOString()).toBe("2026-07-10T06:30:00.000Z");
    expect(berlinDay(new Date("2026-12-10T23:30:00Z"))).toBe("2026-12-11");
    expect(berlinWeekday(new Date("2026-12-10T12:00:00Z"))).toBe(4);
  });
});

describe("Geschlecht aus Vorname", () => {
  it("nur bei eindeutigen Namen", () => {
    expect(guessGender("Jens")).toBe("m");
    expect(guessGender("Anna-Lena")).toBe("w");
    expect(guessGender("Kim")).toBeNull();
    expect(guessGender("Andrea")).toBeNull();
  });
});

describe("Absage erkennen", () => {
  it.each([
    ["Kein Interesse, danke.", true],
    ["Bitte keine weiteren Nachrichten", true],
    ["Bitte nicht mehr anschreiben", true],
    ["Ja, gerne!", false],
    ["Interessant, schicken Sie mir den Leitfaden", false],
  ])("%s", (text, expected) => expect(isOptOut(text)).toBe(expected));
});

describe("Limits", () => {
  it("steigen pro Woche bis zur Obergrenze", () => {
    const start = new Date("2026-01-01");
    expect(rampedLimit(5, 2, start, new Date("2026-01-05"), 14)).toBe(5);
    expect(rampedLimit(5, 2, start, new Date("2026-01-16"), 14)).toBe(9);
    expect(rampedLimit(5, 2, start, new Date("2026-06-01"), 14)).toBe(14);
  });
  it("nie über dem Budget", () => {
    const rng = seededRng(1);
    for (let i = 0; i < 50; i++) expect(pickCount(rng, 5, 14, 3)).toBeLessThanOrEqual(3);
  });
});

describe("Profil-URL", () => {
  it("liest den öffentlichen Namen", () => {
    expect(publicIdFromUrl("https://www.linkedin.com/in/Max-Muster-123/?x=1")).toBe("max-muster-123");
    expect(publicIdFromUrl("https://www.linkedin.com/in/ACoAABcdEfGhIjK")).toBe("ACoAABcdEfGhIjK");
  });
});

describe("CSV-Import", () => {
  it("findet Profil-Spalte und Namen, auch mit Semikolon", () => {
    const csv = "Vorname;Nachname;LinkedIn URL\nJens;Müller;https://www.linkedin.com/in/jens-mueller\nAnna;\"Schulz; Dr.\";https://linkedin.com/in/anna\nX;Y;kein Link\n";
    const { people, skipped } = peopleFromCsv(csv);
    expect(people).toHaveLength(2);
    expect(people[1].lastName).toBe("Schulz; Dr.");
    expect(skipped).toBe(1);
  });
});

describe("nameKey", () => {
  it("normalisiert Namen aus CompLeadly", () => {
    expect(nameKey("Michel Lieben 🧠")).toBe("name:michel lieben");
    expect(nameKey("Dr. Khaled Bagban")).toBe("name:khaled bagban");
    expect(nameKey("Dipl.-Ing. Thorsten Reinert")).toBe("name:thorsten reinert");
    expect(nameKey("Christian Wydra, MBA")).toBe("name:christian wydra");
    expect(nameKey("Giordano Righi - Liberty Morgan GmbH")).toBe("name:giordano righi");
    expect(nameKey("Jürgen Lobach• 1.")).toBe("name:jürgen lobach");
    expect(nameKey("Erhan .")).toBeNull();
    expect(nameKey("Marvin R.")).toBeNull();
    expect(nameKey("Marvin")).toBeNull();
  });
});
