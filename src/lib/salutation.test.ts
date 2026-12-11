import { describe, expect, it } from "vitest";
import { renderMessage, salutation, unknownPlaceholders } from "./salutation";

describe("salutation", () => {
  it("nutzt Herr/Frau, wenn das Geschlecht bekannt ist", () => {
    expect(salutation({ firstName: "Jens", lastName: "Müller", gender: "m" })).toBe("Herr Müller");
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
