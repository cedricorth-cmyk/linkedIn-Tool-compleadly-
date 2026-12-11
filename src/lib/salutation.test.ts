import { describe, expect, it } from "vitest";
import { renderMessage, salutation, unknownPlaceholders } from "./salutation";

describe("salutation", () => {
  it("nutzt Herr/Frau, wenn das Geschlecht bekannt ist", () => {
    expect(salutation({ firstName: "Jens", lastName: "Müller", gender: "m" })).toBe("Herr Müller");
    expect(salutation({ firstName: "Jens", lastName: "Müller", gender: "m", salutationOverride: " Herr Dr. Müller " })).toBe("Herr Dr. Müller");
    expect(salutation({ firstName: "Jens", lastName: "Müller", gender: "m", salutationOverride: "  " })).toBe("Herr Müller");
    expect(salutation({ firstName: "Anna", lastName: "Schulz", gender: "w" })).toBe("Frau Schulz");
  });

  it("nutzt den Vornamen bei abgekürztem Nachnamen", () => {
    expect(salutation({ firstName: "Jens", lastName: "M.", gender: "m" })).toBe("Jens");
    expect(salutation({ firstName: "Anna", lastName: ".", gender: "w" })).toBe("Anna");
    expect(salutation({ firstName: "Anna", lastName: "", gender: null })).toBe("Anna");
  });

  it("rät nicht, wenn das Geschlecht unsicher ist", () => {
    expect(salutation({ firstName: "Kim", lastName: "Berger", gender: null })).toBe("Kim Berger");
  });

  it("entfernt Zusätze am Nachnamen", () => {
    expect(salutation({ firstName: "Jens", lastName: "Müller, MBA", gender: "m" })).toBe("Herr Müller");
    expect(salutation({ firstName: "Jens", lastName: "Müller (er/ihm)", gender: "m" })).toBe("Herr Müller");
  });
});

describe("renderMessage", () => {
  it("ersetzt Platzhalter", () => {
    const text = renderMessage("Hallo {{anrede}}, Grüße an {{firma}}", {
      firstName: "Anna", lastName: "Schulz", gender: "w", company: "Schulz GmbH",
    });
    expect(text).toBe("Hallo Frau Schulz, Grüße an Schulz GmbH");
  });

  it("meldet unbekannte Platzhalter", () => {
    expect(unknownPlaceholders("Hallo {{anrede}} {{anrde}}")).toEqual(["{{anrde}}"]);
  });
});

describe("Titel und Texthinweise", () => {
  it("setzt Dr. und Prof. in die Anrede", async () => {
    const { salutation, splitTitle } = await import("./salutation");
    expect(salutation({ firstName: "Dr. Hans", lastName: "Müller", gender: "m" })).toBe("Herr Dr. Müller");
    expect(salutation({ firstName: "Prof. Dr. Anna", lastName: "Schmidt", gender: "w" })).toBe("Frau Prof. Dr. Schmidt");
    expect(salutation({ firstName: "Dipl.-Ing. Kai", lastName: "Lange", gender: "m" })).toBe("Herr Lange");
    expect(salutation({ firstName: "Dr. Kim", lastName: "Lee", gender: null })).toBe("Dr. Kim Lee");
    expect(salutation({ firstName: "Dr. Jens", lastName: "K.", gender: "m" })).toBe("Jens");
    expect(splitTitle("Drago").title).toBe("");
  });
  it("erkennt das Geschlecht auch mit Titel", async () => {
    const { guessGender } = await import("@/engine/gender");
    expect(guessGender("Dr. Hans")).toBe("m");
    expect(guessGender("Prof. Dr. Anna")).toBe("w");
  });
  it("warnt bei langen Texten, Links und Preisen", async () => {
    const { textWarnings } = await import("./salutation");
    expect(textWarnings("Hallo {{anrede}}, kurz und gut.")).toEqual([]);
    expect(textWarnings("x".repeat(320))).toHaveLength(1);
    expect(textWarnings("Termin: https://calendly.com/abc")[0]).toMatch(/Link/);
    expect(textWarnings("Nur 99 € im Monat")[0]).toMatch(/Preise/);
  });
});
